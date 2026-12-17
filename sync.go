package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

const board = "https://codex-meter-trio.xmwhy66.workers.dev"
const since = "2026-12-17"

var zone = time.FixedZone("KST", 9*3600)

type bucket struct {
	Time    int64   `json:"t"`
	Reset   int64   `json:"r"`
	Lo      float64 `json:"l"`
	Hi      float64 `json:"h"`
	Weight  float64 `json:"w"`
	Credits float64 `json:"c"`
	Unknown bool    `json:"u,omitempty"`
}
type summary struct {
	Version int      `json:"version"`
	Bins    []bucket `json:"bins"`
	Partial bool     `json:"partial"`
	Plan    string   `json:"plan"`
	Reset   int64    `json:"reset"`
	Stamp   int64    `json:"stamp"`
	Used    float64  `json:"used"`
}
type pairing struct {
	Slot        int
	Write, View string
}

func location() string {
	dir, e := os.UserConfigDir()
	if e != nil {
		return ""
	}
	return filepath.Join(dir, "Codex Meter", "device.meter")
}
func load(path string) (p pairing, e error) {
	f, e := os.Open(path)
	if e != nil {
		return p, e
	}
	defer f.Close()
	e = json.NewDecoder(io.LimitReader(f, 1024)).Decode(&p)
	valid := regexp.MustCompile("^[a-zA-Z0-9_-]{43}$")
	if e != nil || p.Slot < 1 || p.Slot > 3 || !valid.MatchString(p.Write) || !valid.MatchString(p.View) {
		return p, errors.New("invalid pairing")
	}
	return p, nil
}
func pair(path string) error {
	p, e := load(path)
	if e != nil {
		return e
	}
	return save(p)
}
func save(p pairing) error {
	target := location()
	if target == "" {
		return errors.New("no configuration directory")
	}
	if e := os.MkdirAll(filepath.Dir(target), 0700); e != nil {
		return e
	}
	b, _ := json.Marshal(p)
	return os.WriteFile(target, b, 0600)
}
func publish(r *report) {
	decorate(r)
	r.Sync = "仅本机"
	path := location()
	p, e := load(path)
	if e != nil {
		return
	}
	label := fmt.Sprintf("设备 %c · ", 64+p.Slot)
	if r.Member != "" {
		label = r.Member + " · "
	}
	r.Sync = label + "等待本机周快照"
	if r.Data.Reset == 0 {
		return
	}
	b, _ := json.Marshal(r.Data)
	defer readEstimate(r, p)
	last := path + ".v6last"
	if info, e := os.Stat(last); e == nil && time.Since(info.ModTime()) < 5*time.Minute {
		if old, _ := os.ReadFile(last); string(old) == label {
			r.Sync = label + "上次同步 " + info.ModTime().In(zone).Format("15:04")
			return
		}
	}
	r.Sync = label + "同步失败，下次刷新重试"
	req, _ := http.NewRequest("POST", board+"/api/sync", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+p.Write)
	client := http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, e := client.Do(req)
	if e != nil {
		return
	}
	defer resp.Body.Close()
	var result struct{ Slot int }
	if resp.StatusCode == 200 && json.NewDecoder(resp.Body).Decode(&result) == nil && result.Slot == p.Slot {
		os.WriteFile(last, []byte(label), 0600)
		r.Sync = label + "已同步 " + time.Now().In(zone).Format("15:04")
	}
}

func readEstimate(r *report, p pairing) {
	r.Check = "云端核对暂不可用"
	req, _ := http.NewRequest("GET", board+"/api/report", nil)
	req.Header.Set("Authorization", "Bearer "+p.View)
	c := http.Client{Timeout: 6 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := c.Do(req)
	if err != nil {
		return
	}
	defer resp.Body.Close()
	var result struct {
		Status string
		Out    []struct{ W, M *float64 }
	}
	if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&result) != nil || len(result.Out) != 3 {
		return
	}
	r.Check = result.Status
	item := result.Out[p.Slot-1]
	if item.W != nil {
		r.PersonalWeek = fmt.Sprintf("%.2f%%", *item.W)
	}
	if item.M != nil {
		r.PersonalMonth = fmt.Sprintf("%.2f%%", *item.M)
	}
}
