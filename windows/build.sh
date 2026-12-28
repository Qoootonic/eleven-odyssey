#!/bin/sh
# Windows 版の入れ物（launcher.exe）を作り直す。windows/ の中のプログラムやアイコンを変えた時だけ実行する。
# 必要な物：Go と、go install github.com/tc-hib/go-winres@latest
set -e
cd "$(dirname "$0")"
PATH="$PATH:$(go env GOPATH)/bin"
go-winres make --in winres/winres.json --out rsrc --arch amd64
H=$(node ../scripts/pack-windows.ts hash)
GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -H windowsgui -X main.srcHash=src:$H" -o launcher.exe .
rm -f rsrc_windows_amd64.syso
ls -l launcher.exe
