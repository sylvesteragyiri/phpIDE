package runtime

import (
	"os/exec"
	"syscall"
)

// createNoWindow keeps console programs (php, docker) from opening a console
// window when started from the GUI app.
const createNoWindow = 0x08000000

func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNoWindow}
}
