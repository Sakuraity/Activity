import { nameOf } from './model.js';
import { $, input, list, node, icon, button, groupLabel, page, notice, run } from './view.js';

const colors = { grey: '灰', blue: '蓝', red: '红', yellow: '黄', green: '绿', pink: '粉', purple: '紫', cyan: '青', orange: '橙' };
const pins = $('.pins');
let state, activeId;
export let dragging;

function ask(title, action, message, ...fields) {
  const dialog = $('dialog');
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

function groupFields(group) {
  const fields = node('div', '', 'group-fields');
  const title = node('input');
  title.placeholder = '标签组名称';
  title.ariaLabel = title.placeholder;
  title.value = group?.title || '';
  const palette = node('div', '', 'palette');
  for (const [color, name] of Object.entries(colors)) {
    const radio = node('input');
    radio.type = 'radio';
    radio.name = 'color';
    radio.dataset.color = color;
    radio.value = color;
    radio.title = radio.ariaLabel = `${name}色`;
    radio.checked = color === (group?.color || 'blue');
    palette.append(radio);
  }
  fields.append(title, palette);
  return { fields, value: () => ({ title: title.value.trim(), color: palette.querySelector(':checked').value }) };
}

const members = groupId => chrome.tabs.query({ groupId });

async function edit(group) {
  const { fields, value } = groupFields(group);
  const position = node('select');
  position.id = 'position';
  position.ariaLabel = '整组位置';
  position.add(new Option('保持整组位置', ''));
  for (const g of state.groups.values()) {
    if (g.id !== group.id) position.add(new Option(`移到「${nameOf(g)}」之前`, g.id));
  }
  position.add(new Option('移到窗口末尾', '-1'));
  const remove = node('button', '取消分组…', 'danger');
  remove.type = 'button';
  remove.onclick = () => $('dialog').close('ungroup');
  const result = await ask('编辑标签组', '保存', '', fields, position, remove);
  if (!result) return;
  const live = await chrome.tabGroups.get(group.id);
  if (live.windowId !== group.windowId || live.shared || live.title !== group.title || live.color !== group.color) {
    return notice('标签组已变化，请重新打开编辑。');
  }
  if (result === 'ungroup') {
    const tabs = await members(group.id);
    if (!await ask('取消分组？', '取消分组', `移除「${nameOf(group)}」分组，保留其中的 ${tabs.length} 个标签页。`)) return;
    const current = await members(group.id);
    if (current.length !== tabs.length || current.some((t, i) => t.id !== tabs[i].id || t.windowId !== group.windowId)) {
      return notice('组内标签已变化，请重新确认。');
    }
    await chrome.tabs.ungroup(tabs.map(t => t.id));
    return;
  }
  if (position.value) {
    const others = (await chrome.tabs.query({ windowId: group.windowId })).filter(t => t.groupId !== group.id);
    const index = others.findIndex(t => t.groupId === Number(position.value));
    if (index < 0 && position.value !== '-1') return notice('目标标签组已变化，请重新选择。');
    await chrome.tabGroups.move(group.id, { index: position.value === '-1' ? -1 : index });
  }
  await chrome.tabGroups.update(group.id, value());
}

async function newInGroup(group) {
  const live = await chrome.tabGroups.get(group.id);
  if (live.windowId !== group.windowId || live.shared) return notice('标签组已变化，请重试。');
  const tab = await chrome.tabs.create({ windowId: group.windowId, active: false });
  await chrome.tabs.group({ groupId: group.id, tabIds: tab.id });
  await chrome.tabs.update(tab.id, { active: true });
}

async function organize(tab) {
  const target = node('select');
  target.ariaLabel = '目标标签组';
  target.add(new Option('新建标签组', 'new'));
  if (tab.groupId !== -1) target.add(new Option('移出分组', '-1'));
  for (const g of state.groups.values()) {
    if (g.id !== tab.groupId && !g.shared) target.add(new Option(`${nameOf(g)} · ${colors[g.color]}色`, g.id));
  }
  const { fields, value } = groupFields();
  target.onchange = () => { fields.hidden = target.value !== 'new'; };
  if (await ask('整理标签页', '移动', tab.title, target, fields)) {
    const create = target.value === 'new';
    await move(tab, create ? 'new' : Number(target.value), null, create ? value() : null);
  }
}

async function confirmRemoval(tab, close) {
  const tabs = await chrome.tabs.query({ windowId: tab.windowId });
  const last = tab.groupId !== -1 && tabs.filter(t => t.groupId === tab.groupId).length === 1;
  const windowClosing = close && tabs.length === 1;
  if (last || windowClosing) {
    const reason = windowClosing ? '这会同时关闭当前窗口。' : `这是「${nameOf(state.groups.get(tab.groupId))}」的最后一页，操作后该组将消失。`;
    if (!await ask(close ? '关闭标签页？' : '移出标签页？', close ? '关闭' : '移动', reason)) return false;
  }
  const live = await chrome.tabs.get(tab.id);
  if (live.pinned || live.windowId !== tab.windowId || live.groupId !== tab.groupId || live.url !== tab.url) {
    notice('标签已变化，请重新选择。');
    return false;
  }
  return true;
}

let undoTimer;
async function closeTab(tab) {
  if (!await confirmRemoval(tab, true)) return;
  const latest = async () => (await chrome.sessions.getRecentlyClosed({ maxResults: 1 }))[0]?.tab;
  const before = await latest();
  await chrome.tabs.remove(tab.id);
  const after = await latest();
  const footer = $('footer');
  clearTimeout(undoTimer);
  const reset = () => footer.replaceChildren();
  footer.textContent = '已关闭标签页';
  if (after?.sessionId && after.url === tab.url && after.sessionId !== before?.sessionId) {
    const undo = node('button', '撤销关闭');
    undo.onclick = () => run(async () => {
      reset();
      await chrome.sessions.restore(after.sessionId);
    });
    footer.append(undo);
  }
  undoTimer = setTimeout(reset, 8000);
}

async function move(tab, groupId, target, create) {
  if (target?.id === tab.id) return;
  const crossing = groupId !== tab.groupId;
  if (tab.pinned !== !!target?.pinned || (crossing && tab.pinned)) return notice('固定标签只能在固定区内排序。');
  if (state.groups.get(tab.groupId)?.shared || state.groups.get(groupId)?.shared) return notice('请在 Chrome 中管理共享组。');
  if (crossing) {
    if (!await confirmRemoval(tab, false)) return;
    if (create) {
      const id = await chrome.tabs.group({ tabIds: tab.id, createProperties: { windowId: tab.windowId } });
      await chrome.tabGroups.update(id, create);
      return;
    }
    if (groupId === -1) await chrome.tabs.ungroup(tab.id);
    else {
      const group = await chrome.tabGroups.get(groupId);
      if (group.windowId !== tab.windowId || group.shared) return notice('目标组已变化，请重新选择。');
      await chrome.tabs.group({ groupId, tabIds: tab.id });
    }
  }
  if (!target) return;
  // Grouping can shift both indices. Resolve the actual destination after the move.
  const [source, dest] = await Promise.all([chrome.tabs.get(tab.id), chrome.tabs.get(target.id)]);
  if ([source, dest].some(t => t.windowId !== tab.windowId || t.groupId !== groupId || t.pinned !== tab.pinned)) {
    return notice('排序位置已变化，请重试。');
  }
  const below = tab.index < target.index;
  const index = dest.index + Number(below) - Number(source.index < dest.index);
  if (source.index !== index) await chrome.tabs.move(tab.id, { index });
}

export function nudge(id, direction) {
  if (input.value.trim()) return notice('请先清空搜索再排序。');
  const tab = state.opened.find(t => t.id === id);
  if (!tab) return;
  const target = state.opened[tab.index + direction];
  if (!target || target.groupId !== tab.groupId) return notice('已到分组边界。请用“整理标签页”跨组移动。');
  run(() => move(tab, target.groupId, target));
}

function dropZone(el, groupId, target) {
  el.ondragenter = el.ondragover = e => {
    if (!dragging) return;
    e.preventDefault();
    el.dataset.drop = !target ? 'group' : dragging.index < target.index ? 'below' : 'above';
  };
  el.ondragleave = () => delete el.dataset.drop;
  el.ondrop = e => {
    e.preventDefault();
    delete el.dataset.drop;
    if (dragging) run(() => move(dragging, groupId, target));
  };
}

function makeRow(tab, searching) {
  const group = state.groups.get(tab.groupId);
  const row = node('div', '', 'row');
  const item = page(tab, tab.windowId, searching && group ? nameOf(group) : '');
  if (tab.active) item.setAttribute('aria-current', 'page');
  row.append(item);
  if (tab.pinned && searching) row.append(icon('pin'));
  if (!tab.pinned && !group?.shared) {
    const organizeButton = button('folder', `整理标签页：${tab.title}`, () => organize(tab));
    const close = button('close', `关闭：${tab.title}`, () => closeTab(tab));
    organizeButton.dataset.key = `move-${tab.id}`;
    close.dataset.key = `close-${tab.id}`;
    row.append(organizeButton, close);
  }
  if (!searching && !group?.shared) {
    row.draggable = true;
    row.ondragstart = e => {
      dragging = tab;
      $('.side').classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
    };
    dropZone(row, tab.groupId, tab);
  }
  return row;
}

function header(group, tabs) {
  const bar = node('div', '', 'group-bar');
  if (!group) {
    bar.append(node('strong', '未分组'), node('small', tabs.length));
    return bar;
  }
  const toggle = node('button', '', 'toggle');
  toggle.append(icon('chevron'), groupLabel(group, true), node('small', tabs.length));
  toggle.ariaExpanded = String(!group.collapsed);
  toggle.dataset.key = `group-${group.id}`;
  toggle.onclick = () => run(() => chrome.tabGroups.update(group.id, { collapsed: !group.collapsed }));
  if (group.id === state.ctx.groupId) toggle.append(node('small', state.ctx.own ? '当前组' : '刚才', 'previous'));
  bar.append(toggle);
  if (group.shared) bar.append(node('small', '共享'));
  else {
    const plus = button('plus', `在「${nameOf(group)}」中新建标签页`, () => newInGroup(group));
    const editButton = button('more', `编辑标签组：${nameOf(group)}`, () => edit(group));
    plus.dataset.key = `add-${group.id}`;
    editButton.dataset.key = `edit-${group.id}`;
    bar.append(plus, editButton);
    dropZone(bar, group.id);
  }
  return bar;
}

function locate() {
  const active = $('[aria-current]');
  active?.scrollIntoView({ block: 'nearest' });
}

export function render(snapshot, shown) {
  state = snapshot;
  const searching = !!input.value.trim();
  const current = state.groups.get(state.ctx.groupId);
  $('#count').textContent = searching ? `找到 ${shown.length} 页` : `${shown.length} 页 · ${state.groups.size} 组`;
  const task = $('#task');
  task.hidden = !current || searching;
  if (current) {
    task.replaceChildren(state.ctx.own ? '当前' : '刚才', groupLabel(current));
    task.title = `定位「${nameOf(current)}」`;
  }
  pins.replaceChildren();
  if (searching) {
    list.append(...shown.map(tab => makeRow(tab, true)));
    if (!shown.length) list.append(node('p', '当前窗口没有匹配项。'));
    return;
  }
  // Keep every ungrouped stretch in its native position, even between groups.
  const sections = [];
  for (const tab of shown) {
    if (tab.pinned) {
      pins.append(makeRow(tab, false));
      continue;
    }
    const last = sections.at(-1);
    if (!last || last[0].groupId !== tab.groupId) sections.push([tab]);
    else last.push(tab);
  }
  for (const tabs of sections) {
    const group = state.groups.get(tabs[0].groupId);
    const section = node('section');
    if (group) section.dataset.color = group.color;
    section.append(header(group, tabs));
    if (!group?.collapsed) section.append(...tabs.map(t => makeRow(t, false)));
    list.append(section);
  }
  const active = shown.find(t => t.active)?.id;
  if (active !== activeId) locate();
  activeId = active;
}

export function init(schedule) {
  $('form').onsubmit = e => { e.preventDefault(); $('dialog').close('ok'); };
  $('#cancel').onclick = () => $('dialog').close();
  $('#new').prepend(icon('plus'));
  $('#new').onclick = () => run(() => chrome.tabs.create({ windowId: state.ctx.windowId }));
  $('#task').onclick = () => {
    const header = $(`[data-key="group-${state.ctx.groupId}"]`);
    header?.scrollIntoView({ block: 'start' });
    header?.focus({ preventScroll: true });
  };
  $('#locate').prepend(icon('locate'));
  $('#locate').onclick = () => {
    input.value = '';
    input.oninput();
    locate();
  };
  document.addEventListener('dragend', () => {
    $('.side').classList.remove('dragging');
    dragging = null;
    schedule();
  });
}
