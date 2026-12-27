// 単位はメートルと秒。x=ピッチの長さ方向、z=幅方向（＋が手前）、y=高さ
export const DT = 1 / 60;
/** ゴールネットの奥行き(m)。上と、地面の所。プロの競技場に多い箱形 */
export const NET_TOP = 2, NET_DEEP = 2.5;
export const HL = 52.5; // ピッチの長さの半分
export const HW = 34; // 幅の半分
export const GOAL_HW = 3.66;
export const GOAL_H = 2.44;
export const BOX_D = 16.5;
export const BOX_HW = 20.16;
export const SPOT = 11;
export const CIRCLE = 9.15;
export const GRAV = 12.5; // テンポ重視で少し重め
export const ROLL = 4.6; // 転がりの減速
export const CHARGE_TIME = 0.7; // 長押しで最大になるまで
export const MAX_SUBS = 5;

/** パスの長押しが、これより強いとセンタリングになる（サイドの深い所だけ） */
export const CROSS = 0.3;
