import { DurableObject } from 'cloudflare:workers';

/**
 * オンライン対戦の受付と中継。/api/room/123456 に2人が WebSocket でつなぎ、届いた内容をそのまま相手へ渡す。
 * 端末同士が直接つながれば、ここを通るのは最初のやり取りだけになる。
 * 待っている間は休止できる書き方（acceptWebSocket）なので、つないだままでも時間の料金はかからない。
 */
interface Env { ROOM: DurableObjectNamespace<Room>; ASSETS: Fetcher }
interface Info { host: string; guest: string; born: number }
const MAX_MSG = 400_000, EMPTY = 3 * 60_000, LIFE = 4 * 3600_000;

export default {
  async fetch(req, env) {
    const u = new URL(req.url), code = /^\/api\/room\/(\d{6})$/.exec(u.pathname)?.[1];
    if (!code) return u.pathname.startsWith('/api/') ? new Response('not found', { status: 404 }) : env.ASSETS.fetch(req);
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket only', { status: 426 });
    // ほかのサイトから無料枠を使われないようにする
    let origin = ''; try { origin = new URL(req.headers.get('Origin') ?? '').host; } catch { /* 下で断る */ }
    if (origin !== u.host) return new Response('forbidden', { status: 403 });
    if (!/^[0-9a-f]{32}$/.test(u.searchParams.get('t') ?? '')) return new Response('bad request', { status: 400 });
    return env.ROOM.get(env.ROOM.idFromName(code)).fetch(req);
  },
} satisfies ExportedHandler<Env>;

export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }
  private live(role: string, not?: WebSocket) { return this.ctx.getWebSockets(role).filter((w) => w !== not && w.readyState === WebSocket.OPEN); }

  async fetch(req: Request): Promise<Response> {
    const u = new URL(req.url), t = u.searchParams.get('t')!, host = u.searchParams.get('as') === 'host', [client, server] = Object.values(new WebSocketPair());
    // 断る理由は、つないでから閉じて伝える（つなぐ前に断ると、ブラウザでは理由が読めない）
    const refuse = (code: number, why: string) => { server.accept(); server.close(code, why); return new Response(null, { status: 101, webSocket: client }); };
    let room = await this.ctx.storage.get<Info>('room');
    if (host) {
      if (room && room.host !== t) return refuse(4001, 'taken');
      if (!room) { room = { host: t, guest: '', born: Date.now() }; await this.ctx.storage.put('room', room); }
    } else {
      if (!room) return refuse(4002, 'none');
      if (room.guest !== t) {
        if (room.guest && this.live('guest').length) return refuse(4003, 'full');
        room.guest = t; await this.ctx.storage.put('room', room);
      }
    }
    const me = host ? 'host' : 'guest', you = host ? 'guest' : 'host';
    for (const w of this.live(me)) w.close(4004, 'replaced');
    this.ctx.acceptWebSocket(server, [me]);
    await this.ctx.storage.setAlarm(room.born + LIFE);
    const peers = this.live(you);
    server.send(JSON.stringify({ k: '_peer', on: peers.length > 0 }));
    for (const w of peers) w.send('{"k":"_peer","on":true}');
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    if ((typeof msg === 'string' ? msg.length : msg.byteLength) > MAX_MSG) { ws.close(1009, 'too big'); return; }
    const you = this.ctx.getTags(ws)[0] === 'host' ? 'guest' : 'host';
    for (const w of this.live(you)) w.send(msg);
  }
  async webSocketClose(ws: WebSocket) { await this.gone(ws); }
  async webSocketError(ws: WebSocket) { await this.gone(ws); }
  private async gone(ws: WebSocket) {
    const me = this.ctx.getTags(ws)[0], you = me === 'host' ? 'guest' : 'host';
    if (this.live(me, ws).length) return; // つなぎ直した後の古い接続
    const peers = this.live(you);
    for (const w of peers) w.send('{"k":"_peer","on":false}');
    if (!peers.length) await this.ctx.storage.setAlarm(Date.now() + EMPTY);
  }
  /** 誰もいなくなった部屋と、長く開いたままの部屋を片付ける */
  async alarm() {
    for (const w of this.ctx.getWebSockets()) w.close(4005, 'expired');
    await this.ctx.storage.deleteAll();
  }
}
