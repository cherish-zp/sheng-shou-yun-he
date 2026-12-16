package backend

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	goruntime "runtime"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// 应用更新引擎:探测 Gitee Release(语义化版本比较),失败回退 GitHub
// 镜像;macOS/Linux 全自动替换安装,Windows 下载到暂存目录并定位。
// HTTP 依赖全部可注入,测试用 httptest 离线跑。

const (
	defaultUpdateBaseURL = "https://gitee.com/api/v5"
	updateOwner          = "princess-zp"
	updateRepo           = "sheng-shou-yun-he"
	// GitHub 回退源:Gitee 不可用时探测同一项目的镜像仓库。
	fallbackUpdateBaseURL = "https://api.github.com"
	fallbackUpdateOwner   = "cherish-zp"
	fallbackUpdateRepo    = "sheng-shou-yun-he"
)

// giteeRelease mirrors the subset of the Gitee Release payload we read.
type giteeRelease struct {
	TagName string `json:"tag_name"`
	Body    string `json:"body"`
	Assets  []struct {
		Name               string `json:"name"`
		BrowserDownloadURL string `json:"browser_download_url"`
	} `json:"assets"`
}

// version is a parsed semantic version (major.minor.patch).
type version struct{ major, minor, patch int }

// parseVersion parses "vX.Y.Z" (leading v optional, patch optional).
func parseVersion(tag string) (version, bool) {
	t := strings.TrimSpace(tag)
	t = strings.TrimPrefix(t, "v")
	parts := strings.SplitN(t, ".", 3)
	if len(parts) < 2 {
		return version{}, false
	}
	nums := make([]int, 0, 3)
	for i := 0; i < len(parts); i++ {
		n, err := strconv.Atoi(parts[i])
		if err != nil || n < 0 {
			return version{}, false
		}
		nums = append(nums, n)
	}
	v := version{major: nums[0], minor: nums[1]}
	if len(nums) > 2 {
		v.patch = nums[2]
	}
	return v, true
}

// compareVersions returns -1/0/1 when a is lower/equal/higher than b.
func compareVersions(a, b version) int {
	switch {
	case a.major != b.major:
		return cmpInt(a.major, b.major)
	case a.minor != b.minor:
		return cmpInt(a.minor, b.minor)
	default:
		return cmpInt(a.patch, b.patch)
	}
}

func cmpInt(a, b int) int {
	switch {
	case a < b:
		return -1
	case a > b:
		return 1
	default:
		return 0
	}
}

// pickAssetURL selects the release asset for the current OS+arch. 发布流水线
// 的资产命名形如 圣手运河-v1.6.0-darwin-arm64.zip:先精确匹配
// "<goos>-<goarch>",上游只提供单一架构包时按 "<goos>" 兜底;源码包
// (不含平台名)永不被选中。这里只负责 zip/tar.gz 原位替换包;Windows
// 安装版(Program Files)另由 pickInstallerURL 选 NSIS 安装器。
func pickAssetURL(rel giteeRelease, goos, goarch string) string {
	exact := goos + "-" + goarch
	fallback := ""
	for _, a := range rel.Assets {
		name := strings.ToLower(a.Name)
		if a.BrowserDownloadURL == "" {
			continue
		}
		if !strings.HasSuffix(name, ".zip") && !strings.HasSuffix(name, ".tar.gz") {
			continue
		}
		if strings.Contains(name, exact) {
			return a.BrowserDownloadURL
		}
		if fallback == "" && strings.Contains(name, goos) {
			fallback = a.BrowserDownloadURL
		}
	}
	return fallback
}

// pickInstallerURL selects the Windows NSIS installer asset. 安装到
// Program Files 的应用无法由普通用户原地覆盖 exe,必须靠安装器提权完成
// 升级;安装器缺失的旧 Release 返回空,调用方回退 zip。
func pickInstallerURL(rel giteeRelease, goos, goarch string) string {
	exact := goos + "-" + goarch
	for _, a := range rel.Assets {
		name := strings.ToLower(a.Name)
		if a.BrowserDownloadURL == "" {
			continue
		}
		if !strings.HasSuffix(name, "-installer.exe") {
			continue
		}
		if strings.Contains(name, exact) {
			return a.BrowserDownloadURL
		}
	}
	return ""
}

// CheckUpdateRequest carries the frontend's current version.
type CheckUpdateRequest struct {
	CurrentVersion string `json:"current_version"`
}

// UpdateCheckResult is the probe outcome surfaced to the UI. SHA256 为当前
// 平台更新包的期望哈希(来自 release 的 SHA256SUMS.txt),旧版本 Release
// 无此文件时留空。
type UpdateCheckResult struct {
	HasUpdate     bool   `json:"has_update"`
	LatestVersion string `json:"latest_version"`
	Notes         string `json:"notes,omitempty"`
	DownloadURL   string `json:"download_url,omitempty"`
	SHA256        string `json:"sha256,omitempty"`
}

// 平台探测可注入:测试替换为 darwin/windows 与目标架构。
var (
	runtimeGOOS   = goruntime.GOOS
	runtimeGOARCH = goruntime.GOARCH
)

