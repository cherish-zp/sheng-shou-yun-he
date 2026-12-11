<script setup lang="ts">
import { ref, onMounted, watch, type Component } from 'vue'
import { getApi } from '@/api/client'
import type { AuditEntry, DriverInfo } from '@/api/types'
import { formatTime } from '@/utils/format'
import { DEFAULT_QUERY_DIR, getQueryDir, setQueryDir } from '@/utils/queryDir'
import { APP_VERSION } from '@/version'
import { useToastStore } from '@/store/toast'
import { useSkinStore } from '@/store/skin'
import { SKIN_ORDER, SKIN_LABELS } from '@/skin/catalog'
import {
  AudioWaveform,
  Blend,
  CircleDashed,
  Contrast,
  Grid3x3,
  Sparkle,
  Sparkles,
  Waves,
  Wind,
} from 'lucide-vue-next'
import SkinBackdrop from '@/components/skin/SkinBackdrop.vue'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

const props = defineProps<{ show: boolean }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'check-update'): void }>()

// 左侧导航(macOS 系统设置风格):默认进入「通用」。
type SettingsTab = 'generic' | 'appearance' | 'audit' | 'drivers' | 'about'
const TABS: { id: SettingsTab; icon: string; label: string }[] = [
  { id: 'generic', icon: '⚙️', label: '通用' },
  { id: 'appearance', icon: '🎨', label: '外观' },
  { id: 'audit', icon: '📜', label: '审计日志' },
  { id: 'drivers', icon: '🧩', label: '驱动管理' },
  { id: 'about', icon: 'ℹ️', label: '关于' },
]
const activeTab = ref<SettingsTab>('generic')

const THEME_KEY = 'dbclient-theme'
type ThemeName = 'dark' | 'light' | 'pink' | 'starry-flow'
// localStorage 无值或值非法时默认「少女粉」;已有存储值(dark/light/starry-flow)尊重不动。
function normalizeTheme(v: string | null): ThemeName {
  return v === 'dark' || v === 'light' || v === 'starry-flow' ? v : 'pink'
}
const theme = ref<ThemeName>(normalizeTheme(localStorage.getItem(THEME_KEY)))

// 查询文件目录:初始读 localStorage(空值回退默认),输入变更即持久化。
const queryDir = ref(getQueryDir())
watch(queryDir, (dir) => setQueryDir(dir))

function resetQueryDir(): void {
  queryDir.value = DEFAULT_QUERY_DIR
}

// --- 生产安全模式(全局只读) -------------------------------------------------
// 开关状态在后端 SQLite 落盘:开启后所有改动外部系统状态的写操作被后端拒绝
// (防误操作的最高保险丝),只读操作不受影响。绑定尚未由 wails generate
// 生成,经可选链访问,失败时禁用开关并提示。

const readonlyMode = ref(false)
const readonlyLoading = ref(false)
const readonlyError = ref(false)

async function loadReadonlyMode(): Promise<void> {
  readonlyLoading.value = true
  readonlyError.value = false
  try {
    const settings = await getApi().getAppSettings?.()
    readonlyMode.value = settings?.readonly_mode === true
  } catch {
    readonlyError.value = true
  } finally {
    readonlyLoading.value = false
  }
}

// toggleReadonlyMode 把新开关状态提交后端;失败时回拨开关并 toast 提示,
// 不做本地乐观持久化(以后端落盘为准)。
async function toggleReadonlyMode(on: boolean): Promise<void> {
  try {
    const settings = await getApi().setAppSettings?.({ readonly_mode: on })
    readonlyMode.value = settings?.readonly_mode === true
  } catch (e) {
    readonlyMode.value = !on
    toast.show(`保存生产安全模式失败: ${e instanceof Error ? e.message : String(e)}`)
  }
}

const AUDIT_LIMIT = 200
const audit = ref<AuditEntry[]>([])
const auditLoading = ref(false)
const auditError = ref<string | null>(null)

