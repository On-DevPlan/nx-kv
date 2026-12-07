// 任务标题口径单测（vitest 车道 · colocated）。两种口径的差异是本文件的验收点：
// taskTitleOf = 首个非空行；taskHeadingOf = 首个 # 标题优先。
import { describe, expect, it } from 'vitest';
import { taskHeadingOf, taskTitleOf } from './task-title.js';

describe('taskTitleOf（首个非空行口径）', () => {
  it('取首个非空行并剥前导 #，前导空行跳过', () => {
    expect(taskTitleOf('# 标题\n正文')).toBe('标题');
    expect(taskTitleOf('\n\n  # 缩进标题  \n正文')).toBe('缩进标题');
    expect(taskTitleOf('普通首行\n# 不是标题')).toBe('普通首行');
  });

  it('空正文返回空串', () => {
    expect(taskTitleOf('')).toBe('');
    expect(taskTitleOf(null)).toBe('');
    expect(taskTitleOf('\n \n')).toBe('');
  });

  it('超长截 80 字（现状：不加省略号——与函数注释不符，是已知口径瑕疵）', () => {
    const long = '字'.repeat(81);
    expect(taskTitleOf(long)).toHaveLength(80);
    expect(taskTitleOf(long)).not.toContain('…');
  });
});

describe('taskHeadingOf（# 标题优先口径）', () => {
  it('任何位置的 # 标题优先于首个非空行', () => {
    expect(taskHeadingOf('普通首行\n# 真标题')).toBe('真标题');
    expect(taskHeadingOf('# 真标题\n普通行')).toBe('真标题');
  });

  it('没有 # 标题时回落到首个非空行', () => {
    expect(taskHeadingOf('普通首行\n第二行')).toBe('普通首行');
  });

  it('超长截 80 字加省略号', () => {
    const out = taskHeadingOf('# ' + '字'.repeat(85));
    expect(out).toHaveLength(81);
    expect(out.endsWith('…')).toBe(true);
  });
});
