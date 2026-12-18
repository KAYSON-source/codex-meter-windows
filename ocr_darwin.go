package main

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
)

func recognize(ctx context.Context, file string) ([]visualLine, error) {
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	b, err := exec.CommandContext(ctx, filepath.Join(filepath.Dir(exe), "meter-ocr"), file).Output()
	if err != nil {
		return nil, err
	}
	var lines []visualLine
	err = json.Unmarshal(b, &lines)
	return lines, err
}
