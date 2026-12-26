// A small Markdown renderer for this repository's own documents: headings, lists, tables, code,
// quotes, links and images. All text is escaped before any tag is added.
import { esc, store } from './store.js';

const HELD = '\u0001';

function resolve(from, link) {
  const home = link.match(/^file:\/\/.*?\/mayaflix\/(.*)$/);
  if (home) return home[1];
  const parts = from.split('/').slice(0, -1);
  for (const step of link.split('/')) {
    if (step === '..') parts.pop();
    else if (step && step !== '.') parts.push(step);
  }
  return parts.join('/');
}

const slug = (text) =>
  text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s/g, '-');

function inline(source, from) {
  const held = [];
  const hold = (html) => `${HELD}${held.push(html) - 1}${HELD}`;
  const away = (href) => hold(`<a href="${href}" target="_blank" rel="noopener">`);

  const link = (_all, text, target) => {
    if (/^https?:/.test(target)) return away(target) + text + hold('</a>');
    if (target.startsWith('#'))
      return hold(`<a href="#" data-jump="${target.slice(1)}">`) + text + hold('</a>');
    const [file, place = ''] = target.split('#');
    const path = resolve(from, file);
    if (/^docs\/.*\.md$/.test(path)) {
      return (
        hold(`<a href="#" data-document="${path}" data-place="${place}">`) + text + hold('</a>')
      );
    }
    return away(`${store.board.url}blob/main/${path}`) + text + hold('</a>');
  };
  const image = (_all, text, target) =>
    hold(
      `<img alt="${text}" style="max-width:100%" src="${/^https?:/.test(target) ? target : `/${resolve(from, target)}`}">`,
    );

  const marked = esc(
    source
      .replaceAll(HELD, '')
      .replace(/`([^`]+)`/g, (_all, code) => hold(`<code>${esc(code)}</code>`))
      .replace(/<a id="([\w-]+)"><\/a>/g, (_all, id) => hold(`<a id="${id}"></a>`))
      .replace(/<br\s*\/?>/g, () => hold('<br>')),
  )
    .replace(/!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/g, image)
    .replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, link)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*)[*_](?=[\s).,;:]|$)/g, '$1<em>$2</em>')
    .replace(/\$\\rightarrow\$/g, '→')
    .replace(/\$([^$]{1,40})\$/g, (_all, math) =>
      math.replace(/\\text\{([^}]*)\}/g, '$1').replace(/\\/g, ''),
    );
  return marked.replace(new RegExp(`${HELD}(\\d+)${HELD}`, 'g'), (_all, n) => held[n]);
}

const BULLET = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;
const cells = (line) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim());

export function renderMarkdown(source, from) {
  const lines = source.replace(/\r/g, '').split('\n');
  const text = (part) => inline(part, from);
  const out = [];
  let at = 0;

  const takeWhile = (test) => {
    const taken = [];
    while (at < lines.length && test(lines[at])) taken.push(lines[(at += 1) - 1]);
    return taken;
  };

  function list(indent) {
    const tag = /^\s*\d+\./.test(lines[at]) ? 'ol' : 'ul';
    const entries = [];
    while (at < lines.length) {
      const found = lines[at].match(BULLET);
      if (!found || found[1].length < indent) break;
      if (found[1].length > indent + 1 && entries.length) {
        entries[entries.length - 1] += list(found[1].length);
        continue;
      }
      at += 1;
      const more = takeWhile((line) => /^\s{2,}\S/.test(line) && !BULLET.test(line)).map((line) =>
        line.trim(),
      );
      const entry = [found[3], ...more].join(' ');
      const box = entry.match(/^\[([ xX])\] (.*)/);
      entries.push(
        box
          ? `<span aria-label="${box[1] === ' ' ? 'open' : 'done'}">${box[1] === ' ' ? '☐' : '☑'}</span> ${text(box[2])}`
          : text(entry),
      );
      const next = lines[at + 1]?.match(BULLET);
      if (!lines[at]?.trim() && next && next[1].length >= indent) at += 1;
    }
    return `<${tag}>${entries.map((entry) => `<li>${entry}</li>`).join('')}</${tag}>`;
  }

  while (at < lines.length) {
    const line = lines[at];
    const fence = line.match(/^\s*(```|~~~)/);
    const title = line.match(/^(#{1,6})\s+(.*)$/);
    if (!line.trim()) {
      at += 1;
    } else if (fence) {
      at += 1;
      const code = takeWhile((next) => !next.trim().startsWith(fence[1]));
      at += 1;
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
    } else if (title) {
      at += 1;
      const level = Math.min(title[1].length, 4);
      out.push(`<h${level} id="${slug(title[2])}">${text(title[2])}</h${level}>`);
    } else if (/^\s*(---+|\*\*\*+)\s*$/.test(line)) {
      at += 1;
      out.push('<hr>');
    } else if (/^\s*\|/.test(line) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[at + 1] || '')) {
      at += 2;
      const rows = takeWhile((next) => /^\s*\|/.test(next)).map(cells);
      const row = (tag, list) =>
        `<tr>${list.map((cell) => `<${tag}>${text(cell)}</${tag}>`).join('')}</tr>`;
      out.push(
        `<div class="tw"><table><thead>${row('th', cells(line))}</thead><tbody>${rows.map((r) => row('td', r)).join('')}</tbody></table></div>`,
      );
    } else if (BULLET.test(line)) {
      out.push(list(line.match(/^\s*/)[0].length));
    } else if (line.startsWith('>')) {
      const quote = takeWhile((next) => next.startsWith('>')).map((next) =>
        next.replace(/^>\s?/, ''),
      );
      out.push(`<blockquote>${renderMarkdown(quote.join('\n'), from)}</blockquote>`);
    } else if (line.startsWith('<!--')) {
      takeWhile((next) => !next.includes('-->'));
      at += 1;
    } else {
      at += 1;
      const more = takeWhile(
        (next) => next.trim() && !/^(#{1,6}\s|\s*\||\s*([-*+]|\d+\.)\s|```|>|---)/.test(next),
      );
      out.push(`<p>${text([line, ...more].join(' '))}</p>`);
    }
  }
  return out.join('\n');
}
