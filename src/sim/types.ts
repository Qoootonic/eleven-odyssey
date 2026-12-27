export type TeamId = 0 | 1;
export type Pos = 'GK' | 'DF' | 'MF' | 'FW';

/** 能力値は 1〜99 */
/** 選手の見た目。試合の計算には使わない。hair は髪型（-1 は丸刈り）、数字の項目は 0 がふつう */
export interface Look { build: number; asian: number; african: number; jaw: number; nose: number; eye: number; brow: number; lip: number; /** 顔の長さ・鼻の高さ・ほおのこけ具合 */ long: number; ridge: number; lean: number; /** 身長（cm） */ tall: number; hair: number; hairCol?: string; beard: 'none' | 'stubble' | 'full' | 'goatee' | 'mustache' }
export interface PlayerData {
  no: number;
  name: string;
  pos: Pos;
  spd: number;
  sht: number;
  pas: number;
  def: number;
  sta: number;
  skin?: number;
  hair?: number;
  /** 自分で作った顔。決めていない項目はおまかせ */
  look?: Partial<Look>;
  /** 出身の国。クラブと違う国の選手（マイ選手）だけに入れる */
  from?: string;
}
/** 服の色。pat は模様（縦じま・横じま・市松・左右色違い・袖違い・たすき）、sub は模様の色 */
export type Pattern = 'stripe' | 'hoop' | 'check' | 'half' | 'sleeve' | 'sash';
export interface Kit { shirt: string; shorts: string; socks: string; accent: string; num: string; pat?: Pattern; sub?: string }
/** 戦術。0 はふつう */
export interface Tactics {
  /** 攻守の重心 */
  mind: -1 | 0 | 1;
  /** 守備ラインの高さ */
  line: -1 | 0 | 1;
  /** 前からの守備の強さ */
  press: -1 | 0 | 1;
  /** 攻め方 */
  style: 'balance' | 'side' | 'center' | 'counter';
}
export const DEFAULT_TACTICS: Tactics = { mind: 0, line: 0, press: 0, style: 'balance' };
export interface TeamData {
  id: string;
  name: string;
  code: string;
  formation: string;
  kit: Kit;
  away: Kit;
  gk: Kit;
  /** 先発の背番号。formation の枠の順 */
  lineup: number[];
  players: PlayerData[];
  tactics?: Tactics;
}

export interface Pad {
  mx: number;
  mz: number;
  dash: boolean;
  pass: boolean;
  shoot: boolean;
  through: boolean;
  long: boolean;
  /** ヘディングダッシュ */
  head?: boolean;
  /** 必殺シュート */
  sup?: boolean;
  /** フリックなど、押した瞬間に強さが決まる入力（0〜1） */
  power?: number;
  /** ボタンを押したままはじいた向き。1 上、2 下、3 横。蹴り方や守り方が変わる */
  mod?: 1 | 2 | 3;
}
export const emptyPad = (): Pad => ({ mx: 0, mz: 0, dash: false, pass: false, shoot: false, through: false, long: false });

export type Btn = 'pass' | 'shoot' | 'through' | 'long';
export type KickKind = 'pass' | 'long' | 'through' | 'shot' | 'clear';
export interface Kick {
  kind: KickKind;
  /** 0〜1 の強さ */
  c: number;
  dx: number;
  dz: number;
  /** ボールを離すまでの残り時間 */
  t: number;
  target?: number;
  aimZ?: number;
  /** 必殺シュートの種類（1〜4） */
  sup?: number;
  /** 蹴り方。シュートは 1 ループ、2 コントロール、3 強く。パスは 3 強く、スルーはどれでも浮き球 */
  mod?: number;
  /** センタリング */
  cross?: boolean;
  air?: Air;
}

/** run=自由に動ける。それ以外は動作中 */
export type PState = 'run' | 'kick' | 'slide' | 'stagger' | 'down' | 'dive' | 'jump' | 'celebrate' | 'dejected' | Air | Trick;
/** 抜き技：またぎ（横へ）、切り返し（後ろへ） */
export type Trick = 'feint' | 'cut';
/** 浮き球に直接合わせるシュート：ボレー、ダイビングヘッド、オーバーヘッド */
export type Air = 'volley' | 'dhead' | 'over';

