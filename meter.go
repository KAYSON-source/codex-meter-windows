package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"github.com/klauspost/compress/zstd"
	"io"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

type tokens struct {
	Total int64 `json:"total_tokens"`
}
type window struct {
	Used    *float64 `json:"used_percent"`
	Minutes int      `json:"window_minutes"`
	Reset   int64    `json:"resets_at"`
}
type event struct {
	Time    time.Time `json:"timestamp"`
	Payload struct {
		Type string `json:"type"`
		Info *struct {
			Last  tokens `json:"last_token_usage"`
			Total tokens `json:"total_token_usage"`
		} `json:"info"`
		Rate struct {
			Plan               string `json:"plan_type"`
			Primary, Secondary window
		} `json:"rate_limits"`
	} `json:"payload"`
}
type sample struct {
	at    time.Time
	count int64
	plan  string
	w     window
}
type day struct {
	Date   string
	Tokens int64
	Points float64
	Pairs  int
}
type report struct {
	Choices                            []choice
	Member, BoardURL                   string
	Data                               summary
	Week                               float64
	WeekPairs                          int
	Sync                               string
	Start                              string
	Month, Updated, Stamp, Reset, Plan string
	Days                               []day
	Tokens                             int64
	Used, Estimate, Points             float64
	Pairs, Skipped                     int
	Mixed                              bool
}

func read(r io.Reader, start, now time.Time) (out []sample, bad int) {
	b := bufio.NewReader(r)
	var total int64
	for {
		line, err := b.ReadBytes('\n')
		if bytes.Contains(line, []byte(`"token_count"`)) {
			var e event
			if json.Unmarshal(line, &e) != nil {
				bad++
			} else if e.Payload.Type == "token_count" {
				p := e.Payload
				var n int64
				if p.Info != nil && p.Info.Total.Total > total {
					n = p.Info.Last.Total
					total = p.Info.Total.Total
				}
				w := p.Rate.Primary
				if w.Minutes != 10080 {
					w = p.Rate.Secondary
				}
				if w.Minutes != 10080 || w.Reset <= e.Time.Unix() || w.Used == nil || *w.Used < 0 || *w.Used > 100 {
					w = window{}
				}
				if !e.Time.Before(start) && !e.Time.After(now) && (n > 0 || w.Used != nil) {
					out = append(out, sample{e.Time.In(now.Location()), n, p.Rate.Plan, w})
				}
			}
		}
		if err != nil {
			if err != io.EOF {
				bad++
			}
			return
		}
	}
}
func summarize(a []sample, now time.Time) report {
	sort.SliceStable(a, func(i, j int) bool { return a[i].at.Before(a[j].at) })
	r := report{Month: now.Format("2006 年 01 月"), Updated: now.Format("01-02 15:04")}
	r.Data.Rows = []row{}
	month := now.Format("2006-01")
	r.Start = month + "-01"
	if r.Start < since {
		r.Start = since
	}
	for _, s := range a {
		if s.w.Used != nil {
			r.Data.Reset = s.w.Reset
			r.Data.Stamp = s.at.Unix()
			r.Data.Used = *s.w.Used
			r.Plan = s.plan
			r.Used = *s.w.Used
			r.Stamp = s.at.Format("01-02 15:04")
			r.Reset = time.Unix(s.w.Reset, 0).In(now.Location()).Format("01-02 15:04")
		}
	}
	var prev sample
	var peak float64
	for _, s := range a {
		other := s.w.Used != nil && s.plan != r.Plan
		if other {
			r.Mixed = true
			peak = math.Max(peak, *s.w.Used)
			prev = sample{}
		}
		sameWindow := !other && s.w.Used != nil && prev.w.Used != nil && math.Abs(float64(s.w.Reset-prev.w.Reset)) <= 5
		if !other && s.w.Used != nil && !sameWindow {
			peak = *s.w.Used
		}
		if s.count > 0 {
			ymd := s.at.Format("2006-01-02")
			inMonth := ymd[:7] == month
			date := s.at.Format("01-02")
			var d day
			if inMonth {
				i := len(r.Days) - 1
				if i < 0 || r.Days[i].Date != date {
					r.Days = append(r.Days, day{Date: date})
					i++
				}
				d = r.Days[i]
				d.Tokens += s.count
				r.Tokens += s.count
				r.Days[i] = d
			}
			if sameWindow && s.at.Sub(prev.at) <= 2*time.Minute && *s.w.Used >= peak {
				delta := *s.w.Used - peak
				if math.Abs(float64(s.w.Reset-r.Data.Reset)) <= 5 && r.Data.Reset > now.Unix() {
					r.Week += delta
					r.WeekPairs++
				}
				n := len(r.Data.Rows)
				if n == 0 || r.Data.Rows[n-1].Day != ymd || math.Abs(float64(r.Data.Rows[n-1].Reset-s.w.Reset)) > 5 {
					r.Data.Rows = append(r.Data.Rows, row{ymd, s.w.Reset, []int{}})
					n++
				}
				for point := int(peak) + 1; point <= int(*s.w.Used); point++ {
					r.Data.Rows[n-1].Steps = append(r.Data.Rows[n-1].Steps, point)
				}
				if inMonth {
					d.Points += delta
					r.Points += delta
					r.Pairs++
					d.Pairs++
					r.Days[len(r.Days)-1] = d
				}
			}
		}
		if !other && s.w.Used != nil {
			peak = math.Max(peak, *s.w.Used)
			prev = s
		}
	}
	days := time.Date(now.Year(), now.Month()+1, 0, 12, 0, 0, 0, now.Location()).Day()
	r.Estimate = r.Points * 7 / float64(days)
	sort.Slice(r.Days, func(i, j int) bool { return r.Days[i].Date > r.Days[j].Date })
	return r
}
func scan(home string, now time.Time) report {
	now = now.In(zone)
	start := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, zone)
	week := now.AddDate(0, 0, -7)
	if week.Before(start) {
		start = week
	}
	limit, _ := time.ParseInLocation("2006-01-02", since, zone)
	if start.Before(limit) {
		start = limit
	}
	return scanFrom(home, start, now)
}
func scanFrom(home string, start, now time.Time) report {
	var a []sample
	bad := 0
	for _, dir := range []string{"sessions", "archived_sessions"} {
		filepath.WalkDir(filepath.Join(home, dir), func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				if !os.IsNotExist(err) {
					bad++
				}
				return nil
			}
			if d.IsDir() || d.Type()&os.ModeSymlink != 0 {
				return nil
			}
			info, err := d.Info()
			if err != nil {
				bad++
				return nil
			}
			if info.ModTime().Before(start) {
				return nil
			}
			compressed := strings.HasSuffix(path, ".jsonl.zst")
			if !compressed && filepath.Ext(path) != ".jsonl" {
				return nil
			}
			f, err := os.Open(path)
			if err != nil {
				bad++
				return nil
			}
			var reader io.Reader = f
			if compressed {
				decoder, e := zstd.NewReader(f, zstd.WithDecoderConcurrency(1), zstd.WithDecoderMaxMemory(128<<20))
				if e != nil {
					f.Close()
					bad++
					return nil
				}
				defer decoder.Close()
				reader = decoder
			}
			rows, n := read(reader, start, now)
			f.Close()
			bad += n
			a = append(a, rows...)
			return nil
		})
	}
	r := summarize(a, now)
	r.Skipped = bad
	return r
}