// fetchLatestRelease 请求 <base>/repos/<owner>/<repo>/releases/latest 并解析。
// 网络错误、HTTP 非 200、JSON 解析失败、返回体缺 tag_name 或 assets 为空
// 均视为该源不可用(触发双源回退)。Gitee 与 GitHub 的该接口同形。
func (a *App) fetchLatestRelease(baseURL, owner, repo string) (giteeRelease, error) {
	url := fmt.Sprintf("%s/repos/%s/%s/releases/latest", baseURL, owner, repo)
	httpResp, err := a.updateHTTP().Get(url)
	if err != nil {
		return giteeRelease{}, fmt.Errorf("网络错误: %w", err)
	}
	defer httpResp.Body.Close()
	if httpResp.StatusCode != http.StatusOK {
		return giteeRelease{}, fmt.Errorf("HTTP %d", httpResp.StatusCode)
	}
	var rel giteeRelease
	if err := json.NewDecoder(httpResp.Body).Decode(&rel); err != nil {
		return giteeRelease{}, fmt.Errorf("解析更新信息失败: %w", err)
	}
	if strings.TrimSpace(rel.TagName) == "" || len(rel.Assets) == 0 {
		return giteeRelease{}, fmt.Errorf("返回体缺少 tag_name 或 assets 为空")
	}
	return rel, nil
}

// stripSHA256Fence 剔除 release body 里人类可读的 ```sha256sums 围栏代码块
// (发布流水线自动附加的校验值展示),避免更新弹窗里出现一坨哈希。资产名
// 大小写不敏感;围栏未闭合时截到 body 末尾。
func stripSHA256Fence(body string) string {
	lines := strings.Split(body, "\n")
	start, end := -1, -1
	for i, line := range lines {
		trimmed := strings.TrimSpace(line)
		if start < 0 {
			if strings.EqualFold(trimmed, "```sha256sums") {
				start = i
			}
			continue
		}
		if trimmed == "```" {
			end = i
			break
		}
	}
	if start < 0 {
		return body
	}
	// 未闭合的围栏一直吞到 body 末尾;已闭合时连同闭合行一起剔除。
	if end < 0 {
		end = len(lines)
	}
	kept := append([]string{}, lines[:start]...)
	if end < len(lines) {
		kept = append(kept, lines[end+1:]...)
	}
	return strings.TrimSpace(strings.Join(kept, "\n"))
}

// fetchSHA256Sums 下载并解析 release 内的 sha256sums.txt(资产名大小写不
// 敏感)为 平台→哈希 映射;release 无该资产、下载失败或内容无合法行时返回
// nil——旧版本 Release 无此文件,必须优雅降级。
func (a *App) fetchSHA256Sums(rel giteeRelease) map[string]string {
	var sumsURL string
	for _, asset := range rel.Assets {
		if strings.EqualFold(asset.Name, "sha256sums.txt") && asset.BrowserDownloadURL != "" {
			sumsURL = asset.BrowserDownloadURL
			break
		}
	}
	if sumsURL == "" {
		return nil
	}
	resp, err := a.updateHTTP().Get(sumsURL)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil
	}
	return parseSHA256Sums(string(data))
}

// fetchPlatformSHA256 下载 release 的 sha256sums.txt 并取出当前平台对应的
// 哈希;找不到文件、下载失败或没有本平台行时返回空串。
func (a *App) fetchPlatformSHA256(rel giteeRelease, goos, goarch string) string {
	return a.fetchSHA256ByKey(rel, goos+"-"+goarch)
}

// fetchSHA256ByKey 按 SHA256SUMS 的平台键取哈希,键形如 windows-amd64 或
// windows-amd64-installer。
func (a *App) fetchSHA256ByKey(rel giteeRelease, key string) string {
	return a.fetchSHA256Sums(rel)[key]
}

// windowsNeedsInstaller reports whether the running Windows install cannot be
// replaced in place by a normal user (典型: NSIS 安装到 Program Files)。
// 用可写探测代替猜路径:便携版解压在用户可写目录时仍走 zip 原位替换。
func windowsNeedsInstaller() bool {
	if runtimeGOOS != "windows" {
		return false
	}
	self, err := exePath()
	if err != nil {
		return true
	}
	f, err := os.CreateTemp(filepath.Dir(self), ".sheng-shou-update-probe-*")
	if err != nil {
		return true
	}
	name := f.Name()
	f.Close()
	os.Remove(name)
	return false
}

// parseSHA256ForPlatform 从 SHA256SUMS 内容(每行 "<os>-<arch>: <64位十六
// 进制>")中取出 platform 对应的哈希,找不到或格式不对返回空串。
func parseSHA256ForPlatform(content, platform string) string {
	return parseSHA256Sums(content)[platform]
}

// parseSHA256Sums 解析 SHA256SUMS 的全部合法行("名称: 64位十六进制")为
// 映射;非法行跳过。
func parseSHA256Sums(content string) map[string]string {
	sums := map[string]string{}
	for _, line := range strings.Split(content, "\n") {
		name, hash, ok := strings.Cut(strings.TrimSpace(line), ":")
		if !ok {
			continue
		}
		hash = strings.TrimSpace(hash)
		if len(hash) != 64 {
			continue
		}
		sums[strings.TrimSpace(name)] = hash
	}
	return sums
}

// assetBaseName 返回下载 URL 的路径部分(小写、去掉 query),用于按后缀
// 识别 NSIS 安装器/压缩包——Gitee 附件 URL 偶尔带查询参数。
func assetBaseName(raw string) string {
	if u, err := url.Parse(raw); err == nil && u.Path != "" {
		return strings.ToLower(u.Path)
	}
	return strings.ToLower(raw)
}

