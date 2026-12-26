// How we work: the legend of the marks on this page, beside docs/README.md.
import { icon, widen, narrow } from "./icons.js";
import { renderMarkdown } from "./markdown.js";
import { $, WORD, esc, ui } from "./store.js";

const pulls = (...lost) =>
  `<span class="pl">${lost.map((gone, n) => `<span class="${gone ? "lost" : ""}">#${n + 1}</span>`).join("<i></i>")}</span>`;

const LEGEND = [
  [
    "States",
    [
      [icon("ready"), WORD.ready, "Nothing blocks it, or one of its tracks. Someone can start."],
      [icon("blocked"), WORD.blocked, "What its Depends on line names is not done yet."],
      [
        icon("building"),
        WORD.building,
        "A branch named for it moved in the last 7 days, its pull request is open, or some of its boxes are ticked and the rest waits.",
      ],
      [icon("built"), WORD.built, "Its boxes are ticked on a branch. It still has to reach main."],
      [icon("check"), WORD.check, "All its code is on main. A person has to confirm it."],
      [icon("done"), WORD.done, "Every box is ticked on main, or its issue is closed."],
    ],
  ],
  [
    "Epics",
    [
      [
        '<svg class="ring" viewBox="0 0 16 16"><circle class="t" cx="8" cy="8" r="6"/><circle class="c" cx="8" cy="8" r="6" stroke-dasharray="26 38"/><circle class="d" cx="8" cy="8" r="6" stroke-dasharray="15 38"/></svg>',
        "Ring",
        "Green is done, amber needs a check, grey is still to do.",
      ],
      ['<small class="mut">5/10</small>', "Count", "Features done, out of all agreed ones."],
      [
        '<span class="tag">Proposed</span>',
        "Not agreed",
        "An idea. It stays out of the count until you agree to it.",
      ],
    ],
  ],
  [
    "Pull requests",
    [
      [
        icon("pull", "building"),
        "Open",
        "With its checks, its conflicts and whether anyone reviewed it.",
      ],
      [icon("merged", "good"), "Merged, on main", "The code is in the product."],
      [
        icon("merged", "bad"),
        "Merged, not on main",
        "It went into another branch, and still has to get to main.",
      ],
      [
        pulls(0, 0, 1),
        "Stack",
        "Pull requests that build on each other, first merged on the left. Red is not on main.",
      ],
    ],
  ],
  [
    "Boxes and arrows",
    [
      ['<b class="arrow">↓</b>', "Arrow", "Points to the work that needs the box it comes from."],
      ['<span class="box out"></span>', "Grey box", "A feature of another epic."],
      [
        '<span class="box q"></span>',
        "Round box",
        "A check, a decision or a review: something for you.",
      ],
    ],
  ],
  [
    "Attention",
    [
      ['<span class="tag warn">32</span>', "Amber number", "How many things wait for you."],
      [
        icon("wrong", "bad"),
        "Does not add up",
        "GitHub, the documents and main disagree. Open it for the reason and the fix.",
      ],
      [icon("clock", "check"), "Old data", "The board has not reached GitHub for 10 minutes."],
    ],
  ],
];

export function drawLegend(pane) {
  pane.innerHTML = `<div class="blk"><h2>In this guide</h2><div id="contents"></div></div>${LEGEND.map(
    ([title, rows]) =>
      `<div class="blk"><h2>${title}</h2><dl class="legend">${rows
        .map(
          ([mark, name, text]) =>
            `<dt><span>${mark}</span><span>${name}</span></dt><dd>${text}</dd>`,
        )
        .join("")}</dl></div>`,
  ).join("")}`;
  drawContents();
}

function drawContents() {
  if (!$("contents") || !$("doc")) return;
  $("contents").innerHTML = [...$("doc").querySelectorAll("h2")]
    .map(
      (h) =>
        `<button type="button" class="ln" data-section="${h.id}"><span>${esc(h.textContent)}</span></button>`,
    )
    .join("");
}

let text = "";

export async function drawGuide(pane) {
  const wide = ui.wide ? "Show the legend again" : "Use the full width";
  pane.innerHTML = `<div class="tabs"><button type="button" role="tab" aria-selected="true">Guide</button><button type="button" class="wide" data-act="wide" aria-pressed="${ui.wide}" title="${wide}" aria-label="${wide}">${ui.wide ? narrow : widen}</button></div><article class="md" id="doc"></article>`;
  try {
    text ||= await (await fetch("/guide.md")).text();
  } catch {
    text = "";
  }
  if (ui.view !== "guide" || !$("doc")) return;
  $("doc").innerHTML = renderMarkdown(text || "The guide could not be read.", "docs/README.md");
  drawContents();
  if (ui.selected) document.getElementById(ui.selected)?.scrollIntoView();
}
