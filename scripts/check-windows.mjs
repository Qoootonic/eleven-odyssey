// 本物の Windows で EXE を起動し、画面・全画面・セーブ・2つ目の起動・自動更新を確かめる（.github/workflows/windows.yml から使う）
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';
import { resolve } from 'node:path';

// 手元に仮の公開先を立てる。古い版の EXE を別の場所へ写し、公開先には中身を1つ足した新しい版を置く
const pack = () => execFileSync('node', ['scripts/pack-windows.ts', 'pack', 'dist'], { env: { ...process.env, WIN_SITE: 'http://127.0.0.1:8099' } });
if (!process.env.CI) throw Error('GitHub Actions でだけ使います');
mkdirSync('play', { recursive: true }); pack(); copyFileSync('dist/download/ElevenOdyssey.exe', 'play/ElevenOdyssey.exe'); writeFileSync('dist/new.txt', 'new'); pack();
let online = false;
createServer((q, r) => { const f = q.url.split('?')[0]; if (!online || !['/version.json', '/download/ElevenOdyssey.exe'].includes(f)) { r.writeHead(404).end(); return; } r.end(readFileSync(`dist${f}`)); }).listen(8099, '127.0.0.1');
const exe = resolve('play/ElevenOdyssey.exe'), PORT = 9333, env = process.env;
const ps = (s) => execFileSync('powershell', ['-NoProfile', '-Command', s], { encoding: 'utf8' }).trim();
// 中を見るための口を開く。管理者で動く時は環境変数が使われないので、登録情報で渡す（確認用の使い捨ての Windows だけで使う）
ps(`$k='HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments'; New-Item $k -Force | Out-Null; Set-ItemProperty $k 'ElevenOdyssey.exe' '--remote-debugging-port=${PORT}'`);
// 縮めた写真を記録に出す（SHOT 名前 base64）
const shot = (n) => { const b = ps(`Add-Type -A System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $s=New-Object System.Drawing.Bitmap $i,(New-Object System.Drawing.Size 800,([int](800*$b.Height/$b.Width))); $m=New-Object IO.MemoryStream; $s.Save($m,[System.Drawing.Imaging.ImageFormat]::Jpeg); [Convert]::ToBase64String($m.ToArray())`); console.log('SHOT', n, b); };
let bad = 0;
const ok = (n, v, note = '') => { console.log(v ? 'OK ' : 'NG ', n, note); if (!v) bad++; };

async function start(p = spawn(exe, { env })) {
  for (let i = 0; i < 60; i++) {
    await wait(1000);
    if (p.exitCode !== null) throw Error(`すぐ終わった：${p.exitCode}`);
    const t = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => []), g = t.find((q) => q.type === 'page' && q.url.startsWith('http://127.0.0.1:'));
    if (!g) continue;
    const ws = new WebSocket(g.webSocketDebuggerUrl); await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
    let id = 0; const box = new Map(); ws.onmessage = (e) => { const d = JSON.parse(e.data); box.get(d.id)?.(d); box.delete(d.id); };
    const send = (method, params = {}) => new Promise((r) => { box.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    const run = async (x) => { const d = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); if (d.result?.exceptionDetails) throw Error(JSON.stringify(d.result.exceptionDetails)); return d.result?.result?.value; };
    for (let k = 0; k < 60 && !(await run(`!!document.querySelector('.title')`)); k++) await wait(1000);
    return { p, send, run };
  }
  shot('failed'); console.log(ps(`Get-Process | Where-Object { $_.Name -match 'Eleven|webview' } | Format-Table Name,Id,MainWindowTitle -Auto | Out-String; Get-CimInstance Win32_Process -Filter "name='msedgewebview2.exe'" | Select-Object -First 1 -Expand CommandLine; Get-NetTCPConnection -State Listen | Where-Object LocalPort -in 9333,41107 | Out-String`)); console.log(await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.text()).catch(String)); throw Error('画面が出ない');
}
const rect = () => ps(`Add-Type 'using System;using System.Runtime.InteropServices;public class W{[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr FindWindowW(string c,string n);[DllImport("user32.dll")]public static extern bool GetWindowRect(IntPtr h,int[] r);[DllImport("user32.dll")]public static extern bool PostMessageW(IntPtr h,int m,IntPtr w,IntPtr l);}'; $r=New-Object int[] 4; [void][W]::GetWindowRect((Get-Process ElevenOdyssey | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1).MainWindowHandle,$r); $r -join ','`);
const close = async (p) => { ps(`[void](Get-Process ElevenOdyssey | ForEach-Object { $_.CloseMainWindow() })`); for (let i = 0; i < 20 && p.exitCode === null; i++) await wait(500); return p.exitCode; };