// lookupAssetSHA256 在前端未携带期望哈希时自行重查一次来源 release 的
// SHA256SUMS(Gitee 主用,失败回退 GitHub):按下载 URL 精确对上资产后从
// 资产名反推平台键,对不上则按当前 goos/goarch 取。两源都不可用或 release
// 根本没有 SHA256SUMS.txt 资产(旧版本 release 的真实场景)时返回空串,
// 由调用方放行。
func (a *App) lookupAssetSHA256(downloadURL string) string {
	rel, err := a.fetchLatestRelease(a.updateBaseURL(), updateOwner, updateRepo)
	if err != nil {
		if rel, err = a.fetchLatestRelease(a.updateFallbackURL(), fallbackUpdateOwner, fallbackUpdateRepo); err != nil {
			return ""
		}
	}
	sums := a.fetchSHA256Sums(rel)
	if len(sums) == 0 {
		return ""
	}
	// 按 URL 精确对上资产,用资产名认出 sums 已知的平台键。安装器的键是
	// windows-amd64-installer,若不过滤会被更短的 windows-amd64 命中而拿到
	// zip 的哈希,故先按 "-installer" 后缀把两类键分开。
	for _, asset := range rel.Assets {
		if asset.BrowserDownloadURL != downloadURL {
			continue
		}
		name := strings.ToLower(asset.Name)
		isInstaller := strings.HasSuffix(name, "-installer.exe")
		for platform, hash := range sums {
			if isInstaller != strings.HasSuffix(platform, "-installer") {
				continue
			}
			if strings.Contains(name, platform) {
				return hash
			}
		}
	}
	// 对不上下载 URL:退回当前平台键(发布资产名与平台键同名约定)。
	if strings.HasSuffix(assetBaseName(downloadURL), "-installer.exe") {
		return sums[runtimeGOOS+"-"+runtimeGOARCH+"-installer"]
	}
	return sums[runtimeGOOS+"-"+runtimeGOARCH]
}

// CheckUpdate probes the latest release (Gitee 主用,失败回退 GitHub) and
// compares it against the running version (strict semantic comparison,
// pre-releases ignored). 两边都失败才返回 error。
func (a *App) CheckUpdate(req CheckUpdateRequest) (UpdateCheckResult, error) {
	cur, ok := parseVersion(req.CurrentVersion)
	if !ok {
		return UpdateCheckResult{}, fmt.Errorf("无法解析当前版本 %q", req.CurrentVersion)
	}
	rel, err := a.fetchLatestRelease(a.updateBaseURL(), updateOwner, updateRepo)
	if err != nil {
		giteeErr := err
		rel, err = a.fetchLatestRelease(a.updateFallbackURL(), fallbackUpdateOwner, fallbackUpdateRepo)
		if err != nil {
			return UpdateCheckResult{}, fmt.Errorf("探测更新失败: Gitee(%v); GitHub(%w)", giteeErr, err)
		}
	}
	latest, ok := parseVersion(rel.TagName)
	if !ok {
		return UpdateCheckResult{HasUpdate: false, LatestVersion: rel.TagName}, nil
	}
	res := UpdateCheckResult{LatestVersion: rel.TagName, Notes: stripSHA256Fence(rel.Body)}
	if compareVersions(latest, cur) > 0 {
		res.HasUpdate = true
		res.DownloadURL = pickAssetURL(rel, runtimeGOOS, runtimeGOARCH)
		res.SHA256 = a.fetchPlatformSHA256(rel, runtimeGOOS, runtimeGOARCH)
		// Windows 安装版(Program Files)普通用户不可写,zip 原位替换必然
		// 失败;改选 NSIS 安装器,由 ApplyUpdate 提权静默升级并重启。
		if runtimeGOOS == "windows" && windowsNeedsInstaller() {
			if installerURL := pickInstallerURL(rel, runtimeGOOS, runtimeGOARCH); installerURL != "" {
				res.DownloadURL = installerURL
				res.SHA256 = a.fetchSHA256ByKey(rel, runtimeGOOS+"-"+runtimeGOARCH+"-installer")
			}
		}
	}
	return res, nil
}

// --- 下载与安装 ---

// defaultDownloadHosts 是更新下载入口 URL 的域名白名单:gitee.com /
// github.com 是两平台 API 返回的 browser_download_url 所属域;
// objects.githubusercontent.com 与 foruda.gitee.com 是两平台的附件实际
// 存放域(API 也可能直接返回它们)。注意:这里只校验入口 URL,HTTP 客户端
// 跟随 302 之后的最终 URL 不再校验——入口已限定在两平台域,重定向目标由
// 平台自身控制,这是明确接受的边界。
var defaultDownloadHosts = []string{
	"gitee.com",
	"github.com",
	"objects.githubusercontent.com",
	"foruda.gitee.com",
}

// errUpdateDownloadURLForbidden 表示入口 URL 不是 https 或不在白名单域内。
var errUpdateDownloadURLForbidden = errors.New("更新下载地址不在允许的域名内")

