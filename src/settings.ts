/** 端末ごとの設定。保存できない環境では、その場限りで動く */
export type Quality = 'auto' | 'low' | 'mid' | 'high';
export type TouchMode = 'puni' | 'pad' | 'flick';
export type SkillId = 'easy' | 'normal' | 'hard' | 'pro' | 'max';
/** 敵の強さ。2が、前の版の「普通」 */
export const SKILL_NAMES: [SkillId, string][] = [['easy', '1'], ['normal', '2'], ['hard', '3'], ['pro', '4'], ['max', '5']];
export type GroupId = 'stick' | 'btns' | 'dash';
export type VoiceId = 'genki' | 'atsui' | 'shibui' | 'onna';
export interface Settings {
  quality: Quality;
  skill: SkillId;
  touch: TouchMode;
  size: number; // 0.7〜1.4
  opacity: number; // 0.2〜1
  /** 画面の幅・高さに対する中心の位置 */
  pos: Record<GroupId, [number, number]>;
  /** 音量 0〜1 */
  vBgm: number;
  vFx: number;
  vVoice: number;
  /** 実況の声の種類と、話す速さ（1が標準） */
  voice: VoiceId;
  vSpeed: number;
  /** 読み込んだサウンドフォントの名前。空なら内蔵の音 */
  bankName: string;
  /** 全体マップ */
  radar: 'off' | 'small' | 'big';
  /** 必殺シュート */
  special: boolean;
  /** ゴールの後のリプレイ */
  replay: boolean;
  /** オンライン対戦で、いつも中継を使う */
  relayOnly: boolean;
  /** スティックでのダッシュ：指をはじく／動いている間ずっと／大きく倒したときだけ */
  dash: 'flick' | 'always' | 'far';
  /** 試合中の選手の大きさ（カメラの近さ） */
  /** 選手の大きさ。1〜10、5がふつう */
  cam: number;
}
export const DEFAULT_POS: Settings['pos'] = { stick: [0.15, 0.7], btns: [0.86, 0.66], dash: [0.69, 0.84] };
const KEY = 'eleven-odyssey:settings';
export const settings: Settings = { quality: 'auto', skill: 'normal', touch: 'puni', size: 1, opacity: 0.6, pos: structuredClone(DEFAULT_POS), vBgm: 0.6, vFx: 0.8, vVoice: 0.8, voice: 'genki', vSpeed: 1, bankName: '', radar: 'small', special: true, replay: true, relayOnly: false, dash: 'flick', cam: 5 };
try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) ?? '{}')); } catch { /* 初期値で続行 */ }
if (!['flick', 'always', 'far'].includes(settings.dash)) settings.dash = 'flick'; // 前の版の「軽く倒す」から移す
if (!(settings.cam >= 1 && settings.cam <= 10)) settings.cam = (settings.cam as unknown) === 'small' ? 1 : 5; // 前の版の「小さい・ふつう・大きい」から移す
settings.cam = Math.round(settings.cam);
if (!SKILL_NAMES.some(([k]) => k === settings.skill)) settings.skill = 'normal';
if (!['genki', 'atsui', 'shibui', 'onna'].includes(settings.voice)) settings.voice = 'genki';
if (!(settings.vSpeed >= 0.7 && settings.vSpeed <= 1.5)) settings.vSpeed = 1;
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* 保存なしで続行 */ } }
