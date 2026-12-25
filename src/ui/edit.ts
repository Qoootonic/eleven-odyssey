import { cost, editPlayer, editTeam, grown, isEdited, MAX_UP, pointsOf, resetTeam, STAT, train, upOf } from '../custom.ts';
import { flagImg } from '../data/flags.ts';
import { commit } from '../save.ts';
import type { Kit, Pattern, PlayerData, TeamData } from '../sim/types.ts';
import { overall } from '../team.ts';
import { esc, type Nav } from './dom.ts';
import { faceScreen } from './face.ts';
import { faceSvg, kitSvg } from './kit.ts';

export interface Deps { ui: Nav; ask: (q: string, note: string, yes: string, ok: () => void, no: () => void) => void }
type H = Record<string, () => void>;
const btn = (id: string, n: string, cls = '', off = false) => `<button class="btn ${cls}" data-nav="${id}" ${off ? 'disabled' : ''}><span>${n}</span></button>`;
/** 押しやすい色の見本。iPhoneでは「自由に選ぶ」で細かい色も選べる */
const COLORS = ['#ffffff', '#1a1c22', '#8a94a6', '#d42b2b', '#8c1530', '#f07a1c', '#f3c81e', '#8bd13c', '#1f8a4c', '#19a7c9', '#1f5fd0', '#132a6b', '#6a3fc0', '#f08bb4'];
const PARTS: [keyof Kit, string][] = [['shirt', 'シャツ'], ['shorts', 'パンツ'], ['socks', 'ソックス'], ['num', '背番号'], ['sub', '模様の色']];
const PATS: [Pattern | '', string][] = [['', 'なし'], ['stripe', '縦じま'], ['hoop', '横じま'], ['check', '市松'], ['half', '左右'], ['sleeve', '袖'], ['sash', 'たすき']];
type Tab = 'train' | 'men' | 'team';
const TABS: [Tab, string][] = [['train', '育成'], ['men', '選手の編集'], ['team', 'チームの編集']];

/** 入力欄。確定した時に画面を作り直すと、次に押したボタンが効かなくなるので、作り直すのは Enter の時だけ */
export function textInput(root: HTMLElement, set: (k: string, v: string) => void, enter: () => void) {
  root.querySelectorAll<HTMLInputElement>('input[data-in]').forEach((e) => { e.onchange = () => set(e.dataset.in!, e.value.trim()); e.onkeydown = (k) => { if (k.key === 'Enter' && !k.isComposing) { e.blur(); enter(); } }; });
}

