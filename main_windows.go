package main

import (
	"crypto/rand"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"sync/atomic"
	"time"
)

func main() {
	if len(os.Args) == 2 {
		if err := pair(os.Args[1]); err != nil {
			log.Fatal(err)
		}
	}
	home := os.Getenv("CODEX_HOME")
	if home == "" {
		u, err := os.UserHomeDir()
		if err != nil {
			log.Fatal(err)
		}
		home = filepath.Join(u, ".codex")
	}
	l, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	var id [16]byte
	if _, err = rand.Read(id[:]); err != nil {
		log.Fatal(err)
	}
	path := fmt.Sprintf("/%x", id)
	url := "http://" + l.Addr().String() + path
	var last atomic.Int64
	last.Store(time.Now().Unix())
	var mu sync.Mutex
	var cache report
	var updated time.Time
	server := http.Server{ReadHeaderTimeout: 5 * time.Second, Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if (r.Method != "GET" && r.Method != "POST") || r.URL.Path != path || r.Host != l.Addr().String() {
			http.NotFound(w, r)
			return
		}
		last.Store(time.Now().Unix())
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		mu.Lock()
		defer mu.Unlock()
		if r.Method == "POST" {
			if r.Header.Get("Origin") != "http://"+r.Host {
				http.Error(w, "Forbidden", 403)
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, 256)
			if selectRole(r.PostFormValue("role")) != nil {
				http.Error(w, "无法切换成员，请返回检查网络后重试。", 502)
				return
			}
			updated = time.Time{}
			http.Redirect(w, r, path, http.StatusSeeOther)
			return
		}
		if time.Since(updated) > 5*time.Second {
			cache = scan(home, time.Now())
			publish(&cache)
			updated = time.Now()
		}
		page.Execute(w, cache)
	})}
	go func() {
		for range time.Tick(15 * time.Second) {
			if time.Now().Unix()-last.Load() > 210 {
				server.Close()
				return
			}
		}
	}()
	fmt.Println("Codex Meter | Local dashboard\n", url, "\nKeep this window open. Close it to quit.")
	exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url).Start()
	server.Serve(l)
}
