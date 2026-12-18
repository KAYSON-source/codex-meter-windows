package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"testing"
	"time"
)

func TestOfficial(t *testing.T) {
	d := t.TempDir()
	os.WriteFile(filepath.Join(d, "session_index.jsonl"), []byte("{\"id\":\"a\",\"thread_name\":\"A\"}\n{\"id\":\"b\",\"thread_name\":\"B\"}\n{\"id\":\"c\",\"thread_name\":\" B \"}\n"), 0600)
	rows := textRows("A 11.01% 0\nB 2%\nC 300%\n")
	m := matchRows(d, "test", rows)
	if len(m) != 1 || m[0].BP != 1101 || len(m[0].Key) != 32 {
		t.Fatal(m)
	}
	lines := []visualLine{{.62, .8, .02, "% of weekly limit"}, {.32, .82, .02, "> A"}, {.65, .82, .02, "11.01%"}, {.65, .88, .02, "3.5%"}, {.7, .4, .01, "99.9%"}}
	if x := visualRows(lines); len(x) != 1 || x["a"] != 1101 {
		t.Fatal(x)
	}
	if len(visualRows(lines[1:])) != 0 {
		t.Fatal("header missing")
	}
}
func TestLocalImage(t *testing.T) {
	file := os.Getenv("METER_TEST_PNG")
	if file == "" {
		t.Skip()
	}
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	lines, e := recognize(ctx, file)
	if e != nil {
		t.Fatal(e)
	}
	rows := visualRows(lines)
	home, _ := os.UserHomeDir()
	m := matchRows(filepath.Join(home, ".codex"), "test", rows)
	var values []int
	for _, v := range m {
		values = append(values, v.BP)
	}
	sort.Ints(values)
	t.Log("rows", len(rows), "matches", len(m), values)
	if fmt.Sprint(values) != os.Getenv("METER_EXPECT_BP") {
		t.Fatal("unexpected percentage")
	}
}
