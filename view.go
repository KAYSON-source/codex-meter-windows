package main

import (
	_ "embed"
	"html/template"
)

//go:embed index.html
var html string
var page = template.Must(template.New("meter").Parse(html))
