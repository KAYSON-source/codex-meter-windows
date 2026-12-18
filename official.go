package main

import (
	"bufio"
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
)

type visualLine struct {
	X, Y, H float64
	Text    string
}
type officialPoint struct {
	Key string `json:"key"`
	BP  int    `json:"bp"`
}
type officialBatch struct {
	At    int64           `json:"at"`
	Reset int64           `json:"reset"`
	Rows  []officialPoint `json:"rows"`
}
type importItem struct {
	At    int64
	State string
}

var rowPercent = regexp.MustCompile(`^([0-9]{1,3})([.][0-9]{1,2})?%$`)
var tableText = regexp.MustCompile(`^(.+?)[\t ]+([0-9]{1,3}(?:[.][0-9]{1,2})?%)(?:[\t ]+[0-9]+(?:[.][0-9]+)?)?$`)

func officialFolder() string { return filepath.Join(filepath.Dir(location()), "Top chats") }
func titleKey(s string) string {
	s = strings.TrimLeft(strings.TrimSpace(s), ">›〉❯»﹥＞▶▷⌄")
	return strings.Map(func(c rune) rune {
		if unicode.IsSpace(c) {
			return -1
		}
		return unicode.ToLower(c)
	}, s)
}
func numeric(s string) (int, bool) {
	s = strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(s), "％", "%"), " ", "")
	if !rowPercent.MatchString(s) {
		return 0, false
	}
	n, _ := strconv.ParseFloat(strings.TrimSuffix(s, "%"), 64)
	return int(math.Round(n * 100)), n <= 100
}
func textRows(s string) map[string]int {
	rows := map[string]int{}
	for _, line := range strings.Split(s, "\n") {
		m := tableText.FindStringSubmatch(strings.TrimSpace(line))
		if m == nil {
			continue
		}
		if n, ok := numeric(m[2]); ok {
			addRow(rows, m[1], n)
		}
	}
	return rows
}
func addRow(rows map[string]int, title string, n int) {
	k := titleKey(title)
	if _, ok := rows[k]; ok {
		rows[k] = -1
	} else if k != "" {
		rows[k] = n
	}
}
func visualRows(lines []visualLine) map[string]int {
	rows := map[string]int{}
	var heading visualLine
	for _, l := range lines {
		key := titleKey(l.Text)
		if strings.Contains(key, "weeklylimit") || strings.Contains(key, "周额度") || strings.Contains(key, "每周限额") {
			heading = l
			break
		}
	}
	if heading.H <= 0 {
		return rows
	}
	for _, l := range lines {
		n, ok := numeric(l.Text)
		if !ok || l.Y <= heading.Y || math.Abs(l.X-heading.X) > .12 {
			continue
		}
		parts := []visualLine{}
		for _, a := range lines {
			if a.X < heading.X-.01 && math.Abs(a.Y-l.Y) < .55*math.Max(a.H, l.H) {
				parts = append(parts, a)
			}
		}
		sort.Slice(parts, func(i, j int) bool { return parts[i].X < parts[j].X })
		// Ignore sidebar text when the row starts with an expansion arrow.
		var title string
		for _, a := range parts {
			if strings.HasPrefix(strings.TrimSpace(a.Text), ">") || strings.HasPrefix(strings.TrimSpace(a.Text), "〉") {
				title = ""
			}
			title += a.Text
		}
		addRow(rows, title, n)
	}
	return rows
}
func matchRows(home, secret string, rows map[string]int) []officialPoint {
	f, e := os.Open(filepath.Join(home, "session_index.jsonl"))
	if e != nil {
		return nil
	}
	defer f.Close()
	var x struct {
		ID   string `json:"id"`
		Name string `json:"thread_name"`
	}
	names := map[string]string{}
	sc := bufio.NewScanner(f)
	sc.Buffer(nil, 1<<20)
	for sc.Scan() {
		x.ID = ""
		x.Name = ""
		if json.Unmarshal(sc.Bytes(), &x) == nil && x.ID != "" {
			names[x.ID] = titleKey(x.Name)
		}
	}
	if sc.Err() != nil {
		return nil
	}
	ids := map[string]string{}
	for id, k := range names {
		if _, ok := ids[k]; ok {
			ids[k] = ""
		} else {
			ids[k] = id
		}
	}
	out := []officialPoint{}
	for key, n := range rows {
		if n < 0 || ids[key] == "" {
			continue
		}
		mac := hmac.New(sha256.New, []byte(secret))
		mac.Write([]byte("top-chats-v1/" + ids[key]))
		out = append(out, officialPoint{fmt.Sprintf("%x", mac.Sum(nil)[:16]), n})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Key < out[j].Key })
	return out
}
func sendOfficial(p pairing, id string, batch officialBatch) bool {
	data, _ := json.Marshal(batch)
	req, _ := http.NewRequest("POST", board+"/api/official", bytes.NewReader(data))
	req.Header.Set("Authorization", "Bearer "+p.Write)
	req.Header.Set("X-Meter-Device", id)
	req.Header.Set("Content-Type", "application/json")
	client := http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, e := client.Do(req)
	if e != nil {
		return false
	}
	defer res.Body.Close()
	var reply struct{ Ok bool }
	return res.StatusCode == 200 && json.NewDecoder(io.LimitReader(res.Body, 512)).Decode(&reply) == nil && reply.Ok
}
func importOfficial(r *report, home string) {
	if r.Device == "" || r.Data.Reset == 0 {
		return
	}
	folder := officialFolder()
	if os.MkdirAll(folder, 0700) != nil {
		return
	}
	files, e := os.ReadDir(folder)
	if e != nil {
		return
	}
	path := location()
	p, e := load(path)
	if e != nil {
		return
	}
	id, e := deviceID(filepath.Dir(path))
	if e != nil {
		return
	}
	cache := fmt.Sprintf("%s.top%d", path, p.Slot)
	history := map[string]importItem{}
	if b, e := os.ReadFile(cache); e == nil {
		json.Unmarshal(b, &history)
	}
	if history == nil {
		history = map[string]importItem{}
	}
	var latest int64
	for _, v := range history {
		if v.At > latest {
			latest = v.At
			r.Official = v.State
		}
	}
	sort.SliceStable(files, func(i, j int) bool {
		a, _ := files[i].Info()
		b, _ := files[j].Info()
		return a != nil && b != nil && a.ModTime().Before(b.ModTime())
	})
	for _, f := range files {
		ext := strings.ToLower(filepath.Ext(f.Name()))
		if ext != ".png" && ext != ".jpg" && ext != ".jpeg" && ext != ".txt" {
			continue
		}
		info, e := f.Info()
		if e != nil || !info.Mode().IsRegular() || info.Size() > 20<<20 || info.Size() == 0 || time.Since(info.ModTime()) < time.Second {
			continue
		}
		at := info.ModTime().Unix()
		file := filepath.Join(folder, f.Name())
		b, e := os.ReadFile(file)
		if e != nil {
			continue
		}
		hash := fmt.Sprintf("%x", sha256.Sum256(b))
		if _, ok := history[hash]; ok {
			continue
		}
		if at < r.Data.Reset-604800 || at >= r.Data.Reset || time.Now().Unix() >= r.Data.Reset {
			r.Official = "截图时间不在当前周窗口，未计入"
			continue
		}
		var rows map[string]int
		if ext == ".txt" {
			rows = textRows(string(b))
		} else {
			ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
			lines, err := recognize(ctx, file)
			cancel()
			if err != nil {
				r.Official = "系统识别不可用，请改用 TXT 或移出该图后重试"
				return
			}
			rows = visualRows(lines)
		}
		matched := matchRows(home, p.View, rows)
		status := info.ModTime().In(zone).Format("01-02 15:04") + " · "
		if len(matched) == 0 || len(matched) > 200 {
			status += "未能唯一匹配，请核对标题与周额度列"
		} else {
			if !sendOfficial(p, id, officialBatch{at, r.Data.Reset, matched}) {
				r.Official = "等待云端核对设备和周窗口，将自动重试"
				return
			}
			status += fmt.Sprintf("已匹配 %d / %d 条，首次仅建基准", len(matched), len(rows))
		}
		r.Official = status
		history[hash] = importItem{at, status}
		buf, _ := json.Marshal(history)
		os.WriteFile(cache, buf, 0600)
		return
	}
}
