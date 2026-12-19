package main

import "testing"

func TestManualProxy(t *testing.T) {
	host := "example.org"
	if dashboardProxy("127.0.0.1:12345", "example.org", host) != nil {
		t.Fatal("ignored bypass")
	}
	u := dashboardProxy("http=host:80;https=host:8080", "localhost", host)
	if u == nil || u.String() != "http://host:8080" {
		t.Fatal(u)
	}
	if dashboardProxy("http=host:80", "", host) != nil {
		t.Fatal("wrong scheme")
	}
}
