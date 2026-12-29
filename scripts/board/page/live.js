// The right side of the split: progress, pull requests as stacks, and how things connect.
import { drawArtifact, subject, tabsOf } from "./artifacts.js";
import { drawGraph } from "./graph.js";
import { drawGuide } from "./guide.js";
import { icon, narrow, widen } from "./icons.js";
import { lanes, together } from "./sides.js";
import { checkLine } from "./table.js";
import {
  $,
  KIND,
  WORD,
  agreed,
  byWeight,
  count,
  day,
  epic,
  epics,
  esc,
  featuresOf,
  holds,
  isEpicView,
  isFeature,
  isGate,
  isYours,
  item,
  items,
  lastStep,
  nextUp,
  passes,
  plural,
  pr,
  pulls,
  store,
  stage,
  toCheck,
  ui,
  underWay,
  when,
  yours,
} from "./store.js";

const ORDER = ["done", "check", "built", "building", "partly", "ready", "blocked"];
const block = (title, body) => `<div class="blk"><h2>${title}</h2>${body}</div>`;

export function drawRight() {
  const pane = $("right");
  if (ui.view === "guide") {
    pane.classList.remove("art");
    return void drawGuide(pane);
  }
  const tabs = tabsOf(subject());
  const open = tabs.find((tab) => tab.key === ui.tab);
  if (!open) ui.tab = "live";
  const button = (key, title, number) =>
    `<button type="button" role="tab" data-tab="${key}" aria-selected="${ui.tab === key}">${title}${number > 1 ? `<small>${number}</small>` : ""}</button>`;
  const wide = ui.wide ? "Show the table again" : "Use the full width";
  const bar = `<div class="tabs" role="tablist">${button("live", "Live")}${tabs.map((tab) => button(tab.key, tab.title, tab.list.length)).join("")}<button type="button" class="wide" data-act="wide" aria-pressed="${ui.wide}" title="${wide}" aria-label="${wide}">${ui.wide ? narrow : widen}</button></div>`;
  pane.classList.toggle("art", open?.key === "prototype");
  if (open) return void drawArtifact(pane, bar, open);
  const keep = pane.scrollTop;
  pane.innerHTML = `${bar}<div id="live"></div>`;
  drawLive($("live"));
  pane.scrollTop = keep;
}

function drawLive(box) {
  if (ui.view === "odd") return drawFault(box);
  if (ui.view === "you" || ui.view === "next") return drawList(box);
  if (ui.view === "manual") return drawChecks(box);
  if (ui.view === "all") return drawAll(box);
  return drawEpic(box);
}

// ---------------------------------------------------------------- the views

function drawFault(box) {
  const { faults } = store.board;
  const fault = faults.find((f) => f.id === ui.open) || faults[0];
  if (!fault) return void (box.innerHTML = latest(pulls()));
  const stacks = stacksOf(fault.prs.filter((n) => pr(n)));
  box.innerHTML = block(
    esc(fault.title),
    `<p>${esc(fault.fix)}</p>${stacks.map(rail).join("") || "<p>No pull request is involved.</p>"}`,
  );
}

function drawList(box) {
  const list = (ui.view === "you" ? yours() : nextUp()).sort(byWeight);
  const chosen = ui.selected && item(ui.selected).state !== "done" ? item(ui.selected) : null;
  const shown = chosen || list[0];
  if (!shown) {
    box.innerHTML = `<div class="empty"><b>All clear</b>The board fills again when work merges or a new question comes up.</div>${latest(pulls())}`;
    return;
  }
  const top = chosen ? [] : list.filter((i) => i.held.length).slice(0, 5);
  const first = top.length
    ? block(
        "Start with these",
        `<p>They hold up the most work.</p>${top
          .map(
            (i, n) =>
              `<button type="button" class="ln" data-go="${i.id}"><span class="num">${n + 1}</span><span>${esc(i.title)}</span><span class="r">${holds(i)}</span></button>`,
          )
          .join("")}`,
      )
    : "";
  const held = shown.held.map(item);
  const about = held.length
    ? `${shown.frees.length ? `${shown.frees.length} can move at once` : "Nothing can move at once"}, ${held.length} ${held.length === 1 ? "waits" : "wait"} in all.`
    : "Nothing else waits for this one.";
  const back = chosen
    ? `<button type="button" data-view="${ui.view}">Back to the list</button>`
    : "";
  box.innerHTML = `${first}${block(`<span>What waits for “${esc(shown.title)}”</span>${back}`, `<p>${about}</p><div id="graph"></div>`)}`;
  if (held.length) {
    const all = [shown, ...held];
    drawGraph(
      $("graph"),
      all.map((i) => nodeOf(i)),
      all.flatMap(edgesInto),
      { min: 112 },
    );
  }
}