// 驱动管理:优先读后端 ListDrivers,后端绑定未生成/失败时回退本地常量。
const FALLBACK_DRIVERS: DriverInfo[] = [
  { name: 'Kafka', library: 'franz-go', version: 'v1.21.6', default_port: 9092, description: 'Kafka 集群管理与消息收发(原生 TCP 协议)' },
  { name: 'MySQL', library: 'go-sql-driver/mysql', version: 'v1.10.1', default_port: 3306, description: 'MySQL 库表浏览、分页查询与 SQL 控制台(原生 TCP 协议)' },
  { name: 'TiDB', library: 'go-sql-driver/mysql', version: 'v1.10.1', default_port: 4000, description: 'TiDB 库表浏览、分页查询与 SQL 控制台(兼容 MySQL 协议)' },
  { name: 'PostgreSQL', library: 'pgx', version: 'v5.11.0', default_port: 5432, description: 'PostgreSQL 库/模式浏览、分页查询与 SQL 控制台(原生 TCP 协议)' },
  { name: 'Hive', library: 'gohive', version: 'v1.6.0', default_port: 10000, description: 'HiveServer2 原生 Thrift 客户端,支持 NOSASL/LDAP/Kerberos' },
  { name: 'ClickHouse', library: 'clickhouse-go', version: 'v2.48.0', default_port: 9000, description: 'ClickHouse 库表浏览、分页查询与 SQL 控制台(原生 TCP 协议)' },
  { name: 'Elasticsearch', library: 'net/http + encoding/json', version: 'v8.x', default_port: 9200, description: 'Elasticsearch/OpenSearch 索引浏览、文档编辑与 SQL 控制台(REST 协议)' },
  { name: 'Redis', library: 'go-redis', version: 'v9.22.0', default_port: 6379, description: 'Redis 单机/集群键空间浏览与编辑' },
]
const drivers = ref<DriverInfo[]>([])
const driversError = ref(false)

async function loadDrivers(): Promise<void> {
  driversError.value = false
  try {
    drivers.value = await getApi().listDrivers()
  } catch {
    drivers.value = FALLBACK_DRIVERS
    driversError.value = true
  }
}

// ACTION_LABELS maps the backend audit action codes to Chinese labels; unknown
// actions fall back to their raw code so the trail stays readable.
const ACTION_LABELS: Record<string, string> = {
  create_connection: '新建连接',
  delete_connection: '删除连接',
  create_topic: '新建 Topic',
  delete_topic: '删除 Topic',
  delete_topics: '批量删除 Topic',
  delete_consumer_group: '删除消费组',
  alter_topic_config: '修改 Topic 配置',
  reset_group_offset: '重置消费组位移',
}

function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action
}

function apply(name: ThemeName): void {
  document.documentElement.setAttribute('data-theme', name)
  // shadcn/Tailwind 体系按 .dark 类切换暗色(与 DBX 一致);data-theme
  // 继续服务旧手写令牌(迁移期共存)。
  document.documentElement.classList.toggle('dark', name === 'dark')
  localStorage.setItem(THEME_KEY, name)
}

function changeTheme(): void {
  apply(theme.value)
}

// --- 外观:皮肤选择 --------------------------------------------------------------
// 皮肤数据层(store/skin.ts + skin/catalog.ts)已就绪:currentSkin 预览优先于
// 生效。悬停卡片实时预览全局生效(beginPreview/endPreview,不落盘),点击固化
// 选择(store.select 覆盖 selection = 关闭随机);随机模式下卡片右上角 ✓ 是
// 随机池开关(setRandomPool 增删,不改变 selection)。
const skinStore = useSkinStore()

// 皮肤卡片图标映射(对齐捕影外观卡片语义):lucide 名称逐字来自派发契约。
const SKIN_ICONS: Record<string, Component> = {
  calm: Contrast,
  aurora: Wind,
  prismaticFlow: Blend,
  gradient: CircleDashed,
  ribbon: AudioWaveform,
  wave: Waves,
  grid: Grid3x3,
  stardust: Sparkles,
  meteor: Sparkle,
}

