/** Windows 版を作る。入れ物の windows/launcher.exe の後ろに、ビルドしたゲームを ZIP にして付ける */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';

/** 公開先。確認用に、ほかの場所を指す Windows 版も作れる */
export const SITE = process.env.WIN_SITE ?? 'https://eleven-odyssey.qoootonic.workers.dev', EXE = 'download/ElevenOdyssey.exe';

/** 入れ物のソースの印 */
export function sourceHash(dir = 'windows') {
  const h = createHash('sha256');
  for (const f of ['go.mod', 'go.sum', 'main_windows.go', 'serve.go', 'update.go', 'winres/winres.json']) h.update(readFileSync(`${dir}/${f}`));
  return h.digest('hex').slice(0, 16);
}

/** ZIP を作る。at は、ファイルの中で ZIP が始まる位置 */
export function zip(files: [string, Uint8Array][], at = 0) {
  const body: Buffer[] = [], list: Buffer[] = []; let pos = at;
  for (const [name, data] of files) {
    const n = Buffer.from(name), small = deflateRawSync(data, { level: 9 }), raw = small.length >= data.length, d = raw ? Buffer.from(data) : small;
    const head = Buffer.alloc(26); // 版, 印(UTF-8), 方式, 時刻, 日付(1980-01-01), CRC, 大きさ, 元の大きさ, 名前の長さ, おまけ
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x800, 2); head.writeUInt16LE(raw ? 0 : 8, 4); head.writeUInt16LE(0x21, 8);
    head.writeUInt32LE(crc32(data), 10); head.writeUInt32LE(d.length, 14); head.writeUInt32LE(data.length, 18); head.writeUInt16LE(n.length, 22);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(pos, 10);
    body.push(Buffer.from('PK\x03\x04', 'latin1'), head, n, d); list.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, tail, n);
    pos += 30 + n.length + d.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4); end.writeUInt16LE(files.length, 6); end.writeUInt32LE(dir.length, 8); end.writeUInt32LE(pos, 12);
  return Buffer.concat([...body, dir, Buffer.from('PK\x05\x06', 'latin1'), end]);
}

export function pack(dist: string) {
  const all = readdirSync(dist, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').slice(dist.length + 1)).filter((f) => f !== 'sw.js' && f !== 'version.json' && !f.startsWith('download/')).sort();
  const files = all.map((f): [string, Uint8Array] => [f, readFileSync(`${dist}/${f}`)]), base = readFileSync('windows/launcher.exe'), h = createHash('sha256').update(base);
  for (const [n, d] of files) h.update(n).update(d);
  const v = h.digest('hex').slice(0, 12), out = Buffer.concat([base, zip([['windows.json', Buffer.from(JSON.stringify({ site: SITE, v }))], ...files], base.length)]);
  if (out.length > 25 * 1024 * 1024) throw Error('Windows版が、Cloudflare に置ける大きさ（25MB）を超えました');
  mkdirSync(`${dist}/download`, { recursive: true });
  writeFileSync(`${dist}/${EXE}`, out); writeFileSync(`${dist}/version.json`, JSON.stringify({ v, size: out.length, sha256: createHash('sha256').update(out).digest('hex') }));
  return out.length;
}

if (process.argv[2] === 'hash') console.log(sourceHash('.'));
if (process.argv[2] === 'pack') pack(process.argv[3]);