let g = await start();
await wait(6000); shot('title');
ok('ゲームの画面', await g.run(`!!document.querySelector('.title') && document.querySelector('canvas').width > 300`), await g.run(`innerWidth+'x'+innerHeight+' 倍率'+devicePixelRatio`));
ok('Windows版の印', await g.run(`document.querySelector('[data-nav=win]').textContent.includes('F11') || document.querySelector('[data-nav=win]').textContent.includes('新しい版')`), await g.run(`document.querySelector('[data-nav=win]').textContent`));
const a = rect();
for (const n of ['full', 'back']) {
  await g.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'F11', code: 'F11', windowsVirtualKeyCode: 122 }); await g.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F11', code: 'F11', windowsVirtualKeyCode: 122 });
  await wait(2500); shot(n);
  const r = rect(), s = ps(`Add-Type -A System.Windows.Forms; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; "0,0,$($b.Width),$($b.Height)"`);
  ok(n === 'full' ? 'F11で全画面' : 'もう一度で元の窓', r === (n === 'full' ? s : a), r);
}
ok('音の準備', await g.run(`typeof AudioContext === 'function' && !!navigator.getGamepads`));
await g.run(`localStorage.setItem('check', 'のこる')`);
const two = spawnSync(exe, { env, timeout: 15000 }); ok('2つ目は開かずに終わる', two.status === 0, String(two.status));
await g.run(`document.querySelector('[data-nav=play]').click()`); await wait(800);
await g.run(`document.querySelector('[data-nav=go]').click()`); await wait(20000); shot('match');
ok('試合が始まる', await g.run(`!document.querySelector('.title') && document.querySelector('#hud') && !document.querySelector('#hud').hidden`));
ok('窓を閉じると終わる', (await close(g.p)) === 0, String(g.p.exitCode)); await wait(3000);
g = await start();
ok('閉じても保存が残る', (await g.run(`localStorage.getItem('check')`)) === 'のこる');
await close(g.p); await wait(3000);

// 自動更新：古い版を開くと裏で入れ替わり、ボタンで開き直せる
online = true; g = await start();
const word = () => g.run(`document.querySelector('[data-nav=win]').textContent`);
for (let i = 0; i < 40 && !(await word()).includes('開き直す'); i++) await wait(500);
ok('新しい版を自動で受け取る', (await word()).includes('開き直す'), await word()); shot('update');
ok('EXEが入れ替わる', readFileSync(exe).equals(readFileSync('dist/download/ElevenOdyssey.exe')));
await g.run(`localStorage.setItem('check', 'こうしん')`);
void g.run(`document.querySelector('[data-nav=win]').click()`);
for (let i = 0; i < 40 && g.p.exitCode === null; i++) await wait(500);
ok('古い版が終わる', g.p.exitCode === 0, String(g.p.exitCode)); await wait(2000);
g = await start({ exitCode: null });
ok('新しい版で開き直る', (await g.run(`fetch('./new.txt').then((r) => r.status)`)) === 200);
ok('更新しても保存が残る', (await g.run(`localStorage.getItem('check')`)) === 'こうしん');
ok('もう最新だと分かる', (await g.run(`fetch('./update').then((r) => r.json()).then((d) => d.state)`)) === 'latest');
ok('前の版は片づく', !existsSync(`${env.LOCALAPPDATA}\\ElevenOdyssey\\old.exe`) && !existsSync(`${exe}.old`) && !existsSync(`${exe}.new`)); shot('updated');
ps(`[void](Get-Process ElevenOdyssey | ForEach-Object { $_.CloseMainWindow() })`);
process.exit(bad ? 1 : 0);