// toggleRandomPool 把皮肤加入/移出随机池:保持目录顺序,持久化在 store 内。
function toggleRandomPool(id: string): void {
  const pool = skinStore.preference.randomPool.includes(id)
    ? skinStore.preference.randomPool.filter((p) => p !== id)
    : [...skinStore.preference.randomPool, id]
  skinStore.setRandomPool(pool)
}

// loadAudit fetches the most recent operation audit trail. Failures surface in
// an error banner rather than silently hiding the section.
async function loadAudit(): Promise<void> {
  auditLoading.value = true
  auditError.value = null
  try {
    audit.value = await getApi().listAudit(AUDIT_LIMIT)
  } catch (e) {
    audit.value = []
    auditError.value = e instanceof Error ? e.message : String(e)
  } finally {
    auditLoading.value = false
  }
}

onMounted(() => {
  apply(theme.value)
  if (props.show) {
    void loadAudit()
    void loadDrivers()
    void loadReadonlyMode()
  }
})

// Load the audit trail whenever the settings modal is opened so it reflects
// any operations performed since the last visit.
watch(
  () => props.show,
  (visible) => {
    if (visible) {
      void loadAudit()
      void loadDrivers()
      void loadReadonlyMode()
    }
  },
)

function close(): void {
  emit('close')
}

// --- 关于:手动检查更新 ---------------------------------------------------------

// toast:与全局轻提示同一 store(Layout 底部居中渲染),检查结果就地反馈。
const toast = useToastStore()
const checkingUpdate = ref(false)

// checkForUpdate 手动检查:发现新版本才 emit 给 Layout 打开 UpdateDialog
// (弹窗内会重新探测并接管下载/安装流程);已是最新就地 toast 告知;手动检查
// 不受「忽略此版本」限制——用户主动检查就应看到结果。
async function checkForUpdate(): Promise<void> {
  if (checkingUpdate.value) return
  checkingUpdate.value = true
  try {
    const res = await getApi().checkUpdate({ current_version: APP_VERSION })
    if (res.has_update) {
      emit('check-update')
    } else {
      toast.show(`当前已是最新版本 ${res.latest_version}`)
    }
  } catch (e) {
    toast.show(`检查更新失败: ${e instanceof Error ? e.message : String(e)}`)
  } finally {
    checkingUpdate.value = false
  }
}
</script>

