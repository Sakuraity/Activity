import { address, isHome, nameOf, hostOf, context, recent, results, duplicates, emptiedGroups } from './model.js';
import { $, input, list, groupLabel, icon, node, notice, page, run, ask, closeTabs } from './view.js';

const side = $('.side') ? await import('./panel.js') : null;
const filter = $('#filter');
const closed = $('#closed');
const cleanup = node('div', '', 'cleanup');
const summary = node('span');
const dedupe = node('button', '一键去重');
summary.id = 'duplicates';
dedupe.setAttribute('aria-describedby', summary.id);
dedupe.title = '按完整网址去重，优先保留最近访问的页面。当前页、固定页、正在发声的页面和共享组内的页面不会关闭。';
cleanup.hidden = true;
cleanup.append(icon('tabs'), summary, dedupe);
$('#feedback').before(cleanup);
let state, selected, revision = 0;

function updateFilter({ opened, groups, ctx }) {
  const selectedGroup = filter.value;
  const options = new Map();
  if (opened.some(t => t.pinned)) options.set('pinned', new Option('已固定', 'pinned'));
  for (const tab of opened) {
    const value = String(tab.groupId);
    if (options.has(value)) continue;
    const suffix = tab.groupId === -1 || tab.windowId === ctx.windowId ? '' : ' · 其他窗口';
    options.set(value, new Option(nameOf(groups.get(tab.groupId)) + suffix, value));
  }
  filter.replaceChildren(new Option('全部标签组', ''), ...options.values());
  if (options.has(selectedGroup)) filter.value = selectedGroup;
}

function renderHome(opened, past, groups, ctx) {
  $('#count').textContent = opened.length;
  $('#past').textContent = past.length;
  const current = groups.get(ctx.groupId);
  let heading;
  if (current && ctx.own && !filter.value && !input.value && !opened.some(t => t.groupId === current.id)) {
    const label = node('h3', '', 'subhead context');
    label.append(groupLabel(current, true), node('small', '当前分组 · 暂无其他网页'));
    list.append(label);
  }
  for (const tab of opened) {
    const local = tab.windowId === ctx.windowId;
    const priority = current && tab.groupId === current.id;
    const section = priority ? (ctx.own ? '当前分组' : '刚才的分组') : local ? '当前窗口' : '其他窗口';
    if (heading !== section) {
      const label = node('h3', '', 'subhead');
      if (priority) {
        label.append(groupLabel(current, true), node('small', section));
        label.classList.add('context');
      } else label.textContent = section;
      list.append(label);
      heading = section;
    }
    const item = page(tab, ctx.windowId, hostOf(tab));
    if (tab.id === ctx.previousId) item.append(node('small', '上次浏览', 'previous'));
    if (!priority && groups.has(tab.groupId)) item.append(groupLabel(groups.get(tab.groupId)));
    if (tab.pinned) item.append(icon('pin'));
    item.append(icon(tab.id === ctx.previousId ? 'return' : 'arrow'));
    list.append(item);
  }
  closed.replaceChildren();
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  for (const tab of past) {
    const date = new Date(tab.time * 1000);
    const day = date.toDateString();
    if (heading !== day) {
      const title = day === today.toDateString() ? '今天' : day === yesterday.toDateString() ? '昨天' : date.toLocaleDateString('zh-CN');
      closed.append(node('h3', title, 'subhead'));
      heading = day;
    }
    const item = page(tab, ctx.windowId, hostOf(tab));
    item.append(node('small', date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })), icon('restore'));
    closed.append(item);
  }
  if (!opened.length) list.append(node('p', input.value || filter.value ? '没有匹配的标签页，试试其他关键词或分组。' : '打开网页后，就可以在这里快速切换。'));
  if (!past.length) closed.append(node('p', input.value ? '最近关闭的页面中没有匹配项。' : '最近关闭且尚未重新打开的页面会显示在这里。'));
}

