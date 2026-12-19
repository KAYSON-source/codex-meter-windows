package main

import (
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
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
	return joinMember(id, g.Invite, save)
}
func joinMember(id, invite string, store func(pairing) error) error {
	req, _ := http.NewRequest("POST", board+"/api/join/"+id, nil)
	req.Header.Set("Authorization", "Bearer "+invite)
	client := http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	res, err := client.Do(req)
	if err != nil {
		return connectionError(err)
	}
	defer res.Body.Close()
	var p pairing
	if res.StatusCode != 200 {
		return fmt.Errorf("小组服务返回 HTTP %d，请检查网络或重新下载小组版。", res.StatusCode)
	}
	valid := regexp.MustCompile("^[a-zA-Z0-9_-]{43}$")
	if json.NewDecoder(io.LimitReader(res.Body, 1024)).Decode(&p) != nil || fmt.Sprint(p.Slot) != id || !valid.MatchString(p.View) || !valid.MatchString(p.Write) {
		return errors.New("小组服务返回的数据不完整，请检查网络登录页或代理设置。")
	}
	if err := store(p); err != nil {
		return errors.New("配对已响应，但无法保存到本机。请检查用户配置文件夹权限及可用空间。")
	}
	return nil
}
func connectionError(err error) error {
	var dns *net.DNSError
	var cert *tls.CertificateVerificationError
	var network net.Error
	switch {
	case errors.As(err, &dns):
		return errors.New("无法解析服务地址，请检查 DNS 或网络连接。")
	case errors.As(err, &cert):
		return errors.New("无法验证服务器证书，请检查系统时间和网络设置。")
	case errors.As(err, &network) && network.Timeout():
		return errors.New("连接三人总览超时，请检查当前网络和代理设置。")
	}
	return errors.New("未能连接三人总览，请检查网络和系统代理设置。")
}
func decorate(r *report) {
	g := readGroup()
	for i, n := range g.Names {
		r.Choices = append(r.Choices, choice{i + 1, n})
	}
	if p, e := load(location()); e == nil {
		r.BoardURL = board + "/"
		if len(g.Names) == 3 {
			r.Member = g.Names[p.Slot-1]
		}
	}
}