/** What to try by hand: every check that is written down, or those of one feature with its merges. */
function drawChecks(box) {
  const chosen = ui.selected && item(ui.selected);
  const back = '<button type="button" data-view="manual">Back to the list</button>';
  if (chosen) {
    const about = chosen.manual.length
      ? chosen.manual.map(checkLine).join("")
      : "<p>Nothing says what to try. The specification says how it should work.</p>";
    box.innerHTML = [
      block(`<span>What to check in “${esc(chosen.title)}”</span>${back}`, about),
      byApp(chosen.sides),
      latest(chosen.prs.map(pr)),
    ].join("");
    return;
  }
  const list = toCheck().filter((i) => i.manual.length);
  box.innerHTML =
    list
      .map((i) =>
        block(
          `<span><span class="id">${esc(i.ref)}</span> ${esc(i.title)}</span>`,
          i.manual.map(checkLine).join(""),
        ),
      )
      .join("") || latest(pulls());
}

function drawAll(box) {
  const open = pulls()
    .filter((p) => p.state === "open")
    .map((p) => p.n);
  box.innerHTML = [
    byApp(together(items().filter((i) => isFeature(i) && !i.proposed))),
    working(items()),
    open.length
      ? block(
          "Active pull requests",
          `<p>${plural(open.length, "pull request is", "pull requests are")} open.</p>${stacksOf(
            open,
          )
            .map((stack) => carried(stack) + rail(stack))
            .join("")}`,
        )
      : "",
    block(
      "How the epics build on each other",
      '<p>Green is done. An arrow points to the epic that needs it.</p><div id="graph"></div>',
    ),
    latest(pulls()),
  ].join("");
  const filtering = ui.status.size || ui.apps.size;
  drawGraph(
    $("graph"),
    epics().map((e) => {
      const all = agreed(e.id);
      const [done, check] = [count(all, "done"), count(all, "check")];
      const part = (n) => (n / (all.length || 1)) * 100;
      const finished = stage(e.id) === "done";
      return {
        id: e.id,
        key: `EPIC-${e.id}`,
        title: e.name,
        icon: `<small class="mut">${all.length ? `${done}/${all.length}` : "no tasks"}</small>`,
        attrs: `data-view="${e.id}"`,
        height: 80,
        settled: finished,
        className: finished ? "done" : "",
        extra: `<span class="mini"><i style="width:${part(done)}%"></i><i class="c" style="width:${part(check)}%"></i></span>`,
        dim: filtering && !featuresOf(e.id).some(passes),
      };
    }),
    epics().flatMap((e) => e.needs.map((need) => [need, e.id])),
    { min: 118 },
  );
}

