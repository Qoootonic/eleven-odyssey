import { fitness, FORMATIONS, type Slot } from '../sim/formations.ts';
import type { PlayerData, Tactics } from '../sim/types.ts';
import { overall } from '../team.ts';
import { esc } from './dom.ts';

/** 編成画面に渡す中身。試合前も試合中も同じ画面を使う */
export interface BoardModel {
  title: string;
  color: string;
  formation: string;
  slots: Slot[];
  /** 枠ごとの選手。退場した枠は null */
  on: ({ info: PlayerData; stamina?: number; next?: PlayerData } | null)[];
  bench: PlayerData[];
  tactics: Tactics;
  /** 試合中の交代の残り。試合前は null */
  left: number | null;
  swap: (a: number, b: number) => void;
  sub: (slot: number, no: number) => void;
  cancel: (slot: number) => void;
  setFormation: (f: string) => void;
  setTactics: (t: Partial<Tactics>) => void;
  best?: () => void;
  reset?: () => void;
}
const ST = [['spd', '速さ'], ['sht', 'シュート'], ['pas', 'パス'], ['def', '守備'], ['sta', '体力']] as const;
const ROWS: [keyof Tactics, string, [string | number, string][]][] = [
  ['mind', '重心', [[-1, '守備的'], [0, 'ふつう'], [1, '攻撃的']]],
  ['line', '守備ライン', [[-1, '低い'], [0, 'ふつう'], [1, '高い']]],
  ['press', 'プレス', [[-1, '弱い'], [0, 'ふつう'], [1, '強い']]],
  ['style', '攻め方', [['balance', 'バランス'], ['side', 'サイド'], ['center', '中央'], ['counter', '速攻']]],
];
/** sel は選んでいる枠、look は能力を見ている控えの背番号（どちらも、なければ -1） */
export interface BoardState { tab: 'men' | 'plan'; sel: number; look: number }

