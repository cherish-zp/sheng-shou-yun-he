//go:build windows

package backend

import (
	"os/exec"
	"syscall"
)

// hideProcessWindow 让更新脚本在后台执行,避免应用退出后闪出黑色 cmd 窗口。
func hideProcessWindow(cmd *exec.Cmd) {
	const createNoWindow = 0x08000000
	cmd.SysProcAttr = &syscall.SysProcAttr{
		HideWindow:    true,
		CreationFlags: createNoWindow,
	}
}
