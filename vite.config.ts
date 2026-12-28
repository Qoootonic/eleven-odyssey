import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { pack } from './scripts/pack-windows.ts';

/** ビルドした全ファイルを保存対象にしたサービスワーカーを書き出す */
const serviceWorker = (): Plugin => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const pub = readdirSync('public', { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/').replace(/^public\//, ''));
    const files = ['./', ...Object.keys(bundle).filter((f) => f !== 'index.html'), ...pub];
    const hash = createHash('sha256').update(JSON.stringify(files));
    for (const f of [...pub.map((q) => `public/${q}`), 'index.html']) hash.update(readFileSync(f));
    const source = readFileSync('src/sw.js', 'utf8').replace("'eleven-odyssey-__VERSION__'", `'eleven-odyssey-${hash.digest('hex').slice(0, 12)}'`).replace('= __FILES__', `= ${JSON.stringify(files)}`);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
});
// SINGLE=1 のときは確認用に1つのHTMLへまとめる（サービスワーカーなし）
const single = !!process.env.SINGLE;
/** 試合の計算と通信に関わる中身の版。オンライン対戦では、これが同じ端末同士だけが対戦できる */
const netVersion = () => {
  const h = createHash('sha256');
  for (const d of ['src/sim', 'src/net', 'src/data/teams']) for (const f of readdirSync(d).sort()) h.update(readFileSync(`${d}/${f}`));
  for (const f of ['src/data/clubs.ts', 'src/data/leagues.ts', 'src/modes/pk.ts', 'src/ui/online.ts', 'src/ui/clash.ts', 'src/ui/color.ts']) h.update(readFileSync(f));
  return h.digest('hex').slice(0, 12);
};
export default defineConfig({
  base: './',
  define: { __SW__: JSON.stringify(!single), __NET__: JSON.stringify(netVersion()) },
  publicDir: single ? false : 'public',
  plugins: single ? [viteSingleFile(), { name: 'no-pwa', transformIndexHtml: (h) => h.replace(/<!-- boot -->[^]*<!-- \/boot -->\n/, '').replace(/<link rel="(manifest|apple-touch-icon)"[^>]*>\n/g, '') }] : [serviceWorker(), { name: 'windows', apply: 'build', enforce: 'post', closeBundle() { console.log(`Windows版 ${(pack('dist') / 1048576).toFixed(1)}MB`); } }],
  worker: { format: 'es' },
  test: { testTimeout: 30_000 },
  build: { outDir: single ? 'dist-single' : 'dist', chunkSizeWarningLimit: 1200 },
});
