// The left side of the split: heading, filters, the table, and the detail of the open row.
import { subject, tabsOf } from "./artifacts.js";
import { drawLegend } from "./guide.js";
import { caret, icon, menu, oneAbove, sideBySide } from "./icons.js";
import { strip, swatch } from "./sides.js";
import {
  $,
  APPS,
  KIND,
  WORD,
  byWeight,
  count,
  day,
  epic,
  epics,
  esc,
  holds,
  isEpicView,
  isFeature,
  isGate,
  isYours,
  item,
  items,
  lastStep,
  nextUp,
  openParts,
  ownRow,
  passes,
  plural,
  pr,
  store,
  toCheck,
  ui,
  yours,
} from "./store.js";

const TITLES = {
  all: "All epics",
  you: "Waiting for you",
  manual: "Needs manual check",
  next: "Ready to start",
  odd: "Does not add up",
  guide: "How we work",
};
const ORDER = { building: 0, built: 1, check: 2, partly: 3, ready: 4, blocked: 5, done: 6 };
const byState = (a, b) =>
  (ui.sort === "id" ? 0 : ORDER[a.state] - ORDER[b.state]) ||
  a.id.localeCompare(b.id, "en", { numeric: true });

const PLACES = [
  [
    "decide",
    "Decide",
    "Open questions and proposed decisions. The answer becomes a DEC record.",
    (i) => i.kind === "decision",
  ],
  [
    "review",
    "Review",
    "A pull request that is green and has no review.",
    (i) => i.kind === "review",
  ],
  ["", "Checks", "The text says where to do each one.", (i) => i.kind === "check" && !i.place],
];

// ---------------------------------------------------------------- heading and filters

/** The rows of a view, before any filter. */
function rowsOf() {
  if (ui.view === "you") return yours();
  if (ui.view === "next") return nextUp();
  if (ui.view === "manual") return toCheck();
  if (ui.view === "all") return items().filter(isFeature);
  if (ui.view === "odd" || ui.view === "guide") return [];
  return items().filter((i) => i.epic === ui.view && ownRow(i));
}

function lead() {
  if (isEpicView()) {
    if (ui.view === "00") return "Work that belongs to no epic.";
    return epic(ui.view).summary.replace(/^(.{30,}?[^.\d]\.)\s.*$/s, "$1");
  }
  const { unfiled, filed } = store.board;
  return {
    all: `Every feature, and how the epics build on each other.${filed && unfiled ? ` ${plural(unfiled, "item comes", "items come")} from the project documents and ${unfiled === 1 ? "has" : "have"} no issue yet.` : ""}`,
    you: "Questions, decisions and reviews only you can answer. In each group, the ones that hold up the most work come first.",
    manual:
      "Merged features that a person still has to try. They hold up nothing: do them when it suits you.",
    next: "At least one track of each can start. Copy a brief and paste it into a new session.",
    odd: "Places where GitHub, the documents and main disagree.",
    guide: "What each mark means, what to name things, and where to find them.",
  }[ui.view];
}

export function drawHead() {
  const title = isEpicView() ? epic(ui.view).name : TITLES[ui.view];
  const code =
    isEpicView() && /^\d\d$/.test(ui.view) && ui.view !== "00"
      ? ` <span class="id">EPIC-${ui.view}</span>`
      : "";
  const split = (act, label, picture, on) =>
    `<button type="button" data-act="${act}" aria-pressed="${on}" title="${label}" aria-label="${label}">${picture}</button>`;
  $("head").innerHTML =
    `<button type="button" class="menu" data-act="nav" aria-label="Show epics">${menu}</button><h1>${esc(title)}${code}</h1><div class="tool">${split("side", "Side by side", sideBySide, !ui.stacked)}${split("stack", "One above the other", oneAbove, ui.stacked)}</div><p>${esc(lead())}</p>`;
  drawFilters();
}