// validateUpdateDownloadURL 校验更新下载入口 URL:必须 https 且域名在
// defaultDownloadHosts 内(域名大小写不敏感,端口不参与匹配)。
func validateUpdateDownloadURL(rawURL string) error {
	u, err := url.Parse(rawURL)
	if err != nil || u.Scheme != "https" {
		return errUpdateDownloadURLForbidden
	}
	host := u.Hostname()
	for _, allowed := range defaultDownloadHosts {
		if strings.EqualFold(host, allowed) {
			return nil
		}
	}
	return errUpdateDownloadURLForbidden
}

// checkDownloadURL 按注入情况选择入口 URL 校验(测试注入旁路)。
func (a *App) checkDownloadURL(rawURL string) error {
	if a.downloadURLCheck != nil {
		return a.downloadURLCheck(rawURL)
	}
	return validateUpdateDownloadURL(rawURL)
}

// UpdateProgressInfo is polled by the frontend while downloading.
type UpdateProgressInfo struct {
	Phase   string `json:"phase"` // idle | downloading | done | error
	Percent int    `json:"percent"`
	Error   string `json:"error,omitempty"`
}

// downloadState is shared between the polled progress read and the writer.
type downloadState struct {
	phase   atomic.Int64 // 0 idle, 1 downloading, 2 done, 3 error
	percent atomic.Int64
	err     atomic.Value // string
}

func newDownloadState() *downloadState { return &downloadState{} }

// --- App 依赖 helpers(测试注入点) ---

func (a *App) updateBaseURL() string {
	if s, ok := a.baseURL.Load().(string); ok && s != "" {
		return s
	}
	return defaultUpdateBaseURL
}

// updateFallbackURL 返回 GitHub 回退源地址,注入模式与 updateBaseURL 一致。
func (a *App) updateFallbackURL() string {
	if s, ok := a.fallbackURL.Load().(string); ok && s != "" {
		return s
	}
	return fallbackUpdateBaseURL
}

func (a *App) updateHTTP() *http.Client {
	if a.httpClient != nil {
		return a.httpClient
	}
	return http.DefaultClient
}

func (a *App) downloadState() *downloadState {
	if a.dl == nil {
		a.dl = newDownloadState()
	}
	return a.dl
}

// apply runs the install script detached; tests inject a stub.
func (a *App) apply() func(cmd *exec.Cmd) error {
	if a.applyCmd != nil {
		return a.applyCmd
	}
	return func(cmd *exec.Cmd) error { return cmd.Start() }
}

// DownloadUpdateRequest carries the release asset URL to fetch. SHA256 为
// 期望完整性哈希(CheckUpdate 从 SHA256SUMS.txt 解析得到):为空时后端会
// 重查来源 release 兜底(见 lookupAssetSHA256),重查仍拿不到(旧版本
// release 无 SHA256SUMS.txt 资产)才放行。
type DownloadUpdateRequest struct {
	URL    string `json:"url"`
	SHA256 string `json:"sha256,omitempty"`
}

