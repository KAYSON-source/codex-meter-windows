package main

import (
	"log"
	"os"
	"path/filepath"
	"time"
)

func main() {
	if len(os.Args) == 3 && os.Args[1] == "--role" {
		if selectRole(os.Args[2]) != nil {
			os.Exit(1)
		}
		return
	}
	force := len(os.Args) == 2 && os.Args[1] == "--sync"
	if len(os.Args) == 2 && !force {
		if err := pair(os.Args[1]); err != nil {
			log.Fatal(err)
		}
		return
	}
	home := os.Getenv("CODEX_HOME")
	if home == "" {
		u, err := os.UserHomeDir()
		if err != nil {
			log.Fatal(err)
		}
		home = filepath.Join(u, ".codex")
	}
	r := scan(home, time.Now())
	publish(&r, force)
	importOfficial(&r, home)
	if err := page.Execute(os.Stdout, r); err != nil {
		log.Fatal(err)
	}
}