function drawFilters() {
  const rows = rowsOf();
  const filtering = ui.status.size || ui.apps.size;
  const bare = ui.view === "odd" || ui.view === "guide" || (!rows.length && !filtering);
  $("filters").style.display = bare ? "none" : "";
  document.querySelector(".main").classList.toggle("odd", bare);
  if (bare) return;
  const inApps = rows.filter((i) => !ui.apps.size || i.apps.some((app) => ui.apps.has(app)));
  const inStates = rows.filter((i) => !ui.status.size || ui.status.has(i.state));
  const words = ui.view === "you" ? { ready: "Can do now", blocked: "Not yet" } : WORD;
  const chip = (attr, on, number, label) =>
    `<button type="button" class="chip" ${attr} aria-pressed="${on}" ${number || on ? "" : "disabled"}>${label}<small>${number}</small></button>`;

  const states = Object.keys(ORDER)
    .filter((state) => ui.status.has(state) || count(rows, state))
    .map((state) =>
      chip(
        `data-status="${state}"`,
        ui.status.has(state),
        count(inApps, state),
        icon(state) + words[state],
      ),
    )
    .join("");
  const tracks = APPS.filter(([app]) => ui.apps.has(app) || rows.some((i) => i.apps.includes(app)))
    .map(([app, name]) =>
      chip(
        `data-app="${app}"`,
        ui.apps.has(app),
        inStates.filter((i) => i.apps.includes(app)).length,
        swatch(app) + name,
      ),
    )
    .join("");
  $("filters").innerHTML =
    `${ui.view === "next" ? "" : `<div class="fs"><span>Status</span>${states}</div>`}${tracks ? `<div class="fs"><span>Track</span>${tracks}</div>` : ""}${filtering ? '<button type="button" class="clear" data-act="clear">Clear filters</button>' : ""}`;
}

// ---------------------------------------------------------------- table

/** Columns leave as the side gets narrower. board.css hides the same ones. */
function columns() {
  const width = $("left").clientWidth;
  if (ui.view === "you" || ui.view === "manual") return width <= 640 ? 2 : 3;
  if (ui.view === "next") return width <= 640 ? 3 : 4;
  if (width <= 430) return 2;
  return width <= 540 ? 3 : 4;
}

const group = (title, about, rows, view) =>
  rows
    ? `<tr class="grp"><td colspan="${columns()}">${view ? `<button type="button" data-view="${view}">${title}</button>` : title}<span>${about}</span></td></tr>${rows}`
    : "";

const appMarks = (i) =>
  APPS.filter(([app]) => i.apps.includes(app))
    .map(([app, name]) => `<span class="app-of">${swatch(app)}${name}</span>`)
    .join("");

function pullCell(i) {
  const tasks = openParts(i).filter((part) => !part.prs.length).length;
  const open = i.prs.filter((n) => pr(n).state === "open").length;
  const ticked = i.parts.length - openParts(i).length;
  if (!i.prs.length && i.tracked)
    return `<span class="mut">${ticked}/${i.parts.length} tasks</span>`;
  if (!i.prs.length) return tasks ? `${tasks} planned` : "";
  return `${i.prs.length}${open ? ` <span class="tag info">${open} open</span>` : ""}`;
}

function row(i) {
  const open = ui.open === i.id;
  const list = ui.view === "you" || ui.view === "next";
  const code = ui.view === "you" ? "" : `<span class="id">${esc(i.ref || "New")}</span>`;
  const name = `<td><button type="button" class="nm" aria-expanded="${open}">${caret}${code}<span><b>${esc(i.title)}</b>${i.proposed ? '<span class="tag">Proposed</span>' : ""}</span></button></td>`;
  const rest =
    ui.view === "manual"
      ? `<td class="apps what">${i.manual.length ? `${esc(i.manual[0].title)}${i.manual.length > 1 ? ` <span class="tag">and ${i.manual.length - 1} more</span>` : ""}` : '<span class="mut">Not written down</span>'}</td><td class="apps c-ep">${esc(i.manual[0]?.where || epic(i.epic).name)}</td>`
      : list
        ? `<td class="apps c-ep">${esc(epic(i.epic).name)}</td><td class="num" style="white-space:normal">${i.state === "blocked" ? `${icon("blocked")} not yet` : holds(i)}</td>${ui.view === "next" ? `<td><button type="button" class="btn sm" data-brief="${i.id}">Copy brief</button></td>` : ""}`
        : `<td><span class="st">${icon(i.state)}${WORD[i.state]}</span></td><td class="apps c-app">${strip(i)}</td><td class="num c-pr">${pullCell(i)}</td>`;
  return `<tr class="row ${ui.selected === i.id ? "sel" : ""}" data-row="${i.id}">${name}${rest}</tr>${open ? `<tr class="det"><td colspan="${columns()}">${detail(i)}</td></tr>` : ""}`;
}