// DownloadUpdate fetches the release asset into a private staging dir and
// unpacks the payload: macOS zips carry a 圣手运河.app tree, Windows zips
// the payload exe, Linux tar.gz 落盘为 update.tar.gz 并在暂存目录安全解包
// 出 圣手运河 二进制(ApplyUpdate 的替换脚本直接 mv,不再解包)。Windows
// 安装版下载的是 NSIS 安装器,校验后原样落盘,由 ApplyUpdate 提权静默
// 安装。安装位置由 ApplyUpdate 决定,与下载无关。
func (a *App) DownloadUpdate(req DownloadUpdateRequest) error {
	dl := a.downloadState()
	dl.phase.Store(1)
	dl.percent.Store(0)
	dl.err.Store("")
	defer func() {
		if r := recover(); r != nil {
			dl.phase.Store(3)
			dl.err.Store(fmt.Sprintf("%v", r))
			panic(r)
		}
	}()

	// 入口 URL 白名单:https + 平台域,必须在发起任何网络请求前拒绝。
	if err := a.checkDownloadURL(req.URL); err != nil {
		dl.phase.Store(3)
		dl.err.Store(err.Error())
		return err
	}
	resp, err := a.updateHTTP().Get(req.URL)
	if err != nil {
		dl.phase.Store(3)
		dl.err.Store(fmt.Sprintf("下载失败: %v", err))
		return fmt.Errorf("download update: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		dl.phase.Store(3)
		dl.err.Store(fmt.Sprintf("下载失败: HTTP %d", resp.StatusCode))
		return fmt.Errorf("download update: HTTP %d", resp.StatusCode)
	}
	contentLength := resp.ContentLength

	isTar := isTarGzAsset(req.URL)
	// Windows 安装版下载的是 NSIS 安装器:校验后原样落盘,ApplyUpdate 直接
	// 提权启动;zip/tar.gz 才需要解包。
	isInstaller := strings.HasSuffix(assetBaseName(req.URL), "-installer.exe")
	archiveName := "update.zip"
	switch {
	case isInstaller:
		archiveName = "update-installer.exe"
	case isTar:
		archiveName = "update.tar.gz"
	}
	staging := filepath.Join(os.TempDir(), fmt.Sprintf("sheng-shou-yun-he-update-%d", time.Now().UnixNano()))
	if err := os.MkdirAll(staging, 0o755); err != nil {
		dl.phase.Store(3)
		dl.err.Store(fmt.Sprintf("创建暂存目录失败: %v", err))
		return err
	}
	archivePath := filepath.Join(staging, archiveName)
	if err := streamToFile(resp.Body, archivePath, contentLength, dl); err != nil {
		dl.err.Store(err.Error())
		return err
	}
	// 下载完成、解压前做完整性校验:期望哈希优先取前端传值;为空时重查
	// 来源 release 兜底——同 release 明明提供 SHA256SUMS.txt 而请求里没带
	// sha 的(篡改场景)必须拦下,重查拿不到才放行(旧版本 release)。
	expectSHA := req.SHA256
	if expectSHA == "" {
		expectSHA = a.lookupAssetSHA256(req.URL)
	}
	if expectSHA != "" {
		if err := verifyFileSHA256(archivePath, expectSHA); err != nil {
			dl.phase.Store(3)
			dl.err.Store(fmt.Sprintf("SHA256 校验失败: %v", err))
			return fmt.Errorf("更新包 SHA256 校验失败: %w", err)
		}
	}
	if isInstaller {
		// NSIS 安装器是可直接执行的产物,校验后保持原样;安装由 ApplyUpdate
		// 以提权静默方式完成,不再解包。
	} else if isTar {
		// Linux 包:安全校验全部条目后在暂存目录解开二进制;替换脚本只 mv。
		if _, err := extractTarGzPayload(archivePath, staging); err != nil {
			dl.phase.Store(3)
			dl.err.Store(fmt.Sprintf("更新包校验失败: %v", err))
			return err
		}
	} else {
		if err := unzipUpdate(archivePath, staging); err != nil {
			dl.phase.Store(3)
			dl.err.Store(fmt.Sprintf("解压更新包失败: %v", err))
			return err
		}
		// 校验暂存产物完整:macOS 要求 .app 树,Windows 要求 exe。
		if runtimeGOOS == "windows" {
			if _, err := findStagedExe(staging); err != nil {
				dl.phase.Store(3)
				dl.err.Store("更新包缺少 圣手运河.exe")
				return err
			}
		} else if _, err := os.Stat(filepath.Join(staging, "圣手运河.app")); err != nil {
			dl.phase.Store(3)
			dl.err.Store("更新包缺少 圣手运河.app")
			return err
		}
	}
	a.stagingDir.Store(staging)
	dl.phase.Store(2)
	dl.percent.Store(100)
	return nil
}

// isTarGzAsset 判断更新资产是否为 tar.gz(Linux 产物):按 URL 后缀判定,
// 与发布命名契约(-linux-amd64.tar.gz)对应。
func isTarGzAsset(url string) bool {
	return strings.HasSuffix(strings.ToLower(url), ".tar.gz")
}

// checkTarEntry 拒绝 tar 穿越攻击面:绝对路径、含 ".." 段的路径与符号链接/
// 硬链接条目。历史上 apply 脚本直接 tar -xzf 无任何检查,这里在下载阶段
// 全量校验后才允许解包。
func checkTarEntry(hdr *tar.Header) error {
	if hdr.Typeflag == tar.TypeSymlink || hdr.Typeflag == tar.TypeLink {
		return fmt.Errorf("更新包含链接条目: %s", hdr.Name)
	}
	if filepath.IsAbs(hdr.Name) || strings.HasPrefix(hdr.Name, "/") {
		return fmt.Errorf("更新包含绝对路径条目: %s", hdr.Name)
	}
	for _, seg := range strings.Split(hdr.Name, "/") {
		if seg == ".." {
			return fmt.Errorf("更新包含上跳路径条目: %s", hdr.Name)
		}
	}
	return nil
}

// findTarGzBinary 只读遍历 tar.gz 的全部条目:逐条过安全校验,并返回包内
// 圣手运河 二进制条目名(条目名允许带 ./ 等目录前缀);异常包最多遍历
// 1024 条防失控。不落盘任何内容。
func findTarGzBinary(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return "", err
	}
	defer gz.Close()
	tr := tar.NewReader(gz)
	bin := ""
	for i := 0; ; i++ {
		if i >= 1024 {
			return "", fmt.Errorf("更新包条目过多")
		}
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return "", err
		}
		if err := checkTarEntry(hdr); err != nil {
			return "", err
		}
		if bin == "" && hdr.Typeflag == tar.TypeReg && filepath.Base(hdr.Name) == "圣手运河" {
			bin = hdr.Name
		}
	}
	if bin == "" {
		return "", fmt.Errorf("更新包缺少 圣手运河")
	}
	return bin, nil
}

// extractTarGzPayload 校验暂存 tar.gz 的全部条目(见 checkTarEntry)后,把
// 包内 圣手运河 二进制解到 destDir 下(与 update.tar.gz 并排落盘);apply
// 脚本改为直接 mv 该文件,不再执行 tar 解包。返回解出的二进制路径。
func extractTarGzPayload(archivePath, destDir string) (string, error) {
	binEntry, err := findTarGzBinary(archivePath)
	if err != nil {
		return "", err
	}
	f, err := os.Open(archivePath)
	if err != nil {
		return "", err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return "", err
	}
	defer gz.Close()
	tr := tar.NewReader(gz)
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return "", err
		}
		if hdr.Typeflag != tar.TypeReg || hdr.Name != binEntry {
			continue
		}
		target := filepath.Join(destDir, filepath.Base(hdr.Name))
		// 双保险:解包目标必须仍在 destDir 内(与 unzipUpdate 同一约束)。
		if !strings.HasPrefix(target, filepath.Clean(destDir)+string(filepath.Separator)) {
			return "", fmt.Errorf("非法解包路径: %s", hdr.Name)
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
		if err != nil {
			return "", err
		}
		if _, err := io.CopyN(out, tr, hdr.Size); err != nil {
			out.Close()
			return "", err
		}
		if err := out.Close(); err != nil {
			return "", err
		}
		mode := os.FileMode(hdr.Mode)
		if mode&0o111 == 0 {
			mode = 0o755 // 头部未带可执行位时按可执行落盘(apply 脚本要直接运行)
		}
		if err := os.Chmod(target, mode); err != nil {
			return "", err
		}
		return target, nil
	}
	return "", fmt.Errorf("更新包缺少 圣手运河")
}