function drawEpic(box) {
  const id = ui.view;
  const chosen = ui.selected ? item(ui.selected) : null;
  const features = featuresOf(id);
  const own = features.filter((f) => !f.proposed);
  const inEpic = items().filter((i) => i.epic === id);
  const tasks = plannedTasks(id);
  const numbers = chosen
    ? chosen.prs
    : [
        ...new Set([
          ...inEpic.flatMap((i) => i.prs),
          ...pulls()
            .filter((p) => p.epics.includes(id))
            .map((p) => p.n),
        ]),
      ];
  const stacks = stacksOf(numbers);
  const active = stacks.filter((stack) => stack.some((n) => pr(n).state === "open"));
  const merged = stacks.filter((stack) => !active.includes(stack)).reverse();
  const gates = [...new Set(features.flatMap((f) => [...f.gates, ...f.unmet]))]
    .map(item)
    .filter(isGate);
  const outside = [...new Set(features.flatMap((f) => f.needs))]
    .map((need) => store.board.items[need])
    .filter(
      (i) => i && isFeature(i) && i.epic !== id && (i.state !== "done" || features.length < 9),
    );

  const more = merged.length - 6;
  box.innerHTML = [
    progress(chosen, own, features.length - own.length),
    working(chosen ? [chosen, ...chosen.parts.map(item)] : inEpic),
    active.length
      ? block("Active pull requests", active.map((stack) => carried(stack) + rail(stack)).join(""))
      : "",
    features.length
      ? block(
          `How the features connect${gates.length ? `<label><input type="checkbox" id="show-gates" ${ui.showGates ? "checked" : ""}> Show checks and decisions</label>` : ""}`,
          `<p>An arrow points to the feature that needs it. Click one to trace its chain.${outside.length ? " Grey boxes belong to another epic." : ""}</p><div id="graph"></div>`,
        )
      : "",
    tasks.length
      ? block(
          "Planned pull requests",
          `<p>${plural(count(tasks, "ready"), "can start now", "can start now")}. Click one for its brief.</p><div id="tasks"></div>`,
        )
      : "",
    merged.length
      ? block(
          "Merged stacks",
          `<p>One line is one stack, first merged on the left. Click it for the pull requests.</p>${merged
            .slice(0, ui.showStacks ? undefined : 6)
            .map(chain)
            .join(
              "",
            )}${more > 0 && !ui.showStacks ? `<button type="button" class="more" data-act="show-stacks">Show ${more} older</button>` : ""}`,
        )
      : "",
    latest(numbers.map(pr)),
  ].join("");

  if (features.length) {
    const all = [...features, ...outside, ...(ui.showGates ? gates : [])];
    drawGraph(
      $("graph"),
      all.map((i) => nodeOf(i, isFeature(i) ? id : null)),
      all.flatMap(edgesInto),
      { selected: chosen?.id, min: ui.showGates ? 112 : 122 },
    );
  }
  if (tasks.length) {
    drawGraph(
      $("tasks"),
      tasks.map((i) => ({
        ...nodeOf(i),
        key: `${i.ref} · ${item(i.parent)?.ref ?? ""}`,
        height: 68,
        attrs: `data-task="${i.id}"`,
        dim: chosen && !ui.task ? i.parent !== chosen.id : !passes(i),
      })),
      tasks.flatMap(edgesInto),
      { min: 118, selected: ui.task },
    );
  }
}

/** What happens on the branches of this computer and of GitHub, before there is a pull request. */
function working(list) {
  const lines = underWay(list).map(
    (i) =>
      `<button type="button" class="ln" data-go="${i.id}">${icon(i.state)}<span><span class="id">${esc(i.ref)}</span> ${esc(i.title)}<p>${esc(lastStep(i))}</p></span><span class="r">${WORD[i.state]}</span></button>`,
  );
  return lines.length ? block("Being worked on", lines.join("")) : "";
}

/**
 * Open tasks of this epic's features, and the tasks in other epics that they are linked to. Tasks
 * from the documents are left out: they are not pull requests, and each feature lists its own.
 */
function plannedTasks(id) {
  const all = items().filter(
    (i) => (i.kind === "task" || i.kind === "bug") && i.parent && item(i.parent) && !i.track,
  );
  const seen = new Set(all.filter((i) => i.epic === id && i.state !== "done").map((i) => i.id));
  for (const key of seen) {
    for (const other of all) {
      if (item(key).needs.includes(other.id) || other.needs.includes(key)) seen.add(other.id);
    }
  }
  return [...seen].map(item);
}

const byApp = (sides) =>
  block(
    "Progress by app",
    `<p>Solid is on main, striped is under way, pale is still to do.</p>${lanes(sides)}`,
  );