function header() {
  const sort = (title, key, className = "") =>
    `<th class="${className}"><button type="button" data-sort="${key}">${title}${ui.sort === key ? " ↓" : ""}</button></th>`;
  if (ui.view === "you")
    return '<th>Item</th><th class="c-ep w-ep">Epic</th><th class="w-hold">Holds up</th>';
  if (ui.view === "manual")
    return '<th>Feature</th><th class="w-what">What to check</th><th class="c-ep w-ep">Where</th>';
  if (ui.view === "next") {
    return '<th>Item</th><th class="c-ep w-ep">Epic</th><th class="w-hold">Holds up</th><th class="w-br"><span class="vh">Brief</span></th>';
  }
  return `${sort("Feature", "id")}${sort("Status", "status", "w-st")}<th class="c-app w-app">Progress by track</th><th class="c-pr w-pr">PRs</th>`;
}

const empty = (title, about, button) =>
  `<div class="empty"><b>${title}</b>${about ? `${about}<br>` : ""}${button}</div>`;

export function drawTable() {
  const pane = $("left");
  const keep = pane.scrollTop;
  if (ui.view === "guide") drawLegend(pane);
  else if (ui.view === "odd") pane.innerHTML = faultTable();
  else {
    const rows = rowsOf().filter(passes);
    pane.innerHTML = rows.length
      ? `<table class="t"><thead><tr>${header()}</tr></thead><tbody>${body(rows)}</tbody></table>`
      : nothing();
  }
  pane.scrollTop = keep;
}

function nothing() {
  if (!rowsOf().length) {
    if (ui.view === "you") {
      return empty(
        "Nothing waits for you",
        "New checks appear here when work merges.",
        `<button type="button" class="btn" data-view="next">See ${plural(nextUp().length, "item")} ready to start</button>`,
      );
    }
    if (ui.view === "manual") {
      return empty("Nothing to check", "Everything on main was tried by a person.", "");
    }
    if (ui.view === "next") {
      return empty(
        "Nothing is ready to start",
        "Everything left waits for something else.",
        '<button type="button" class="btn" data-view="you">See what waits for you</button>',
      );
    }
    return empty(
      "No features yet",
      "Features appear here once the epic has a tasks.md (docs/README.md, Lifecycle).",
      "",
    );
  }
  return empty(
    "Nothing matches these filters",
    "",
    '<button type="button" class="clear" data-act="clear">Clear filters</button>',
  );
}

function body(rows) {
  if (ui.view === "next") return rows.sort(byWeight).map(row).join("");
  if (ui.view === "manual") {
    const part = (title, about, inside) =>
      group(`${title} <small>${inside.length}</small>`, about, inside.map(row).join(""));
    return (
      part(
        "Try these",
        "The check is written down.",
        rows.filter((i) => i.manual.length),
      ) +
      part(
        "No check written down",
        "On main, and nothing says what to try.",
        rows.filter((i) => !i.manual.length),
      )
    );
  }
  if (ui.view === "you") {
    return PLACES.map(
      ([place, title, about, test = (i) => i.kind === "check" && i.place === place]) => {
        const inside = rows.filter(test).sort(byWeight);
        return group(`${title} <small>${inside.length}</small>`, about, inside.map(row).join(""));
      },
    ).join("");
  }
  const filtering = ui.status.size || ui.apps.size;
  if (ui.view === "all") {
    return epics()
      .map((e) => {
        const inside = rows.filter((i) => i.epic === e.id).sort(byState);
        const shown = filtering
          ? inside
          : inside.filter((i) => i.state !== "done" && i.state !== "check");
        const about = filtering ? `${inside.length} match` : summary(inside);
        return inside.length ? group(esc(e.name), about, shown.map(row).join("") || " ", e.id) : "";
      })
      .join("");
  }
  const features = rows.filter(isFeature).sort(byState);
  const done = features.filter((i) => i.state === "done");
  const fold =
    done.length > 4 &&
    features.length > done.length &&
    !ui.showDone &&
    !ui.status.size &&
    ui.sort === "status";
  const shown = fold ? features.filter((i) => i.state !== "done" || i.id === ui.open) : features;
  const folded = `<tr class="row" data-act="show-done"><td colspan="${columns()}"><button type="button" class="nm">${caret}<span class="st done">${icon("done")}${done.length} more features are done</span></button></td></tr>`;
  const others = rows
    .filter((i) => !isFeature(i))
    .sort(byState)
    .map(row)
    .join("");
  return (
    shown.map(row).join("") +
    (fold ? folded : "") +
    (features.length ? group("Bugs and tasks", "not part of a feature", others) : others)
  );
}

