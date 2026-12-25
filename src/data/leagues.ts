import type { Kit, PlayerData, TeamData } from '../sim/types.ts';
import { Rng } from '../sim/util.ts';
import { LINEUPS, SQUAD } from './clubs.ts';

/** 色の略号 */
const C: Record<string, string> = { W: '#f6f7fa', K: '#17191f', R: '#d3202f', M: '#7d1631', B: '#1c4fb8', N: '#16264f', S: '#6db7e8', Y: '#f6cf1d', G: '#11854a', D: '#0c4a34', O: '#f0731e', P: '#5a2d91', A: '#9aa3b2', I: '#f2a3bd', T: '#12a3a8', L: '#b7923f' };
/** 模様：v 縦じま・h 横じま・c 市松・x 左右で色違い・s 袖だけ違う色・d たすき */
const PAT = { v: 'stripe', h: 'hoop', c: 'check', x: 'half', s: 'sleeve', d: 'sash' } as const;
/** 「シャツ/パンツ/ソックス/番号」。シャツは「RvK」で赤地に黒の縦じま */
function kitOf(s: string): Kit {
  const [a, shorts, socks, num] = s.split('/');
  return { shirt: C[a[0]], shorts: C[shorts], socks: C[socks], accent: C[num], num: C[num], ...(a.length === 3 && { pat: PAT[a[1] as keyof typeof PAT], sub: C[a[2]] }) };
}

/** 所属は、2026-27（韓国・ブラジルは2026）シーズンに合わせたもの。クラブ名・略称・色だけを使い、紋章は使わない。選手はすべて架空。
 *  1行に、クラブ名,略称,1着目,2着目,強さ,陣形（0:4-3-3 1:4-2-3-1 2:4-4-2 3:3-4-2-1）,攻め方（b バランス・s サイド・c 中央・r 速攻） */
