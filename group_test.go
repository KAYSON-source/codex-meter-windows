package main

import (
	"bytes"
	"runtime"
	"strings"
	"testing"
)

func TestSelectMember(t *testing.T) {
	var b bytes.Buffer
	r := report{Choices: []choice{{1, "One"}, {2, "Two"}, {3, "Three"}}}
	if err := page.Execute(&b, r); err != nil {
		t.Fatal(err)
	}
	action := "meter://choose/3"
	if runtime.GOOS != "darwin" {
		action = `value="3"`
	}
	if !strings.Contains(b.String(), action) || !strings.Contains(b.String(), "Three") {
		t.Fatal("missing choice")
	}
	if selectRole("0") == nil {
		t.Fatal("invalid slot")
	}
}

func TestSelectedUserVisible(t *testing.T) {
	var b bytes.Buffer
	r := report{Member: "Two", Choices: []choice{{1, "One"}, {2, "Two"}, {3, "Three"}}, Sync: "uploaded", BoardURL: "https://example.org/#device-abcdef12"}
	if err := page.Execute(&b, r); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"你是哪位用户？", "One", "✓ Two", "Three", "uploaded", "查看三人总览", "device-abcdef12"} {
		if !strings.Contains(b.String(), want) {
			t.Fatal(want)
		}
	}
}
