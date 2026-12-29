// The board as the server sent it, what the person is looking at, and small lookups over both.
// The server works out every state. Nothing here decides one.

export const store = { board: null, version: "", error: null, refreshing: false, files: "" };

export const ui = {
  view: "all",
  selected: null,
  tab: "live",
  open: null,
  status: new Set(),
  apps: new Set(),
  sort: "status",
  query: "",
  cursor: 0,
  doc: 0,
  decision: null,
  jump: "",
  task: null,
  allDecisions: null,
  showDone: false,
  showStacks: false,
  showGates: false,
  stacked: false,
  wide: false,
  busy: false,
  failed: false, // A write stopped halfway: new data waits until the person decides.
};

/** The tracks of docs/README.md, "Tracking features". The filters call them App in the code. */
export const APPS = [
  ["backend", "Backend"],
  ["frontend", "Frontend"],
  ["shared", "Shared"],
];

export const WORD = {
  building: "In progress",
  built: "To merge",
  check: "Needs a check",
  partly: "Partly done",
  ready: "Ready",
  blocked: "Blocked",
  done: "Done",
};

export const KIND = {
  feature: "Feature",
  task: "Task",
  bug: "Bug",
  check: "Check",
  decision: "Decision",
  review: "Review",
};

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);
export const $ = (id) => document.getElementById(id);
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const item = (id) => store.board.items[id];
export const pr = (n) => store.board.prs[n];
export const epic = (id) => store.board.epics[id];
export const items = () => Object.values(store.board.items).filter((i) => i.closed !== "dropped");
export const epics = () =>
  Object.values(store.board.epics)
    .filter((e) => e.id !== "00")
    .sort((a, b) => a.id.localeCompare(b.id));
export const pulls = () => Object.values(store.board.prs);

export const isFeature = (i) => i.kind === "feature";
export const isGate = (i) => i.kind === "check" || i.kind === "decision";
export const isYours = (i) => isGate(i) || i.kind === "review";
export const isEpicView = () => !["all", "you", "manual", "next", "odd", "guide"].includes(ui.view);

export const featuresOf = (id) => items().filter((i) => i.epic === id && isFeature(i));
export const agreed = (id) => featuresOf(id).filter((f) => !f.proposed);
export const count = (list, state) => list.filter((i) => i.state === state).length;
export const openParts = (i) => i.parts.map(item).filter((p) => p.state !== "done");
export const yours = () => items().filter((i) => isYours(i) && i.state !== "done");
/** Features on main that a person still has to try. The ones that say what to try come first. */
export const toCheck = () =>
  items()
    .filter((i) => i.toCheck)
    .sort(
      (a, b) =>
        !a.manual.length - !b.manual.length || a.id.localeCompare(b.id, "en", { numeric: true }),
    );
const busy = (i) => i.work || i.prs.some((n) => pr(n).state === "open");
/**
 * What can start. A feature from the documents is listed whole, and its tasks are not: it is ready
 * when one of its tasks can start and nobody works on it, also when some of its boxes are ticked.
 */
export const nextUp = () =>
  items().filter((i) =>
    i.tracked
      ? i.state !== "done" && !busy(i) && openParts(i).some((p) => p.state === "ready")
      : !isYours(i) && !i.track && i.state === "ready" && !openParts(i).length,
  );
/** Work that git shows before it has a pull request, last moved first. */
export const underWay = (list) =>
  list
    .filter((i) => i.work && ["building", "built"].includes(i.state))
    .filter((i) => !i.prs.some((n) => pr(n).state === "open"))
    .sort((a, b) => new Date(b.work.at) - new Date(a.work.at));
/** Work that has a row of its own. A task of a feature is shown inside that feature. */
export const ownRow = (i) => !isYours(i) && !(i.parent && item(i.parent));

/** An epic is under way, waits for checks, or is finished. */
export function stage(id) {
  const states = agreed(id).map((f) => f.state);
  if (!states.length) return epic(id).state === "done" ? "done" : "plan";
  if (states.every((s) => s === "done")) return "done";
  return states.every((s) => s === "done" || s === "check") ? "check" : "go";
}

const isWork = (i) => !isGate(i);
export const weight = (i) => {
  const held = i.held.map(item);
  return held.filter(isWork).length * 100 + held.length;
};
export const byWeight = (a, b) =>
  (a.state === "blocked") - (b.state === "blocked") || weight(b) - weight(a);

export function holds(i) {
  const held = i.held.map(item);
  const features = held.filter(isFeature).length;
  const tasks = held.filter((x) => x.kind === "task" || x.kind === "bug").length;
  return [
    features && plural(features, "feature"),
    tasks && plural(tasks, "task"),
    !features && !tasks && held.length && plural(held.length, "item"),
  ]
    .filter(Boolean)
    .join(", ");
}

export const passes = (i) =>
  (!ui.status.size || ui.status.has(i.state)) &&
  (!ui.apps.size || i.apps.some((app) => ui.apps.has(app)));

export const day = (time) =>
  new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
export const clock = (time) =>
  new Date(time).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
export const when = (time) =>
  new Date(time).toDateString() === new Date().toDateString()
    ? `Today ${clock(time)}`
    : `${day(time)} ${clock(time)}`;

/** What the last commit on the branch of an item says. */
export const lastStep = ({ work }) =>
  work.commits
    ? `${when(work.at)}, ${plural(work.commits, "commit")}: ${work.last}`
    : `${when(work.at)}: started, no commit yet`;

export const remember = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is blocked: the choice lasts until the page closes.
  }
};
export const recall = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
