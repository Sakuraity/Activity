import test from 'node:test';
import assert from 'node:assert/strict';
import { context, results, recent } from '../extension/model.js';

const home = { id: 30, windowId: 1, groupId: -1, url: 'chrome://newtab/', lastAccessed: 300 };
const pages = [
  { id: 1, windowId: 1, groupId: 5, url: 'https://docs.test/a', title: '文档', lastAccessed: 12 },
  { id: 2, windowId: 1, groupId: 5, url: 'https://docs.test/%E5%9B%BE', title: '文档首页', lastAccessed: 98 },
  { id: 3, windowId: 1, groupId: -1, url: 'https://docs.test/b', title: '文档', lastAccessed: 100 },
  { id: 4, windowId: 2, groupId: 7, url: 'https://docs.test/c', title: '文档', lastAccessed: 150 }
];
const groups = new Map([[5, { title: '任务 A' }], [7, { title: '调研' }]]);

test('未分组的新页沿用上次任务；组内的新页只认实际组，原生页面不被修改', () => {
  const tabs = [home, ...pages];
  assert.deepEqual(context(tabs, home, 2), { windowId: 1, own: false, groupId: 5, previousId: 2 });
  assert.equal(home.groupId, -1);
  assert.equal(context(tabs, { ...home, groupId: 8 }, 2).groupId, 8);
  assert.equal(context(tabs, home, 4).previousId, 3);
  assert.equal(context(tabs, home, 3).groupId, -1);
  assert.equal(context(tabs, pages[2], 2).groupId, -1);
});

test('按上下文、匹配程度和上次访问排序；组名、中文网址和标题可组合', () => {
  const ctx = context(pages, home, 2);
  const ids = q => results(pages, groups, ctx, q).map(t => t.id);
  assert.deepEqual(ids(''), [2, 1, 3, 4]);
  assert.deepEqual(ids('文档'), [1, 2, 3, 4]);
  assert.deepEqual(ids('任务 Ａ 图 Docs'), [2]);
  assert.deepEqual(ids('调研 docs'), [4]);
  assert.deepEqual(ids('调研 首页'), []);
});

test('去掉其他窗口仍有的副本，整窗关闭仅返回单页，重复网址保留最新会话', () => {
  const url = 'https://closed.test/';
  const entries = recent([
    { tab: { url, sessionId: 'new' } },
    { window: { sessionId: 'window', tabs: [pages[3], home, { url: 'https://single.test/' }] } },
    { tab: { url, sessionId: 'old' } }
  ], pages);
  assert.deepEqual(entries.map(t => [t.url, t.sessionId]), [[url, 'new'], ['https://single.test/', undefined]]);
});
