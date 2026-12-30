// 新しい版が公開されていたら、裏で受け取って確かめ、この EXE を入れ替える。次に開いた時から新しい版になる。
package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"time"
)

const maxSize = 40 << 20

type updater struct {
	State string        // latest：最新　ready：入れ替えた　manual：自分では入れ替えられない　offline：確かめられない
	done  chan struct{} // 終わると閉じる
}

type release struct {
	V    string `json:"v"`
	Size int64  `json:"size"`
	Sum  string `json:"sha256"`
}

// 前の版の置き場所。開いたままの EXE は消せないので、よけておいて次に開いた時に消す
func oldPath(dir string) string { return filepath.Join(dir, "old.exe") }

func startUpdate(g *game, exe, dir string) *updater {
	u := &updater{done: make(chan struct{})}
	go func() {
		defer close(u.done)
		for i := 0; i < 10; i++ { // 開き直した直後は、前の版がまだ終わりきっていないことがある
			a, b := os.Remove(oldPath(dir)), os.Remove(exe+".old")
			if (a == nil || os.IsNotExist(a)) && (b == nil || os.IsNotExist(b)) {
				break
			}
			time.Sleep(time.Second)
		}
		u.State = g.update(exe, dir)
	}()
	return u
}

func (g *game) update(exe, dir string) string {
	site, err := url.Parse(g.Site)
	if err != nil {
		return "offline"
	}
	c := &http.Client{Timeout: 10 * time.Minute, CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if r.URL.Host != site.Host || r.URL.Scheme != site.Scheme || len(via) > 3 {
			return errors.New("ほかの場所へは行かない")
		}
		return nil
	}}
	b, err := get(c, g.Site+"/version.json", 4096)
	if err != nil {
		return "offline"
	}
	var n release
	if json.Unmarshal(b, &n) != nil || n.V == "" {
		return "offline"
	}
	if n.V == g.V {
		return "latest"
	}
	if n.Size <= 0 || n.Size > maxSize || len(n.Sum) != 64 {
		return "manual"
	}
	// 受け取る前に、EXE の隣へ書けるかを確かめる
	fresh := exe + ".new"
	f, err := os.Create(fresh)
	if err != nil {
		return "manual"
	}
	defer os.Remove(fresh)
	b, err = get(c, g.Site+"/download/ElevenOdyssey.exe?v="+url.QueryEscape(n.V), n.Size)
	if err != nil {
		f.Close()
		return "offline"
	}
	if sum := sha256.Sum256(b); hex.EncodeToString(sum[:]) != n.Sum { // 公開先の入れ替え中など。次に開いた時にやり直す
		f.Close()
		return "offline"
	}
	_, err = f.Write(b)
	if e := f.Sync(); err == nil {
		err = e
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return "manual"
	}
	if t, err := load(fresh); err != nil || t.V != n.V || t.Site != g.Site { // 中身も最後まで読めること
		return "manual"
	}
	if err := swap(exe, fresh, dir); err != nil {
		return "manual"
	}
	return "ready"
}

// 今の EXE をよけてから、新しい方を同じ名前で置く。だめなら元に戻す
func swap(exe, fresh, dir string) error {
	old := oldPath(dir)
	if os.Rename(exe, old) != nil { // 別のドライブにある時は、隣へよける
		old = exe + ".old"
		if err := os.Rename(exe, old); err != nil {
			return err
		}
	}
	err := os.Rename(fresh, exe)
	for i := 0; err != nil && i < 10; i++ { // ウイルス対策ソフトが調べている間は待つ
		time.Sleep(300 * time.Millisecond)
		err = os.Rename(fresh, exe)
	}
	if err != nil {
		if back := os.Rename(old, exe); back != nil {
			return errors.Join(err, back)
		}
	}
	return err
}

func get(c *http.Client, u string, max int64) ([]byte, error) {
	r, err := c.Get(u)
	if err != nil {
		return nil, err
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return nil, fmt.Errorf("%s", r.Status)
	}
	b, err := io.ReadAll(io.LimitReader(r.Body, max+1))
	if err == nil && int64(len(b)) > max {
		err = errors.New("大きすぎる")
	}
	return b, err
}

// 画面からの問い合わせ。更新の確認が終わるまで待って答える
func (u *updater) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	select {
	case <-u.done:
	case <-r.Context().Done():
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(map[string]string{"state": u.State})
}
