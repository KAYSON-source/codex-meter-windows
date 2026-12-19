package main

import (
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
)

type testJoin func(*http.Request) (*http.Response, error)

func (f testJoin) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestJoinFailures(t *testing.T) {
	old := http.DefaultTransport
	defer func() { http.DefaultTransport = old }()
	body := fmt.Sprintf(`{"Slot":2,"Write":"%s","View":"%s"}`, strings.Repeat("x", 43), strings.Repeat("y", 43))
	for _, test := range []struct {
		code int
		body string
		disk bool
		want string
	}{
		{0, "", false, "DNS"}, {403, "", false, "403"}, {200, "html", false, "不完整"}, {200, body, true, "无法保存"}, {200, body, false, ""},
	} {
		http.DefaultTransport = testJoin(func(*http.Request) (*http.Response, error) {
			if test.code == 0 {
				return nil, &net.DNSError{Err: "test"}
			}
			return &http.Response{StatusCode: test.code, Body: io.NopCloser(strings.NewReader(test.body))}, nil
		})
		saved := false
		err := joinMember("2", "test", func(p pairing) error {
			if test.disk {
				return errors.New("disk")
			}
			saved = p.Slot == 2
			return nil
		})
		if test.want == "" {
			if err != nil || !saved {
				t.Fatal("recovery failed")
			}
		} else if err == nil || !strings.Contains(err.Error(), test.want) || saved {
			t.Fatal("unexpected join outcome", test.code, err)
		}
	}
}
