package main

import (
	_ "embed"
	"html/template"
	"runtime"
)

//go:embed index.html
var html string
var page = template.Must(template.New("meter").Funcs(template.FuncMap{"mac": func() bool { return runtime.GOOS == "darwin" }}).Parse(html))
