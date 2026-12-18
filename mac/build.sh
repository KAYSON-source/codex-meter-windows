#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist
out="$PWD/dist"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
app="$tmp/Codex Meter.app"
bin="$app/Contents/MacOS"
res="$app/Contents/Resources"
mkdir -p "$bin" "$res" "$tmp/Meter.iconset"
if [[ -n "${METER_GROUP:-}" ]]; then cp "$METER_GROUP" "$res/group.json"; fi
cp mac/Info.plist "$app/Contents/"
cp THIRD_PARTY_LICENSE.txt "$res/"
clang -fobjc-arc mac/Icon.m -framework Cocoa -o "$tmp/icon"
(cd "$tmp"; ./icon; iconutil -c icns Meter.iconset -o "$res/Meter.icns")
clang -fobjc-arc -arch x86_64 -arch arm64 -mmacosx-version-min=13.0 mac/App.m -framework Cocoa -framework WebKit -o "$bin/CodexMeter"
clang -fobjc-arc -arch x86_64 -arch arm64 -mmacosx-version-min=13.0 mac/ReadUsage.m -framework Foundation -framework Vision -framework CoreGraphics -o "$bin/meter-ocr"
codesign --force -s - "$bin/meter-ocr"
for arch in arm64 amd64; do
  CGO_ENABLED=0 GOARCH="$arch" go build -trimpath -ldflags="-s -w" -o "$tmp/$arch" .
done
lipo -create "$tmp/arm64" "$tmp/amd64" -output "$bin/meter-report"
codesign --force -s - "$bin/meter-report"
codesign --force -s - "$app"
codesign --verify --deep --strict "$app"
HOME="$tmp" CODEX_HOME="$tmp/empty" "$bin/meter-report" > "$tmp/test.html"
grep -q '未找到' "$tmp/test.html"
ditto -c -k --keepParent "$app" "$out/CodexMeter-macOS.zip"
