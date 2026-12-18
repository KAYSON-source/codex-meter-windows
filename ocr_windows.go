package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"os"
	"os/exec"
	"syscall"
)

//go:embed windows-ocr.ps1
var windowsOCR string

func recognize(ctx context.Context, file string) ([]visualLine, error) {
	cmd := exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-Command", windowsOCR)
	cmd.Env = append(os.Environ(), "METER_OCR_IMAGE="+file)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	b, err := cmd.Output()
	if err != nil {
		return nil, err
	}
	var lines []visualLine
	err = json.Unmarshal(b, &lines)
	return lines, err
}
