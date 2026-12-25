/**
 * 相手との通信。まず Cloudflare の部屋（WebSocket）で出会い、そこから WebRTC で直接つなぐ。
 * 直接つながらないとき、途中で切れたときは、自動で部屋の中継に切り替える。
 */
export type Why = 'none' | 'full' | 'expired' | 'replaced' | 'net' | '';
export interface Msg { k: string; [x: string]: unknown }
const STUN = [{ urls: 'stun:stun.cloudflare.com:3478' }];
const hex = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const digits = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
export const RELAY_GAP = 50, DIRECT_GAP = 16;

export class Link {
  code = '';
  readonly host: boolean;
  /** 直接つながず、いつも中継を使う */
  relayOnly: boolean;
  peer = false;
  onMsg: (m: Msg) => void = () => {};
  onBin: (u: Uint8Array) => void = () => {};
  /** 部屋に入った、相手が来た・離れた、切れたなど、表示を変えるとき */
  onState: () => void = () => {};
  /** 部屋に入れなかった、または部屋が無くなった */
  onDead: (why: Why) => void = () => {};
  /** 相手が（つなぎ直しも含めて）来たとき */
  onPeer: () => void = () => {};
  /** 送った数。無料枠の使い方を確かめるため */
  sent = { relay: 0, direct: 0 };
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private token = hex();
  private closed = false;
  private entered = false;
  private tries = 0;
  private lost = 0;
  private heardDirect = -1e9;
  private ping = 0;
  private timer = 0;
  private beat = 0;
  private wasDirect = false;
  private ice: RTCIceCandidateInit[] = [];

  constructor(code: string | null, relayOnly: boolean) {
    this.host = code === null; this.relayOnly = relayOnly; this.code = code ?? digits();
    this.open();
    this.ping = window.setInterval(() => { if (this.ws?.readyState === 1) this.ws.send('ping'); }, 25000);
    // 試合をしていない間も、直接の接続が生きているかを確かめる
    this.beat = window.setInterval(() => { if (this.dc?.readyState === 'open') try { this.dc.send(new Uint8Array([0])); } catch { /* 閉じる途中 */ } if (this.wasDirect !== this.direct) { this.wasDirect = this.direct; this.onState(); } }, 500);
  }
  get joined() { return this.entered && this.ws?.readyState === 1; }
  get dead() { return this.closed; }
  /** 直接つながっていて、最近も届いているか */
  get direct() { return this.dc?.readyState === 'open' && performance.now() - this.heardDirect < 1500; }

  private open() {
    if (this.closed) return;
    const u = new URL(`/api/room/${this.code}?as=${this.host ? 'host' : 'guest'}&t=${this.token}`, location.href);
    u.protocol = u.protocol === 'http:' ? 'ws:' : 'wss:';
    let ws: WebSocket;
    try { ws = new WebSocket(u); } catch { this.die('net'); return; }
    this.ws = ws; ws.binaryType = 'arraybuffer';
    ws.onopen = () => { if (ws === this.ws) this.onState(); };
    ws.onmessage = (e) => {
      if (ws !== this.ws || e.data === 'pong') return;
      if (typeof e.data !== 'string') { this.onBin(new Uint8Array(e.data as ArrayBuffer)); return; }
      let m: Msg; try { m = JSON.parse(e.data); } catch { return; }
      if (m?.k === '_peer') {
        this.entered = true; this.tries = 0; this.lost = 0; this.peer = m.on === true;
        if (this.peer) { this.onPeer(); if (this.host) void this.offer(); }
        this.onState();
      } else if (m?.k === '_rtc') void this.signal(m);
      else if (typeof m?.k === 'string') this.onMsg(m);
    };
    ws.onclose = (e) => {
      if (ws !== this.ws || this.closed) return;
      if (e.code === 4001 && !this.entered && this.tries++ < 6) { this.code = digits(); this.open(); return; } // 番号がほかの部屋と重なった
      const why = ({ 4002: 'none', 4003: 'full', 4004: 'replaced', 4005: 'expired' } as Record<number, Why>)[e.code];
      if (why) { this.die(why); return; }
      if (!this.entered && ++this.tries > 2) { this.die('net'); return; }
      // 電波が途切れたときは、しばらくつなぎ直しを続ける
      if (this.entered) { this.lost ||= performance.now(); if (performance.now() - this.lost > 90000 && !this.direct) { this.die('net'); return; } }
      this.onState();
      this.timer = window.setTimeout(() => this.open(), Math.min(4000, 400 * 2 ** Math.min(4, this.entered ? this.tries++ : this.tries)));
    };
  }
  private die(why: Why) { if (this.closed) return; this.close(false); this.onDead(why); }
  close(bye = true) {
    if (this.closed) return;
    if (bye) this.send({ k: 'bye' });
    this.closed = true; clearInterval(this.ping); clearInterval(this.beat); clearTimeout(this.timer);
    this.ws?.close(1000); this.drop();
  }
  /** 必ず順番どおりに届く連絡。部屋の中継を通る */
  send(m: Msg): boolean { if (this.ws?.readyState !== 1) return false; this.ws.send(JSON.stringify(m)); this.sent.relay++; return true; }
  /** 試合中の操作。失われても次の分に含まれるので、届いたかは確かめない */
  sendBin(u: Uint8Array<ArrayBuffer>) {
    if (this.dc?.readyState === 'open') {
      if (this.dc.bufferedAmount < 20000) try { this.dc.send(u); this.sent.direct++; } catch { /* 閉じる途中 */ }
      if (this.direct) return;
    }
    if (this.ws?.readyState === 1 && this.ws.bufferedAmount < 60000 && performance.now() - this.lastRelay > RELAY_GAP - 4) { this.lastRelay = performance.now(); this.ws.send(u); this.sent.relay++; }
  }
  private lastRelay = 0;