function progress(chosen, own, proposed) {
  const states = ORDER.filter((state) => count(own, state)).map(
    (state) => `<span>${icon(state)} ${count(own, state)} ${WORD[state].toLowerCase()}</span>`,
  );
  if (proposed) states.push(`<span>${icon("plan", "mut")} ${proposed} proposed</span>`);
  const bar = [...own]
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))
    .map((f) => {
      const about = esc(`${f.ref} ${f.title}: ${WORD[f.state]}`);
      return `<button type="button" class="${f.state} ${f === chosen ? "on" : ""}" data-go="${f.id}" title="${about}" aria-label="${about}"></button>`;
    })
    .join("");
  const title = chosen
    ? `<span>${chosen.ref ? `<span class="id">${esc(chosen.ref)}</span> ` : ""}${esc(chosen.title)}</span><button type="button" data-view="${ui.view}">Back to the ${ui.view === "00" ? "list" : "epic"}</button>`
    : own.length
      ? `${count(own, "done")} of ${own.length} features done`
      : esc(epic(ui.view).name);
  const state = chosen
    ? `<p style="margin:2px 0 0">${icon(chosen.state)} ${WORD[chosen.state]}${chosen.proposed ? ", proposed" : ""}</p>`
    : "";
  const sides = chosen ? chosen.sides : together(own);
  return block(
    title,
    `${state}${lanes(sides)}${own.length ? `<div class="seg">${bar}</div><div class="leg">${states.join("")}</div>` : ""}`,
  );
}

// ---------------------------------------------------------------- boxes of the graph

const edgesInto = (i) => [
  ...i.needs.map((need) => [need, i.id]),
  ...(i.kind === "task" && i.unmet.length ? i.unmet.map((need) => [need, i.id]) : []),
];

function nodeOf(i, home = null) {
  const away = home && i.epic !== home;
  const open = i.prs.map(pr).find((p) => p.state === "open");
  const inside =
    open && !isYours(i) ? i.prs.filter((n) => pr(n).state !== "open" && !pr(n).onMain).length : 0;
  const about = open?.health ? ` ${open.health}` : inside ? `, ${inside} stacked` : "";
  return {
    id: i.id,
    key: i.ref || KIND[i.kind],
    title: i.title,
    icon: icon(i.state),
    className: [i.state, away && "out", isYours(i) && "q"].filter(Boolean).join(" "),
    settled: i.state === "done" || i.state === "check",
    dim: !away && !isYours(i) && isEpicView() && !passes(i),
    height: open && !isYours(i) ? 84 : 66,
    attrs: `data-go="${i.id}"`,
    tip: `${i.title}: ${WORD[i.state]}${away ? `, in ${epic(i.epic).name}` : ""}`,
    extra:
      open && !isYours(i)
        ? `<span class="pr">${icon(open.health ? "wrong" : "done", open.health ? "bad" : "good")}#${open.n}${about}</span>`
        : "",
  };
}

// ---------------------------------------------------------------- stacks of pull requests

/** Groups of pull requests that sit on each other, with the ones below them. */
function stacksOf(numbers) {
  const all = new Set(numbers);
  for (const n of all) {
    const { parent } = pr(n);
    if (parent && pr(parent) && all.size < 200) all.add(parent);
  }
  const bottom = (n, seen = new Set()) => {
    const { parent } = pr(n);
    return parent && all.has(parent) && !seen.has(parent) ? bottom(parent, seen.add(n)) : n;
  };
  const groups = {};
  for (const n of [...all].sort((a, b) => a - b)) (groups[bottom(n)] ??= []).push(n);
  return Object.values(groups);
}

function checkTag({ name, result }) {
  if (result === "SKIPPED" || result === "NEUTRAL") return "";
  if (result === "SUCCESS") return `<span class="tag good">✓ ${esc(name)}</span>`;
  if (result === "CANCELLED") return `<span class="tag">cancelled ${esc(name)}</span>`;
  if (result === "PENDING") return `<span class="tag info">… ${esc(name)}</span>`;
  return `<span class="tag bad">✕ ${esc(name)}</span>`;
}

