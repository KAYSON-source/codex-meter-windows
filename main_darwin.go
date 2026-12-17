package main

import (
	"log"
	"os"
	"path/filepath"
	"time"
)

func main() {
	home := os.Getenv("CODEX_HOME")
	if home == "" {
		u, err := os.UserHomeDir()
		if err != nil {
			log.Fatal(err)
		}
		home = filepath.Join(u, ".codex")
	}
	if err := page.Execute(os.Stdout, scan(home, time.Now())); err != nil {
		log.Fatal(err)
	}
}