function summary(list) {
  const own = list.filter((i) => !i.proposed);
  const done = count(own, "done");
  const check = count(own, "check");
  if (done === own.length) return `all ${done} done`;
  return [done && `${done} done`, check && `${check} need your check`].filter(Boolean).join(", ");
}

function faultTable() {
  const { faults } = store.board;
  if (!faults.length) return empty("Everything adds up", "GitHub, the plan and main agree.", "");
  const rows = faults
    .map((fault) => {
      const open = ui.open === fault.id;
      const links = fault.links.map(
        ([label, url]) =>
          `<a class="btn" href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`,
      );
      const close = fault.close
        ? `<button type="button" class="btn pri" data-close="${fault.close}">Close #${fault.close}</button>`
        : "";
      const jump = fault.item
        ? `<button type="button" class="btn" data-go="${fault.item}">Go to ${esc(item(fault.item).ref || item(fault.item).title)}</button>`
        : "";
      return `<tr class="row ${open ? "sel" : ""}" data-fault="${esc(fault.id)}"><td><button type="button" class="nm" aria-expanded="${open}">${caret}<b>${esc(fault.title)}</b></button></td><td class="apps">${esc(epic(fault.epic).name)}</td></tr>${
        open
          ? `<tr class="det"><td colspan="2"><p class="say">${esc(fault.text)} ${esc(fault.fix)}</p><div class="go">${close}${links.join("")}${jump}</div><p class="wrong" id="failed" role="alert"></p></td></tr>`
          : ""
      }`;
    })
    .join("");
  return `<table class="t"><thead><tr><th>What disagrees</th><th class="w-ep">Where</th></tr></thead><tbody>${rows}</tbody></table>`;
}

// ---------------------------------------------------------------- detail of the open row

const section = (title, number, html) =>
  html
    ? `<div class="sec"><h3>${title}${number === "" ? "" : `<span>${number}</span>`}</h3>${html}</div>`
    : "";

const lineTo = (i) =>
  `<button type="button" class="ln" data-go="${i.id}">${icon(i.state)}<span>${i.ref ? `<span class="id">${esc(i.ref)}</span> ` : ""}${esc(i.title)}</span><span class="r">${isYours(i) ? "you" : i.proposed ? "proposed" : WORD[i.state]}</span></button>`;

/** The first button is always the next move. */
function nextMove(i, gates) {
  if (isYours(i) || i.state === "done") return "";
  if (i.finished)
    return `<button type="button" class="btn pri" data-close="${i.issue}">Close #${i.issue}</button>`;
  const open = i.prs.map(pr).find((p) => p.state === "open");
  if (["building", "built"].includes(i.state) && open) {
    return `<a class="btn pri" href="${esc(open.url)}" target="_blank" rel="noopener">Open #${open.n}</a>`;
  }
  if (i.state === "check") {
    return gates.length
      ? `<button type="button" class="btn pri" data-go="${gates[0].id}">See what to check</button>`
      : "";
  }
  return `<button type="button" class="btn ${["ready", "partly"].includes(i.state) ? "pri" : ""}" data-brief="${i.id}">Copy brief for a session</button>`;
}

function openLink(i) {
  const label =
    i.kind === "review" ? "Open pull request" : i.issue ? "Open issue" : "Open on GitHub";
  return `<a class="btn" href="${esc(i.url)}" target="_blank" rel="noopener">${label}</a>`;
}

