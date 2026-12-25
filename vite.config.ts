import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
// SINGLE=1 のときは確認用に1つのHTMLへまとめる
export default defineConfig({
  base: './',
  plugins: process.env.SINGLE ? [viteSingleFile()] : [],
  build: { outDir: process.env.SINGLE ? 'dist-single' : 'dist', chunkSizeWarningLimit: 1200 },
});
