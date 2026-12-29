// Puts the page together: the address, the clicks, the timer, and writing a result.
import { findDocument } from "./artifacts.js";
import { brief, copy } from "./brief.js";
import { icon } from "./icons.js";
import { drawRight } from "./live.js";
import { load, refreshNow, write } from "./server.js";
import { drawSidebar } from "./sidebar.js";
import {
  $,
  clock,
  epic,
  esc,
  isEpicView,
  isYours,
  item,
  plural,
  pr,
  recall,
  remember,
  store,
  ui,
} from "./store.js";
import { drawHead, drawTable } from "./table.js";

const LISTS = ["you", "manual", "next", "odd", "guide"];
const OLD_MINUTES = 10;
const POLL_MS = 3000;
const narrowWindow = () => innerWidth <= 760;

// ---------------------------------------------------------------- drawing

function draw(right = true) {
  drawFresh();
  if (!store.board) return drawWaiting();
  const putBack = keepInput();
  drawSidebar();
  drawHead();
  drawTable();
  if (right) drawRight();
  putBack();
}

/** Redraw after new data. A document or prototype on the right stays as it is. */
const redraw = () => draw(ui.tab === "live" && ui.view !== "guide");

let drawnFor = null;

/** What the person typed, a failure with its button, and open stacks survive a redraw. */
function keepInput() {
  const same = drawnFor === ui.open;
  drawnFor = ui.open;
  const old = $("note");
  const [text, at, focus] = old
    ? [old.value, old.selectionStart, document.activeElement === old]
    : [];
  const failure = [...($("failed")?.childNodes ?? [])];
  const stacks = [...document.querySelectorAll("details.ms[open]")].map((d) => d.dataset.stack);
  return () => {
    stacks.forEach((n) =>
      document.querySelector(`details.ms[data-stack="${n}"]`)?.setAttribute("open", ""),
    );
    if (!same) return;
    $("failed")?.append(...failure);
    if (ui.failed) lockForm();
    const note = $("note");
    if (!old || !note) return;
    note.value = text;
    if (focus) {
      note.focus();
      note.setSelectionRange(at, at);
    }
  };
}

function drawWaiting() {
  $("head").innerHTML =
    "<h1>Flamingo board</h1><p>Reading GitHub and the documents. The first time takes about 20 seconds.</p>";
  $("filters").style.display = "none";
  $("left").innerHTML = `<div class="wait" aria-hidden="true">${"<i></i>".repeat(9)}</div>`;
}

/** How old the board is, and what to do when it is too old. */
function drawFresh() {
  const { board, error } = store;
  const minutes = board ? Math.floor((Date.now() - new Date(board.at)) / 60000) : 0;
  const old = minutes >= OLD_MINUTES;
  const at = board ? clock(board.at) : "";
  const age = minutes < 1 ? `Read at ${at}` : `${plural(minutes, "minute")} old`;
  if (error) $("fresh").innerHTML = `${icon("wrong", "bad")} ${board ? age : "No data yet"}`;
  else if (!board) $("fresh").innerHTML = "Reading GitHub";
  else
    $("fresh").innerHTML = `${old ? icon("clock", "check") : '<span class="dot"></span>'} ${age}`;

  const still = board ? ` This is the board as it was at ${at}.` : "";
  const messages = {
    unreachable: `<b>GitHub is not answering.</b>${still} It tries again every minute.`,
    "signed-out": `<b>gh is signed out.</b>${still} Run <code>gh auth login</code> in a terminal.`,
    stopped: `<b>The board server is not running.</b>${still} Start it with <code>pnpm board</code>.`,
  };
  let banner = "";
  if (error) {
    const text =
      messages[error.kind] ||
      `<b>The board could not be read again.</b>${still} ${esc(error.text)}`;
    banner = `${icon("wrong", "bad")}<span>${text}</span><button type="button" class="btn" data-act="refresh">Try now</button>`;
  } else if (old && !store.refreshing) {
    banner = `${icon("clock", "check")}<span><b>This is ${minutes} minutes old.</b> Newer checks and merges are missing.</span><button type="button" class="btn" data-act="refresh">Refresh</button>`;
  }
  if ($("ban").innerHTML !== banner) $("ban").innerHTML = banner;
}