/** Says exactly what the click will close, before the click. */
function recordForm(i) {
  if (!isGate(i) || i.unmet.length) return "";
  if (!i.issue) {
    return `<p class="mut">This has no issue, so the board cannot close it. ${i.ref.startsWith("Q-") ? "Answer it in STATUS.md: the answer becomes a DEC record (pnpm docs:new dec), and the row goes." : "To accept it, set its status to accepted in the record and say who decided."}</p>`;
  }
  const decision = i.kind === "decision";
  const name = (x) => `<li><span class="id">${esc(x.ref)}</span> ${esc(x.title)}`;
  const closes = i.finishes.map(item);
  const stays = i.stays.map(
    ([id, left]) => `${name(item(id))}${left ? `, ${plural(left, "more check")}` : ""}</li>`,
  );
  const buttons = decision
    ? '<button class="btn pri" value="ok">Save and close</button>'
    : `<button class="btn pri" value="ok">It works, close ${closes.length ? closes.length + 1 : "it"}</button><button class="btn" value="no">It does not work</button>`;
  return `<form class="rec" data-record="${i.issue}" data-expected="${[i.issue, ...closes.map((x) => x.issue)].join(" ")}"><h3>${decision ? "Record your answer" : "Record the result"}</h3><label for="note">${decision ? "Your answer" : "What you saw"}</label><textarea id="note" rows="2" aria-describedby="closes"></textarea><div id="closes"><p>Closes on GitHub:</p><ul><li>This ${decision ? "decision" : "check"}, with your ${decision ? "answer" : "note"} as a comment</li>${closes.map((x) => `${name(x)}, finished</li>`).join("")}</ul>${stays.length ? `<p>Stays open:</p><ul>${stays.join("")}</ul>` : ""}</div><p class="wrong" id="failed" role="alert"></p><div class="go">${buttons}</div></form>`;
}

/** The branch of a task, and what git shows on it. */
function branchLine(i) {
  if (!i.branch) return "";
  const about = i.work ? `<p class="mut">${esc(lastStep(i))}</p>` : "";
  return `<p class="id">${esc(i.branch)}</p>${about}`;
}

function taskLine(i) {
  const open = ui.task === i.id;
  const after = i.unmet.map((id) =>
    isYours(item(id)) ? "your answer" : item(id).ref || item(id).title,
  );
  const about =
    i.state === "blocked"
      ? `after ${[...new Set(after)].slice(0, 3).join(", ")}`
      : i.state === "ready"
        ? "can start"
        : WORD[i.state];
  const more = `<div class="sub">${i.text ? `<p>${esc(i.text)}</p>` : ""}${branchLine(i)}<div class="go">${i.finished ? `<button type="button" class="btn pri" data-close="${i.issue}">Close #${i.issue}</button>` : ""}${i.state === "done" ? "" : `<button type="button" class="btn" data-brief="${i.id}">Copy brief for ${esc(i.ref)}</button>`}${openLink(i)}</div></div>`;
  return `<button type="button" class="ln" data-task="${i.id}" aria-expanded="${open}">${icon(i.state)}<span><span class="id">${esc(i.ref)}</span> ${esc(i.title)}</span><span class="r">${appMarks(i)}${esc(about)}</span></button>${open ? more : ""}`;
}

/** A check that holds up nothing, with the place to do it and what is true until then. */
export function checkLine(check) {
  const about = [check.where, check.until && `Until then: ${check.until}`].filter(Boolean);
  const inside = `${icon("look", "check")}<span>${esc(check.title)}${about.length ? `<p>${about.map(esc).join(". ")}</p>` : ""}</span>`;
  return check.item
    ? `<button type="button" class="ln" data-go="${check.item}">${inside}<span class="r">Open</span></button>`
    : `<a class="ln" href="${esc(check.url)}" target="_blank" rel="noopener">${inside}<span class="r">Steps</span></a>`;
}