function openTags(p) {
  const none = store.board.ci ? '<span class="tag bad">✕ No checks have run</span>' : "";
  const checks = p.checks.map(checkTag).join("") || none;
  const merge = {
    true: '<span class="tag bad">✕ Conflicts with main</span>',
    false: '<span class="tag good">✓ Merges cleanly</span>',
  }[p.conflict];
  const review = {
    APPROVED: '<span class="tag good">✓ Approved</span>',
    CHANGES_REQUESTED: '<span class="tag bad">✕ Changes requested</span>',
  }[p.review];
  const seen = p.reviewed
    ? '<span class="tag">Reviewed</span>'
    : '<span class="tag warn">No review yet</span>';
  return `<div class="cks">${p.draft ? '<span class="tag">Draft</span>' : ""}${checks}${merge ?? ""}${review ?? seen}</div>`;
}

function rail(stack) {
  const inside = new Set(stack);
  const order = [];
  const walk = (n, depth) => {
    if (order.some(([seen]) => seen === n)) return;
    order.push([n, depth]);
    const children = stack.filter((other) => pr(other).parent === n);
    children.forEach((child, k) => walk(child, depth + (k < children.length - 1 ? 1 : 0)));
  };
  const root = stack.find((n) => !inside.has(pr(n).parent)) ?? stack[0];
  walk(root, 0);
  const lines = order.map(([n, depth], k) => {
    const p = pr(n);
    const open = p.state === "open";
    const lost = !open && !p.onMain;
    const mark = open ? icon("pull", "building") : icon("merged", lost ? "bad" : "good");
    const about = open
      ? `Open, ${p.author}, ${plural(p.commits, "commit")}, ${plural(p.files, "file")}, last moved ${when(p.updated)}`
      : `Merged ${day(p.merged)}${lost ? ` into ${p.parent ? `#${p.parent}` : p.base}, not on main yet` : ""}`;
    const features = items()
      .filter((i) => isFeature(i) && i.id !== ui.selected && i.prs.includes(n))
      .slice(0, 3)
      .map(
        (i) =>
          ` <button type="button" class="tag" data-go="${i.id}" title="${esc(i.title)}">${esc(i.ref)}</button>`,
      );
    return `<div class="pr1 ${open ? "live" : ""} ${k === order.length - 1 ? "end" : ""}" style="--d:${depth}">${mark}<a href="${esc(p.url)}" target="_blank" rel="noopener"><span class="id">#${n}</span> ${esc(p.title)}</a>${features.join("")}<p>${esc(about)}</p>${open ? openTags(p) : ""}</div>`;
  });
  return `<div class="stk"><div class="base">${esc(pr(root).base)}</div>${lines.join("")}</div>`;
}

function carried(stack) {
  const inside = stack.filter((n) => pr(n).state !== "open" && !pr(n).onMain);
  const open = stack.find((n) => pr(n).state === "open");
  if (!inside.length || !open) return "";
  const [are, reach] = inside.length === 1 ? ["is", "reaches"] : ["are", "reach"];
  return `<p class="warnl">${icon("wrong", "bad")} ${plural(inside.length, "merged pull request")} ${are} inside #${open} and ${reach} main only when it merges.</p>`;
}

function chain(stack) {
  const number = (n) =>
    `<span class="${pr(n).onMain ? "" : "lost"}" title="${esc(pr(n).title)}">#${n}</span>`;
  const last = pr(stack.at(-1));
  if (stack.length === 1) {
    return `<a class="solo" href="${esc(last.url)}" target="_blank" rel="noopener"><span><span class="pl">${number(last.n)}</span>${esc(last.title)}</span><span class="mut num">${day(last.merged)}</span></a>`;
  }
  return `<details class="ms" data-stack="${stack[0]}"><summary><span class="pl">${stack.slice(0, 14).map(number).join("<i></i>")}${stack.length > 14 ? `<i></i>+${stack.length - 14}` : ""}</span><span class="mut num">${day(last.merged)}</span></summary>${rail(stack)}</details>`;
}

function latest(prs) {
  const events = prs
    .map((p) => (p.merged ? [p.merged, "merged", p] : [p.created, "opened", p]))
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 6);
  if (!events.length) return "";
  return block(
    "Latest",
    `<ul class="log">${events
      .map(
        ([time, word, p]) =>
          `<li><time>${when(time)}</time><a href="${esc(p.url)}" target="_blank" rel="noopener">#${p.n} ${word}: ${esc(p.title)}</a></li>`,
      )
      .join("")}</ul>`,
  );
}