// ---------------------------------------------------------------- address

function readAddress() {
  const [view = "", selected = "", tab = ""] = decodeURIComponent(location.hash.slice(1)).split(
    "/",
  );
  const known = [...LISTS, "all"].includes(view) || (store.board && epic(view));
  const next = known ? view : "you";
  if (next !== ui.view) {
    // The lists use other words for a state, so a status filter does not carry over to them.
    if (LISTS.includes(next) !== LISTS.includes(ui.view)) ui.status.clear();
    ui.showDone = false;
    ui.showStacks = false;
    $("left").scrollTop = 0;
    $("right").scrollTop = 0;
  }
  ui.view = next;
  ui.selected = store.board && next !== "odd" && store.board.items[selected] ? selected : null;
  ui.open = next === "odd" ? selected || null : ui.selected;
  if (next === "guide") ui.selected = selected || null;
  else if (!ui.selected || !item(ui.selected).parts.includes(ui.task)) ui.task = null;
  ui.tab = tab || "live";
  if (ui.failed && ui.open !== drawnFor) {
    ui.failed = false;
    actions.refresh();
  }
  draw();
}

function go(view, selected = "", tab = "") {
  const hash = `#${[view, selected || "", tab === "live" ? "" : tab].join("/").replace(/\/+$/, "")}`;
  if (location.hash === hash) readAddress();
  else location.hash = hash;
}

/** Open an item where it lives: in the list of the user, in its epic, or inside its feature. */
function show(id, tab) {
  const i = item(id);
  if (isYours(i)) return go("you", id, tab);
  if (ui.view === "next" && i.state === "ready") return go("next", id, tab);
  if (i.parent && item(i.parent)) return showTask(id);
  go(i.epic, id, tab);
}

function showTask(id) {
  const parent = item(item(id).parent);
  ui.task = id;
  go(parent.epic, parent.id);
}

const scrollToRow = () =>
  setTimeout(
    () =>
      document
        .querySelector(`[data-row="${CSS.escape(ui.selected || "")}"]`)
        ?.scrollIntoView({ block: "nearest" }),
    30,
  );

/** Keep the graph under the pointer while the page around it changes. */
function holdGraph(box, move) {
  const top = box.getBoundingClientRect().top;
  const { id } = box;
  addEventListener(
    "hashchange",
    () => {
      const now = $(id);
      if (!now) return;
      const moved = now.getBoundingClientRect().top - top;
      if (narrowWindow()) scrollBy(0, moved);
      else $("right").scrollTop += moved;
    },
    { once: true },
  );
  move();
}

// ---------------------------------------------------------------- messages

function say(text, buttons = "") {
  $("toast").innerHTML = esc(text) + buttons;
  clearTimeout(say.timer);
  say.timer = setTimeout(() => $("toast").replaceChildren(), buttons ? 9000 : 2600);
}

// ---------------------------------------------------------------- writing

function busy(on) {
  ui.busy = on;
  document
    .querySelectorAll("[data-record] button, [data-close]")
    .forEach((button) => (button.disabled = on));
}

function failed(answer, again) {
  const place = $("failed");
  if (!place) return say(answer.error);
  place.textContent = answer.error;
  if (answer.retry != null) {
    const button = document.createElement("button");
    Object.assign(button, { type: "button", className: "btn", textContent: "Try again" });
    button.onclick = () => change("retry", { id: answer.retry }, again);
    place.append(" ", button);
    ui.failed = true;
    lockForm();
  }
}

/** Sending the whole form again would be refused: part of it is closed by now. */
const lockForm = () =>
  document
    .querySelectorAll("[data-record] button[value]")
    .forEach((button) => (button.disabled = true));

