import type { Nav } from './dom.ts';

/** Windows 版の中では、入れ物（windows/serve.go）がこの情報を入れておく */
interface Win { site: string; v: string }
const g = globalThis as unknown as { __WIN__?: Win; winFull?: () => Promise<boolean>; winUpdate?: () => Promise<void>; winRestart?: () => Promise<void> };
export const WIN = g.__WIN__ ?? null;
const FILE = './download/ElevenOdyssey.exe';
/** ready：新しい版に入れ替わっている（開き直すと使える）　manual：手で入れ直す必要がある */
let fresh: '' | 'ready' | 'manual' = '', big = false;

/** タイトルに出すボタンの文字。出さない時は空 */
export const winLabel = (web: boolean) => (WIN ? (fresh === 'ready' ? '新しい版で開き直す' : fresh ? '新しい版があります' : big ? '全画面をやめる（F11）' : '全画面にする（F11）') : web ? 'Windows版をダウンロード' : '');

async function flip() { try { big = !!(await g.winFull?.()); } catch { /* 窓のまま遊べる */ } }

/** Windows 版だけの準備。changed は、タイトルの文字を書き直す時に呼ぶ */
export function readyWin(changed: () => void) {
  if (!WIN) return;
  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (e.key === 'F11' || (e.altKey && e.key === 'Enter')) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) void flip().then(changed); }
    else if (['F3', 'F5', 'F7'].includes(e.key) || (e.ctrlKey && ['r', 'p', 'f', 'g', 'j', 's', 'u', '+', '-', '=', '0'].includes(k)) || (e.altKey && ['ArrowLeft', 'ArrowRight'].includes(e.key))) e.preventDefault(); // 画面の読み直しや拡大で、試合が途切れないように
  }, true);
  addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  // 入れ物が裏で更新を確かめ、終わったら答える（windows/update.go）
  fetch('./update', { cache: 'no-store' }).then((r) => r.json()).then((d: { state?: unknown }) => { if (d.state === 'ready' || d.state === 'manual') { fresh = d.state; changed(); } }).catch(() => { /* つながらなくても遊べる */ });
}

/** タイトルのボタンを押した時 */
export function winButton(ui: Nav, back: () => void) {
  if (!WIN) { guide(ui, back); return; }
  if (fresh === 'ready') void g.winRestart?.(); else if (fresh) void g.winUpdate?.(); else void flip().then(back);
}

export function guide(ui: Nav, back: () => void) {
  const pc = /Windows/.test(navigator.userAgent);
  ui.show(`<section class="screen over"><h2>Windows版</h2><div class="list body winget"><p>${pc ? '' : '<b>Windowsのパソコンで使うファイルです。スマホやMacでは動きません。</b><br>'}ダウンロードした「ElevenOdyssey.exe」を開くと、そのまま遊べます。インストールはいりません。対象はWindows 10と11です。</p>
    <ul><li>「WindowsによってPCが保護されました」と出たら、「詳細情報」→「実行」を選びます。個人で作ったアプリに出る案内です。</li><li>通信なしで遊べます。オンライン対戦の時だけ、インターネットを使います。</li><li>今のデータを移すには、「記録とセーブ」でファイルに書き出し、Windows版で読み込みます。</li><li>新しい版は、ゲームを開いた時に自動で受け取ります。次に開くと新しくなります。</li></ul></div>
    <div class="row end"><button class="btn" data-nav="back"><span>もどる</span></button><button class="btn primary" data-nav="get"><span>ダウンロード<small id="winsize"></small></span></button></div></section>`,
  { back, get: () => { const a = document.createElement('a'); a.href = FILE; a.download = 'ElevenOdyssey.exe'; a.click(); } }, back, 'get');
  fetch('./version.json', { cache: 'no-store' }).then((r) => r.json()).then((d: { size?: unknown }) => { const e = document.getElementById('winsize'); if (e && typeof d.size === 'number') e.textContent = `約${Math.round(d.size / 1048576)}MB`; }).catch(() => { /* 大きさなしでよい */ });
}
