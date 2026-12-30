// イレブン・オデッセイの Windows 版。Windows に入っている WebView2 の画面で、EXE の中のゲームを動かす。
package main

import (
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

const title = "イレブン・オデッセイ"
const runtimeURL = "https://developer.microsoft.com/ja-jp/microsoft-edge/webview2/"

var (
	user32  = windows.NewLazySystemDLL("user32.dll")
	find    = user32.NewProc("FindWindowW")
	show    = user32.NewProc("ShowWindow")
	front   = user32.NewProc("SetForegroundWindow")
	getLong = user32.NewProc("GetWindowLongPtrW")
	setLong = user32.NewProc("SetWindowLongPtrW")
	getPos  = user32.NewProc("GetWindowPlacement")
	setPos  = user32.NewProc("SetWindowPlacement")
	move    = user32.NewProc("SetWindowPos")
	monitor = user32.NewProc("MonitorFromWindow")
	monInfo = user32.NewProc("GetMonitorInfoW")
	metric  = user32.NewProc("GetSystemMetrics")
)

func u16(s string) *uint16 { p, _ := windows.UTF16PtrFromString(s); return p }

func say(text string, flags uint32) int32 {
	r, _ := windows.MessageBox(0, u16(text), u16(title), flags)
	return r
}

func open(url string) {
	_ = windows.ShellExecute(0, u16("open"), u16(url), nil, nil, windows.SW_SHOWNORMAL)
}

func fail(text string) {
	say(text, windows.MB_OK|windows.MB_ICONERROR)
	os.Exit(1)
}

type rect struct{ l, t, r, b int32 }

// 枠を外して画面いっぱいに広げる。もう一度呼ぶと元に戻す
type full struct {
	on    bool
	style uintptr
	place [44]byte
}

func (f *full) flip(h uintptr) bool {
	const gwlStyle = ^uintptr(15) // -16
	const overlapped = 0x00CF0000
	if f.on {
		setLong.Call(h, gwlStyle, f.style)
		setPos.Call(h, uintptr(unsafe.Pointer(&f.place[0])))
		move.Call(h, 0, 0, 0, 0, 0, 0x0001|0x0002|0x0004|0x0020)
		f.on = false
		return false
	}
	mi := struct {
		size      uint32
		all, work rect
		flags     uint32
	}{size: 40}
	m, _, _ := monitor.Call(h, 2)
	if ok, _, _ := monInfo.Call(m, uintptr(unsafe.Pointer(&mi))); ok == 0 {
		return false
	}
	*(*uint32)(unsafe.Pointer(&f.place[0])) = 44
	getPos.Call(h, uintptr(unsafe.Pointer(&f.place[0])))
	f.style, _, _ = getLong.Call(h, gwlStyle)
	setLong.Call(h, gwlStyle, f.style&^overlapped)
	move.Call(h, 0, uintptr(mi.all.l), uintptr(mi.all.t), uintptr(mi.all.r-mi.all.l), uintptr(mi.all.b-mi.all.t), 0x0004|0x0020)
	f.on = true
	return true
}

func main() {
	// 2つ目を開いたら、先に開いている方を前に出す（同じセーブを取り合わないように）
	only, err := windows.CreateMutex(nil, false, u16("Local\\ElevenOdyssey"))
	if err == windows.ERROR_ALREADY_EXISTS {
		if h, _, _ := find.Call(0, uintptr(unsafe.Pointer(u16(title)))); h != 0 {
			show.Call(h, 9)
			front.Call(h)
		}
		return
	}
	exe, err := os.Executable()
	if err != nil {
		fail("ゲームを開けませんでした。\n" + err.Error())
	}
	g, err := load(exe)
	if err != nil {
		fail("ファイルが壊れているようです。もう一度ダウンロードしてください。\n" + err.Error())
	}
	base, err := os.UserCacheDir() // C:\Users\（名前）\AppData\Local
	if err != nil {
		fail("セーブの置き場所が見つかりませんでした。\n" + err.Error())
	}
	dir := filepath.Join(base, "ElevenOdyssey")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		fail("セーブの置き場所を作れませんでした。\n" + err.Error())
	}
	l, err := listen(dir)
	if err != nil {
		fail("ゲームの準備ができませんでした。パソコンを再起動してから、もう一度開いてください。\n" + err.Error())
	}

	if v, err := webviewloader.GetInstalledVersion(); err != nil || v == "" {
		if say("画面を出すための Microsoft の無料の部品（WebView2）が入っていません。\n配布ページを開きますか？\n\n「エバーグリーン ブートストラップ」を入れてから、もう一度このゲームを開いてください。", windows.MB_YESNO|windows.MB_ICONINFORMATION) == 6 {
			open(runtimeURL)
		}
		return
	}
	go func() { _ = http.Serve(l, g.handler(l.Addr().String(), startUpdate(g, exe, dir))) }()
	sw, _, _ := metric.Call(0)
	sh, _, _ := metric.Call(1)
	w := uint(sw) * 8 / 10
	if h := uint(sh) * 8 / 10; w*9/16 > h {
		w = h * 16 / 9
	}
	v := webview2.NewWithOptions(webview2.WebViewOptions{DataPath: filepath.Join(dir, "data"), AutoFocus: true, WindowOptions: webview2.WindowOptions{Title: title, Width: w, Height: w * 9 / 16, IconId: 1, Center: true}})
	if v == nil {
		fail("画面を開けませんでした。パソコンを再起動してから、もう一度開いてください。")
	}
	f := &full{}
	_ = v.Bind("winFull", func() bool { return f.flip(uintptr(v.Window())) })
	_ = v.Bind("winUpdate", func() { open(g.Site + "/?win") })
	again := false // 窓を閉じる時と同じ手順で終わり、セーブを書き終えさせる
	_ = v.Bind("winRestart", func() { again = true; v.Destroy() })
	v.SetSize(640, 360, webview2.HintMin)
	v.Navigate("http://" + l.Addr().String() + "/")
	v.Run()
	if again { // 入れ替えた新しい版を開く。セーブと「2つ目」の印は先に手放す
		l.Close()
		_ = windows.CloseHandle(only)
		if err := exec.Command(exe).Start(); err != nil {
			fail("新しい版を開けませんでした。もう一度ゲームを開いてください。\n" + err.Error())
		}
	}
}