async function change(action, body, finished) {
  if (ui.busy) return;
  busy(true);
  if ($("failed")) $("failed").textContent = "";
  clearTimeout(say.timer);
  $("toast").textContent = action === "undo" ? "Reopening" : "Asking GitHub";
  const answer = await write(action, body, ({ done, total }) => {
    const next = Math.min(done + 1, total);
    $("toast").textContent =
      action === "undo" ? `Reopening ${next} of ${total}` : `Closing ${next} of ${total}`;
  });
  busy(false);
  ui.failed = false;
  if (answer.error) {
    $("toast").replaceChildren();
    if (answer.changed) {
      await load();
      redraw();
    }
    return failed(answer, finished);
  }
  await load();
  finished(answer.result);
}

function closed(result) {
  const features = result.closed.filter((n) =>
    Object.values(store.board.items).some((i) => i.issue === n && i.kind === "feature"),
  ).length;
  const ready = Object.values(store.board.items).filter(
    (i) => i.state === "ready" && !isYours(i) && !closed.before.has(i.id),
  ).length;
  const more = [
    features && `${plural(features, "feature")} finished`,
    ready && `${plural(ready, "item")} ready to start`,
  ];
  const about = more.filter(Boolean).join(", ");
  const next = ready ? '<button type="button" data-view="next">See what is ready</button>' : "";
  go(ui.view === "odd" ? "odd" : ui.view, isEpicView() ? ui.selected : "");
  say(
    `Closed${about ? `: ${about}` : ` ${result.closed.map((n) => `#${n}`).join(", ")}`}.`,
    `${next}<button type="button" data-undo="${result.id}">Undo</button>`,
  );
}

function rememberReady() {
  closed.before = new Set(
    Object.values(store.board.items)
      .filter((i) => i.state === "ready")
      .map((i) => i.id),
  );
}

function record(form, result) {
  const i = Object.values(store.board.items).find((x) => x.issue === Number(form.dataset.record));
  const note = form.querySelector("textarea");
  if (!note.value.trim() && (result === "no" || i.kind === "decision")) {
    note.setCustomValidity(
      result === "no" ? "Write what went wrong first." : "Write your answer first.",
    );
    note.reportValidity();
    note.oninput = () => note.setCustomValidity("");
    return;
  }
  rememberReady();
  const expected = form.dataset.expected.split(" ").map(Number);
  change("record", { issue: i.issue, result, note: note.value, expected }, (done) => {
    if (!done.bug) return closed(done);
    redraw();
    say(
      "A bug now blocks this check.",
      `<a href="${esc(done.bug)}" target="_blank" rel="noopener">Open the bug</a>`,
    );
  });
}

// ---------------------------------------------------------------- layout

function setStacked(on, save) {
  ui.stacked = on;
  $("split").classList.toggle("stack", on);
  if (save) remember("board-stack", on ? "1" : "0");
}
const autoStack = () => {
  const saved = recall("board-stack");
  setStacked(saved ? saved === "1" : innerWidth < 1120);
};
function setSize(percent) {
  const size = Math.max(20, Math.min(80, percent));
  $("split").style.setProperty("--a", `${size}%`);
  remember("board-a", size);
}

