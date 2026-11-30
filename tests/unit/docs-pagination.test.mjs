// #218：main 文档列表的分页口径。
//
// 用户反馈「这个 main 的页面列表需要支持分页 api，全部显示很占用内存且无上限」：
// 这里锁住 docs.list 的三个新参数——offset / limit / q，以及出参里的
// matched（命中数）/ total（全库数）——同时确认不传 limit 时仍是原来的全量语义
// （CLI、双链索引等老调用不能变）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createTestStore } from '../support/test-store.mjs';

const md5 = (s) => createHash('md5').update(s, 'utf8').digest('hex');

test('#218 docs.list 支持 offset/limit/q，默认仍是全量', async () => {
  const s = await createTestStore({ open: true, importLegacy: false });
  try {
    const db = s.db;
    const at = Date.now();
    const bodies = Array.from({ length: 7 }, (_, i) => `# 文档 ${i}\n\n正文 ${i}\n`);
    bodies.forEach((body, i) => {
      const id = `ref_${String(i + 1).padStart(16, '0')}`;
      db.run(
        `INSERT INTO refs (id, type, locator, state, version, deleted_at, created_at, updated_at)
         VALUES (:id, 'md', '', '', 0, NULL, :at, :at)`,
        { id, at: at + i }
      );
      db.run(
        `INSERT INTO ref_bodies (ref_id, body, body_bytes, body_hash, updated_at)
         VALUES (:id, :body, :bytes, :hash, :at)`,
        { id, body, bytes: Buffer.byteLength(body, 'utf8'), hash: md5(body), at: at + i }
      );
    });

    const { listDocs } = await import('../../src/modules/docs/service.js');

    // 老语义：不给 limit = 全量，count 仍是篇数
    const all = await listDocs({});
    assert.equal(all.docs.length, 7);
    assert.equal(all.count, 7);
    assert.equal(all.total, 7);

    // 第一页 + 中间页：只回这一页，但 count/total 报全量
    const p0 = await listDocs({ offset: 0, limit: 3 });
    assert.equal(p0.docs.length, 3);
    assert.equal(p0.count, 7);
    assert.equal(p0.total, 7);
    assert.equal(p0.offset, 0);
    assert.equal(p0.limit, 3);
    assert.deepEqual(p0.docs.map((d) => d.refId), all.docs.slice(0, 3).map((d) => d.refId));

    const p2 = await listDocs({ offset: 6, limit: 3 });
    assert.equal(p2.docs.length, 1);
    assert.deepEqual(p2.docs.map((d) => d.refId), all.docs.slice(6).map((d) => d.refId));

    // 关键词在服务端收窄：matched 是命中数，total 仍是全库
    const q = await listDocs({ q: '文档 3' });
    assert.equal(q.count, 1);
    assert.equal(q.total, 7);
    assert.match(String(q.docs[0].name), /文档 3/);

    // 关键词 + 分页：先过滤再切片
    const qp = await listDocs({ q: '文档', offset: 2, limit: 2 });
    assert.equal(qp.count, 7);
    assert.equal(qp.total, 7);
    assert.deepEqual(qp.docs.map((d) => d.refId), all.docs.slice(2, 4).map((d) => d.refId));
  } finally {
    s.reset();
  }
});
