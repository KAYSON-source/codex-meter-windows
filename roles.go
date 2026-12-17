package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"time"
)

type group struct {
	Names  []string
	Invite string
}
type choice struct {
	ID   int
	Name string
}

func readGroup() group {
	exe, e := os.Executable()
	if e != nil {
		return group{}
	}
	var b []byte
	if runtime.GOOS == "darwin" {
		b, _ = os.ReadFile(filepath.Join(filepath.Dir(exe), "..", "Resources", "group.json"))
	} else {
		f, e := os.Open(exe)
		if e != nil {
			return group{}
		}
		defer f.Close()
		b = make([]byte, 1024)
		if _, e = f.Seek(-1024, io.SeekEnd); e != nil {
			return group{}
		}
		if _, e = io.ReadFull(f, b); e != nil {
			return group{}
		}
	}
	var g group
	if json.Unmarshal(b, &g) != nil || len(g.Invite) != 43 || len(g.Names) != 3 {
		return group{}
	}
	return g
}
func selectRole(id string) error {
	g := readGroup()
	if len(g.Names) != 3 || (id != "1" && id != "2" && id != "3") {
		return errors.New("invalid role")
	}
	req, _ := http.NewRequest("POST", board+"/api/join/"+id, nil)
	req.Header.Set("Authorization", "Bearer "+g.Invite)
	client := http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	var p pairing
	if res.StatusCode != 200 || json.NewDecoder(io.LimitReader(res.Body, 1024)).Decode(&p) != nil || fmt.Sprint(p.Slot) != id || len(p.View) != 43 || len(p.Write) != 43 {
		return errors.New("join failed")
	}
	return save(p)
}
func decorate(r *report) {
	g := readGroup()
	for i, n := range g.Names {
		r.Choices = append(r.Choices, choice{i + 1, n})
	}
	if p, e := load(location()); e == nil {
		r.BoardURL = fmt.Sprintf("%s/#%s.%d", board, p.View, p.Slot)
		if len(g.Names) == 3 {
			r.Member = g.Names[p.Slot-1]
		}
	}
}
