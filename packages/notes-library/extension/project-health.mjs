import { posix } from 'node:path';

const MAX_FILES = 80;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_LINKS = 4000;
const MAX_ISSUES = 40;
const stem = file => file.replace(/\.(?:md|markdown|html?)$/i, '');

// Same inline/angle links and [[target#heading|alias]] as notes-store. Bound
// individual matches and skip code examples so the check can run on local notes.
const references = /(?<!\\)\[\[([^\[\]\r\n]{1,1400})\]\]|(?<!\\)\[(?:[^\[\]\\]|\\.){0,500}\]\(\s*(?:<([^>]{1,1200})>|((?:[^()\s<>\\]|\\[()]|\([^()\s]*\))+))(?=\s|\))/g;

function* links(text) {
  let fence = '';
  for (const line of text.split(/\r?\n/)) {
    const marker = /^\s*(?:>\s*)*(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = '';
      continue;
    }
    if (fence || /^(?: {4}|\t)/.test(line)) continue;
    const prose = line.replace(/`+[^`]*`+/g, ' ');
    for (const ref of prose.matchAll(references)) {
      const wiki = ref[1] !== undefined;
      const raw = wiki ? ref[1].split('|', 1)[0] : ref[2] ?? ref[3];
      const path = raw.split(/[?#]/, 1)[0].trim();
      if (!path || path.length > 1200 || /^(?:[a-z][a-z\d+.-]*:|\/)/i.test(path)) continue;
      let target;
      try { target = decodeURIComponent(path.replace(/\\([()])/g, '$1')); } catch { continue; }
      if (!target || target.startsWith('/') || /[\\:\x00-\x1f]/.test(target)) continue;
      yield { target: target.normalize('NFC'), wiki };
    }
  }
}

// Resolve by library metadata only. A link must never cause an extra file read,
// even when it points to a sibling project or above the library root.
function makeLookup(entries) {
  const files = new Set();
  const names = new Map();
  for (const entry of entries) {
    if (entry.kind === 'folder') continue;
    const path = entry.path.normalize('NFC');
    files.add(path);
    files.add(stem(path));
    const name = stem(posix.basename(path)).toLowerCase();
    names.set(name, (names.get(name) ?? 0) + 1);
  }
  return (source, { target, wiki }) => {
    const direct = posix.join(posix.dirname(source), target);
    if (files.has(direct.normalize('NFC')) || (wiki && files.has(target))) return '';
    const matches = wiki && names.get(target.toLowerCase());
    if (matches === 1) return '';
    if (matches > 1) return '存在同名笔记，请在链接中指定路径「' + target + '」';
    // Other file formats may exist on disk but be absent from the library tree.
    if (!wiki && posix.extname(target) && !/\.(?:md|markdown|html?|png|jpe?g|webp|gif|avif|svg|pdf|csv|xlsx?|docx|pptx)$/i.test(target)) return '';
    return '找不到链接目标「' + target + '」';
  };
}

// Match complete repository-relative paths (including inline code) during
// the existing bounded read. Never retain note text or resolve paths on disk.
export function impactCollector(repos, report) {
  const paths = new Map();
  const impacts = [];
  function register(name, source) {
    const normalized = name.normalize('NFC');
    if (paths.has(normalized)) paths.set(normalized, null);
    else if (source) paths.set(normalized, source);
  }
  for (const { id, name, files } of repos) {
    for (const file of files) {
      const ref = { id, file };
      register(file, ref);
      register(name + '/' + file, ref);
    }
  }
  // Disambiguate also against unchanged files in other repositories.
  if (paths.size && repos.length > 1) {
    for (const { id, name, scan } of repos) {
      for (const file of Object.keys(scan.files)) {
        for (const candidate of [file, name + '/' + file]) {
          const key = candidate.normalize('NFC');
          if (paths.get(key)?.id !== id && paths.has(key)) paths.set(key, null);
        }
      }
    }
  }
  return {
    impacts,
    collect(path, text) {
      if (path === report || !paths.size) return;
      const hits = new Set();
      for (const [token] of text.matchAll(/[\p{L}\p{N}_.@+/-]+/gu)) {
        const key = token.replace(/^\.\//, '').replace(/\.$/, '').normalize('NFC');
        const ref = paths.get(key);
        if (ref) hits.add(ref);
        if (hits.size === 3) break;
      }
      if (hits.size) impacts.push({ path, sources: [...hits] });
    },
  };
}

export async function auditPages(store, library, { folder = '', home }, tree, collect) {
  const { entries, partial } = tree;
  // A truncated listing cannot prove that a folder, home or target is absent.
  if (partial) return { issues: [], partial: true };
  if (folder && !entries.some(entry => entry.path === folder && entry.kind === 'folder')) {
    return { issues: [{ path: folder, reason: '项目目录已移走或不存在。' }], partial: false };
  }
  const pages = entries.filter(entry => entry.kind === 'markdown' && (!folder || entry.path.startsWith(folder + '/')));
  const issues = [];
  const first = pages.findIndex(entry => entry.path === home);
  if (first < 0) issues.push({ path: home, reason: '找不到项目主页，请检查主页路径。' });
  else if (first > 0) pages.unshift(...pages.splice(first, 1));

  const lookup = makeLookup(entries);
  let incomplete = pages.length > MAX_FILES;
  let budget = MAX_BYTES;
  let remaining = MAX_LINKS;
  for (const { path } of pages.slice(0, MAX_FILES)) {
    if (!budget) return { issues, partial: true };
    let note;
    try { note = await store.read(path, library); }
    catch {
      // Invalid UTF-8 may have consumed a full notes-store read before
      // rejection. Charge that page cap too, keeping repeated failures bounded.
      budget = Math.max(0, budget - 2 * 1024 * 1024);
      incomplete = true;
      continue;
    }
    const size = note.size ?? Buffer.byteLength(note.text);
    if (size > budget) return { issues, partial: true };
    budget -= size;
    collect?.(path, note.text);
    const seen = new Set();
    for (const link of links(note.text)) {
      if (!remaining) return { issues, partial: true };
      remaining--;
      const reason = lookup(path, link);
      if (!reason || seen.has(reason)) continue;
      if (issues.length >= MAX_ISSUES) return { issues, partial: true };
      seen.add(reason);
      issues.push({ path, reason });
    }
  }
  return { issues, partial: incomplete };
}