// verifyFileSHA256 计算 path 文件的 SHA-256 并与 expect 比对(十六进制,
// 大小写不敏感)。
func verifyFileSHA256(path, expect string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return err
	}
	expect = strings.TrimSpace(expect)
	got := hex.EncodeToString(h.Sum(nil))
	if !strings.EqualFold(got, expect) {
		return fmt.Errorf("期望 %s,实际 %s", expect, got)
	}
	return nil
}

// findStagedExe locates the payload exe in the staging dir: root
// 圣手运河.exe first, then the first *.exe found by depth-first walk.
func findStagedExe(staging string) (string, error) {
	root := filepath.Join(staging, "圣手运河.exe")
	if _, err := os.Stat(root); err == nil {
		return root, nil
	}
	found := ""
	err := filepath.WalkDir(staging, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if found == "" && !d.IsDir() && strings.EqualFold(filepath.Ext(path), ".exe") {
			found = path
			return filepath.SkipAll
		}
		return nil
	})
	if err != nil {
		return "", err
	}
	if found == "" {
		return "", fmt.Errorf("暂存目录中没有 exe: %s", staging)
	}
	return found, nil
}

// streamToFile copies src to dest while updating the download progress.
func streamToFile(src io.Reader, dest string, total int64, dl *downloadState) error {
	out, err := os.Create(dest)
	if err != nil {
		dl.phase.Store(3)
		return fmt.Errorf("create %s: %w", dest, err)
	}
	defer out.Close()
	written := int64(0)
	buf := make([]byte, 256*1024)
	for {
		n, rerr := src.Read(buf)
		if n > 0 {
			if _, werr := out.Write(buf[:n]); werr != nil {
				dl.phase.Store(3)
				return fmt.Errorf("write %s: %w", dest, werr)
			}
			written += int64(n)
			if total > 0 {
				dl.percent.Store(written * 100 / total)
			}
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			dl.phase.Store(3)
			return fmt.Errorf("read body: %w", rerr)
		}
	}
	return nil
}

// unzipUpdate extracts every entry from the release zip into destDir
// (macOS 包内是 .app 树,Windows 包内是 payload exe),拒绝 zip-slip 路径。
func unzipUpdate(zipPath, destDir string) error {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return err
	}
	defer zr.Close()
	for _, f := range zr.File {
		target := filepath.Join(destDir, f.Name)
		if !strings.HasPrefix(target, filepath.Clean(destDir)+string(filepath.Separator)) {
			return fmt.Errorf("非法压缩包路径: %s", f.Name)
		}
		if f.FileInfo().IsDir() {
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		rc, err := f.Open()
		if err != nil {
			return err
		}
		out, err := os.Create(target)
		if err != nil {
			rc.Close()
			return err
		}
		if _, err := io.Copy(out, rc); err != nil {
			out.Close()
			rc.Close()
			return err
		}
		out.Close()
		rc.Close()
		if err := os.Chmod(target, f.Mode()); err != nil {
			return err
		}
	}
	return nil
}

// ApplyUpdateRequest carries nothing for now; the install target is the
// running app's own location.
type ApplyUpdateRequest struct{}