function detail(i) {
  const unmet = i.unmet.map(item);
  const gates = [...new Set([...i.gates.map(item), ...unmet.filter(isYours)])];
  const byHand = i.manual.filter((check) => !i.gates.includes(check.item));
  const needs = unmet.filter((x) => !isYours(x));
  const direct = items().filter(
    (x) => x.state !== "done" && x.needs.includes(i.id) && !i.blocks.includes(x.id),
  );
  const held = [...i.blocks.map(item).filter((x) => x.state !== "done"), ...direct];
  const parts = i.parts.map(item).sort(byState);
  const decisions = ui.allDecisions === i.id ? i.decisions : i.decisions.slice(-5).reverse();
  const prs = i.prs.map(pr).reverse();
  const tabs = tabsOf(ui.selected === i.id ? subject() : i).filter(
    (tab) => tab.key !== "decisions",
  );

  const gateLine = (x) =>
    `<button type="button" class="ln" data-go="${x.id}">${icon(x.state === "blocked" ? "blocked" : "check")}<span>${esc(x.title)}<p>${esc(x.text)}</p></span><span class="r">${KIND[x.kind]}</span></button>`;
  const pullLine = (p) => {
    const mark =
      p.state === "open" ? icon("pull", "building") : icon("merged", p.onMain ? "good" : "bad");
    const about = p.state === "open" ? "open" : p.onMain ? day(p.merged) : "not on main";
    return `<a class="ln" href="${esc(p.url)}" target="_blank" rel="noopener">${mark}<span><span class="id">#${p.n}</span> ${esc(p.title)}</span><span class="r">${about}</span></a>`;
  };
  const decisionLine = (d) =>
    `<button type="button" class="ln" data-decision="${d.id}" data-of="${i.id}"><span class="id">${d.id}</span><span>${esc(d.title)}</span><span class="r">${d.date ? day(d.date) : ""}</span></button>`;
  const artifactLine = (tab) =>
    tab.list
      .slice(0, 3)
      .map(
        (a, n) =>
          `<button type="button" class="ln" data-tab="${tab.key}" data-n="${n}" data-of="${i.id}"><span class="tag">${tab.one}</span><span>${esc(a[1])}</span><span></span></button>`,
      )
      .join("");

  return [
    i.text ? `<p class="say">${esc(i.text)}</p>` : "",
    i.work ? branchLine(i) : "",
    `<div class="go">${nextMove(i, gates)}${openLink(i)}${tabs.length ? `<button type="button" class="btn" data-tab="${tabs[0].key}" data-n="0" data-of="${i.id}">Read the ${tabs[0].title.toLowerCase()}</button>` : ""}</div>`,
    i.state === "check" && !gates.length && !i.manual.length && !i.finished
      ? '<p class="mut">Its code is on main, but nothing says what to check. Write that down as a check issue.</p>'
      : "",
    isGate(i) ? "" : '<p class="wrong" id="failed" role="alert"></p>',
    recordForm(i),
    section("Check by hand", byHand.length, byHand.map(checkLine).join("")),
    section("Waiting for you", gates.length, gates.map(gateLine).join("")),
    section(
      "Waits for",
      needs.length + (i.outside ? 1 : 0),
      needs.map(lineTo).join("") +
        (i.outside
          ? `<div class="ln">${icon("blocked")}<span>${esc(i.outside)}</span><span class="r">in the plan</span></div>`
          : ""),
    ),
    section("Holds up", held.length, held.map(lineTo).join("")),
    section("Tasks", parts.length, parts.map(taskLine).join("")),
    section(
      "Decisions made",
      i.decisions.length,
      decisions.map(decisionLine).join("") +
        (i.decisions.length > decisions.length
          ? `<button type="button" class="more" data-all-decisions="${i.id}">Show all ${i.decisions.length}</button>`
          : ""),
    ),
    section(
      "Pull requests",
      prs.length,
      prs.slice(0, 6).map(pullLine).join("") +
        (prs.length > 6
          ? `<p class="mut">and ${prs.length - 6} older, drawn as stacks beside this table</p>`
          : ""),
    ),
    section("Artifacts", i.artifacts.length || "", tabs.map(artifactLine).join("")),
    section(
      "Done when",
      "",
      i.accept.length ? `<ul>${i.accept.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>` : "",
    ),
  ].join("");
}
