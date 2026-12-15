import { address, isHome, nameOf, hostOf, context, recent, results } from './model.js';
import { $, input, list, groupLabel, icon, node, notice, page, run } from './view.js';

const side = $('.side') ? await import('./panel.js') : null;
const filter = $('#filter');
const closed = $('#closed');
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

function render() {
  if (!state) return;
  const { opened, past, groups, ctx } = state;
  const query = input.value.trim();
  const focus = document.activeElement;
  const focusKey = focus.dataset.key;
  const restore = focusKey && focus.closest('.list');
  const oldIndex = restore ? [...restore.querySelectorAll('button')].indexOf(focus) : -1;
  list.replaceChildren();
  if (side) {
    side.render(state, query ? results(opened, groups, ctx, query) : opened);
  } else {
    const scoped = opened.filter(t => !filter.value || (filter.value === 'pinned' ? t.pinned : String(t.groupId) === filter.value));
    renderHome(results(scoped, groups, ctx, query), results(past, groups, ctx, query), groups, ctx);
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

async function refresh() {
  const version = ++revision;
  const current = side ? await chrome.windows.getCurrent() : await chrome.tabs.getCurrent();
  const windowId = side ? current.id : current.windowId;
  const [tabs, groups, sessions, memory] = await Promise.all([
    chrome.tabs.query(side ? { windowId } : { windowType: 'normal' }),
    chrome.tabGroups.query(side ? { windowId } : {}),
    side ? [] : chrome.sessions.getRecentlyClosed({ maxResults: 25 }),
    chrome.storage.session.get(String(windowId))
  ]);
  if (version !== revision || side?.dragging) return;
  const active = side ? tabs.find(t => t.active) : current;
  if (!active) return;
  const ctx = context(tabs, active, memory[windowId]);
  const opened = side ? tabs : tabs.filter(t => !isHome(address(t)));
  state = { opened, ctx, groups: new Map(groups.map(g => [g.id, g])), past: recent(sessions, tabs) };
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
  if (['title', 'url', 'pinned', 'groupId', 'favIconUrl'].some(key => key in change)) schedule();
});
document.addEventListener('visibilitychange', schedule);
refresh().catch(loadError);
