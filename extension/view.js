import { address, hostOf, isHome, nameOf } from './model.js';

export const $ = selector => document.querySelector(selector);
export const input = $('input[type=search]');
export const list = $('#opened');

export function node(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}

const paths = {
  panel: 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM10 4v16',
  tabs: 'M8 8h11q2 0 2 2v9q0 2-2 2H8q-2 0-2-2v-9q0-2 2-2Zm-4 8H3a1 1 0 0 1-1-1V5q0-2 2-2h11q2 0 2 2v1',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3.5 2',
  group: 'M1.5 6a2.5 2.5 0 0 1 2.5-2.5h5c1.8 0 2.4 3 4.2 3H20A2.5 2.5 0 0 1 22.5 9v9a2.5 2.5 0 0 1-2.5 2.5H4A2.5 2.5 0 0 1 1.5 18Z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  close: 'm6 6 12 12M18 6 6 18', plus: 'M12 4v16M4 12h16',
  return: 'M20 5v8q0 2-2 2H4m5-5-5 5 5 5',
  restore: 'M4 4v6h6M4 10a8 8 0 1 1 1 7',
  compact: 'M4 5h16M4 10h16M4 15h16M4 20h16',
  loose: 'M4 5h16M4 12h16M4 19h16',
  moon: 'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  chevron: 'm9 6 6 6-6 6', more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  folder: 'M3 7q0-2 2-2h5l2 3h7q2 0 2 2v7q0 2-2 2H5q-2 0-2-2ZM9 13h6m-3-3v6',
  pin: 'm9 4 11 0-3 4v5l3 3H8l3-3V8Zm5 12v5',
  locate: 'M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM12 2v5m0 10v5M2 12h5m10 0h5',
  arrow: 'M5 19 19 5M6 5h13v13'
};
export function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = `<path d="${paths[key]}"/>`;
  return svg;
}

export function notice(text = '') {
  $('[role=alert]').textContent = text;
}

export async function run(action) {
  notice();
  try {
    await action();
  } catch (error) {
    console.warn('Activity:', error.message);
    notice('操作未完成，标签可能已变动。请检查后重试。');
  }
}

const dialog = node('dialog');
dialog.setAttribute('aria-labelledby', 'question');
dialog.setAttribute('aria-describedby', 'warning');
dialog.innerHTML = `<form method="dialog">
  <h2 id="question"></h2><div id="fields"></div><p id="warning"></p>
  <div class="actions"><button type="button" id="cancel">取消</button><button class="primary" id="ok" value="ok">确定</button></div>
</form>`;
document.body.append(dialog);
$('#cancel').onclick = () => dialog.close();

export function ask(title, action, message, ...fields) {
  $('#question').textContent = title;
  $('#fields').replaceChildren(...fields);
  $('#warning').textContent = message;
  $('#ok').textContent = action;
  dialog.returnValue = '';
  dialog.showModal();
  (fields.length ? $('#fields input, #fields select') : $('#cancel')).focus();
  return new Promise(resolve => {
    dialog.onclose = () => resolve(dialog.returnValue);
  });
}

let undoTimer;
export async function closeTabs(tabs, message) {
  const latest = () => chrome.sessions.getRecentlyClosed({ maxResults: Math.min(tabs.length, 25) });
  const before = new Set((await latest()).map(s => s.tab?.sessionId));
  await chrome.tabs.remove(tabs.map(t => t.id));
  const counts = new Map();
  for (const { url } of tabs) counts.set(url, (counts.get(url) || 0) + 1);
  const ids = [];
  for (const { tab } of await latest()) {
    if (!tab?.sessionId || before.has(tab.sessionId) || !counts.get(tab.url)) continue;
    counts.set(tab.url, counts.get(tab.url) - 1);
    ids.push(tab.sessionId);
  }
  const feedback = $('#feedback');
  clearTimeout(undoTimer);
  const reset = () => feedback.replaceChildren();
  feedback.textContent = message;
  if (ids.length) {
    const undo = node('button', ids.length === tabs.length ? '撤销关闭' : `恢复 ${ids.length} 页`);
    undo.onclick = () => run(async () => {
      reset();
      for (const id of ids) await chrome.sessions.restore(id);
    });
    feedback.append(undo);
  }
  undoTimer = setTimeout(reset, 8000);
}

export function button(key, title, action) {
  const el = node('button', '', `tool ${key}`);
  el.type = 'button';
  el.title = title;
  el.ariaLabel = title;
  el.append(icon(key));
  el.onclick = () => run(action);
  return el;
}

export function groupLabel(group, folder = false) {
  const label = node('span', '', 'group-label');
  label.dataset.color = group.color;
  label.append(folder ? icon('group') : node('i'), node('span', nameOf(group)));
  label.title = nameOf(group);
  return label;
}

function favicon(tab) {
  const url = address(tab);
  const box = node('span', hostOf(tab)[0].toUpperCase(), 'favicon');
  box.ariaHidden = 'true';
  if (isHome(url) || /^https?:/.test(url)) {
    const img = new Image();
    img.alt = '';
    img.draggable = false;
    const cached = tab.favIconUrl || tab.closed ? 1 : 0;
    img.src = isHome(url) ? 'mark.svg' : chrome.runtime.getURL(`_favicon/?pageUrl=${encodeURIComponent(url)}&size=32&ready=${cached}`);
    img.onerror = () => img.remove();
    box.append(img);
  }
  return box;
}

async function activate(tab, windowId) {
  if (tab.closed) {
    const tabs = await chrome.tabs.query({ windowType: 'normal' });
    const existing = tabs.find(t => address(t) === tab.url);
    if (existing) return activate(existing, windowId);
    if (tab.sessionId) return chrome.sessions.restore(tab.sessionId);
    return chrome.tabs.create({ url: tab.url, windowId });
  }
  const activated = await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(activated.windowId, { focused: true });
}

export function page(tab, windowId, subtitle) {
  const title = isHome(address(tab)) ? 'Activity · 新标签页' : tab.title || hostOf(tab);
  const el = node('button', '', 'page');
  el.dataset.key = tab.closed ? tab.url : tab.id;
  el.title = `${title}\n${address(tab)}`;
  el.onclick = () => run(() => activate(tab, windowId));
  const copy = node('span', '', 'copy');
  copy.append(node('strong', title));
  if (subtitle) copy.append(node('small', subtitle));
  el.append(favicon(tab), copy);
  return el;
}

const media = matchMedia('(prefers-color-scheme: dark)');
function preferences() {
  const dark = localStorage.theme ? localStorage.theme === 'dark' : media.matches;
  const compact = localStorage.density === 'compact';
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.classList.toggle('compact', compact);
  const density = $('#density');
  density.title = density.ariaLabel = compact ? '切换到舒展布局' : '切换到紧凑布局';
  density.replaceChildren(icon(compact ? 'loose' : 'compact'));
  const theme = $('#theme');
  theme.title = theme.ariaLabel = dark ? '切换到浅色' : '切换到深色';
  theme.replaceChildren(icon(dark ? 'sun' : 'moon'));
}
$('#density').onclick = () => {
  localStorage.density = localStorage.density === 'compact' ? 'loose' : 'compact';
  preferences();
};
$('#theme').onclick = () => {
  localStorage.theme = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  preferences();
};
media.onchange = preferences;
window.addEventListener('storage', preferences);
$('.search').prepend(icon('search'));
preferences();
