import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { sourceHash, zip } from '../scripts/pack-windows.ts';

it('Windows版の入れ物は、今のソースから作ってある（違う時は windows/build.sh を実行）', () => {
  const exe = readFileSync('windows/launcher.exe');
  expect(exe.subarray(0, 2).toString()).toBe('MZ');
  expect(exe.includes(`src:${sourceHash()}`)).toBe(true);
});
it('EXEの後ろに付けたZIPを、ふつうの道具で読める', () => {
  const head = Buffer.from('MZ 入れ物'), f = join(mkdtempSync(join(tmpdir(), 'eo-')), 'a.zip'), big = Buffer.alloc(50000, 'あ');
  writeFileSync(f, Buffer.concat([head, zip([['名前.txt', Buffer.from('x')], ['b/big.bin', big]], head.length)]));
  const out = execFileSync('python3', ['-I', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print([(i.filename,i.file_size) for i in z.infolist()])', f], { encoding: 'utf8' });
  expect(out).toContain("('名前.txt', 1), ('b/big.bin', 50000)");
});
