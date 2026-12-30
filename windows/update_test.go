package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func fake(site, v string) []byte {
	b := bytes.NewBufferString("MZ")
	z := zip.NewWriter(b)
	z.SetOffset(2)
	for n, s := range map[string]string{"windows.json": `{"site":"` + site + `","v":"` + v + `"}`, "index.html": "<head>" + v} {
		w, _ := z.Create(n)
		_, _ = w.Write([]byte(s))
	}
	z.Close()
	return b.Bytes()
}

func TestUpdate(t *testing.T) {
	var info release
	var file []byte
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/version.json" {
			_ = json.NewEncoder(w).Encode(info)
		} else if file == nil {
			http.Redirect(w, r, "http://localhost:1/x", http.StatusFound)
		} else {
			_, _ = w.Write(file)
		}
	}))
	defer s.Close()
	good := fake(s.URL, "new")
	other := fake("http://example.invalid", "new")
	cut := good[:len(good)-30]
	about := func(b []byte, v string) release {
		h := sha256.Sum256(b)
		return release{V: v, Size: int64(len(b)), Sum: hex.EncodeToString(h[:])}
	}
	for _, c := range []struct {
		name, want string
		info       release
		file       []byte
		swapped    bool
	}{
		{"新しい版", "ready", about(good, "new"), good, true},
		{"同じ版", "latest", about(good, "old"), good, false},
		{"途中で切れた", "offline", about(good, "new"), cut, false},
		{"壊れたまま公開された", "manual", about(cut, "new"), cut, false},
		{"ちがう公開先の物", "manual", about(other, "new"), other, false},
		{"ほかの場所へ飛ばされる", "offline", about(good, "new"), nil, false},
		{"印がない", "manual", release{V: "new", Size: 10}, good, false},
	} {
		info, file = c.info, c.file
		dir := t.TempDir()
		exe := filepath.Join(dir, "game.exe")
		was := fake(s.URL, "old")
		_ = os.WriteFile(exe, was, 0o700)
		g, err := load(exe)
		if err != nil {
			t.Fatal(err)
		}
		u := startUpdate(g, exe, dir)
		<-u.done
		now, _ := os.ReadFile(exe)
		if u.State != c.want || bytes.Equal(now, was) == c.swapped || (c.swapped && !bytes.Equal(now, good)) {
			t.Errorf("%s: %s（%s のはず）", c.name, u.State, c.want)
		}
		if _, err := os.Stat(exe + ".new"); err == nil {
			t.Errorf("%s: 途中のファイルが残った", c.name)
		}
	}
	// 公開先につながらない時も、そのまま遊べる
	dir := t.TempDir()
	exe := filepath.Join(dir, "game.exe")
	_ = os.WriteFile(exe, fake("http://127.0.0.1:1", "old"), 0o700)
	g, _ := load(exe)
	if s := g.update(exe, dir); s != "offline" {
		t.Error(s)
	}
}
