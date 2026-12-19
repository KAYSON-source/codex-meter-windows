package main

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"fmt"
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
	Total  int64 `json:"total_tokens"`
	Input  int64 `json:"input_tokens"`
	Cached int64 `json:"cached_input_tokens"`
	Output int64 `json:"output_tokens"`
	Reason int64 `json:"reasoning_output_tokens"`
}
type window struct {
	Used    *float64 `json:"used_percent"`
	Minutes int      `json:"window_minutes"`
	Reset   int64    `json:"resets_at"`
}
type event struct {
	Time    time.Time `json:"timestamp"`
	Payload struct {
		Type  string `json:"type"`
		Model string `json:"model"`
		Speed string `json:"speed"`
		Tier  string `json:"service_tier"`
		Info  *struct {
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
	at           time.Time
	count        int64
	usage        tokens
	model, speed string
	plan         string
	w            window
}
type totals struct {
	Fresh, Cached, Output, Reason, Unknown, Assumed, Fast, Tokens int64
	Weight, Credits                                               float64
}
type day struct {
	Date string
	totals
}
type report struct {
	Notice                                                            string
	Pending                                                           bool
	Official                                                          string
	Device                                                            string
	Choices                                                           []choice
	Member, BoardURL, Sync, Start, Month, Updated, Stamp, Reset, Plan string
	Data                                                              summary
	Days                                                              []day
	totals
	Used, Week, WeekCredits            float64
	Skipped                            int
	Mixed                              bool
	PersonalWeek, PersonalMonth, Check string
	Models                             map[string]*totals
}

var rates = map[string][3]float64{
	"gpt-6.3-astra": {200, 10, 1000}, "gpt-6.2-astra": {200, 10, 1000},
	"gpt-6.2-sol": {50, 2.5, 250}, "gpt-6.1-sol": {50, 2.5, 250}, "gpt-6.1-terra": {25, 1.25, 125},
	"gpt-6-astra": {250, 25, 1250}, "gpt-6-sol": {50, 5, 250}, "gpt-6-luna": {2.5, .25, 12.5},
	"gpt-5.6-sol": {125, 12.5, 750}, "gpt-5.6-terra": {50, 5, 300}, "gpt-5.6-luna": {5, .5, 30},
	"gpt-5.3-codex": {43.75, 4.375, 350}, "gpt-5.2": {43.75, 4.375, 350},
}

func (s sample) weight() (v totals) {
	u := s.usage
	v.Tokens = s.count
	if u.Input < 0 || u.Cached < 0 || u.Output < 0 || u.Cached > u.Input || u.Input+u.Output != s.count || u.Reason < 0 || u.Reason > u.Output {
		v.Unknown = s.count
		return
	}
	v.Fresh = u.Input - u.Cached
	v.Cached = u.Cached
	v.Output = u.Output
	v.Reason = u.Reason
	price, ok := rates[s.model]
	if !ok {
		v.Unknown = s.count
		return
	}
	// Credits and the subscription use distinct bases. Keep the account
	// snapshots untouched. See https://learn.chatgpt.com/docs/pricing
	base := (float64(v.Fresh)*price[0] + float64(v.Cached)*price[1] + float64(v.Output)*price[2]) / 1e6
	creditSpeed, planSpeed := 1., 1.
	switch strings.ToLower(s.speed) {
	case "fast", "priority":
		creditSpeed, planSpeed = 2, 2
		switch s.model {
		case "gpt-6.1-terra", "gpt-6-astra", "gpt-6-sol", "gpt-6-luna":
			planSpeed = 2.5
		}
		v.Fast = 1
	case "ultrafast":
		switch s.model {
		case "gpt-6.2-astra", "gpt-6.2-sol":
			creditSpeed, planSpeed = 6, 6
			if s.at.Before(time.Date(2027, 3, 1, 8, 0, 0, 0, time.UTC)) {
				creditSpeed = 3
			}
		case "gpt-6-astra", "gpt-6.1-sol":
			creditSpeed, planSpeed = 6, 8
		default:
			v.Unknown = s.count
			return
		}
		v.Fast = 1
	case "default", "standard":
	case "":
		v.Assumed = 1
	default:
		v.Unknown = s.count
		return
	}
	v.Credits = base * creditSpeed
	v.Weight = base * planSpeed
	// Approximation from relative included usage, not an official token price.
	if s.model == "gpt-6.3-astra" && (s.plan == "plus" || strings.HasPrefix(s.plan, "pro")) {
		v.Weight /= 3
	}

	return
}
func (t *totals) add(v totals) {
	t.Fresh += v.Fresh
	t.Cached += v.Cached
	t.Output += v.Output
	t.Reason += v.Reason
	t.Unknown += v.Unknown
	t.Tokens += v.Tokens
	t.Weight += v.Weight
	t.Credits += v.Credits
	t.Assumed += v.Assumed
	t.Fast += v.Fast
}
func read(r io.Reader, start, now time.Time) (out []sample, bad int) {
	b := bufio.NewReader(r)
	var total int64
	var model, speed string
	for {
		line, err := b.ReadBytes('\n')
		if bytes.Contains(line, []byte(`"turn_context"`)) {
			var ctx struct {
				Type    string
				Payload struct {
					Model, Speed string
					Tier         string `json:"service_tier"`
				}
			}
			if json.Unmarshal(line, &ctx) == nil && ctx.Type == "turn_context" {
				model = ctx.Payload.Model
				speed = ctx.Payload.Speed
				if speed == "" {
					speed = ctx.Payload.Tier
				}
			}
		}
		if bytes.Contains(line, []byte(`"token_count"`)) {
			var e event
			if json.Unmarshal(line, &e) != nil {
				bad++
			} else if e.Payload.Type == "token_count" {
				p := e.Payload
				var n int64
				var usage tokens
				if p.Info != nil && p.Info.Total.Total > total {
					usage = p.Info.Last
					n = usage.Total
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
					m, sp := model, speed
					if p.Model != "" {
						m = p.Model
					}
					if p.Speed != "" {
						sp = p.Speed
					} else if p.Tier != "" {
						sp = p.Tier
					}
					out = append(out, sample{at: e.Time.In(now.Location()), count: n, usage: usage, model: m, speed: sp, plan: p.Rate.Plan, w: w})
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
func eventID(s sample) string {
	sum := sha256.Sum256([]byte(fmt.Sprint(s.at.UnixNano(), "/", s.count, "/", s.usage)))
	return fmt.Sprintf("%x", sum[:16])
}
func summarize(a []sample, now time.Time) report {
	sort.SliceStable(a, func(i, j int) bool { return a[i].at.Before(a[j].at) })
	r := report{Month: now.Format("2006 年 01 月"), Updated: now.Format("01-02 15:04")}
	r.Models = map[string]*totals{}
	r.Data.Version = 8
	month := now.Format("2006-01")
	r.Start = max(month+"-01", since)
	r.PersonalWeek = "—"
	r.PersonalMonth = "—"
	r.Check = "需同步到三人看板后核对"
	for _, s := range a {
		if s.w.Used == nil {
			continue
		}
		r.Plan = s.plan
		r.Used = *s.w.Used
		r.Data.Reset = s.w.Reset
		r.Data.Stamp = s.at.Unix()
		r.Data.Used = r.Used
		r.Stamp = s.at.Format("01-02 15:04")
		r.Reset = time.Unix(s.w.Reset, 0).In(now.Location()).Format("01-02 15:04")
	}
	r.Data.Plan = r.Plan
	var prev sample
	var latest int64
	seen := map[string]bool{}
	for _, s := range a {
		if s.plan != "" && s.plan != r.Plan {
			r.Mixed = true
			prev = sample{}
			continue
		}
		if s.w.Used == nil && prev.w.Used != nil && prev.w.Reset > s.at.Unix() {
			s.w = prev.w
		}
		if s.w.Used == nil {
			continue
		}
		prev = s
		if s.count > 0 {
			key := eventID(s)
			if seen[key] {
				continue
			}
			seen[key] = true
		}
		if absReset(latest, s.w.Reset) > 5 {
			latest = s.w.Reset
		}
		t := s.at.Unix() / 300 * 300
		n := len(r.Data.Bins)
		if n == 0 || r.Data.Bins[n-1].Time != t || r.Data.Bins[n-1].Reset != latest {
			r.Data.Bins = append(r.Data.Bins, bucket{First: s.at.Unix(), Time: t, Reset: latest, Lo: *s.w.Used, Hi: *s.w.Used})
			n++
		}
		b := &r.Data.Bins[n-1]
		b.Last = s.at.Unix()
		b.Hi = math.Max(b.Hi, *s.w.Used)
		if s.count <= 0 {
			continue
		}
		if s.plan == "" {
			s.plan = r.Plan
		}
		v := s.weight()
		b.Events = append(b.Events, usageEvent{eventID(s), s.model, strings.ToLower(s.speed), s.usage.Input, s.usage.Cached, s.usage.Output, s.usage.Reason, s.count})
		b.Weight += v.Weight
		b.Credits += v.Credits
		if v.Unknown > 0 {
			b.Unknown = true
		}
		if absReset(s.w.Reset, r.Data.Reset) <= 5 && r.Data.Reset > now.Unix() {
			r.Week += v.Weight
			r.WeekCredits += v.Credits
		}
		if s.at.Format("2006-01") != month {
			continue
		}
		r.totals.add(v)
		if s.model == "" {
			s.model = "未记录"
		}
		if r.Models[s.model] == nil {
			r.Models[s.model] = &totals{}
		}
		r.Models[s.model].add(v)
		date := s.at.Format("01-02")
		if len(r.Days) == 0 || r.Days[len(r.Days)-1].Date != date {
			r.Days = append(r.Days, day{Date: date})
		}
		r.Days[len(r.Days)-1].add(v)
	}
	for i := range r.Data.Bins {
		b := &r.Data.Bins[i]
		b.Credits = math.Round(b.Credits*1e6) / 1e6
		b.Weight = math.Round(b.Weight*1e6) / 1e6
	}
	sort.Slice(r.Days, func(i, j int) bool { return r.Days[i].Date > r.Days[j].Date })
	return r
}
func absReset(a, b int64) float64 { return math.Abs(float64(a - b)) }
func scan(home string, now time.Time) report {
	start, _ := time.ParseInLocation("2006-01-02", since, zone)
	return scanFrom(home, start, now.In(zone))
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
	r.Data.Partial = bad > 0
	return r
}
