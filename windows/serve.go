// ゲームの中身は、この EXE の後ろに付いた ZIP から読む（scripts/pack-windows.ts が付ける）。
package main

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// 作った時のソースの印。テストで、EXE が古いままになっていないかを確かめる
var srcHash = "dev"

type about struct {
	Site string `json:"site"`
	V    string `json:"v"`
}

type game struct {
	about
	files map[string][]byte
}

func load(exe string) (*game, error) {
	z, err := zip.OpenReader(exe)
	if err != nil {
		return nil, err
	}
	defer z.Close()
	g := &game{files: map[string][]byte{}}
	for _, f := range z.File {
		r, err := f.Open()
		if err != nil {
			return nil, err
		}
		b, err := io.ReadAll(r) // CRC もここで確かめられる
		r.Close()
		if err != nil {
			return nil, err
		}
		g.files[f.Name] = b
	}
	if err := json.Unmarshal(g.files["windows.json"], &g.about); err != nil {
		return nil, err
	}
	html, ok := g.files["index.html"]
	if !ok {
		return nil, fmt.Errorf("index.html がありません")
	}
	info, _ := json.Marshal(g.about)
	g.files["index.html"] = bytes.Replace(html, []byte("<head>"), []byte("<head><script>window.__WIN__="+string(info)+"</script>"), 1)
	return g, nil
}

// Windows の設定に左右されないよう、種類は自分で決める
var kinds = map[string]string{".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".mp3": "audio/mpeg"}

func (g *game) handler(host string, u *updater) http.Handler {
	site, _ := url.Parse(g.Site)
	out := &httputil.ReverseProxy{Rewrite: func(r *httputil.ProxyRequest) {
		r.SetURL(site)
		r.Out.Host = site.Host
		r.Out.Header.Set("Origin", g.Site)
		r.Out.Header.Del("Referer")
		r.Out.Header.Del("Cookie")
	}}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// このパソコンで開いたゲームの画面からだけ受け付ける
		if r.Host != host || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != "http://"+host) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		if r.URL.Path == "/update" {
			u.ServeHTTP(w, r)
			return
		}
		// オンライン対戦の待ち合わせだけは公開先へつなぐ
		if strings.HasPrefix(r.URL.Path, "/api/room/") {
			out.ServeHTTP(w, r)
			return
		}
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if name == "" {
			name = "index.html"
		}
		b, ok := g.files[name]
		if !ok {
			http.NotFound(w, r)
			return
		}
		k := kinds[path.Ext(name)]
		if k == "" {
			k = "application/octet-stream"
		}
		w.Header().Set("Content-Type", k)
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Launcher", srcHash)
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(b))
	})
}

// セーブはポート番号ごとに分かれるので、最初に決めた番号をずっと使う
func listen(dir string) (net.Listener, error) {
	memo := filepath.Join(dir, "port.txt")
	if b, err := os.ReadFile(memo); err == nil {
		if n, err := strconv.Atoi(strings.TrimSpace(string(b))); err == nil && n > 1024 && n < 65536 {
			return net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", n))
		}
	}
	var last error
	for n := 41107; n < 41147; n++ {
		l, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", n))
		if err != nil {
			last = err
			continue
		}
		if err := os.WriteFile(memo, []byte(strconv.Itoa(n)), 0o600); err != nil {
			l.Close()
			return nil, err
		}
		return l, nil
	}
	return nil, last
}
