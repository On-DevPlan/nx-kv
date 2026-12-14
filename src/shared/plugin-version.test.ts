import { describe, expect, it } from 'vitest';
import { compareVersions } from './plugin-version.js';

describe('compareVersions', () => {
  it('相等（含前缀 v 与缺省段）', () => {
    expect(compareVersions('1.2.3', '1.2.3')).toBe(0);
    expect(compareVersions('v1.2.3', '1.2.3')).toBe(0);
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
  });

  it('按段数值比，不按字典序', () => {
    expect(compareVersions('1.2.3', '1.10.0')).toBe(-1);
    expect(compareVersions('2.0.0', '1.99.99')).toBe(1);
  });

  it('预发布低于同核心版本的正式版', () => {
    expect(compareVersions('1.2.0-beta.1', '1.2.0')).toBe(-1);
    expect(compareVersions('1.2.0', '1.2.0-beta.1')).toBe(1);
    expect(compareVersions('1.2.0-beta.1', '1.2.0-beta.2')).toBe(-1);
  });

  it('空串：缺失一侧视为最小', () => {
    expect(compareVersions('', '')).toBe(0);
    expect(compareVersions('', '1.0.0')).toBe(-1);
    expect(compareVersions('1.0.0', '')).toBe(1);
  });
});