// bundleFromExe 反查运行中可执行文件所属的 .app 包目录(装在哪就更新哪):
// .../Foo.app/Contents/MacOS/bin → .../Foo.app。非 .app 形态(如 go run 的
// 临时二进制)返回错误,由调用方拒绝安装。
func bundleFromExe(exe string) (string, error) {
	dir := filepath.Dir(filepath.Clean(exe))
	for i := 0; i < 3; i++ {
		if strings.HasSuffix(dir, ".app") {
			return dir, nil
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}
	return "", fmt.Errorf("无法从可执行文件定位 .app 包: %s", exe)
}

// exePath 可注入:测试替换为受控路径。
var exePath = os.Executable

// buildUpdaterScript renders the detached shell script that swaps the running
// install for the staged one, in place, and relaunches it. 原位替换语义:
// 旧包整体改名留作备份(同卷 mv 原子且瞬时),新包复制到原位置,新进程
// 起来后清理备份,任一步失败自动还原旧包——不允许出现「旧版已删、新版
// 没装上」的中间态。脚本在应用退出后由系统继续执行,故先等待退出。
func buildUpdaterScript(stagingDir, target string) string {
	src := filepath.Join(stagingDir, "圣手运河.app")
	return fmt.Sprintf(`#!/bin/bash
SRC="%s"
TARGET="%s"
BACKUP="%s.old"
sleep 2
if mv "$TARGET" "$BACKUP"; then
  if ditto "$SRC" "$TARGET"; then
    open "$TARGET"
    sleep 3
    if pgrep -x 圣手运河 >/dev/null 2>&1; then
      rm -rf "$BACKUP"
    else
      rm -rf "$TARGET"
      mv "$BACKUP" "$TARGET"
      open "$TARGET"
    fi
  else
    mv "$BACKUP" "$TARGET"
    open "$TARGET"
  fi
fi
`, src, target, target)
}

// buildWindowsUpdaterScript renders the detached batch script for the portable
// (zip) Windows install. 运行中的 exe 不能覆盖但可以改名:旧 exe 原地改名
// 备份 → 新 exe 复制回原路径 → start 重启 → 清理备份;复制失败立即还原并
// 重新拉起旧版。等待用 ping(非交互环境下 timeout 不可用)。
func buildWindowsUpdaterScript(stagingDir, target string) string {
	// Windows 路径强制反斜杠拼接:跨平台构建时 filepath.Join 会产出
	// "C:\stage/圣手运河.exe" 这类混合分隔符,cmd 会把 / 当参数开关。
	src := strings.TrimRight(stagingDir, `/\`) + `\圣手运河.exe`
	return strings.Join([]string{
		`@echo off`,
		// cmd 默认按系统码页解析批处理内容,脚本里出现中文 exe 名(圣手运河.exe),
		// 必须先切 UTF-8 代码页,否则 move/copy/start 的中文路径会乱码。
		`chcp 65001 >nul`,
		`ping -n 3 127.0.0.1 >nul`,
		fmt.Sprintf(`move /Y "%s" "%s.old"`, target, target),
		`if errorlevel 1 (`,
		fmt.Sprintf(`  start "" "%s"`, target),
		`  exit /b 1`,
		`)`,
		fmt.Sprintf(`copy /Y "%s" "%s"`, src, target),
		`if errorlevel 1 (`,
		fmt.Sprintf(`  move /Y "%s.old" "%s"`, target, target),
		fmt.Sprintf(`  start "" "%s"`, target),
		`  exit /b 1`,
		`)`,
		fmt.Sprintf(`start "" "%s"`, target),
		`ping -n 4 127.0.0.1 >nul`,
		fmt.Sprintf(`del "%s.old"`, target),
		"",
	}, "\r\n")
}

// windowsDir 按 Windows 分隔符取父目录。更新脚本的单元测试在 macOS 上
// 运行,filepath.Dir 不认识反斜杠,故这里显式处理两种分隔符。
func windowsDir(path string) string {
	path = strings.TrimRight(path, `\/`)
	if i := strings.LastIndexAny(path, `\/`); i >= 0 {
		return path[:i]
	}
	return "."
}

// buildWindowsInstallerScript renders the detached batch script used by
// Program Files installs. 普通用户无法覆盖 Program Files 下的 exe,必须启动
// NSIS 安装器:等待旧进程退出 → Start-Process -Verb RunAs 提权并以 /S 静默
// 安装到原目录 → 以普通用户身份重启新 exe。UAC 取消或安装失败时重新拉起
// 旧版,避免「应用消失且没有重启」。
func buildWindowsInstallerScript(installer, target string) string {
	installDir := windowsDir(target)
	return strings.Join([]string{
		`@echo off`,
		`chcp 65001 >nul`,
		fmt.Sprintf(`set "APP=%s"`, target),
		fmt.Sprintf(`set "INST=%s"`, installer),
		fmt.Sprintf(`set "DIR=%s"`, installDir),
		`set /a tries=0`,
		`:waitloop`,
		`tasklist /FI "IMAGENAME eq 圣手运河.exe" 2>nul | findstr /I /C:"圣手运河.exe" >nul`,
		`if errorlevel 1 goto install`,
		`set /a tries+=1`,
		`if %tries% GEQ 60 goto install`,
		`ping -n 2 127.0.0.1 >nul`,
		`goto waitloop`,
		`:install`,
		// /D= 必须是安装器的最后一个参数且不能加引号;Start-Process 的
		// -ArgumentList 按空格拼接,原样传给 NSIS。
		`powershell -NoProfile -ExecutionPolicy Bypass -Command "try { $p = Start-Process -FilePath '%INST%' -ArgumentList '/S','/D=%DIR%' -Verb RunAs -Wait -PassThru; exit $p.ExitCode } catch { exit 1 }"`,
		`if errorlevel 1 (`,
		fmt.Sprintf(`  start "" "%s"`, target),
		`  exit /b 1`,
		`)`,
		fmt.Sprintf(`start "" "%s"`, target),
		`ping -n 4 127.0.0.1 >nul`,
		`del /q "%INST%" >nul 2>&1`,
		"",
	}, "\r\n")
}

// buildLinuxUpdaterScript renders the detached shell script for Linux 原位
// 替换:DownloadUpdate 已在暂存目录安全解包并校验过 圣手运河 二进制,脚本
// 只解析运行中可执行文件的真实路径 → mv 原位替换 → chmod +x → 后台分离
// 重启,不再执行任何 tar 解包。Linux 没有包结构,目标就是二进制本身;解析
// 真实路径用 procfs——/proc/self/exe 是脚本自身进程的视角(会解析到
// bash),故读父进程的 /proc/$PPID/exe:脚本由应用派生,此刻父进程正是待
// 替换的应用;解析失败回退到 Go 侧传入的路径(os.Executable 在 Linux 上
// 同样源自 /proc/self/exe)。
func buildLinuxUpdaterScript(stagingDir, target string) string {
	src := filepath.Join(stagingDir, "圣手运河")
	return fmt.Sprintf(`#!/bin/bash
# 用 procfs 解析当前可执行文件真实路径:/proc/self/exe 在本脚本进程里会
# 解析到 bash 自身,故取父进程视角 /proc/$PPID/exe——脚本由应用派生,父
# 进程正是待替换的应用;解析失败回退到 Go 侧传入的路径(os.Executable 在
# Linux 上同样源自 /proc/self/exe)。
SELF="$(readlink -f "/proc/$PPID/exe" 2>/dev/null || true)"
SRC=%q
TARGET=%q
if [ -z "$TARGET" ]; then
  TARGET="$SELF"
fi
sleep 2
if [ -n "$TARGET" ] && [ -f "$SRC" ]; then
  mv -f "$SRC" "$TARGET"
  chmod +x "$TARGET"
fi
nohup "$TARGET" >/dev/null 2>&1 &
`, src, target)
}

// ApplyUpdate performs the install, in place, from the staged payload:
// spawn the platform swap-and-relaunch script detached (它等待本进程退出后
// 动手), then quit the current instance.
func (a *App) ApplyUpdate(_ ApplyUpdateRequest) error {
	staging, _ := a.stagingDir.Load().(string)
	if staging == "" {
		return fmt.Errorf("尚未下载更新包")
	}
	self, err := exePath()
	if err != nil {
		return fmt.Errorf("定位当前程序失败: %w", err)
	}
	var script string
	var cmd *exec.Cmd
	if runtimeGOOS == "windows" {
		script = filepath.Join(staging, "apply-update.bat")
		installer := filepath.Join(staging, "update-installer.exe")
		if st, statErr := os.Stat(installer); statErr == nil && st.Size() > 0 {
			// 安装版:走 NSIS 静默安装,提权由安装器自身的 admin 清单触发。
			content := buildWindowsInstallerScript(installer, filepath.Clean(self))
			if err := os.WriteFile(script, []byte(content), 0o755); err != nil {
				return fmt.Errorf("写入更新脚本失败: %w", err)
			}
		} else {
			// 便携版:没有安装器时保持 zip 原位替换。
			if _, err := findStagedExe(staging); err != nil {
				return fmt.Errorf("更新包缺少 圣手运河.exe: %w", err)
			}
			content := buildWindowsUpdaterScript(staging, filepath.Clean(self))
			if err := os.WriteFile(script, []byte(content), 0o755); err != nil {
				return fmt.Errorf("写入更新脚本失败: %w", err)
			}
		}
		cmd = exec.Command("cmd", "/c", script)
		hideProcessWindow(cmd)
	} else if runtimeGOOS == "linux" {
		if _, err := os.Stat(filepath.Join(staging, "圣手运河")); err != nil {
			return fmt.Errorf("更新包缺少已解包的 圣手运河: %w", err)
		}
		script = filepath.Join(staging, "apply-update.sh")
		if err := os.WriteFile(script, []byte(buildLinuxUpdaterScript(staging, filepath.Clean(self))), 0o755); err != nil {
			return fmt.Errorf("写入更新脚本失败: %w", err)
		}
		cmd = exec.Command("/bin/bash", script)
	} else {
		appSrc := filepath.Join(staging, "圣手运河.app")
		if _, err := os.Stat(appSrc); err != nil {
			return fmt.Errorf("更新包缺少 圣手运河.app: %w", err)
		}
		target, err := bundleFromExe(self)
		if err != nil {
			return err
		}
		script = filepath.Join(staging, "apply-update.sh")
		if err := os.WriteFile(script, []byte(buildUpdaterScript(staging, target)), 0o755); err != nil {
			return fmt.Errorf("写入更新脚本失败: %w", err)
		}
		cmd = exec.Command("/bin/bash", script)
	}
	if err := a.apply()(cmd); err != nil {
		return fmt.Errorf("启动更新脚本失败: %w", err)
	}
	if a.ctx != nil {
		runtime.Quit(a.ctx)
	}
	return nil
}

// UpdateProgress returns the current download progress for the polling UI.
func (a *App) UpdateProgress() UpdateProgressInfo {
	dl := a.downloadState()
	info := UpdateProgressInfo{
		Phase:   "idle",
		Percent: int(dl.percent.Load()),
	}
	switch dl.phase.Load() {
	case 1:
		info.Phase = "downloading"
	case 2:
		info.Phase = "done"
	case 3:
		info.Phase = "error"
		if e, ok := dl.err.Load().(string); ok {
			info.Error = e
		}
	}
	return info
}

// OpenURL opens a URL in the system browser. 仅放行 http/https——其余
// scheme(file:、javascript:、ftp: 等)一律拒绝,防止前端注入危险协议
// 触发系统打开。
func (a *App) OpenURL(rawURL string) error {
	u, err := url.Parse(rawURL)
	if err != nil {
		return fmt.Errorf("链接解析失败: %w", err)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("不允许的链接协议: %q", u.Scheme)
	}
	if a.ctx == nil {
		return fmt.Errorf("应用尚未初始化")
	}
	runtime.BrowserOpenURL(a.ctx, rawURL)
	return nil
}
