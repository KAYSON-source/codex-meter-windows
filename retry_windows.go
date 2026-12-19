package main

import (
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"time"
)

func pendingPath() string {
	if location() == "" {
		return ""
	}
	return location() + ".pending"
}

func queueRole(id string) error {
	if (id != "1" && id != "2" && id != "3") || len(readGroup().Names) != 3 {
		return errors.New("小组配置无效，请从三人总览下载小组版。")
	}
	file := pendingPath()
	if file == "" || os.MkdirAll(filepath.Dir(file), 0700) != nil || os.WriteFile(file, []byte(id), 0600) != nil {
		return errors.New("无法写入本机配置，请检查当前用户的 AppData 目录权限和磁盘空间。")
	}
	return nil
}

func refreshReport(home string, force bool) report {
	r := scan(home, time.Now())
	file := pendingPath()
	b, e := os.ReadFile(file)
	if !os.IsNotExist(e) {
		decorate(&r)
		slot, err := strconv.Atoi(string(b))
		r.BoardURL = board + "/"
		if e != nil || err != nil || slot < 1 || slot > len(r.Choices) {
			r.Notice = "无法读取待连接的成员，请重新选择名字。"
			return r
		}
		r.Member = r.Choices[slot-1].Name
		r.Sync = "已在本机选择 " + r.Member + " · 尚未连接"
		if err = selectRole(string(b)); err != nil {
			r.Notice = err.Error() + " 保持程序运行会自动重试，也可以点「重新连接」。"
			r.Pending = true
			return r
		}
		if os.Remove(file) != nil {
			r.Notice = "无法更新本机配置，请检查 AppData 文件夹权限。"
			return r
		}
		r.Choices = nil
		force = true
	}
	publish(&r, force)
	importOfficial(&r, home)
	return r
}