<template>
  <!-- 项目规范:遮罩点击不关闭,仅右上角 ✕ 关闭。 -->
  <div v-if="show" class="fixed inset-0 z-[900] flex items-center justify-center bg-black/50 backdrop-blur-[2px]" data-test="settings-panel">
    <div class="flex h-[500px] w-[680px] max-h-[90vh] max-w-[94vw] flex-col overflow-hidden rounded-lg border border-border bg-popover text-foreground shadow-lg">
      <div class="flex items-center justify-between border-b border-border px-[18px] py-4">
        <span class="text-[15px] font-semibold">设置</span>
        <Button variant="ghost" size="sm" class="h-6 w-6 p-0 text-muted-foreground" data-test="modal-close" @click="close">✕</Button>
      </div>
      <div class="flex min-h-0 flex-1">
        <nav class="flex w-[170px] flex-none flex-col gap-0.5 overflow-y-auto border-r border-border bg-muted/50 px-2.5 py-3" data-test="settings-nav">
          <button
            v-for="t in TABS"
            :key="t.id"
            class="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px]"
            :class="activeTab === t.id ? 'bg-accent font-semibold text-accent-foreground' : 'text-foreground hover:bg-muted'"
            type="button"
            :data-test="t.id === 'appearance' ? 'nav-appearance' : `settings-tab-${t.id}`"
            @click="activeTab = t.id"
          >
            <span aria-hidden="true">{{ t.icon }}</span>
            <span>{{ t.label }}</span>
          </button>
        </nav>
        <div class="min-w-0 flex-1 overflow-y-auto px-[18px] py-4" data-test="settings-tab-content">
          <div v-if="activeTab === 'generic'" class="tab-pane">
            <div class="mb-3.5">
              <Label class="mb-1 text-xs font-normal text-muted-foreground">主题</Label>
              <select
                v-model="theme"
                data-test="select-theme"
                class="h-9 w-full rounded-md border border-input bg-transparent px-3 text-[13px] shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                @change="changeTheme"
              >
                <option value="pink">少女粉</option>
                <option value="dark">深色</option>
                <option value="light">浅色</option>
                <option value="starry-flow">星夜流心</option>
              </select>
            </div>
            <div class="mb-3.5" data-test="query-dir-section">
              <Label class="mb-1 text-xs font-normal text-muted-foreground" for="input-query-dir">查询文件目录</Label>
              <div class="flex gap-2">
                <Input
                  id="input-query-dir"
                  :value="queryDir"
                  type="text"
                  class="flex-1 text-[13px]"
                  data-test="input-query-dir"
                  placeholder="~/.db-client/queries"
                  @input="queryDir = ($event.target as HTMLInputElement).value"
                />
                <Button variant="outline" size="sm" class="h-9 text-xs" data-test="btn-query-dir-reset" @click="resetQueryDir">恢复默认</Button>
              </div>
              <p class="mt-1 text-xs text-muted-foreground/70">SQL 控制台的保存查询将存放为 .sql 文件</p>
            </div>
            <div class="mb-3.5" data-test="readonly-section">
              <div class="flex items-center justify-between">
                <div class="min-w-0">
                  <Label class="text-[13px] font-semibold">生产安全</Label>
                  <p class="mt-0.5 text-xs text-muted-foreground/70">生产安全模式(只读):开启后所有写操作在后台被全局拒绝,浏览与查询不受影响</p>
                </div>
                <Switch
                  :model-value="readonlyMode"
                  :disabled="readonlyLoading || readonlyError"
                  data-test="settings-readonly"
                  @update:model-value="toggleReadonlyMode"
                />
              </div>
              <p v-if="readonlyMode" class="mt-2 rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive" data-test="readonly-warning">
                写操作已被全局拒绝:连接、Topic、库表、文档等一切变更类操作不可用,关闭开关后恢复
              </p>
              <p v-else-if="readonlyError" class="mt-2 text-xs text-muted-foreground/70" data-test="readonly-load-error">设置读取失败,开关暂不可用</p>
            </div>
          </div>

          <!-- 外观:皮肤选择(1:1 对齐捕影外观页)。说明文案逐字对齐捕影;
               「每次打开随机」的两行小字是唯一文案偏离:捕影原文为「打开面板
               时…」「关闭面板时…」,本应用皮肤是常驻主窗口的全局背景、无面板
               开关,故按定案改为「打开应用时…」「关闭时…」。 -->
          <div v-else-if="activeTab === 'appearance'" class="tab-pane" data-test="appearance-section">
            <h2 class="mb-2 text-[15px] font-semibold">皮肤</h2>
            <p class="mb-3.5 text-xs leading-relaxed text-muted-foreground">全部窗口实时生效；指针悬停卡片可预览。皮肤为动态背景，面板不可见时自动暂停动画。</p>
            <div class="mb-3.5 flex items-center justify-between" data-test="random-section">
              <div class="min-w-0">
                <Label class="text-[13px] font-semibold">每次打开随机</Label>
                <p class="mt-0.5 text-xs text-muted-foreground/70">打开应用时从勾选范围随机抽一张</p>
                <p class="text-xs text-muted-foreground/70">关闭时使用选中的皮肤</p>
              </div>
              <Switch
                :model-value="skinStore.isRandom"
                data-test="random-switch"
                @update:model-value="skinStore.setRandom"
              />
            </div>
            <!-- 皮肤卡片网格:3 列自适应(捕影卡片 168×96 语义);上部 64px 静态
                 缩略图(SkinBackdrop static 绝对铺满),居中白色图标,底部名称;
                 选中卡片 2px accent 描边(ring-2 ring-accent)。 -->
            <div class="grid grid-cols-3 gap-2.5" data-test="skin-grid">
              <button
                v-for="id in SKIN_ORDER"
                :key="id"
                type="button"
                class="relative overflow-hidden rounded-[10px] border text-left transition-all"
                :class="
                  skinStore.preference.selection === id
                    ? 'border-primary/70 ring-2 ring-primary ring-offset-2 ring-offset-background shadow-glow'
                    : 'border-border hover:border-accent/60'
                "
                data-test="skin-card"
                :data-skin="id"
                @mouseenter="skinStore.beginPreview(id)"
                @mouseleave="skinStore.endPreview()"
                @click="skinStore.select(id)"
              >
                <div class="relative h-16 overflow-hidden">
                  <SkinBackdrop :skin="id" static class="absolute inset-0" />
                  <span class="absolute inset-0 flex items-center justify-center text-white/90">
                    <component :is="SKIN_ICONS[id]" class="size-5" />
                  </span>
                </div>
                <div class="bg-popover/60 px-2 py-1.5 text-center text-xs text-foreground">{{ SKIN_LABELS[id] }}</div>
                <!-- 随机模式 ✓ 角标:在池内 = success 不透明;不在池 = 0.35 透明
                     次级色。点击增删随机池,stopPropagation 防触发卡片选择。 -->
                <span
                  v-if="skinStore.isRandom"
                  class="absolute top-1 right-1 flex size-4.5 items-center justify-center rounded-full text-[10px] leading-none text-white"
                  :class="skinStore.preference.randomPool.includes(id) ? 'bg-success' : 'bg-muted-foreground/35'"
                  data-test="skin-card-badge"
                  @click.stop="toggleRandomPool(id)"
                >✓</span>
              </button>
            </div>
          </div>

          <div v-else-if="activeTab === 'audit'" class="pb-3" data-test="audit-section">
            <div class="mb-2 flex items-center justify-between">
              <span class="text-[13px] font-semibold">操作审计</span>
              <Button variant="outline" size="sm" class="h-7 text-xs" data-test="audit-refresh" @click="loadAudit">刷新</Button>
            </div>
            <div v-if="auditLoading" class="py-2 text-xs text-muted-foreground" data-test="audit-loading">加载中…</div>
            <div v-else-if="auditError" class="py-2 text-xs text-destructive" data-test="audit-error">{{ auditError }}</div>
            <div v-else-if="audit.length === 0" class="py-2 text-xs text-muted-foreground" data-test="audit-empty">暂无操作记录</div>
            <table v-else class="block w-full overflow-y-auto text-xs" data-test="audit-table">
              <thead>
                <tr>
                  <th class="sticky top-0 whitespace-nowrap border-b border-border bg-card px-2 py-1.5 text-left font-semibold text-muted-foreground">时间</th>
                  <th class="sticky top-0 whitespace-nowrap border-b border-border bg-card px-2 py-1.5 text-left font-semibold text-muted-foreground">动作</th>
                  <th class="sticky top-0 whitespace-nowrap border-b border-border bg-card px-2 py-1.5 text-left font-semibold text-muted-foreground">对象</th>
                  <th class="sticky top-0 whitespace-nowrap border-b border-border bg-card px-2 py-1.5 text-left font-semibold text-muted-foreground">结果</th>
                  <th class="sticky top-0 whitespace-nowrap border-b border-border bg-card px-2 py-1.5 text-left font-semibold text-muted-foreground">详情</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="e in audit" :key="e.id ?? e.timestamp" class="hover:bg-muted/60" data-test="audit-row">
                  <td class="whitespace-nowrap border-b border-border px-2 py-1.5 align-top font-mono tabular-nums" data-test="audit-time">{{ formatTime(e.timestamp) }}</td>
                  <td class="whitespace-nowrap border-b border-border px-2 py-1.5 align-top">{{ actionLabel(e.action) }}</td>
                  <td class="whitespace-nowrap border-b border-border px-2 py-1.5 align-top font-mono">{{ e.target }}</td>
                  <td class="whitespace-nowrap border-b border-border px-2 py-1.5 align-top" :class="e.result === 'ok' ? 'text-success' : 'text-destructive'">{{ e.result === 'ok' ? '成功' : '失败' }}</td>
                  <td class="min-w-[120px] break-all border-b border-border px-2 py-1.5 align-top">{{ e.detail || '-' }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-else-if="activeTab === 'drivers'" class="pb-3" data-test="drivers-section">
            <div class="mb-2 flex items-center justify-between">
              <span class="text-[13px] font-semibold">驱动管理</span>
            </div>
            <p class="mb-2 text-xs text-muted-foreground/70" data-test="drivers-hint">驱动为内置原生实现,无需外部路径</p>
            <table class="w-full text-xs" data-test="drivers-table">
              <thead>
                <tr>
                  <th class="whitespace-nowrap border-b border-border px-2 py-1.5 text-left font-semibold text-muted-foreground">名称</th>
                  <th class="whitespace-nowrap border-b border-border px-2 py-1.5 text-left font-semibold text-muted-foreground">驱动库</th>
                  <th class="whitespace-nowrap border-b border-border px-2 py-1.5 text-left font-semibold text-muted-foreground">版本</th>
                  <th class="whitespace-nowrap border-b border-border px-2 py-1.5 text-left font-semibold text-muted-foreground">默认端口</th>
                  <th class="whitespace-nowrap border-b border-border px-2 py-1.5 text-left font-semibold text-muted-foreground">说明</th>
                  <th class="whitespace-nowrap border-b border-border px-2 py-1.5 text-left font-semibold text-muted-foreground">外部路径</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="d in drivers" :key="d.name" class="hover:bg-muted/60" data-test="driver-row">
                  <td class="whitespace-nowrap border-b border-border px-2 py-1.5 align-top" data-test="driver-name">{{ d.name }}</td>
                  <td class="whitespace-nowrap border-b border-border px-2 py-1.5 align-top font-mono" data-test="driver-library">{{ d.library }}</td>
                  <td class="whitespace-nowrap border-b border-border px-2 py-1.5 align-top font-mono" data-test="driver-version">{{ d.version }}</td>
                  <td class="whitespace-nowrap border-b border-border px-2 py-1.5 align-top font-mono tabular-nums" data-test="driver-port">{{ d.default_port }}</td>
                  <td class="break-all border-b border-border px-2 py-1.5 align-top" data-test="driver-desc">{{ d.description }}</td>
                  <td class="border-b border-border px-2 py-1.5 align-top">
                    <Input class="h-8 w-[160px] text-xs opacity-60" type="text" data-test="driver-path" :placeholder="'外部驱动路径(预留)'" disabled :data-driver="d.name" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-else class="tab-pane">
            <p class="mb-3 text-xs leading-relaxed text-muted-foreground" data-test="about-intro">多数据源数据库管理客户端 · 支持 Kafka / MySQL / TiDB / PostgreSQL / Hive / ClickHouse / Elasticsearch / Redis</p>
            <div class="flex items-center justify-between border-b border-border py-2 text-[13px]"><span class="text-muted-foreground">版本</span><span class="font-mono" data-test="about-version">{{ APP_VERSION }}</span></div>
            <div class="flex items-center justify-between border-b border-border py-2 text-[13px]"><span class="text-muted-foreground">作者</span><span data-test="about-author">By Mr Zp</span></div>
            <div class="mt-4 flex items-center gap-2.5">
              <Button size="sm" data-test="btn-about-check" :disabled="checkingUpdate" @click="checkForUpdate">
                {{ checkingUpdate ? '检查中…' : '检查更新' }}
              </Button>
              <span class="text-xs text-muted-foreground/70">将在 Gitee 检查最新版本</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
