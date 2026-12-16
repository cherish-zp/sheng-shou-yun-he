//go:build !windows

package backend

import "os/exec"

// hideProcessWindow 在非 Windows 平台无对应语义,保持空实现。
func hideProcessWindow(*exec.Cmd) {}