export function boardHtml(m: BoardModel, st: BoardState, h: Record<string, () => void>, redo: () => void) {
  const taken = new Set(m.on.map((q) => q?.next?.no));
  const can = (i: number, q?: PlayerData) => { const o = m.on[i]; return !!o && !!q && !o.next && (m.left === null || m.left > 0) && !taken.has(q.no) && (q.pos === 'GK') === (i === 0); };
  const look = m.bench.find((q) => q.no === st.look);
  const pick = (i: number) => () => { // 2人続けて選ぶと入れ替わる
    if (look && can(i, look)) { m.sub(i, look.no); st.look = -1; st.tab = 'men'; redo(); return; }
    st.look = -1;
    if (st.sel < 0 || !m.on[st.sel] || st.sel === i) st.sel = st.sel === i ? -1 : i;
    else if (st.sel !== 0 && i !== 0) { m.swap(st.sel, i); st.sel = -1; } else st.sel = i;
    st.tab = 'men'; redo();
  };
  const dots = m.slots.map((s, i) => {
    const o = m.on[i];
    if (!o) return '';
    h[`s${i}`] = pick(i);
    const off = fitness(o.info.pos, s.pos) < 1, x = i === 0 ? 7 : 20 + Math.max(0, s.d) * 70, y = 50 + s.w * 42;
    return `<button class="dot ${st.sel === i ? 'sel' : ''} ${o.next ? 'next' : ''}" data-nav="s${i}" style="left:${x}%;top:${y}%"><b>${o.info.no}</b><span>${off ? '<em>△</em>' : ''}${esc(o.next?.name ?? o.info.name)}</span>${o.stamina === undefined ? '' : `<i class="${o.stamina < 0.4 ? 'low' : ''}" style="--v:${Math.round(o.stamina * 100)}%"></i>`}</button>`;
  }).join('');
  h.men = () => { st.tab = 'men'; redo(); }; h.plan = () => { st.tab = 'plan'; redo(); };
  let side: string;
  if (st.tab === 'men') {
    const o = m.on[st.sel], s = m.slots[st.sel];
    const q = look ?? o?.info;
    const card = q ? `<div class="pcard"><div><b>${q.no}</b><strong>${esc(q.name)}</strong><span>${look ? q.pos : s.label}　総合${overall(q, look ? q.pos : s.pos)}</span></div>${ST.map(([k, n]) => `<p>${n}<i style="--v:${q[k]}%"></i>${q[k]}</p>`).join('')}
      ${look ? `<small>${m.left === 0 ? '交代できる人数を使い切りました' : `${m.left === null ? '先発から外す' : '下げる'}選手を、ピッチから選んでください`}</small>` : fitness(q.pos, s.pos) < 1 ? '<small>△ 本来と違う位置なので、力が少し落ちます</small>' : ''}</div>`
      : `<p class="note">${m.left === null ? '選手を2人続けて選ぶと、位置が入れ替わります。控えを選ぶと能力が見られ、続けてピッチの選手を選ぶと先発が替わります。' : `控えとピッチの選手を続けて選ぶと交代です（残り${m.left}人）。次にプレーが止まった時に入ります。`}</p>`;
    if (o?.next) h.cancel = () => { m.cancel(st.sel); redo(); };
    const list = [...m.bench].sort((a, b) => (s ? overall(b, s.pos) - overall(a, s.pos) : 0)).map((q) => {
      const off = taken.has(q.no) || (!!o && !can(st.sel, q));
      h[`b${q.no}`] = () => { if (can(st.sel, q)) { m.sub(st.sel, q.no); st.sel = -1; } else st.look = st.look === q.no ? -1 : q.no; redo(); };
      return `<button class="btn ${look === q ? 'sel' : ''}" data-nav="b${q.no}" ${off ? 'disabled' : ''}><span>${q.pos}　${q.no}　${esc(q.name)}</span><span>${overall(q, s?.pos === 'GK' || q.pos === 'GK' ? q.pos : s?.pos ?? q.pos)}</span></button>`;
    }).join('');
    side = `${card}${o?.next ? `<button class="btn" data-nav="cancel"><span>${esc(o.next.name)}との交代をやめる</span></button>` : ''}<div class="list bench">${list}</div>`;
  } else {
    const cho = (id: string, now: boolean, n: string, f: () => void) => { h[id] = () => { f(); redo(); }; return `<button class="btn ${now ? 'on' : ''}" data-nav="${id}"><span>${n}</span></button>`; };
    side = `<div class="list plan"><div class="row"><span class="lab">陣形</span><div class="forms">${Object.keys(FORMATIONS).map((f) => cho(`f${f}`, f === m.formation, f, () => { st.sel = st.look = -1; m.setFormation(f); })).join('')}</div></div>
      ${ROWS.map(([k, n, l]) => `<div class="row"><span class="lab">${n}</span>${l.map(([v, t]) => cho(`${k}${v}`, m.tactics[k] === v, t, () => m.setTactics({ [k]: v } as Partial<Tactics>))).join('')}</div>`).join('')}</div>`;
  }
  if (m.best) h.best = () => { st.sel = st.look = -1; m.best!(); redo(); };
  if (m.reset) h.reset = () => { st.sel = st.look = -1; m.reset!(); redo(); };
  return `<section class="screen over board" style="--c:${m.color}"><div class="head"><h2>${m.title}</h2><button class="btn ${st.tab === 'men' ? 'on' : ''}" data-nav="men"><span>選手</span></button><button class="btn ${st.tab === 'plan' ? 'on' : ''}" data-nav="plan"><span>陣形と戦術</span></button><span class="grow"></span>
    ${m.best ? '<button class="btn" data-nav="best"><span>おまかせ</span></button>' : ''}${m.reset ? '<button class="btn" data-nav="reset"><span>初期設定</span></button>' : ''}<button class="btn primary" data-nav="back"><span>決定</span></button></div>
    <div class="cols"><div class="pitch">${dots}</div><div class="right">${side}</div></div></section>`;
}
