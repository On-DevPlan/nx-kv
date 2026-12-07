// 仓库 key 纯函数单测（vitest 车道 · colocated）。核心契约：同一仓库的 N 种
// 写法必须归一成同一个 key（「登记的是 A、成员表里是 B」就是这里破的）。
import { describe, expect, it } from 'vitest';
import { keyFromRemote, normalizeKey } from './repo-key.js';

describe('normalizeKey', () => {
  it('空白与非法字符压成 -，剥 .git 尾，斜杠收拢，小写', () => {
    expect(normalizeKey('My Repo')).toBe('my-repo');
    expect(normalizeKey('a<b>:c')).toBe('a-b--c');
    expect(normalizeKey('repo.git')).toBe('repo');
    expect(normalizeKey('a//b///c')).toBe('a/b/c');
    expect(normalizeKey('/lead/trail/')).toBe('lead/trail');
    expect(normalizeKey('MixedCase')).toBe('mixedcase');
  });

  it('空 key 返回空串（合法性由调用方校验）', () => {
    expect(normalizeKey('')).toBe('');
    expect(normalizeKey(null)).toBe('');
  });

  it('超长截 160', () => {
    expect(normalizeKey('x'.repeat(161))).toHaveLength(160);
  });
});

describe('keyFromRemote（N 种写法归一成同一个 key）', () => {
  it('scp 语法 git@host:path', () => {
    expect(keyFromRemote('git@github.com:me/repo.git')).toBe('github.com/me/repo');
  });

  it('http(s) 带 user@ 与端口', () => {
    expect(keyFromRemote('https://user@github.com:8443/me/repo/')).toBe('github.com/me/repo');
    expect(keyFromRemote('http://github.com/me/repo')).toBe('github.com/me/repo');
  });

  it('ssh 协议 + host 别名归一（ssh.github.com → github.com）', () => {
    expect(keyFromRemote('ssh://git@ssh.github.com/me/repo.git')).toBe('github.com/me/repo');
    expect(keyFromRemote('git@www.github.com:me/repo.git')).toBe('github.com/me/repo');
  });

  it('file:// 盘符冒号：两斜杠形式会丢，三斜杠形式不丢（实现与注释不符，现状钉住待定夺）', () => {
    // 注释声称 file:///D:/path 也要丢盘符冒号，但前导斜杠让盘符正则 ^([a-z]): 落空——
    // 同一位置的两种写法会归一成不同 key，这正是注释要防的「登记 A、成员表 B」。
    // 改行为会动已存的 key，需单独决策；测试只钉现状。
    expect(keyFromRemote('file://D:/path/repo.git')).toBe('d/path/repo');
    expect(keyFromRemote('file:///D:/path/repo.git')).toBe('d:/path/repo');
    expect(keyFromRemote('file:///tmp/x')).toBe('tmp/x');
  });

  it('空地址返回空串', () => {
    expect(keyFromRemote('')).toBe('');
    expect(keyFromRemote(null)).toBe('');
  });
});
