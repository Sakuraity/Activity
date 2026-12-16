const homeUrl = new URL('activity.html', import.meta.url).href;
export const address = tab => tab.pendingUrl || tab.url || '';
export const isHome = url => url === 'chrome://newtab/' || url.split('#')[0] === homeUrl;
export const nameOf = group => group ? group.title || '未命名组' : '未分组';

export function context(tabs, current, lastId) {
  const local = tabs.filter(t => t.windowId === current.windowId && !isHome(address(t)));
  const previous = local.find(t => t.id === lastId) ?? local.reduce((a, b) =>
    b.lastAccessed > (a?.lastAccessed || 0) ? b : a, null);
  // An ungrouped new tab can suggest the previous task without joining it.
  const own = current.groupId !== -1;
  const groupId = own || !isHome(address(current)) ? current.groupId : previous?.groupId ?? -1;
  return { windowId: current.windowId, groupId, own, previousId: previous?.id };
}

export function duplicates(tabs, groups) {
  const byUrl = new Map();
  for (const tab of tabs) {
    if (tab.pendingUrl || !/^https?:\/\//.test(tab.url)) continue;
    if (!byUrl.has(tab.url)) byUrl.set(tab.url, []);
    byUrl.get(tab.url).push(tab);
  }
  const extra = [];
  for (const copies of byUrl.values()) {
    if (copies.length < 2) continue;
    const removable = copies.filter(t => !t.active && !t.pinned && !t.audible && !groups.get(t.groupId)?.shared);
    // A protected copy already keeps this URL open.
    if (removable.length === copies.length) {
      removable.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
      removable.shift();
    }
    extra.push(...removable);
  }
  return extra;
}

export function emptiedGroups(tabs, copies) {
  const closing = new Set(copies.map(t => t.id));
  const emptied = new Set(copies.map(t => t.groupId));
  emptied.delete(-1);
  for (const tab of tabs) if (!closing.has(tab.id)) emptied.delete(tab.groupId);
  return emptied;
}

export function recent(sessions, opened) {
  const seen = new Set(opened.map(address));
  const result = [];
  for (const session of sessions) {
    for (const tab of session.tab ? [session.tab] : session.window?.tabs || []) {
      const url = tab.url;
      if (!url || url === 'about:blank' || isHome(url) || seen.has(url)) continue;
      // Never restore a whole window when the user chose one page.
      if (!session.tab && !/^https?:/.test(url)) continue;
      seen.add(url);
      result.push({ url, title: tab.title, closed: true, sessionId: session.tab?.sessionId, time: session.lastModified });
    }
  }
  return result;
}

export function hostOf(tab) {
  const url = address(tab);
  return isHome(url) ? 'Activity' : (url && new URL(url).hostname.replace(/^www\./, '')) || url || '加载中';
}

const normalize = text => text.normalize('NFKC').toLowerCase();

export function results(tabs, groups, ctx, query) {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const found = [];
  for (const t of tabs) {
    let score = 0;
    if (terms.length) {
      const fields = [t.title || '', hostOf(t), address(t)];
      if (!t.closed) fields.push(nameOf(groups.get(t.groupId)), t.pinned ? '已固定' : '');
      try { fields.push(decodeURIComponent(address(t))); } catch { /* literal % in a URL */ }
      const values = fields.map(normalize);
      for (const term of terms) {
        const quality = Math.max(...values.map(v => v === term ? 4 : v.startsWith(term) ? 2 : v.includes(term) ? 1 : 0));
        if (!quality) { score = -1; break; }
        score += quality;
      }
    }
    if (score < 0) continue;
    const tier = t.closed ? 0 : t.windowId !== ctx.windowId ? 1 : ctx.groupId !== -1 && t.groupId === ctx.groupId ? 3 : 2;
    found.push({ t, tier, score });
  }
  found.sort((a, b) => b.tier - a.tier || b.score - a.score ||
    Number(b.t.id === ctx.previousId) - Number(a.t.id === ctx.previousId) ||
    (b.t.lastAccessed || 0) - (a.t.lastAccessed || 0));
  return found.map(item => item.t);
}