const DATA: [id: string, name: string, pool: string, away: string, clubs: string][] = [
  ['j1', 'J1（日本）', 'jp', 'jp', `
鹿島アントラーズ,KAS,R/N/R/W,W/W/W/N,74,2,r
水戸ホーリーホック,MIT,B/B/B/W,W/W/W/B,67,2,s
浦和レッズ,URA,R/W/K/W,W/K/W/K,72,1,b
ジェフユナイテッド千葉,CHI,Y/G/R/G,W/W/W/G,67,2,s
柏レイソル,KSW,Y/Y/Y/K,W/W/W/K,73,3,c
FC東京,FCT,BxR/B/B/W,W/W/W/B,70,2,b
東京ヴェルディ,TOV,G/W/G/W,W/G/W/G,68,3,c
FC町田ゼルビア,MCD,B/B/B/W,W/W/W/B,72,3,r
川崎フロンターレ,KWF,SsK/W/S/K,W/S/W/K,73,1,c
横浜F・マリノス,YFM,B/W/R/W,W/W/W/B,71,0,s
清水エスパルス,SMZ,O/O/O/N,W/W/W/O,68,1,s
名古屋グランパス,NAG,R/K/R/W,W/W/W/R,69,3,r
京都サンガF.C.,KYO,P/P/P/W,W/W/W/P,71,0,r
ガンバ大阪,GOS,BvK/K/B/W,W/W/W/B,71,1,b
セレッソ大阪,COS,I/N/I/N,W/W/W/N,70,0,s
ヴィッセル神戸,VIK,M/M/M/W,W/W/W/M,74,0,s
ファジアーノ岡山,OKA,M/N/M/W,W/W/W/M,67,3,r
サンフレッチェ広島,HIR,P/P/P/W,W/W/W/P,74,3,b
アビスパ福岡,FUK,N/N/N/W,W/W/W/N,68,3,r
V・ファーレン長崎,NAS,B/B/O/O,W/W/W/B,68,1,c`],
  ['j2', 'J2（日本）', 'jp', 'jp', `
北海道コンサドーレ札幌,SAP,RvK/K/R/W,W/W/W/R,65,3,s
ヴァンラーレ八戸,HAC,D/D/D/W,W/W/W/D,60,3,r
ベガルタ仙台,SEN,Y/B/Y/B,W/W/W/B,65,2,b
ブラウブリッツ秋田,AKI,B/B/B/W,W/W/W/B,62,2,r
モンテディオ山形,YMG,B/W/B/W,W/B/W/B,64,1,s
いわきFC,IWK,R/N/R/W,W/W/W/N,63,3,r
栃木シティ,TOC,N/N/N/Y,W/W/W/N,61,0,s
RB大宮アルディージャ,OMI,O/N/O/N,W/W/W/N,66,2,r
横浜FC,YFC,S/S/S/W,W/W/W/S,65,3,r
湘南ベルマーレ,SHO,GsB/G/G/W,W/W/W/B,66,3,s
ヴァンフォーレ甲府,KOF,BxR/B/B/W,W/W/W/B,63,3,c
アルビレックス新潟,NII,O/B/O/B,W/W/W/B,66,2,c
カターレ富山,TOY,B/B/B/W,W/W/W/B,61,2,r
ジュビロ磐田,IWA,S/W/S/N,W/W/W/S,65,1,b
藤枝MYFC,FJE,P/P/P/W,W/W/W/P,62,3,c
徳島ヴォルティス,TKS,N/N/N/W,W/W/W/N,65,3,c
FC今治,IMB,N/N/N/Y,W/W/W/N,63,3,s
サガン鳥栖,TOS,S/S/S/W,I/I/I/N,65,3,r
大分トリニータ,OIT,B/B/B/Y,W/W/W/B,63,3,b
テゲバジャーロ宮崎,MYZ,W/W/W/N,N/N/N/W,61,2,r`],
  ['kl', 'Kリーグ（韓国）', 'kr', 'kr', `
全北現代モータース,JEO,G/W/G/W,W/G/W/G,73,1,b
蔚山HD,ULS,BvY/B/B/W,W/W/W/B,71,1,c
FCソウル,SEO,RvK/K/K/W,W/W/W/R,71,2,b
浦項スティーラーズ,POH,RhK/K/R/W,W/W/W/K,70,2,r
大田ハナシチズン,DAE,D/M/D/W,W/W/W/D,72,2,s
江原FC,GAW,O/O/O/K,W/W/W/O,69,2,r
金泉尚武,GIM,R/N/R/W,W/W/W/R,69,2,b
光州FC,GWA,Y/Y/Y/K,W/W/W/K,67,2,c
仁川ユナイテッド,INC,BvK/K/B/W,W/W/W/B,68,2,s
済州SK,JEJ,O/O/O/W,W/W/W/O,67,1,b
FC安養,ANY,P/P/P/W,W/W/W/P,67,3,r
富川FC1995,BUC,R/K/R/W,W/W/W/R,64,3,r`],
  ['pl', 'プレミアリーグ（イングランド）', 'en', 'eu', `
アーセナル,ARS,RsW/W/R/W,N/N/N/Y,87,0,b
マンチェスター・シティ,MCI,S/W/S/N,K/K/K/Y,86,1,c
リヴァプール,LIV,R/R/R/W,W/K/W/R,85,1,s
チェルシー,CHE,B/B/W/W,W/W/W/B,83,1,c
マンチェスター・ユナイテッド,MUN,R/W/K/W,W/K/W/R,82,3,r
ニューカッスル,NEW,WvK/K/K/R,G/G/G/W,80,0,r
アストン・ヴィラ,AVL,MsS/W/S/S,W/W/W/M,81,1,c
トッテナム,TOT,W/N/W/N,K/K/K/W,79,1,s
ブライトン,BHA,BvW/B/W/N,Y/Y/Y/K,78,1,s
ノッティンガム・フォレスト,NFO,R/W/R/W,W/W/W/R,78,1,r
ボーンマス,BOU,RvK/K/K/W,W/W/W/K,78,1,r
クリスタル・パレス,CRY,BvR/B/B/Y,W/W/W/B,79,3,r
ブレントフォード,BRE,RvW/K/K/K,N/N/N/W,77,1,r
エヴァートン,EVE,B/W/B/W,Y/B/Y/B,78,1,b
フラム,FUL,W/K/W/K,R/R/R/W,77,1,s
サンダーランド,SUN,RvW/K/R/K,N/N/N/W,77,0,b
リーズ,LEE,W/W/W/B,Y/B/Y/B,76,3,b
コヴェントリー,COV,S/S/S/N,K/K/K/W,74,1,s
イプスウィッチ,IPS,BsW/W/B/W,O/N/O/N,74,1,b
ハル・シティ,HUL,OvK/K/O/W,W/W/W/K,72,1,r`],
  ['ll', 'ラ・リーガ（スペイン）', 'es', 'eu', `
レアル・マドリード,RMA,W/W/W/N,N/N/N/W,87,2,r
バルセロナ,BAR,BvM/B/B/Y,Y/Y/Y/N,88,1,c
アトレティコ・マドリード,ATM,RvW/B/R/B,N/N/N/W,83,2,r
アスレティック・ビルバオ,ATH,RvW/K/K/K,B/B/B/W,80,1,s
ビジャレアル,VIL,Y/Y/Y/N,N/N/N/Y,80,2,r
レアル・ベティス,BET,GvW/W/G/K,K/K/K/G,80,1,c
セルタ,CEL,S/W/S/R,N/N/N/S,77,3,c
ラージョ・バジェカーノ,RAY,WdR/W/W/R,K/K/K/R,76,1,r
オサスナ,OSA,R/N/N/W,W/W/W/N,76,3,s
レアル・ソシエダ,RSO,BvW/W/B/K,K/K/K/W,79,0,c
バレンシア,VAL,W/K/W/K,O/O/O/K,77,2,b
ヘタフェ,GET,B/B/B/W,R/R/R/W,74,3,r
エスパニョール,ESP,BvW/B/B/N,K/K/K/W,76,2,b
アラベス,ALA,BvW/B/W/N,K/K/K/W,75,2,r
セビージャ,SEV,W/W/W/R,R/R/R/W,76,3,b
レバンテ,LEV,BvM/B/B/W,W/W/W/B,74,2,r
エルチェ,ELC,WhG/W/W/G,K/K/K/G,74,3,c
ラシン・サンタンデール,RAC,W/K/W/G,G/G/G/W,73,1,s
デポルティーボ,DEP,BvW/B/B/N,O/O/O/N,73,1,c
マラガ,MGA,SvW/B/S/N,N/N/N/S,72,2,b`],
  ['sa', 'セリエA（イタリア）', 'it', 'eu', `
インテル,INT,BvK/K/K/W,W/W/W/B,85,3,b
ナポリ,NAP,S/W/S/W,W/W/W/S,84,3,c
ミラン,MIL,RvK/K/K/W,W/W/W/R,82,3,r
ユヴェントス,JUV,WvK/W/W/L,N/N/N/W,82,3,b
ローマ,ROM,M/M/M/Y,W/W/W/M,82,3,b
アタランタ,ATA,BvK/K/K/W,W/W/W/B,80,3,s
ボローニャ,BOL,RvB/W/B/W,W/W/W/B,79,1,s
コモ,COM,B/B/B/W,W/W/W/B,80,1,c
ラツィオ,LAZ,S/W/S/N,N/N/N/S,78,0,c
フィオレンティーナ,FIO,P/P/P/W,W/W/W/P,77,3,c
トリノ,TOR,M/W/M/W,W/M/W/M,75,3,r
ウディネーゼ,UDI,WvK/K/K/Y,Y/Y/Y/K,75,3,r
ジェノア,GEN,NxR/N/N/W,W/W/W/R,74,3,b
サッスオーロ,SAS,GvK/K/G/W,W/W/W/G,75,0,s
カリアリ,CAG,RxB/B/B/W,W/W/W/B,74,3,r
パルマ,PAR,W/W/W/K,YvB/B/Y/N,73,3,r
レッチェ,LEC,YvR/B/B/B,W/W/W/B,72,1,r
ヴェネツィア,VEN,K/K/K/O,W/W/W/G,73,3,c
フロジノーネ,FRO,Y/B/Y/B,B/B/B/Y,71,0,s
モンツァ,MZA,R/R/R/W,W/W/W/R,72,3,b`],
  ['bl', 'ブンデスリーガ（ドイツ）', 'de', 'eu', `
バイエルン,FCB,R/R/R/W,W/W/W/R,88,1,s
ドルトムント,BVB,Y/K/Y/K,K/K/K/Y,83,3,b
レヴァークーゼン,B04,RsK/K/R/W,W/W/W/R,82,3,c
ライプツィヒ,RBL,W/R/W/R,N/N/N/W,81,0,r
シュトゥットガルト,VFB,W/W/W/R,R/R/R/W,80,1,c
フランクフルト,SGE,K/K/K/W,W/W/W/K,79,1,r
フライブルク,SCF,R/K/R/W,W/W/W/K,78,1,b
ホッフェンハイム,TSG,B/B/B/W,W/W/W/B,78,1,r
マインツ,M05,R/W/R/W,W/W/W/R,76,3,r
ブレーメン,SVW,G/W/G/W,W/G/W/G,76,1,s
ボルシアMG,BMG,W/W/W/G,K/K/K/G,75,3,b
アウクスブルク,FCA,WsG/W/W/R,G/G/G/W,75,3,r
ウニオン・ベルリン,FCU,R/W/R/W,W/R/W/R,75,3,r
ケルン,KOE,W/W/W/R,R/R/R/W,75,1,s
ハンブルガーSV,HSV,W/R/B/B,B/B/B/W,75,3,b
シャルケ04,S04,B/W/B/W,W/W/W/B,74,3,b
エルフェルスベルク,ELV,WhK/K/W/K,K/K/K/W,72,1,c
パーダーボルン,SCP,B/K/B/W,W/W/W/B,71,3,c`],
  ['l1', 'リーグ・アン（フランス）', 'fr', 'eu', `
パリ・サンジェルマン,PSG,N/N/N/W,W/W/W/N,89,0,c
マルセイユ,OM,W/W/W/S,N/N/N/S,82,1,b
モナコ,ASM,WdR/R/W/R,N/N/N/L,80,2,r
リール,LIL,R/N/R/W,W/W/W/N,79,1,c
リヨン,OL,W/W/W/B,N/N/N/W,79,1,c
RCランス,RCL,YvR/K/R/K,K/K/K/Y,80,3,b
ストラスブール,STR,B/W/B/W,W/W/W/B,78,3,c
レンヌ,REN,RsK/K/R/W,W/W/W/R,78,3,s
ニース,NIC,RvK/K/K/W,W/W/W/R,76,3,b
トゥールーズ,TOU,P/P/P/W,W/W/W/P,76,3,r
ブレスト,BRS,R/W/R/W,W/W/W/R,75,0,s
パリFC,PFC,N/N/N/W,W/W/W/N,75,2,b
オセール,AJA,W/W/W/B,B/B/B/W,73,3,r
アンジェ,ANG,WvK/K/K/L,L/L/L/K,72,1,r
ル・アーヴル,HAV,SxN/N/S/W,W/W/W/N,72,0,r
ロリアン,LOR,O/K/O/K,W/W/W/O,74,3,s
トロワ,TRO,B/B/B/W,W/W/W/B,71,1,b
ル・マン,LEM,RvY/R/R/N,N/N/N/W,69,2,r`],
  ['ed', 'エールディヴィジ（オランダ）', 'nl', 'eu', `
PSV,PSV,RvW/K/W/K,N/N/N/W,81,1,s
アヤックス,AJX,WdR/W/W/K,K/K/K/R,79,0,c
フェイエノールト,FEY,RxW/K/K/K,K/K/K/W,79,0,s
AZ,AZA,R/W/W/W,N/N/N/W,76,1,b
トゥウェンテ,TWE,R/R/R/W,W/W/W/R,76,1,s
ユトレヒト,UTR,RxW/W/R/K,B/B/B/W,75,1,b
NEC,NEC,RxG/K/R/W,W/W/W/K,75,3,c
ヘーレンフェーン,HEE,BvW/W/B/R,K/K/K/W,73,1,s
フローニンゲン,GRO,WvG/W/W/K,P/P/P/W,73,1,b
スパルタ・ロッテルダム,SPA,RvW/K/K/K,N/N/N/W,71,1,r
ゴー・アヘッド・イーグルス,GAE,RvY/Y/R/K,W/W/W/R,72,1,r
フォルトゥナ・シッタート,FOR,Y/G/Y/G,G/G/G/Y,71,1,r
PECズヴォレ,PEC,BxW/W/B/N,G/G/G/W,70,1,b
エクセルシオール,EXC,RvK/K/K/W,W/W/W/R,69,1,r
テルスター,TEL,W/W/W/K,K/K/K/W,69,3,r
ADOデン・ハーグ,ADO,YvG/G/Y/K,W/W/W/G,69,1,s
カンブール,CAM,Y/B/Y/B,B/B/B/Y,69,0,s
ヴィレムII,WII,RhW/B/B/B,K/K/K/W,69,2,r`],
  ['pt', 'リーガ・ポルトガル', 'pt', 'eu', `
ポルト,POR,BvW/B/W/N,Y/Y/Y/B,82,0,r
スポルティング,SCP,GhW/K/G/K,K/K/K/G,82,3,c
ベンフィカ,SLB,R/W/R/W,K/K/K/R,82,1,s
ブラガ,SCB,RsW/W/R/W,W/W/W/R,79,3,c
ヴィトーリア・ギマランイス,VSC,W/K/W/K,K/K/K/W,75,1,s
ファマリカン,FAM,W/B/W/B,B/B/B/W,74,1,b
ジル・ヴィセンテ,GIL,R/B/R/W,W/W/W/B,73,1,c
モレイレンセ,MOR,WxG/W/G/K,K/K/K/G,72,1,r
エストリル,EST,Y/B/Y/B,B/B/B/Y,72,3,c
サンタ・クララ,SCL,R/R/R/W,W/W/W/R,71,3,r
リオ・アヴェ,RIO,GvW/W/G/K,N/N/N/W,71,3,r
アロウカ,ARO,Y/B/Y/B,W/W/W/B,71,1,b
カーザ・ピア,CPA,K/K/K/W,W/W/W/K,70,3,r
ナシオナル,NAC,WvK/K/K/Y,Y/Y/Y/K,70,0,s
エストレラ・アマドーラ,EAM,GhR/G/G/W,W/W/W/G,70,3,r
アルヴェルカ,ALV,R/B/R/W,W/W/W/B,70,3,b
マリティモ,MAR,GvR/W/G/W,W/W/W/G,70,1,b
アカデミコ・ヴィゼウ,ACV,K/K/K/W,W/W/W/K,68,2,b`],
  ['br', 'ブラジル・セリエA', 'br', 'br', `
フラメンゴ,FLA,RhK/W/R/W,W/W/W/R,81,1,c
パルメイラス,PAL,G/W/G/W,W/G/W/G,81,2,r
クルゼイロ,CRU,B/W/B/W,W/B/W/B,78,1,b
ミラソウ,MIR,Y/G/Y/G,W/W/W/G,75,0,s
フルミネンセ,FLU,MvG/W/W/W,W/W/W/M,77,1,c
ボタフォゴ,BOT,KvW/K/K/L,W/W/W/K,76,1,r
バイーア,BAH,W/B/R/B,B/B/B/W,76,0,c
サンパウロ,SAO,WhR/W/W/K,RvK/K/K/W,75,2,b
グレミオ,GRE,SvK/K/W/W,W/W/W/B,75,1,s
レッドブル・ブラガンチーノ,RBB,W/R/W/N,N/N/N/W,74,0,r
アトレチコ・ミネイロ,CAM,KvW/K/W/L,W/W/W/K,76,3,b
サントス,SAN,W/W/W/K,KvW/K/K/L,75,1,s
コリンチャンス,COR,W/K/W/K,K/W/K/W,76,2,b
ヴァスコ・ダ・ガマ,VAS,KdW/K/K/R,WdK/W/W/R,75,1,s
ヴィトーリア,VIT,RhK/W/K/W,W/W/W/R,72,3,r
インテルナシオナル,SCI,R/W/W/W,W/R/R/R,74,1,b
コリチーバ,CFC,WhG/K/W/K,G/G/G/W,72,1,r
アトレチコ・パラナエンセ,CAP,RhK/K/K/W,W/W/W/K,74,3,r
シャペコエンセ,CHA,G/G/G/W,W/W/W/G,71,3,r
レモ,REM,N/W/N/W,W/N/W/N,70,1,b`],
];

