// The left column: search, the views and the epics.
import { icon } from "./icons.js";
import {
  $,
  KIND,
  agreed,
  count,
  day,
  epic,
  epics,
  esc,
  isYours,
  items,
  nextUp,
  pulls,
  stage,
  store,
  toCheck,
  ui,
  yours,
} from "./store.js";

const GROUPS = [
  ["go", "Under way"],
  ["check", "Needs your check"],
  ["plan", "No tasks yet"],
  ["done", "Finished"],
];

function ring(id) {
  const features = agreed(id);
  const round = 2 * Math.PI * 6;
  const done = count(features, "done") / (features.length || 1);
  const check = count(features, "check") / (features.length || 1);
  const arc = (name, part) =>
    `<circle class="${name}" cx="8" cy="8" r="6" stroke-dasharray="${part * round} ${round}"/>`;
  return `<svg class="ring" viewBox="0 0 16 16" aria-hidden="true"><circle class="t" cx="8" cy="8" r="6"/>${arc("c", done + check)}${arc("d", done)}</svg>`;
}

const current = (view) => (ui.view === view ? 'aria-current="page"' : "");

function viewButton(view, mark, title, number, badge = "") {
  return `<button type="button" data-view="${view}" ${current(view)}>${mark}<span>${title}</span><small class="${badge}">${number}</small></button>`;
}

export function drawSidebar() {
  const query = ui.query.trim().toLowerCase();
  $("nav").innerHTML = query ? results(query.split(/\s+/)) : overview();
  const found = $("nav").querySelectorAll(".res");
  found[Math.min(ui.cursor, found.length - 1)]?.classList.add("cur");
  $("kbd").textContent = query ? "esc" : "⌘K";
}

function overview() {
  const waiting = yours().length;
  const faults = store.board.faults.length;
  const loose = items().filter((i) => i.epic === "00" && !isYours(i) && i.state !== "done").length;
  const views =
    viewButton("all", icon("plan", "mut"), "All epics", "") +
    viewButton("you", icon("check", ""), "Waiting for you", waiting, waiting ? "badge" : "") +
    viewButton("manual", icon("look", "check"), "Needs manual check", toCheck().length) +
    viewButton("next", icon("ready", ""), "Ready to start", nextUp().length) +
    viewButton("odd", icon("wrong", faults ? "bad" : "mut"), "Does not add up", faults) +
    viewButton("guide", icon("guide", "mut"), "How we work", "");
  const groups = GROUPS.map(([key, title]) => {
    const inside = epics().filter((e) => stage(e.id) === key);
    if (!inside.length) return "";
    return `<h3>${title}</h3>${inside
      .map((e) => {
        const all = agreed(e.id);
        const done = count(all, "done");
        const about = all.length ? `${done} of ${all.length} features done` : "no tasks.md yet";
        return `<button type="button" data-view="${e.id}" ${current(e.id)} title="EPIC-${e.id} ${esc(e.full || e.name)}, ${about}">${ring(e.id)}<span>${esc(e.name)}</span><small>${all.length ? `${done}/${all.length}` : ""}</small></button>`;
      })
      .join("")}`;
  }).join("");
  const rest = loose
    ? `<h3>Other work</h3>${viewButton("00", icon("plan", "mut"), "Not in an epic", loose)}`
    : "";
  return views + groups + rest;
}

function results(words) {
  const hit = (...texts) => {
    const text = texts.join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const section = (title, list, draw, limit = 7) =>
    list.length
      ? `<h3>${title}</h3>${list.slice(0, limit).map(draw).join("")}${list.length > limit ? `<div class="none">and ${list.length - limit} more</div>` : ""}`
      : "";
  const line = (attrs, mark, title, about) =>
    `<button type="button" class="res two" ${attrs}>${mark}<span>${esc(title)}<span>${esc(about)}</span></span></button>`;

  const all = items();
  const work = all.filter((i) => !isYours(i) && hit(i.ref, `FEATURE-${i.id}`, i.title));
  const gates = all.filter((i) => isYours(i) && i.state !== "done" && hit(i.ref, i.title, i.text));
  const inEpics = epics().filter(
    (e) => hit(`EPIC-${e.id}`, e.name, e.full) || work.some((i) => i.epic === e.id),
  );
  const prs = pulls()
    .filter((p) => hit(`#${p.n}`, p.title, p.head))
    .reverse();
  const decisions = new Map(all.flatMap((i) => i.decisions.map((d) => [d.id, { ...d, on: i }])));

  return (
    section(
      "Epics",
      inEpics,
      (e) =>
        `<button type="button" class="res" data-view="${e.id}">${ring(e.id)}<span>${esc(e.name)}</span><small>${work.filter((i) => i.epic === e.id).length || ""}</small></button>`,
      12,
    ) +
      section("Features and tasks", work, (i) =>
        line(`data-go="${i.id}"`, icon(i.state), i.title, `${i.ref} · ${epic(i.epic).name}`),
      ) +
      section("Waiting for you", gates, (i) =>
        line(`data-go="${i.id}"`, icon("check"), i.title, `${KIND[i.kind]} · ${epic(i.epic).name}`),
      ) +
      section("Pull requests", prs, (p) =>
        line(
          `data-pull="${p.n}"`,
          p.state === "open" ? icon("pull", "building") : icon("merged", "mut"),
          p.title,
          `#${p.n} · ${p.state === "open" ? "open" : `merged ${day(p.merged)}`}`,
        ),
      ) +
      section(
        "Decisions",
        [...decisions.values()].filter((d) => hit(d.id, d.title)),
        (d) =>
          line(
            `data-decision="${d.id}" data-of="${d.on.id}" data-leave="1"`,
            icon("ready", "mut"),
            d.title,
            `${d.id} · ${d.on.title}`,
          ),
      ) ||
    '<div class="none">Nothing matches. Try a feature number, a PR number or a word from the title.</div>'
  );
}