export function editScreen(d: Deps, t: TeamData, back: () => void) {
  const st = { tab: 'train' as Tab, no: t.lineup[t.lineup.length - 1], part: 'shirt' as keyof Kit, kit: 'kit' as 'kit' | 'away' };
  const show = (first?: string) => {
    const h: H = { back }, redo = () => { commit(); show(); };
    for (const [i] of TABS) h[`t-${i}`] = () => { st.tab = i; show(); };
    let body: string;
    if (st.tab === 'team') {
      const k = t[st.kit], col = k[st.part] ?? k.num;
      for (const [p] of PATS) h[`q-${p}`] = () => { const { pat: _, ...rest } = k; editTeam(t, { [st.kit]: p ? { ...rest, pat: p, sub: k.sub ?? k.num } : rest }); if (!p && st.part === 'sub') st.part = 'shirt'; redo(); };
      const set = (c: string) => { editTeam(t, { [st.kit]: { ...k, [st.part]: c, ...(st.part === 'num' && { accent: c }) } }); redo(); };
      COLORS.forEach((c, i) => { h[`c${i}`] = () => set(c); });
      for (const [p] of PARTS) h[`p-${p}`] = () => { st.part = p; show(); };
      h['k-kit'] = () => { st.kit = 'kit'; show(); }; h['k-away'] = () => { st.kit = 'away'; show(); };
      h.free = () => { const e = document.querySelector<HTMLInputElement>('input[type=color]')!; e.onchange = () => set(e.value); e.click(); };
      h.reset = () => d.ask(`${esc(t.name)}を元に戻しますか？`, 'チーム名、色、選手の編集が、すべて最初の状態に戻ります。育成で伸びた分は残ります。', '元に戻す', () => { resetTeam(t); redo(); }, () => show());
      body = `<div class="ed-team"><div class="ed-kit">${kitSvg(k)}</div><div class="conf">
        <div class="row"><label>チーム名<input data-in="name" maxlength="14" value="${esc(t.name)}"></label><label class="short">略称<input data-in="code" maxlength="3" value="${esc(t.code)}"></label></div>
        <div class="row">${btn('k-kit', '1着目', st.kit === 'kit' ? 'on' : '')}${btn('k-away', '2着目', st.kit === 'away' ? 'on' : '')}<span class="gap"></span>${PARTS.map(([p, n]) => btn(`p-${p}`, n, st.part === p ? 'on' : '', p === 'sub' && !k.pat)).join('')}</div>
        <div class="row sw">${COLORS.map((c, i) => `<button class="swatch ${col.toLowerCase() === c ? 'on' : ''}" data-nav="c${i}" style="--c:${c}" aria-label="色${i + 1}"></button>`).join('')}${btn('free', '自由に選ぶ')}<input type="color" value="${col}" tabindex="-1" aria-hidden="true"></div>
        <div class="row"><label>模様</label>${PATS.map(([p, n]) => btn(`q-${p}`, n, (k.pat ?? '') === p ? 'on' : '')).join('')}</div>
        <div class="row">${btn('reset', '元に戻す', '', !isEdited(t))}</div></div></div>`;
    } else {
      const own = grown(t), src = st.tab === 'train' ? own : t, p = src.players.find((q) => q.no === st.no) ?? src.players[0], up = upOf(t, p.no);
      const list = src.players.map((q) => { h[`n${q.no}`] = () => { st.no = q.no; show(); }; return `<button class="btn ${q.no === p.no ? 'sel' : ''}" data-nav="n${q.no}"><span>${q.pos}　${q.no}　${esc(q.name)}</span><span>${overall(q)}</span></button>`; }).join('');
      const base = t.players.find((q) => q.no === p.no)!;
      const rows = STAT.map(([k, n], i) => {
        if (st.tab === 'train') {
          const c = cost(base[k] + up[i]), max = up[i] >= MAX_UP || p[k] >= 99;
          h[`u${i}`] = () => { if (train(t, p.no, i)) redo(); };
          return `<div class="stat"><span>${n}</span><i style="--v:${p[k]}%"></i><b>${p[k]}</b><em>${up[i] ? `+${up[i]}` : ''}</em>${btn(`u${i}`, max ? '上限' : `＋1　${c}pt`, '', max || pointsOf(t) < c)}</div>`;
        }
        const set = (v: number) => () => { editPlayer(t, p.no, { [k]: Math.min(99, Math.max(1, base[k] + v)) }); redo(); };
        h[`d${i}`] = set(-1); h[`e${i}`] = set(1); h[`f${i}`] = set(-5); h[`g${i}`] = set(5);
        return `<div class="stat"><span>${n}</span><i style="--v:${base[k]}%"></i><b>${base[k]}</b>${btn(`f${i}`, '−5')}${btn(`d${i}`, '−1')}${btn(`e${i}`, '＋1')}${btn(`g${i}`, '＋5')}</div>`;
      }).join('');
      h.face = () => { const no = p.no, who = () => t.players.find((q) => q.no === no)!; faceScreen(d.ui, `${esc(p.name)}の顔`, () => { const q = who(), gk = q.pos === 'GK'; return { team: t.id, no, name: q.name, skin: q.skin ?? 1, hair: q.hair ?? 0, look: q.look, pos: q.pos, mates: t.players, kit: gk ? t.gk : t.kit, gk }; }, (v) => { editPlayer(t, no, v); commit(); }, () => show('face')); };
      const head = st.tab === 'train' ? `<div class="ed-head">${face(p, t)}<div><strong>${p.no}　${esc(p.name)}</strong><span>${p.pos}　総合${overall(p)}</span></div><div class="pt"><b>${pointsOf(t)}</b>pt</div></div>` : `<div class="ed-head">${face(p, t)}<label>名前<input data-in="pname" maxlength="14" value="${esc(p.name)}"></label>${btn('face', '顔を作る')}</div>`;
      body = `<div class="ed-cols"><div class="list">${list}</div><div class="ed-one">${head}${rows}${st.tab === 'men' ? '<p class="note">「顔を作る」で、髪型・ひげ・目鼻・体格・肌と髪の色を変えられます。</p>' : '<p class="note">このチームで試合をするとポイントがもらえます。強い相手に勝つほど多く、伸ばせるのは1つの能力につき12まで。伸びた力は、自分が使うときだけ反映されます。</p>'}</div></div>`;
    }
    d.ui.show(`<section class="screen over comp edit"><div class="head"><h2>${flagImg(t.id)}${esc(t.name)}</h2><div class="row tabs">${TABS.map(([i, n]) => btn(`t-${i}`, n, i === st.tab ? 'on' : '')).join('')}</div><span class="grow"></span>${btn('back', '決定', 'primary')}</div>${body}</section>`, h, back, first);
    textInput(d.ui.root, (k, v) => {
      if (k === 'pname') { if (v) editPlayer(t, st.no, { name: v }); } else if (v) editTeam(t, { [k]: k === 'code' ? v.toUpperCase() : v });
      commit();
    }, () => show());
  };
  show('back');
}
const face = (p: PlayerData, t: TeamData) => faceSvg(p.skin ?? 1, p.hair ?? 0, p.pos === 'GK' ? t.gk.shirt : t.kit.shirt);
