import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** ビルドした全ファイルを保存対象にしたサービスワーカーを書き出す */
const serviceWorker = (): Plugin => ({
  name: 'service-worker',
  apply: 'build',
  generateBundle(_, bundle) {
    const pub = readdirSync('public', { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => `${f.parentPath}/${f.name}`.replace(/^public\//, ''));
    const files = ['./', ...Object.keys(bundle).filter((f) => f !== 'index.html'), ...pub];
    const hash = createHash('sha256').update(JSON.stringify(files));
    for (const f of [...pub.map((q) => `public/${q}`), 'index.html']) hash.update(readFileSync(f));
    const source = readFileSync('src/sw.js', 'utf8').replace("'eleven-odyssey-__VERSION__'", `'eleven-odyssey-${hash.digest('hex').slice(0, 12)}'`).replace('= __FILES__', `= ${JSON.stringify(files)}`);
    this.emitFile({ type: 'asset', fileName: 'sw.js', source });
  },
});
// SINGLE=1 のときは確認用に1つのHTMLへまとめる（サービスワーカーなし）
const single = !!process.env.SINGLE;
export default defineConfig({
  base: './',
  define: { __SW__: JSON.stringify(!single) },
  publicDir: single ? false : 'public',
  plugins: single ? [viteSingleFile(), { name: 'no-pwa', transformIndexHtml: (h) => h.replace(/<link rel="(manifest|apple-touch-icon)"[^>]*>\n/g, '') }] : [serviceWorker()],
  worker: { format: 'es' },
  test: { testTimeout: 30_000 },
  build: { outDir: single ? 'dist-single' : 'dist', chunkSizeWarningLimit: 1200 },
});