  // ───────── 直接つなぐ ─────────
  private drop() { const p = this.pc; this.pc = null; this.dc = null; this.ice = []; try { p?.close(); } catch { /* 済み */ } }
  private make(): RTCPeerConnection | null {
    this.drop();
    if (this.relayOnly || typeof RTCPeerConnection === 'undefined') return null;
    let pc: RTCPeerConnection; try { pc = new RTCPeerConnection({ iceServers: STUN }); } catch { return null; }
    this.pc = pc;
    pc.onicecandidate = (e) => { if (e.candidate && pc === this.pc) this.send({ k: '_rtc', ice: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { if (pc === this.pc) this.onState(); };
    return pc;
  }
  private use(dc: RTCDataChannel) {
    this.dc = dc; dc.binaryType = 'arraybuffer';
    dc.onopen = () => { try { dc.send(new Uint8Array([0])); } catch { /* 次で送る */ } this.onState(); };
    dc.onmessage = (e) => { this.heardDirect = performance.now(); if (e.data instanceof ArrayBuffer) this.onBin(new Uint8Array(e.data)); };
    dc.onclose = () => { if (dc === this.dc) { this.dc = null; this.onState(); } };
  }
  private async offer() {
    if (this.direct) return;
    const pc = this.make(); if (!pc) return;
    try {
      this.use(pc.createDataChannel('g', { ordered: false, maxRetransmits: 0 }));
      await pc.setLocalDescription();
      this.send({ k: '_rtc', sdp: pc.localDescription!.toJSON() });
    } catch { this.drop(); }
  }
  private async signal(m: Msg) {
    try {
      const sdp = m.sdp as RTCSessionDescriptionInit | undefined, ice = m.ice as RTCIceCandidateInit | undefined;
      if (sdp?.type === 'offer' && !this.host) {
        const pc = this.make(); if (!pc) return;
        pc.ondatachannel = (e) => this.use(e.channel);
        await pc.setRemoteDescription(sdp); await pc.setLocalDescription();
        this.send({ k: '_rtc', sdp: pc.localDescription!.toJSON() });
        await this.flush(pc);
      } else if (sdp?.type === 'answer' && this.host && this.pc) { const pc = this.pc; await pc.setRemoteDescription(sdp); await this.flush(pc); }
      else if (ice) { if (this.pc?.remoteDescription) await this.pc.addIceCandidate(ice); else this.ice.push(ice); }
    } catch { /* 直接つながらなくても、中継で続けられる */ }
  }
  private async flush(pc: RTCPeerConnection) { const l = this.ice; this.ice = []; for (const c of l) await pc.addIceCandidate(c).catch(() => {}); }
}
