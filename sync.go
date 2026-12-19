package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"time"
)

const board = "https://codex-meter-trio.xmwhy66.workers.dev"
const since = "2026-12-17"

var zone = time.FixedZone("KST", 9*3600)

const clientVersion = "v0.9.1"

type usageEvent struct {
	ID     string `json:"id"`
	Model  string `json:"m"`
	Speed  string `json:"s"`
	Input  int64  `json:"i"`
	Cached int64  `json:"c"`
	Output int64  `json:"o"`
	Reason int64  `json:"q"`
	Count  int64  `json:"n"`
}
type bucket struct {
	Events []usageEvent `json:"e,omitempty"`
	First  int64        `json:"f"`
	Last   int64        `json:"a"`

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

// The ID belongs to this OS profile, independent of the selected member.
func deviceID(dir string) (string, error) {
	path := filepath.Join(dir, "installation.id")
	var id [16]byte
	if _, err := rand.Read(id[:]); err != nil {
		return "", err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err == nil {
		_, err = f.WriteString(hex.EncodeToString(id[:]))
		if e := f.Close(); err == nil {
			err = e
		}
		if err != nil {
			return "", err
		}
	} else if !os.IsExist(err) {
		return "", err
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	if _, err = hex.DecodeString(string(b)); len(b) != 32 || err != nil {
		return "", errors.New("invalid device ID")
	}
	return string(b), nil
}

type receipt struct {
	Ack     string
	Latest  string
	Skipped int
	Slot    int
	Status  string
	At      int64
}
type syncState struct {
	ID, Hash, Message string
	Days              map[string]string
	Slot              int
	Checked           int64
}

func sendSync(p pairing, id string, b []byte) (receipt, error) {
	var result receipt
	req, _ := http.NewRequest("POST", board+"/api/sync", bytes.NewReader(b))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+p.Write)
	req.Header.Set("X-Meter-Device", id)
	req.Header.Set("X-Meter-Version", clientVersion)
	platform := "Windows"
	if runtime.GOOS == "darwin" {
		platform = "macOS"
	}
	req.Header.Set("X-Meter-OS", platform)
	client := http.Client{Timeout: 10 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, e := client.Do(req)
	if e != nil {
		return result, connectionError(e)
	}
	defer resp.Body.Close()
	if (resp.StatusCode != 200 && resp.StatusCode != 409) || json.NewDecoder(io.LimitReader(resp.Body, 2048)).Decode(&result) != nil || result.Slot != p.Slot {
		return result, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return result, nil
}
func publish(r *report, force bool) {
	decorate(r)
	r.Sync = "仅本机"
	path := location()
	p, e := load(path)
	if e != nil {
		return
	}
	name := r.Member
	if name == "" {
		name = fmt.Sprintf("成员 %d", p.Slot)
	}
	id, e := deviceID(filepath.Dir(path))
	if e != nil {
		r.Sync = name + " · 无法读取本机编号"
		return
	}
	r.Device = id[:8]
	r.BoardURL = board + "/#device-" + r.Device
	r.Check = "请在网页输入密码查看分摊"
	label := name + " · " + r.Device + " · "
	var last syncState
	cache := path + ".v8last"
	buf, _ := os.ReadFile(cache)
	json.Unmarshal(buf, &last)
	if last.Slot != p.Slot || last.ID != id {
		last = syncState{}
	}
	if !force && last.Checked > 0 && time.Since(time.Unix(last.Checked, 0)) >= 0 && time.Since(time.Unix(last.Checked, 0)) < 5*time.Minute {
		r.Sync = label + last.Message
		return
	}
	b, _ := json.Marshal(r.Data)
	hash := fmt.Sprintf("%x", sha256.Sum256(b))
	days := map[string]string{}
	// Only resend changed days. The server merges each request by fingerprint.
	groups := map[string][]bucket{}
	for _, row := range r.Data.Bins {
		k := time.Unix(row.Time, 0).In(zone).Format("2006-01-02")
		groups[k] = append(groups[k], row)
	}
	var result receipt
	if r.Data.Reset == 0 {
		result, e = sendSync(p, id, []byte(`{"empty":true}`))
		hash = ""
	} else {
		result.Status = "resend"
		if last.Hash == hash {
			payload, _ := json.Marshal(map[string]string{"check": hash})
			result, e = sendSync(p, id, payload)
		}
		if result.Status == "resend" && e == nil {
			if last.Hash == hash {
				last = syncState{}
			}
			var pending []bucket
			for _, row := range r.Data.Bins {
				k := time.Unix(row.Time, 0).In(zone).Format("2006-01-02")
				if days[k] == "" {
					bytes, _ := json.Marshal(groups[k])
					days[k] = fmt.Sprintf("%x", sha256.Sum256(bytes))
				}
				if last.Hash == hash || days[k] != last.Days[k] {
					pending = append(pending, row)
				}
			}
			if len(pending) == 0 {
				pending = r.Data.Bins
			}
			skipped := 0
			for len(pending) > 0 {
				size := min(144, len(pending))
				var payload []byte
				for {
					part := r.Data
					part.Bins = pending[:size]
					payload, _ = json.Marshal(struct {
						summary
						Base string `json:"base"`
						Hash string `json:"hash"`
						More bool   `json:"more"`
					}{part, last.Hash, hash, size < len(pending)})
					if len(payload) < 1800000 || size == 1 {
						break
					}
					size /= 2
				}
				result, e = sendSync(p, id, payload)
				skipped += result.Skipped
				if e != nil || result.Status != "saved" && result.Status != "duplicate" {
					break
				}
				pending = pending[size:]
			}
			result.Skipped = skipped
		} else {
			days = last.Days
		}
	}
	if result.Status == "resend" {
		os.Remove(cache)
		r.Sync = label + "云端需要重新核对历史，下次自动完整同步"
		return
	}
	if (result.Status == "saved" || result.Status == "duplicate" || result.Status == "checked") && result.Ack != hash {
		os.Remove(cache)
		r.Sync = label + "等待云端确认完整记录，将重新同步"
		return
	}
	if e != nil {
		r.Sync = label + "上传失败，将自动重试 · " + e.Error()
		return
	}
	msg := map[string]string{
		"saved": "已上传", "duplicate": "相同数据已跳过", "checked": "无变化，未重复上传", "linked": "已关联旧记录", "empty": "已连接，等待 Codex 用量",
		"wrongDevice": "设备冲突，请在看板核对换机申请", "wrongMember": "设备已关联其他成员，请选回原身份或在网页核对",
		"stale": "本机记录较旧，未覆盖", "copied": "与其他成员的快照相同，未计入", "partial": "本机日志不完整，已保留云端数据",
	}[result.Status]
	if msg == "" {
		r.Sync = label + "服务响应异常"
		return
	}
	if result.Status != "saved" && result.Status != "checked" && result.Status != "duplicate" && result.Status != "linked" {
		hash = ""
		days = nil
	}
	if result.Skipped > 0 {
		msg += fmt.Sprintf(" · 已跳过 %d 条重叠记录", result.Skipped)
	}
	if newer(result.Latest) {
		msg += " · 发现新版 " + result.Latest + "，请在三人总览下载"
	}
	msg += " · 检查 " + time.Now().In(zone).Format("01-02 15:04")
	if result.At > 0 {
		msg += " · 最近上传 " + time.UnixMilli(result.At).In(zone).Format("01-02 15:04")
	}
	r.Sync = label + msg
	buf, _ = json.Marshal(syncState{Days: days, ID: id, Slot: p.Slot, Hash: hash, Message: msg, Checked: time.Now().Unix()})
	os.WriteFile(cache, buf, 0600)
}

func newer(version string) bool {
	var a, b, c, x, y, z int
	if !regexp.MustCompile(`^v[0-9]+[.][0-9]+[.][0-9]+$`).MatchString(version) {
		return false
	}
	fmt.Sscanf(version, "v%d.%d.%d", &a, &b, &c)
	fmt.Sscanf(clientVersion, "v%d.%d.%d", &x, &y, &z)
	return a > x || a == x && (b > y || b == y && c > z)
}
