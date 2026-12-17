package main

import (
	"bytes"
	"fmt"
	"github.com/klauspost/compress/zstd"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMonth(t *testing.T) {
	now := time.Now()
	now = time.Date(now.Year(), now.Month(), 1, 12, 0, 0, 0, time.Local)
	dir := t.TempDir()
	os.Mkdir(filepath.Join(dir, "sessions"), 0700)
	var log strings.Builder
	for i, sec := range []int{-50000, 0, 10, 10, 20, 400, 420, 430, 450} {
		plan := "prolite"
		if i == 1 {
			plan = "plus"
		}
		reset := now.Unix() + 86400
		if i >= 6 {
			reset += 604800
		}
		fmt.Fprintf(&log, `{"timestamp":"%s","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":%d},"last_token_usage":{"total_tokens":100}},"rate_limits":{"plan_type":"%s","primary":{"used_percent":%d,"window_minutes":10080,"resets_at":%d}}}}`+"\n", now.Add(time.Duration(sec)*time.Second).Format(time.RFC3339), []int{100, 200, 300, 300, 400, 500, 600, 700, 800}[i], plan, []int{8, 1, 4, 4, 7, 20, 25, 26, 27}[i], reset)
	}
	if err := os.WriteFile(filepath.Join(dir, "sessions", "test.jsonl"), []byte(log.String()), 0600); err != nil {
		t.Fatal(err)
	}
	r := scanFrom(dir, now.Add(-12*time.Hour), now.Add(time.Hour))
	if r.Tokens != 700 || r.Pairs != 3 || r.Points != 5 || !r.Mixed || r.Used != 27 {
		t.Fatalf("%+v", r)
	}
	var b bytes.Buffer
	if err := page.Execute(&b, r); err != nil {
		t.Fatal(err)
	}
	enc, _ := zstd.NewWriter(nil)
	defer enc.Close()
	path := filepath.Join(dir, "sessions", "test.jsonl")
	if err := os.WriteFile(path+".zst", enc.EncodeAll([]byte(log.String()), nil), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if z := scanFrom(dir, now.Add(-12*time.Hour), now.Add(time.Hour)); z.Tokens != r.Tokens || z.Points != r.Points || z.Skipped != 0 {
		t.Fatal(z)
	}
}
func TestEmpty(t *testing.T) {
	var b bytes.Buffer
	if err := page.Execute(&b, scan(t.TempDir(), time.Now())); err != nil || !strings.Contains(b.String(), "未找到") {
		t.Fatal(err)
	}
}

func TestStaleSnapshot(t *testing.T) {
	now := time.Now()
	var a []sample
	for i, v := range []float64{29, 30, 29, 30, 31} {
		a = append(a, sample{now.Add(time.Duration(i) * time.Second), 100, "prolite", window{&v, 10080, now.Unix() + 600}})
	}
	if got := summarize(a, now).Points; got != 2 {
		t.Fatal(got)
	}
}

func TestSharedStepsAcrossMonth(t *testing.T) {
	now := time.Date(2027, 1, 1, 0, 1, 0, 0, zone)
	var a []sample
	for i, v := range []float64{1, 3, 4, 6} {
		a = append(a, sample{now.Add(time.Duration(i-3) * time.Minute), 30, "prolite", window{&v, 10080, now.Unix() + 3600}})
	}
	r := summarize(a, now)
	if r.Week != 5 || r.Points != 3 || r.Tokens != 60 || len(r.Data.Rows) != 2 || len(r.Data.Rows[1].Steps) != 3 {
		t.Fatalf("%+v", r)
	}
}
