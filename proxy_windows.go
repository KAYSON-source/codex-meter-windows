package main

import (
	"net/http"
	"net/url"
	"os"
	"path"
	"strings"
	"syscall"
	"unsafe"
)

// Read the current user's manual Windows proxy for the dashboard only.
// Environment overrides and bypass lists take precedence. Never evaluate PAC scripts.
func init() {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.Proxy = func(req *http.Request) (*url.URL, error) {
		if req.URL.Scheme != "https" || req.URL.Hostname() != "codex-meter-trio.xmwhy66.workers.dev" || os.Getenv("HTTPS_PROXY") != "" || os.Getenv("NO_PROXY") != "" {
			return http.ProxyFromEnvironment(req)
		}
		proxy, bypass := windowsSettings()
		return dashboardProxy(proxy, bypass, req.URL.Hostname()), nil
	}
	http.DefaultTransport = tr
}
func windowsSettings() (string, string) {
	var info struct {
		Auto                  int32
		Script, Proxy, Bypass *uint16
	}
	proc := syscall.NewLazyDLL("winhttp.dll").NewProc("WinHttpGetIEProxyConfigForCurrentUser")
	if proc.Find() != nil {
		return "", ""
	}
	ok, _, _ := proc.Call(uintptr(unsafe.Pointer(&info)))
	if ok == 0 {
		return "", ""
	}
	free := syscall.NewLazyDLL("kernel32.dll").NewProc("GlobalFree")
	for _, p := range []*uint16{info.Script, info.Proxy, info.Bypass} {
		if p != nil {
			defer free.Call(uintptr(unsafe.Pointer(p)))
		}
	}
	read := func(p *uint16) string {
		if p == nil {
			return ""
		}
		n, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("lstrlenW").Call(uintptr(unsafe.Pointer(p)))
		if n > 32768 {
			return ""
		}
		return syscall.UTF16ToString(unsafe.Slice(p, int(n)))
	}
	return read(info.Proxy), read(info.Bypass)
}
func dashboardProxy(settings, bypass, host string) *url.URL {
	split := func(c rune) bool { return c == ';' || c == ' ' }
	for _, pattern := range strings.FieldsFunc(strings.ToLower(bypass), split) {
		if ok, _ := path.Match(pattern, host); ok {
			return nil
		}
	}
	for _, s := range strings.FieldsFunc(settings, split) {
		if k, v, ok := strings.Cut(s, "="); ok {
			if !strings.EqualFold(k, "https") {
				continue
			}
			s = v
		}
		if !strings.Contains(s, "://") {
			s = "http://" + s
		}
		u, e := url.Parse(s)
		if e == nil && u.Hostname() != "" && u.User == nil && (u.Scheme == "http" || u.Scheme == "https" || u.Scheme == "socks5") {
			return u
		}
	}
	return nil
}