/** 架空の名前の材料。実在の選手を指さないよう、つづりを少し変えた名字だけを使う */
const w = (s: string) => s.split(' ');
const NAMES: Record<string, string[]> = {
  en: w('ハートリーズ ウェルモア ブラックソーン カーヴィス デントレー エルズワーン フォックスリー グレイソープ ホーリング アイヴァース ケンドルトン ラングフォール マーロウズ ノーブリー オークデン ペンブローズ クインシー ラドクリン ストーンリー サッチャム アンダーウィル ヴェイリー ウィンスロー ヤードリン アシュコーム ブリッジェン コールウェイ ダンフィール'),
  es: w('アルバレーダ ベルモンテス カスターニョ ドゥランゴス エスピナール フエンテロ ガラルド イダルゴス ハラミージョ ラスカーノ モンテロス ナバレーテス オルドーニェ パラシオン ケサーダス リンコネス サラベリア トレホス ウルティア バルデモロ サモラーノス アレナーレス ブスタモンド コルテガ エスカローナ マルケサン ペドレーラ ロブレード'),
  it: w('アルベリーゴ ベッラーノ カルドゥーチ デ・サンティーノ エスポジーノ フォルナーリ ガリバルド ロンバルディーニ マンチーノ ネグローニ オルシーノ パガネッロ クアランタ リナルディーノ サルヴァトーレス テデスコーニ ウベルティーノ ヴィスコンテ ザネッラート バルトロッシ カンパネッロ フェッラリーノ グイドッティ モレッティーノ ペルッツィ ロマニョーロ セヴェリーニ トラモンティ'),
  de: w('アイヒホルツ バウムガルト ブレンナーマン ディートリン エーバーハル ファルケンベル グリュンヴァル ハルテンシュタ イェーガーマン カルテンバッハー リンデンホーフ メルテンス ノイキルヒ オスターマン プフェファーマン ローゼンタール シュタインベッカー タンネンベル ウルマイヤー フォーゲルザン ヴァイスハウプ ツィンマーホフ ゾンマーフェルス クラインハンス ブーフホルツァー ラインハルツ シェーンフェル ヴィンターベル'),
  fr: w('アルヌーヴォー ボーシャンプ カルパンティーヌ デュヴァロワ エスティエンヌ フォンテニー ガルニエロ エルヴィユー ジュベリー ラクロワゼ マルシャンド ノワイエール オリヴィエロ ペルティエール ケルマレック ルブランシュ サン・クレール テシエロン ヴァランタンヌ ヴィルヌーヴェ ドゥラマール ベルナルドン シャルパンテ グランジャン モンフェラン ロシュフォーレ ディアバテス コナンデ'),
  nl: w('ファンデルメール デ・ヨンヘン バッケルス ファンリンデン ホーヘンボーム ヤンセナール クラーセンス ファンデンホーク メイヤーリンク ニューウェンハウ オーステルホフ ペーテルセナ ルイテンベルフ スハープマン テル・ホルスト ファンアルケル フェルメーレン ヴィッテマン ゼイルストラス ブラウエルス デッケリンク エルゼナール ハウトマンス コーニングス ローデウェイク ファンスハイク スミッツェン ドールンボス'),
  pt: w('アルメイドス バルボーザン カルヴァリード ドゥアルティス エステヴェンス フィゲイロス ガルヴォン ジェズアウド ラメイラス マガリャンエス ノゲイロン オリヴェイラス ペレイロン ケイロガ リベイリーニョ サルゲイロン タヴァリス ヴァスコンセル シャヴィエロ ブランダゥン コウチーニョス フレイタス・M モンテイロン ピニェイラス ロドリゲイス テイシェイロ アゼヴェードス マシャディーニョ'),
  br: w('アデミルソーン ブルーノ・カイオ カイキーニョ ダニレーゾ エヴァンドリーゾ ファブリーニョ・S ジオヴァーニョ エルナニーゾ イゴール・ライス ジョアンジーニョ カウアンデル ルアンドロ マテウジーニョ ネイルトン オタヴィーゾ パウレッタ ラファジーニョ サムエルソン チアギーニョ ウェズレイン ヴィトール・ナイ ウィリアネス ヤゴーゾ レナチーニョ ペドリーゾ グスタヴィオ アレクサンジ フェリペーゾ'),
  kr: w('金道潤介 李瑞河 朴時雨星 崔俊瑞煥 鄭夏律 姜泰潾 趙宇晟河 尹載潾 張河俊星 林燦瑞 韓志晟宇 呉賢瑞河 徐東潾 申宇河 権瑞潤 黄道河 安時潾 宋泰瑞煥 柳燦河 洪俊潾 全瑞晟 高夏俊宇 文載河 孫時瑞 梁宇潾 裴道瑞 白燦潤河 許泰河'),
};
const JP_A = w('朝倉 磯崎 梅津 榎並 大須賀 笠松 菊川 桑畑 小早川 榊 沢渡 篠宮 菅沼 瀬戸口 高階 滝本 津島 遠野 中津川 新妻 沼尻 野々村 畑中 日向野 深町 細谷 真壁 三雲 室井 最上 矢吹 湯浅 吉野 若月 和久井 荒巻'), JP_B = w('悠真 陸斗 壮馬 航成 蓮司 大晴 颯介 湊人 岳 亮磨 拓己 駿吾 一颯 玲央 直樹 柊平 晃太 隼也 智暉 遥希');
/** 肌の色の出やすさ（明るい→濃い） */
const SKINS: Record<string, number[]> = { jp: [0, 1, 1], kr: [0, 1, 1], eu: [0, 0, 1, 1, 2, 3, 4], br: [1, 2, 2, 3, 4] };
const FORMS = ['4-3-3', '4-2-3-1', '4-4-2', '3-4-2-1'], STYLES = { b: 'balance', s: 'side', c: 'center', r: 'counter' } as const;