export interface Player {
  id: number;
  team: TeamId;
  slot: number;
  info: PlayerData;
  x: number; z: number; y: number;
  vx: number; vz: number;
  ox: number; oz: number;
  face: number; // atan2(vz, vx)
  st: PState;
  t: number; // 状態の経過時間
  dur: number; // 状態の長さ
  kick: Kick | null;
  /** 目標と走り方 */
  tx: number; tz: number; sprint: boolean;
  /** 人が操作しているときの速さの倍率。小走りとダッシュの差をはっきりさせる */
  pace: number;
  /** 人が操作してダッシュを続けている秒数。踏み出しほど速い */
  dashT?: number;
  stamina: number;
  yellow: number;
  off: boolean;
  /** ボールに触れない残り時間 */
  cool: number;
  /** 奪われない残り時間 */
  grace: number;
  contact: number; // 最後に接触判定したキック番号
  slid: boolean; // このスライディングで判定済みか
  think: number;
  run: number; // 裏へ走る残り時間
  offX: number; offZ: number; // パスコースを作るためのずらし
  diveZ: number; diveY: number;
  react: number;
  used: boolean; // 交代で入った選手か
  /** 浮き球に合わせている途中。t は当たるまでの秒数 */
  air?: { t: number; c: number } | null;
  /** 合わせるかを最後に考えたキック番号 */
  airTry?: number;
  /** 抜き技の後に進む向きと、次に出せるまでの残り秒数 */
  trickA?: number;
  trickCool?: number;
}

export interface Ball {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  ax: number; az: number;
  ox: number; oy: number; oz: number;
  owner: number;
  held: boolean; // GKが手で持っている
  kickId: number;
  lastTouch: number;
  lastTeam: TeamId;
  shotBy: number;
  /** 頭で弾ませながら運んでいる選手（いなければ -1）と、始めてからの秒数 */
  head: number;
  headT: number;
  /** ドリブルの歩調（足の運びと同じ周期の角度） */
  drib?: number;
  /** 転がりの減速。天候で変わる */
  roll: number;
  /** 必殺シュートの種類。普通の球は 0 */
  /** 前からゴールへ入り、網の中にあるか */
  net: boolean;
  sup: number;
  /** 直前のシュートが浮き球に合わせたものなら、その種類 */
  air?: Air | null;
}
export type Weather = 'sunny' | 'cloudy' | 'rain' | 'snow';
/** 1試合の個人成績 */
export interface PStat { g: number; a: number; pass: number; steal: number; shot: number; save: number; foul: number; card: number }

export type RestartType = 'kickoff' | 'throwin' | 'goalkick' | 'corner' | 'freekick' | 'penalty';
export interface Restart {
  type: RestartType;
  team: TeamId;
  x: number; z: number;
  indirect: boolean;
  taker: number;
}
export type Phase = 'ready' | 'play' | 'dead' | 'goal' | 'halftime' | 'fulltime';

export interface Stats {
  goals: number; shots: number; onTarget: number; passes: number; passOk: number;
  fouls: number; corners: number; offsides: number; yellow: number; red: number; saves: number; poss: number;
}
export interface GoalRec { team: TeamId; no: number; name: string; min: string; own: boolean; assist?: { no: number; name: string }; /** 必殺シュートの種類 */ sup?: number; air?: Air }

export type MatchEvent =
  | { type: 'wipe' }
  | { type: 'whistle'; kind: 'start' | 'foul' | 'half' | 'full' | 'out' }
  | { type: 'kick'; power: number }
  | { type: 'goal'; team: TeamId; name: string; own: boolean; air?: Air }
  | { type: 'air'; kind: Air; team: TeamId; name: string }
  | { type: 'trick'; kind: Trick; team: TeamId; ok: boolean }
  | { type: 'post' }
  | { type: 'super'; team: TeamId; name: string; move: number }
  | { type: 'save'; name: string }
  | { type: 'restart'; kind: RestartType; team: TeamId }
  | { type: 'foul'; team: TeamId; name: string }
  | { type: 'advantage'; team: TeamId; name: string }
  | { type: 'offside'; team: TeamId; name: string }
  | { type: 'card'; color: 'yellow' | 'red'; team: TeamId; name: string }
  | { type: 'sub'; team: TeamId; out: string; in: string }
  | { type: 'added'; min: number };