function select(item) {
  $('.selected')?.classList.remove('selected');
  selected = item?.dataset.key;
  if (item) {
    item.classList.add('selected');
    item.scrollIntoView({ block: 'nearest' });
    $('[role=status]').textContent = item.innerText;
  }
}

function shownTabs({ opened, groups, ctx }) {
  const query = input.value.trim();
  if (side && !query) return opened;
  const scope = filter?.value;
  const scoped = !scope ? opened : opened.filter(t => scope === 'pinned' ? t.pinned : String(t.groupId) === scope);
  return results(scoped, groups, ctx, query);
}

async function closeDuplicates({ tabs, groups, ctx }, copies) {
  const emptied = emptiedGroups(tabs, copies);
  if (emptied.size) {
    const names = [...emptied].map(id => `「${nameOf(groups.get(id))}」`).join('、');
    if (!await ask(`关闭 ${copies.length} 个重复页？`, '关闭重复页', `去重会清空并移除以下标签组：${names}。`)) return;
  }
  dedupe.disabled = true;
  try {
    // Check that each URL still has a keeper and no additional group will disappear.
    const live = await readTabs(ctx.windowId);
    const extra = duplicates(shownTabs({ ...live, ctx }), live.groups);
    const expected = new Map(copies.map(t => [t.id, t]));
    const changed = extra.some(t => {
      const old = expected.get(t.id);
      return !old || old.url !== t.url || old.windowId !== t.windowId || old.groupId !== t.groupId;
    });
    if (extra.length !== copies.length || changed || [...emptiedGroups(live.tabs, extra)].some(id => !emptied.has(id))) {
      return notice('标签页已变化，请检查后重新去重。');
    }
    await closeTabs(extra, `已关闭 ${extra.length} 个重复页`);
    cleanup.hidden = true;
  } finally {
    dedupe.disabled = false;
    schedule();
  }
}

function render() {
  if (!state) return;
  const { past, groups, ctx } = state;
  const shown = shownTabs(state);
  const focus = document.activeElement;
  const focusKey = focus.dataset.key;
  const restore = focusKey && focus.closest('.list');
  const oldIndex = restore ? [...restore.querySelectorAll('button')].indexOf(focus) : -1;
  list.replaceChildren();
  if (side) side.render(state, shown);
  else renderHome(shown, results(past, groups, ctx, input.value), groups, ctx);
  const copies = duplicates(shown, groups);
  cleanup.hidden = !copies.length;
  if (copies.length) {
    const scope = input.value.trim() || filter?.value ? '结果中有' : side ? '本窗口有' : '所有窗口共';
    summary.textContent = `${scope} ${copies.length} 个重复页`;
    dedupe.onclick = () => run(() => closeDuplicates(state, copies));
  }
  if (restore) {
    const buttons = [...restore.querySelectorAll('button')];
    const same = buttons.find(b => b.dataset.key === focusKey);
    (same || buttons[oldIndex]?.closest('.row')?.querySelector('.page') || input).focus({ preventScroll: true });
  }
  const pages = [...document.querySelectorAll('.page')];
  const item = pages.find(p => p.dataset.key === selected);
  if (item) item.classList.add('selected');
  else selected = null;
  $('[role=status]').textContent = `共 ${pages.length} 个页面`;
}

async function readTabs(windowId) {
  const [tabs, groups] = await Promise.all([
    chrome.tabs.query(side ? { windowId } : { windowType: 'normal' }),
    chrome.tabGroups.query(side ? { windowId } : {})
  ]);
  const opened = side ? tabs : tabs.filter(t => !isHome(address(t)));
  return { tabs, opened, groups: new Map(groups.map(g => [g.id, g])) };
}

async function refresh() {
  const version = ++revision;
  const current = side ? await chrome.windows.getCurrent() : await chrome.tabs.getCurrent();
  const windowId = side ? current.id : current.windowId;
  const [snapshot, sessions, memory] = await Promise.all([
    readTabs(windowId),
    side ? [] : chrome.sessions.getRecentlyClosed({ maxResults: 25 }),
    chrome.storage.session.get(String(windowId))
  ]);
  if (version !== revision || side?.dragging) return;
  const { tabs } = snapshot;
  const active = side ? tabs.find(t => t.active) : current;
  if (!active) return;
  const ctx = context(tabs, active, memory[windowId]);
  state = { ...snapshot, ctx, past: recent(sessions, tabs) };
  if (!side) updateFilter(state);
  render();
}