function build(lid: string, pool: string, mix: string, line: string, seed: number): TeamData {
  const [name, code, k1, k2, lv, f, st] = line.split(','), r = new Rng(seed), formation = FORMS[+f], used = new Set<string>(), others = Object.keys(NAMES).filter((k) => k !== pool && k !== 'kr');
  const any = <T>(l: T[]) => l[Math.floor(r.next() * l.length)];
  const players = SQUAD.map(([no, pos]): PlayerData => {
    let nm = '';
    const from = r.next() < (mix === 'eu' ? 0.35 : 0.15) ? any(others) : pool;
    do nm = from === 'jp' ? any(JP_A) + any(JP_B) : any(NAMES[from]); while (used.has(nm));
    used.add(nm);
    const q = +lv - 1 + r.range(-3, 3) - (LINEUPS[formation].includes(no) ? 0 : 4), v = (d: number) => Math.round(Math.min(96, Math.max(25, q + d + r.range(-4, 4))));
    const d = { GK: [-14, -36, -10, 5, 0], DF: [0, -16, -4, 6, 4], MF: [1, -2, 6, -6, 5], FW: [5, 6, -2, -26, 0] }[pos];
    const skin = from === pool ? any(SKINS[mix]) : any(SKINS[from === 'br' ? 'br' : 'eu']);
    return { no, name: nm, pos, spd: v(d[0]), sht: v(d[1]), pas: v(d[2]), def: v(d[3]), sta: v(d[4]), skin, hair: mix === 'jp' || mix === 'kr' || skin > 1 ? +(r.next() < 0.25) : Math.floor(r.next() * 4) };
  });
  const kit = kitOf(k1), g = [kit.shirt, kit.sub].includes(C.G) || kit.shirt === C.D ? ['#f08a24', '#3a1d06'] : ['#8bd13c', '#1f3a14'];
  return { id: `${lid}-${code.toLowerCase()}`, name, code, formation, kit, away: kitOf(k2), gk: { shirt: g[0], shorts: g[1], socks: g[0], accent: g[1], num: g[1] }, lineup: LINEUPS[formation], tactics: { mind: 0, line: 0, press: 0, style: STYLES[st as keyof typeof STYLES] }, players };
}
export interface League { id: string; name: string; teams: TeamData[] }
export const LEAGUES: League[] = DATA.map(([id, name, pool, mix, rows], i) => ({ id, name, teams: rows.trim().split('\n').map((l, n) => build(id, pool, mix, l, 40009 + i * 7919 + n * 131)) }));
