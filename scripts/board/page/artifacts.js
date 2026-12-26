// Documents, decisions, diagrams and prototypes that belong to a feature or an epic.
import { renderMarkdown } from './markdown.js';
import { $, epic, esc, featuresOf, isEpicView, isYours, store, ui } from './store.js';

const TABS = {
  plan: ['Plan', 'Plan'],
  spec: ['Spec', 'Spec'],
  decisions: ['Decisions', 'Decision'],
  design: ['Design', 'Design'],
  diagram: ['Diagrams', 'Diagram'],
  prototype: ['Prototypes', 'Prototype'],
  record: ['Records', 'Record'],
};

/** What the tabs on the right show: of the open item, or else of the epic. */
export function subject() {
  const open = ui.selected && store.board.items[ui.selected];
  if (open) {
    const own = isYours(open) || open.artifacts.some((a) => a[0] === 'spec');
    return own ? open : { ...open, artifacts: [...open.artifacts, ...epic(open.epic).artifacts] };
  }
  if (!isEpicView() || !epic(ui.view)) return { artifacts: [], decisions: [] };
  const decisions = new Map(featuresOf(ui.view).flatMap((f) => f.decisions.map((d) => [d.id, d])));
  return {
    artifacts: epic(ui.view).artifacts,
    decisions: [...decisions.values()].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

export function tabsOf(owner) {
  return Object.entries(TABS)
    .map(([key, [title, one]]) => ({
      key,
      title,
      one,
      list: key === 'decisions' ? owner.decisions : owner.artifacts.filter((a) => a[0] === key),
    }))
    .filter((tab) => tab.list.length);
}

const chips = (list, on) =>
  `<div class="pick">${list
    .map(
      (label, n) =>
        `<button type="button" class="chip" data-doc="${n}" aria-pressed="${n === on}">${esc(label.length > 44 ? `${label.slice(0, 42)}…` : label)}</button>`,
    )
    .join('')}</div>`;

const source = (path, href, label) =>
  `<div class="src"><span>${esc(path)}</span><a href="${esc(href)}" target="_blank" rel="noopener">${label}</a></div>`;

export async function drawArtifact(pane, tabs, tab) {
  if (tab.key === 'decisions') return drawDecision(pane, tabs, tab.list);
  if (tab.key === 'diagram') {
    pane.innerHTML = `${tabs}<div class="shot">${tab.list
      .map(
        ([, title, path]) =>
          `<figure><figcaption>${esc(title)}</figcaption><a href="/${esc(path)}" target="_blank" title="Open full size"><img src="/${esc(path)}" alt="${esc(title)} diagram"></a></figure>`,
      )
      .join('')}</div>`;
    return;
  }
  const n = Math.min(ui.doc, tab.list.length - 1);
  const [, title, path] = tab.list[n];
  const pick =
    tab.list.length > 1
      ? chips(
          tab.list.map((a) => a[1]),
          n,
        )
      : '';
  if (tab.key === 'prototype') {
    const address = store.files + path;
    pane.innerHTML = `${tabs}${pick}${source(path, address, 'Open in a tab')}<iframe class="fr" src="${esc(address)}" title="${esc(title)}"></iframe>`;
    return;
  }
  pane.innerHTML = `${tabs}${pick}${source(path, `${store.board.url}blob/main/${path}`, 'Open on GitHub')}<article class="md" id="doc"><p class="mut">Loading</p></article>`;
  await showDocument(pane, path, (text) => text);
}

async function drawDecision(pane, tabs, list) {
  const chosen = list.find((d) => d.id === ui.decision) || list.at(-1);
  ui.decision = chosen.id;
  const pick =
    list.length > 8
      ? `<div class="pick"><select id="pick-decision" aria-label="Decision">${list
          .map(
            (d) =>
              `<option value="${d.id}" ${d === chosen ? 'selected' : ''}>${d.id} ${esc(d.title)}</option>`,
          )
          .join('')}</select></div>`
      : chips(
          list.map((d) => d.id),
          list.indexOf(chosen),
        );
  pane.innerHTML = `${tabs}${pick}${source(chosen.path, `${store.board.url}blob/main/${chosen.path}`, 'Open on GitHub')}<article class="md" id="doc"><p class="mut">Loading</p></article>`;
  await showDocument(pane, chosen.path, (text) => {
    // One decision runs from its heading to the next heading of the same level.
    const own = new RegExp(
      `^(#{2,4}) ${chosen.id}[\\s\\S]*?(?=^\\1 |^<a id="dec-|(?![\\s\\S]))`,
      'm',
    );
    return text.match(own)?.[0].replace(/\n---\s*$/, '') ?? `### ${chosen.id} · ${chosen.title}`;
  });
}

let latest = 0;
async function showDocument(pane, path, cut) {
  const turn = (latest += 1);
  let html = '<p>This document could not be read. Open it on GitHub instead.</p>';
  try {
    const answer = await fetch(`/${path}`);
    if (answer.ok) html = renderMarkdown(cut(await answer.text()), path);
  } catch {
    // The server stopped: the message above says what to do.
  }
  if (turn !== latest || !$('doc')) return; // Another document was opened meanwhile.
  $('doc').innerHTML = html;
  pane.scrollTop = 0;
  if (ui.jump) document.getElementById(ui.jump)?.scrollIntoView();
  ui.jump = '';
}

/** The tab and place of a document the open item already has, for links between documents. */
export function findDocument(path) {
  for (const tab of tabsOf(subject())) {
    if (tab.key === 'decisions') continue;
    const doc = tab.list.findIndex((a) => a[2] === path);
    if (doc >= 0) return { tab: tab.key, doc };
  }
  return null;
}
