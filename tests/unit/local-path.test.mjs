import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveLocalPath } from '../../src/shared/local-path.ts';
import { detectLocalPath } from '../../src/shared/local-path-detect.ts';

test('resolveLocalPath：file:// 两种形态与盘符/反斜杠/双斜杠归一', () => {
  const cases = [
    ['file:///D:/foo/bar', 'D:/foo/bar'],
    ['file://D:/foo/bar', 'D:/foo/bar'],
    ['file:///C:/Users/joke', 'C:/Users/joke'],
    ['file://C:/Users/joke', 'C:/Users/joke'],
    ['D:/foo/bar', 'D:/foo/bar'],
    ['D:\\foo\\bar', 'D:/foo/bar'],
    ['C://foo//bar', 'C:/foo/bar'],
    ['C:/', 'C:/'],
    ['D:\\', 'D:/'],
    ['file:///D:/', 'D:/'],
    ['  file:///D:/Temp/proj  ', 'D:/Temp/proj'],
  ];
  for (const [input, expected] of cases) {
    assert.equal(resolveLocalPath(input, 'win32'), expected, input);
  }
});

test('resolveLocalPath：POSIX 绝对根按平台判定', () => {
  assert.equal(resolveLocalPath('/abs/path', 'linux'), '/abs/path');
  assert.equal(resolveLocalPath('file:///tmp/proj', 'linux'), '/tmp/proj');
  assert.equal(resolveLocalPath('/abs/path', 'win32'), '');
  assert.equal(resolveLocalPath('file:///tmp/proj', 'win32'), '');
});

test('resolveLocalPath：拒绝网络 URL、UNC、相对路径与空值', () => {
  const bad = [
    '', '   ', null, undefined, 42,
    'http://example.com/a', 'https://example.com/a', 'nxkv://task/123',
    'file://server/share', 'file://server/share/dir', '\\\\server\\share',
    'foo/bar', './rel', '../up', 'C:relative', 'mailto:a@b.com',
    'D:/bad\nline',
  ];
  for (const input of bad) {
    assert.equal(resolveLocalPath(input, 'win32'), '', String(input));
  }
});

test('detectLocalPath：正文里的本机路径命中且标点留在文本里', () => {
  const text = '见 C:/Users/joke/proj，另有 D:\\Temp\\a 和 file:///D:/foo/bar。';
  const hits = detectLocalPath(text, 'win32');
  assert.deepEqual(
    hits.map((h) => [h.raw, h.path]),
    [
      ['C:/Users/joke/proj', 'C:/Users/joke/proj'],
      ['D:\\Temp\\a', 'D:/Temp/a'],
      ['file:///D:/foo/bar', 'D:/foo/bar'],
    ],
  );
  for (const h of hits) assert.equal(text.slice(h.start, h.end), h.raw);
});

test('detectLocalPath：双斜杠与 file://D:/ 形态也命中', () => {
  const hits = detectLocalPath('C://foo//bar 和 file://D:/x/y', 'win32');
  assert.deepEqual(hits.map((h) => h.path), ['C:/foo/bar', 'D:/x/y']);
});

test('detectLocalPath：不误判普通 URL、nxkv:// 与网络 file://', () => {
  const text = '打开 https://example.com/D:/fake 或 nxkv://task/12，或 file://server/share 都不算本机路径';
  assert.deepEqual(detectLocalPath(text, 'win32'), []);
});

test('detectLocalPath：裸 POSIX 路径只在非 Windows 命中', () => {
  assert.deepEqual(detectLocalPath('看 /tmp/foo/bar 目录', 'linux').map((h) => h.path), ['/tmp/foo/bar']);
  assert.deepEqual(detectLocalPath('看 /tmp/foo/bar 目录', 'win32'), []);
});