const actions = {
  theme() {
    const root = document.documentElement;
    const dark = root.dataset.theme
      ? root.dataset.theme === "dark"
      : matchMedia("(prefers-color-scheme:dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    remember("board-theme", root.dataset.theme);
  },
  nav: () => $("app").classList.toggle("nav-open"),
  side() {
    setStacked(false, true);
    draw();
  },
  stack() {
    setStacked(true, true);
    draw();
  },
  wide() {
    ui.wide = !ui.wide;
    $("split").classList.toggle("wide", ui.wide);
    draw();
  },
  clear() {
    ui.status.clear();
    ui.apps.clear();
    draw();
  },
  "show-done"() {
    ui.showDone = true;
    drawTable();
  },
  "show-stacks"() {
    ui.showStacks = true;
    drawRight();
  },
  async refresh() {
    await refreshNow();
    poll();
  },
};

/** Leave the drawer and the search after a choice in the sidebar. */
function leaveSidebar() {
  $("app").classList.remove("nav-open");
  ui.query = "";
  $("q").value = "";
}

// ---------------------------------------------------------------- clicks

function clickLink(event, link) {
  const { document: path, place, jump } = link.dataset;
  if (jump) {
    event.preventDefault();
    document.getElementById(jump)?.scrollIntoView();
  } else if (path) {
    event.preventDefault();
    const found = findDocument(path);
    if (!found) return void open(`${store.board.url}blob/main/${path}`, "_blank", "noopener");
    ui.doc = found.doc;
    ui.jump = place;
    go(ui.view, ui.selected, found.tab);
  }
}

const toggle = (set, value) => (set.has(value) ? set.delete(value) : set.add(value));

const clicks = {
  act: (value) => actions[value](),
  view(value) {
    leaveSidebar();
    ui.doc = 0;
    go(value);
  },
  brief: (value) =>
    copy(brief(item(value))).then(() => say("Brief copied. Paste it into a new session.")),
  close(value) {
    rememberReady();
    change("close", { issue: Number(value), expected: [Number(value)] }, closed);
  },
  undo: (value) =>
    change("undo", { id: Number(value) }, (done) => {
      redraw();
      say(`Reopened ${done.reopened.map((n) => `#${n}`).join(", ")}.`);
    }),
  task(value, target) {
    if (ui.task === value) {
      ui.task = null;
      return draw();
    }
    const box = target.closest(".g");
    if (!box) return showTask(value);
    holdGraph(box, () => showTask(value));
    if (!narrowWindow()) scrollToRow();
  },
  pull(value) {
    leaveSidebar();
    const owner = Object.values(store.board.items).find((i) => i.prs.includes(Number(value)));
    if (owner) show(owner.id);
    else open(pr(value).url, "_blank", "noopener");
  },
  go(value, target) {
    leaveSidebar();
    ui.doc = 0;
    const box = target.closest(".g");
    if (box) holdGraph(box, () => show(value));
    else show(value);
    if (!box || !narrowWindow()) scrollToRow();
  },
  decision(value, target) {
    ui.decision = value;
    if (!target.dataset.leave) return go(ui.view, target.dataset.of || ui.selected, "decisions");
    leaveSidebar();
    show(target.dataset.of, "decisions");
  },
  tab(value, target) {
    ui.doc = Number(target.dataset.n) || 0;
    go(ui.view, target.dataset.of || ui.selected, value);
  },
  section(value) {
    document.getElementById(value)?.scrollIntoView();
    history.replaceState(null, "", `#guide/${value}`);
  },
  doc(value, target) {
    if (ui.tab === "decisions") ui.decision = target.textContent;
    else ui.doc = Number(value);
    drawRight();
  },
  allDecisions(value) {
    ui.allDecisions = value;
    drawTable();
  },
  status(value) {
    toggle(ui.status, value);
    draw();
  },
  app(value) {
    toggle(ui.apps, value);
    draw();
  },
  sort(value) {
    ui.sort = value;
    drawTable();
  },
};

document.addEventListener("click", (event) => {
  const link = event.target.closest("a");
  if (link) return clickLink(event, link);
  const target = event.target.closest("button, [data-act]");
  if (target) {
    const name = Object.keys(clicks).find((key) => key in target.dataset);
    if (name) return clicks[name](target.dataset[name], target);
  }
  if (getSelection().toString()) return;
  const fault = event.target.closest("[data-fault]");
  if (fault) return go("odd", ui.open === fault.dataset.fault ? "" : fault.dataset.fault);
  const row = event.target.closest("[data-row]");
  if (!row) return;
  ui.doc = 0;
  if (ui.view === "all") return show(row.dataset.row);
  go(ui.view, ui.open === row.dataset.row ? "" : row.dataset.row);
});

document.addEventListener("submit", (event) => {
  const form = event.target.closest("[data-record]");
  if (!form) return;
  event.preventDefault();
  record(form, event.submitter?.value === "no" ? "no" : "ok");
});

document.addEventListener("change", (event) => {
  if (event.target.id === "pick-decision") {
    ui.decision = event.target.value;
    drawRight();
  } else if (event.target.id === "show-gates") {
    ui.showGates = event.target.checked;
    drawRight();
  }
});

let hovered = null;
document.addEventListener("mouseover", (event) => {
  const over = event.target.closest?.("[data-row], .nd, .seg button");
  const id = over?.dataset.row || over?.dataset.go;
  if (id === hovered) return;
  hovered = id;
  document.querySelectorAll(".hov").forEach((mark) => mark.classList.remove("hov"));
  if (!id) return;
  const key = CSS.escape(id);
  document
    .querySelectorAll(`tr[data-row="${key}"], .nd[data-go="${key}"], .seg [data-go="${key}"]`)
    .forEach((mark) => mark.classList.add("hov"));
});

// ---------------------------------------------------------------- search and divider

const field = $("q");
field.addEventListener("input", () => {
  ui.query = field.value;
  ui.cursor = 0;
  if (store.board) drawSidebar();
});
addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === "k") {
    event.preventDefault();
    if (narrowWindow()) $("app").classList.add("nav-open");
    field.focus();
    field.select();
  }
  if (document.activeElement !== field) return;
  const found = $("nav").querySelectorAll(".res");
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step) {
    event.preventDefault();
    ui.cursor = Math.max(0, Math.min(found.length - 1, ui.cursor + step));
    drawSidebar();
    $("nav").querySelector(".cur")?.scrollIntoView({ block: "nearest" });
  } else if (event.key === "Enter") {
    found[ui.cursor]?.click();
  } else if (event.key === "Escape") {
    leaveSidebar();
    field.blur();
    drawSidebar();
  }
});

