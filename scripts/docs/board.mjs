// `pnpm docs:board`: one self-contained HTML page (no framework, no network)
// showing every epic as a lane of features laid out by dependency depth, with
// arrows, states and the task list of the selected feature.

/** Column of each feature inside its epic: one more than its deepest in-epic dependency. */
export function layout(data) {
  const byId = new Map(data.map((node) => [node.id, node]));
  const depth = new Map();
  const visit = (node, seen = new Set()) => {
    if (depth.has(node.id)) return depth.get(node.id);
    if (seen.has(node.id)) return 0;
    seen.add(node.id);
    let value = 0;
    for (const dep of node.depends) {
      const target = byId.get(dep.id);
      if (target?.kind === "FEATURE" && target.epic === node.epic)
        value = Math.max(value, visit(target, seen) + 1);
    }
    depth.set(node.id, value);
    return value;
  };
  for (const node of data) if (node.kind === "FEATURE") visit(node);
  return depth;
}

export function renderBoard(data, { generated, root } = {}) {
  const depth = layout(data);
  const payload = JSON.stringify({
    nodes: data.map((node) => ({ ...node, column: depth.get(node.id) ?? 0 })),
    generated,
    root,
  }).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Flamingo features</title>
<style>
  :root {
    color-scheme: light dark;
    --bg: #f8f9fa; --panel: #fff; --text: #212529; --muted: #868e96; --line: #dee2e6;
    --done: #2b8a3e; --done-bg: #ebfbee; --active: #e67700; --active-bg: #fff9db;
    --ready: #1971c2; --ready-bg: #e7f5ff; --blocked: #868e96; --blocked-bg: #f1f3f5;
    --planned: #adb5bd; --planned-bg: transparent;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #141517; --panel: #1f2023; --text: #e9ecef; --muted: #909296; --line: #373a40;
      --done: #69db7c; --done-bg: #1b3a24; --active: #ffc078; --active-bg: #3d2e12;
      --ready: #74c0fc; --ready-bg: #13314a; --blocked: #909296; --blocked-bg: #25262b;
      --planned: #5c5f66;
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; font: 14px/1.4 system-ui, sans-serif; background: var(--bg); color: var(--text); }
  header { position: sticky; top: 0; z-index: 3; display: flex; flex-wrap: wrap; gap: 12px; align-items: center;
    padding: 10px 16px; background: var(--panel); border-bottom: 1px solid var(--line); }
  header h1 { font-size: 16px; margin: 0 8px 0 0; }
  header input { padding: 5px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--text); min-width: 200px; }
  .chip { padding: 3px 10px; border-radius: 999px; border: 1px solid var(--line); background: none; color: var(--text); cursor: pointer; font: inherit; }
  .chip[aria-pressed="true"] { background: var(--text); color: var(--panel); }
  .meta { margin-left: auto; color: var(--muted); font-size: 12px; }
  main { display: grid; grid-template-columns: 1fr 380px; min-height: calc(100vh - 50px); }
  #lanes { position: relative; padding: 16px; overflow: auto; }
  #arrows { position: absolute; inset: 0; pointer-events: none; overflow: visible; }
  .epics { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
  .lane { margin-bottom: 24px; }
  .lane h2 { font-size: 14px; margin: 0 0 8px; display: flex; gap: 8px; align-items: baseline; }
  .lane h2 small { color: var(--muted); font-weight: normal; }
  .columns { display: flex; gap: 40px; align-items: flex-start; }
  .column { display: flex; flex-direction: column; gap: 10px; }
  .card { width: 210px; padding: 8px 10px; border-radius: 8px; border: 1.5px solid var(--c); background: var(--bg-c);
    cursor: pointer; position: relative; z-index: 1; text-align: left; font: inherit; color: inherit; }
  .card .id { font-weight: 600; font-size: 12px; }
  .card .title { display: block; margin: 2px 0 6px; }
  .bar { height: 4px; border-radius: 2px; background: var(--line); overflow: hidden; }
  .bar i { display: block; height: 100%; background: var(--c); }
  .card .tracks { display: block; font-size: 11px; color: var(--muted); margin-top: 4px; }
  .card.none { opacity: .12; }
  .tag { font-size: 10px; text-transform: uppercase; letter-spacing: .04em; padding: 0 5px; border-radius: 4px; border: 1px solid var(--line); color: var(--muted); white-space: nowrap; }
  .card .state { font-size: 11px; color: var(--c); text-transform: uppercase; letter-spacing: .04em; }
  .card.dim { opacity: .25; }
  .card.selected { outline: 3px solid var(--c); outline-offset: 2px; }
  .card.up { box-shadow: 0 0 0 3px var(--ready); }
  .card.down { box-shadow: 0 0 0 3px var(--active); }
  .ext { font-size: 11px; color: var(--muted); margin-top: 4px; }
  .s-done { --c: var(--done); --bg-c: var(--done-bg); }
  .s-active { --c: var(--active); --bg-c: var(--active-bg); }
  .s-ready { --c: var(--ready); --bg-c: var(--ready-bg); }
  .s-blocked { --c: var(--blocked); --bg-c: var(--blocked-bg); }
  .s-planned { --c: var(--planned); --bg-c: var(--planned-bg); border-style: dashed; }
  aside { border-left: 1px solid var(--line); background: var(--panel); padding: 16px; overflow: auto; max-height: calc(100vh - 50px); position: sticky; top: 50px; }
  aside h3 { margin: 0 0 4px; font-size: 15px; }
  aside h4 { margin: 16px 0 6px; font-size: 12px; text-transform: uppercase; color: var(--muted); letter-spacing: .04em; }
  aside ul { margin: 0; padding-left: 0; list-style: none; }
  aside li { margin: 4px 0; }
  aside .task { display: flex; gap: 6px; }
  aside .task.done { color: var(--muted); text-decoration: line-through; }
  aside a { color: var(--ready); cursor: pointer; }
  code, .path { font: 12px ui-monospace, monospace; }
  .copy { margin-top: 8px; }
  .copy button { font: inherit; padding: 4px 10px; border-radius: 6px; border: 1px solid var(--line); background: var(--bg); color: var(--text); cursor: pointer; }
  .empty { color: var(--muted); }
</style>
</head>
<body>
<header>
  <h1>Flamingo features</h1>
  <input id="search" type="search" placeholder="Filter by ID or title" aria-label="Filter">
  <span id="tracks"></span>
  <span id="chips"></span>
  <span class="meta" id="meta"></span>
</header>
<main>
  <section id="lanes"><svg id="arrows"></svg><div class="epics" id="epics"></div><div id="board"></div></section>
  <aside id="detail"><p class="empty">Pick a feature to see what it needs, what it blocks and its tasks.</p></aside>
</main>
<script>
const DATA = ${payload};
const nodes = new Map(DATA.nodes.map((n) => [n.id, n]));
const STATES = ["done", "active", "ready", "blocked", "planned"];
const shown = new Set(STATES);
let selected = null;
// One person's view: "" (all), "backend" or "frontend"; kept in the URL hash.
// Some browsers refuse storage on file:// pages; the hash still works there.
const store = { get: () => { try { return localStorage.getItem("track"); } catch { return null; } },
  set: (t) => { try { localStorage.setItem("track", t); } catch {} } };
let track = ["backend", "frontend"].includes(location.hash.slice(1)) ? location.hash.slice(1) : (store.get() ?? "");
const view = (n) => track ? n.tracks[track] : { state: n.state, ...n.progress, waiting: n.waiting };
const mine = (t) => !track || t.track === track || t.track === "shared";
const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const count = (n) => { const v = view(n); return v.total ? v.done + "/" + v.total : ""; };
const both = (n) => "be " + n.tracks.backend.done + "/" + n.tracks.backend.total + " · fe " + n.tracks.frontend.done + "/" + n.tracks.frontend.total;
const depText = (d) => d.tasks.length ? d.id + " (" + d.tasks.join(", ") + ")" : d.id;

$("meta").textContent = "Generated " + DATA.generated + " · rerun pnpm docs:board, then reload";
function chips() {
  $("tracks").innerHTML = [["", "All"], ["backend", "Backend"], ["frontend", "Frontend"]].map(([t, label]) =>
    '<button class="chip" aria-pressed="' + (track === t) + '" data-track="' + t + '">' + label + "</button>").join(" ");
  $("chips").innerHTML = STATES.map((s) => '<button class="chip" aria-pressed="' + shown.has(s) + '" data-state="' + s + '">' + s + " " +
    DATA.nodes.filter((n) => n.kind === "FEATURE" && view(n).state === s).length + "</button>").join(" ");
}
chips();
$("tracks").addEventListener("click", (e) => {
  const t = e.target.dataset.track; if (t === undefined) return;
  track = t; store.set(t); try { history.replaceState(null, "", "#" + t); } catch {}
  chips(); if (selected) detail(selected); draw();
});
$("chips").addEventListener("click", (e) => {
  const s = e.target.dataset.state; if (!s) return;
  shown.has(s) ? shown.delete(s) : shown.add(s);
  chips(); draw();
});
$("search").addEventListener("input", draw);

function card(n) {
  const v = view(n);
  const pct = v.total ? Math.round(100 * v.done / v.total) : 0;
  const ext = n.depends.filter((d) => nodes.get(d.id)?.epic !== n.epic).map(depText);
  const state = v.state === "none" ? "planned none" : v.state;
  return '<button class="card s-' + state + '" data-id="' + n.id + '"><span class="id">' + n.id + '</span> <span class="state">' +
    (v.state === "none" ? "no " + track + " work" : v.state + " " + count(n)) + '</span><span class="title">' + esc(n.title) + '</span><div class="bar"><i style="width:' + pct + '%"></i></div>' +
    (n.tracks.backend.total + n.tracks.frontend.total ? '<span class="tracks">' + both(n) + "</span>" : "") +
    (ext.length ? '<div class="ext">needs ' + esc(ext.join(", ")) + "</div>" : "") + "</button>";
}

function related(id) {
  const up = new Set(), down = new Set();
  const climb = (x) => { const n = nodes.get(x); for (const d of [...n.depends, ...n.inherited]) if (!up.has(d.id) && nodes.has(d.id)) { up.add(d.id); climb(d.id); } };
  const fall = (x) => { for (const b of nodes.get(x).blocks) if (!down.has(b)) { down.add(b); fall(b); } };
  climb(id); fall(id);
  return { up, down };
}

function draw() {
  const q = $("search").value.trim().toLowerCase();
  const match = (n) => (view(n).state === "none" || shown.has(view(n).state)) && (!q || (n.id + " " + n.title).toLowerCase().includes(q));
  const epics = DATA.nodes.filter((n) => n.kind === "EPIC");
  $("epics").innerHTML = epics.map((e) => card({ ...e, title: e.change + (e.depends.length ? " · after " + e.depends.map((d) => d.id).join(", ") : "") , depends: [] })).join("");
  $("board").innerHTML = epics.filter((e) => e.features.length).map((e) => {
    const feats = e.features.map((id) => nodes.get(id));
    const cols = [];
    for (const f of feats) (cols[f.column] ??= []).push(f);
    return '<div class="lane"><h2>' + e.id + " · " + e.change + " <small>" + view(e).state + " " + count(e) + '</small></h2><div class="columns">' +
      cols.map((c) => '<div class="column">' + (c ?? []).map(card).join("") + "</div>").join("") + "</div></div>";
  }).join("");
  const rel = selected ? related(selected) : null;
  for (const el of document.querySelectorAll(".card")) {
    const n = nodes.get(el.dataset.id);
    if (!match(n)) el.classList.add("dim");
    if (el.dataset.id === selected) el.classList.add("selected");
    if (rel?.up.has(n.id)) el.classList.add("up");
    if (rel?.down.has(n.id)) el.classList.add("down");
  }
  arrows();
}

function arrows() {
  const svg = $("arrows"), box = $("lanes").getBoundingClientRect();
  svg.setAttribute("width", $("lanes").scrollWidth); svg.setAttribute("height", $("lanes").scrollHeight);
  const at = (id) => document.querySelector('#board .card[data-id="' + id + '"]');
  let out = '<defs><marker id="h" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>';
  for (const n of DATA.nodes) {
    if (n.kind !== "FEATURE") continue;
    for (const d of n.depends) {
      const t = nodes.get(d.id);
      if (!t || t.epic !== n.epic) continue;
      const a = at(t.id)?.getBoundingClientRect(), b = at(n.id)?.getBoundingClientRect();
      if (!a || !b) continue;
      const x1 = a.right - box.left + $("lanes").scrollLeft, y1 = a.top + a.height / 2 - box.top + $("lanes").scrollTop;
      const x2 = b.left - box.left + $("lanes").scrollLeft, y2 = b.top + b.height / 2 - box.top + $("lanes").scrollTop;
      const hot = selected && (selected === n.id || selected === t.id);
      const mx = (x1 + x2) / 2;
      out += '<path d="M' + x1 + " " + y1 + " C" + mx + " " + y1 + " " + mx + " " + y2 + " " + x2 + " " + y2 +
        '" fill="none" stroke="currentColor" stroke-width="' + (hot ? 2.2 : 1.2) + '" opacity="' + (hot ? 0.9 : 0.35) +
        '" marker-end="url(#h)"' + (d.tasks.length ? ' stroke-dasharray="4 3"' : "") + "/>";
    }
  }
  svg.innerHTML = out;
}

function link(id) {
  const n = nodes.get(id);
  return n ? '<a data-go="' + id + '">' + id + "</a> <span class=\\"s-" + n.state + '" style="color:var(--c)">' + n.state + " " + count(n) + "</span> " + esc(n.title) : id;
}

const command = (n) => "pnpm docs:next " + n.id + (track ? " --track " + track : "");

function detail(id) {
  const n = nodes.get(id);
  const deps = [...n.inherited.map((d) => ({ ...d, inherited: true })), ...n.depends];
  const v = view(n);
  $("detail").innerHTML =
    "<h3>" + n.id + " · " + esc(n.title) + '</h3><div class="path">' + esc(n.file) + ":" + n.line + "</div>" +
    "<h4>State" + (track ? " · " + track : "") + "</h4>" + '<span class="s-' + v.state + '" style="color:var(--c)">' + v.state + " " + count(n) + "</span>" +
    (v.waiting.length ? " · waits for " + v.waiting.map(depText).join(", ") : "") + '<div class="path">' + both(n) + "</div>" +
    "<h4>Depends on</h4><ul>" + (deps.length ? deps.map((d) => "<li>" + link(d.id) + (d.tasks.length ? " · tasks " + d.tasks.join(", ") : "") + (d.inherited ? " · from the epic" : "") + "</li>").join("") : '<li class="empty">nothing</li>') + "</ul>" +
    "<h4>Blocks</h4><ul>" + (n.blocks.length ? n.blocks.map((b) => "<li>" + link(b) + "</li>").join("") : '<li class="empty">nothing</li>') + "</ul>" +
    (n.kind === "EPIC" ? "<h4>Features</h4><ul>" + n.features.map((f) => "<li>" + link(f) + "</li>").join("") + "</ul>" :
      "<h4>Tasks</h4><ul>" + n.tasks.map((t) => '<li class="task' + (t.done ? " done" : "") + '"' + (mine(t) ? "" : ' style="opacity:.45"') + '><span>' + (t.done ? "☑" : "☐") + "</span><span><b>" + t.number + '</b> <span class="tag">' + t.track + "</span> " + esc(t.text) + "</span></li>").join("") + "</ul>" +
      '<div class="copy"><h4>Pick it up</h4><code>' + command(n) + '</code> <button id="copy">Copy</button></div>');
  $("copy")?.addEventListener("click", () => navigator.clipboard.writeText(command(n)));
}

document.addEventListener("click", (e) => {
  const go = e.target.closest("[data-go]")?.dataset.go ?? e.target.closest(".card")?.dataset.id;
  if (!go) return;
  selected = selected === go && !e.target.closest("[data-go]") ? null : go;
  if (selected) detail(selected); draw();
  document.querySelector('.card[data-id="' + go + '"]')?.scrollIntoView({ block: "nearest", inline: "nearest" });
});
window.addEventListener("resize", arrows);
draw();
</script>
</body>
</html>
`;
}