let timer;
function schedule() {
  if (document.hidden || timer) return;
  timer = setTimeout(() => {
    timer = null;
    refresh().catch(loadError);
  }, 45);
}
function loadError(error) {
  console.warn('读取标签失败', error.message);
  notice('读取失败，请 ');
  const retry = node('button', '重新加载');
  retry.onclick = () => location.reload();
  $('[role=alert]').append(retry);
}

function reset() {
  selected = null;
  list.scrollTop = 0;
  if (closed) closed.scrollTop = 0;
  notice();
  render();
}
input.oninput = reset;
if (side) {
  side.init(schedule);
} else {
  filter.onchange = reset;
  $('.filter').append(icon('chevron'));
  $('#count').parentElement.prepend(icon('tabs'));
  $('#past').parentElement.prepend(icon('clock'));
  $('#panel').prepend(icon('panel'));
  $('#panel').onclick = () => run(() => chrome.sidePanel.open({ windowId: state.ctx.windowId }));
  chrome.sessions.onChanged.addListener(schedule);
  chrome.commands.getAll().then(commands => {
    const shortcut = commands.find(c => c.name === 'find-tab')?.shortcut;
    if (shortcut) $('#shortcut').append(node('kbd', shortcut), ' 快速搜索');
  });
  const me = await chrome.tabs.getCurrent();
  if (location.hash === '#search') input.focus();
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message.focusSearch !== me.id) return;
    input.value = filter.value = '';
    reset();
    input.focus();
    reply(true);
  });
}

document.addEventListener('keydown', e => {
  if (e.isComposing || e.ctrlKey || e.metaKey || $('dialog[open]') || e.target.matches('select')) return;
  const key = e.key;
  const arrow = key === 'ArrowDown' || key === 'ArrowUp';
  if (e.altKey) {
    if (side && arrow && state) {
      e.preventDefault();
      const id = e.target === input ? selected : e.target.closest('.row')?.querySelector('.page').dataset.key;
      side.nudge(Number(id), key === 'ArrowDown' ? 1 : -1);
    }
    return;
  }
  if (key === 'Escape' || (key === '/' && e.target !== input)) {
    e.preventDefault();
    if (key === 'Escape') {
      input.value = '';
      if (filter) filter.value = '';
      reset();
    }
    input.focus();
    return;
  }
  if ((!arrow && key !== 'Enter') || (e.target !== input && !e.target.matches('.page'))) return;
  const pages = [...document.querySelectorAll('.page')];
  if (!pages.length) return;
  const index = pages.findIndex(p => p.dataset.key === (e.target === input ? selected : e.target.dataset.key));
  if (key === 'Enter') {
    if (e.target === input && !e.repeat) pages[Math.max(0, index)].click();
    return;
  }
  e.preventDefault();
  const next = key === 'ArrowDown' ? index + 1 : index <= 0 ? pages.length - 1 : index - 1;
  const target = pages[next % pages.length];
  select(target);
  if (e.target !== input) target.focus();
});

const tabs = chrome.tabs, groups = chrome.tabGroups;
for (const event of [tabs.onCreated, tabs.onRemoved, tabs.onActivated, tabs.onMoved, tabs.onAttached,
  tabs.onDetached, tabs.onReplaced, groups.onCreated, groups.onUpdated, groups.onMoved,
  groups.onRemoved, chrome.storage.session.onChanged]) event.addListener(schedule);
tabs.onUpdated.addListener((id, change) => {
  if (['title', 'url', 'pinned', 'groupId', 'favIconUrl', 'audible', 'status'].some(key => key in change)) schedule();
});
document.addEventListener('visibilitychange', schedule);
refresh().catch(loadError);