const grip = $("grip");
grip.addEventListener("pointerdown", (event) => {
  const move = (now) => {
    const box = $("split").getBoundingClientRect();
    setSize(
      ui.stacked
        ? ((now.clientY - box.top) / box.height) * 100
        : ((now.clientX - box.left) / box.width) * 100,
    );
  };
  grip.setPointerCapture(event.pointerId);
  grip.classList.add("on");
  grip.addEventListener("pointermove", move);
  grip.addEventListener(
    "lostpointercapture",
    () => {
      grip.classList.remove("on");
      grip.removeEventListener("pointermove", move);
      draw();
    },
    { once: true },
  );
});
grip.addEventListener("keydown", (event) => {
  const step = { ArrowLeft: -3, ArrowUp: -3, ArrowRight: 3, ArrowDown: 3 }[event.key];
  if (!step) return;
  event.preventDefault();
  setSize((parseFloat(recall("board-a")) || 50) + step);
  draw();
});

// ---------------------------------------------------------------- start and refresh

/** Work that was finished since the last look, by a session here or by a merge. */
function justFinished(before) {
  if (!before || $("toast").hasChildNodes()) return;
  const over = ["built", "done"];
  const now = Object.values(store.board.items).filter(
    (i) => !isYours(i) && over.includes(i.state) && !over.includes(before[i.id]?.state ?? i.state),
  );
  if (!now.length) return;
  const [first] = now.filter((i) => i.kind !== "feature").concat(now);
  const more = now.length > 1 ? ` and ${now.length - 1} more` : "";
  say(
    `Finished: ${first.ref} ${first.title}${more}.`,
    `<button type="button" data-go="${first.id}">Show it</button>`,
  );
}

/** The server reads GitHub once a minute, but it sees a commit on this computer at once. */
async function poll() {
  clearTimeout(poll.timer);
  if (document.hidden) return;
  if (!ui.busy && !ui.failed) {
    const first = !store.board;
    const before = store.board?.items;
    const changed = await load();
    if (first && store.board) readAddress();
    else if (changed && !ui.busy) {
      redraw();
      justFinished(before);
    }
    drawFresh();
  }
  poll.timer = setTimeout(poll, POLL_MS);
}

if (recall("board-a")) setSize(Number(recall("board-a")));
autoStack();
draw();
poll();
document.addEventListener("visibilitychange", poll);
addEventListener("hashchange", readAddress);
let width = innerWidth;
addEventListener("resize", () => {
  if (innerWidth === width) return;
  width = innerWidth;
  autoStack();
  draw();
});
