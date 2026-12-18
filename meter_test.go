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
	if r.Tokens != 600 || r.Unknown != 600 || r.Weight != 0 || !r.Mixed || r.Used != 27 {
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
	if z := scanFrom(dir, now.Add(-12*time.Hour), now.Add(time.Hour)); z.Tokens != r.Tokens || z.Unknown != r.Unknown || z.Skipped != 0 {
		t.Fatal(z)
	}
}
func TestEmpty(t *testing.T) {
	var b bytes.Buffer
	if err := page.Execute(&b, scan(t.TempDir(), time.Now())); err != nil || !strings.Contains(b.String(), "未找到") {
		t.Fatal(err)
	}
}

func TestWeights(t *testing.T) {
	s := sample{plan: "prolite", count: 1200, model: "gpt-6.3-astra", usage: tokens{Total: 1200, Input: 1000, Cached: 900, Output: 200, Reason: 150}}
	if v := s.weight(); v.Credits != 0.229 || v.Weight != v.Credits/3 || v.Fresh != 100 || v.Assumed != 1 || v.Reason != 150 {
		t.Fatal(v)
	}
	s.speed = "priority"
	if v := s.weight(); v.Credits != 0.458 || v.Weight != v.Credits/3 {
		t.Fatal("fast")
	}
	s.model = "unpriced"
	if s.weight().Unknown != 1200 || s.weight().Weight != 0 {
		t.Fatal("unknown")
	}
}
func TestMonthAndWeek(t *testing.T) {
	now := time.Date(2027, 1, 1, 0, 1, 0, 0, zone)
	var a []sample
	for i, v := range []float64{1, 3, 4, 6} {
		a = append(a, sample{at: now.Add(time.Duration(i-3) * time.Minute), count: 1000, usage: tokens{Input: 1000}, model: "gpt-6.3-astra", plan: "prolite", w: window{&v, 10080, now.Unix() + 3600}})
	}
	r := summarize(append(a, a...), now)
	if r.WeekCredits != 0.8 || r.Credits != 0.4 || r.Week != r.WeekCredits/3 || r.Weight != r.Credits/3 || r.Tokens != 2000 || len(r.Data.Bins) != 2 {
		t.Fatalf("%+v", r)
	}
}
func TestModelContext(t *testing.T) {
	now := time.Now()
	l := fmt.Sprintf(`{"type":"turn_context","payload":{"model":"gpt-6.2-sol","service_tier":"fast"}}
{"timestamp":"%s","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":1000},"last_token_usage":{"total_tokens":1000,"input_tokens":1000}}}}`, now.Format(time.RFC3339))
	a, _ := read(strings.NewReader(l), now.Add(-time.Minute), now)
	if len(a) != 1 || a[0].weight().Weight != 0.1 {
		t.Fatal(a)
	}
}

// A mixed log must be weighted per request, not by scaling a complete bin.
func TestAstraMixedReplay(t *testing.T) {
	now := time.Date(2026, 12, 18, 3, 15, 0, 0, zone)
	pct := 31.
	a := []sample{}
	for i, m := range []string{"gpt-6.3-astra", "gpt-6.2-astra", "gpt-6.3-astra", "gpt-6.2-sol"} {
		speed := "standard"
		if i == 2 {
			speed = "fast"
		}
		a = append(a, sample{at: now.Add(-time.Duration(5-i) * time.Second), count: 3000000, usage: tokens{Input: 3000000}, model: m, speed: speed, plan: "prolite", w: window{&pct, 10080, now.Unix() + 6000}})
	}
	r := summarize(a, now)
	if r.Credits != 2550 || r.Weight != 1350 || r.WeekCredits != 2550 || r.Week != 1350 || r.Tokens != 12000000 || r.Used != 31 || r.Data.Used != 31 || r.Data.Version != 8 || len(r.Data.Bins) != 1 {
		t.Fatalf("%+v", r)
	}
	b := r.Data.Bins[0]
	if b.Credits != 2550 || b.Weight != 1350 || b.Hi != 31 || b.Lo != 31 {
		t.Fatal(b)
	}
}
func TestHistoricalBoundary(t *testing.T) {
	start, err := time.ParseInLocation("2006-01-02", since, zone)
	if err != nil || start.Unix() != 1797433200 {
		t.Fatal("unexpected cutoff")
	}
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "sessions"), 0700); err != nil {
		t.Fatal(err)
	}
	var log strings.Builder
	log.WriteString("{\"type\":\"turn_context\",\"payload\":{\"model\":\"gpt-6.3-astra\"}}\n")
	for i := 0; i < 2; i++ {
		fmt.Fprintf(&log, `{"timestamp":"%s","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":%d},"last_token_usage":{"total_tokens":3000000,"input_tokens":3000000}},"rate_limits":{"plan_type":"prolite","primary":{"used_percent":31,"window_minutes":10080,"resets_at":1798038000}}}}`+"\n", start.Add(time.Duration(i-1)*time.Second).Format(time.RFC3339), 3000000*(i+1))
	}
	path := filepath.Join(dir, "sessions", "history.jsonl")
	if err := os.WriteFile(path, []byte(log.String()), 0600); err != nil {
		t.Fatal(err)
	}
	now := start.Add(time.Hour)
	if err := os.Chtimes(path, now, now); err != nil {
		t.Fatal(err)
	}
	r := scan(dir, now)
	if r.Tokens != 3000000 || r.Weight != 200 || r.Credits != 600 || r.Assumed != 1 {
		t.Fatalf("%+v", r)
	}
}

func TestFiveMinuteReplay(t *testing.T) {
	now := time.Date(2026, 12, 18, 8, 12, 0, 0, zone)
	v := 20.
	x := sample{at: now.Add(-10 * time.Minute), model: "gpt-6.3-astra", plan: "prolite", count: 100, usage: tokens{Input: 100}, w: window{&v, 10080, now.Unix() + 1000}}
	y := x
	y.at = y.at.Add(5 * time.Minute)
	d := summarize([]sample{x, x, y}, now).Data
	if len(d.Bins) != 2 || len(d.Bins[0].Events) != 1 || d.Bins[1].Events[0].ID == d.Bins[0].Events[0].ID {
		t.Fatal("unexpected event replay")
	}
	if newer(clientVersion) || !newer("v0.10.1") || newer("v0.7.1") {
		t.Fatal("version comparison")
	}
}
