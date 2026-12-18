package main

import "testing"

func TestInstallID(t *testing.T) {
	dir := t.TempDir()
	a, err := deviceID(dir)
	if err != nil || len(a) != 32 {
		t.Fatal(err)
	}
	b, err := deviceID(dir)
	if err != nil || a != b {
		t.Fatal("ID changed")
	}
	c, err := deviceID(t.TempDir())
	if err != nil || c == a {
		t.Fatal("ID reused")
	}
}
