// Progress in each track, as layers: solid is on main, striped is under way, pale is still to do.
// The server counts the tasks of each item. This only adds them up and draws them.
import { APPS, esc } from "./store.js";

const NAMES = new Map([...APPS, ["", "No track"]]);

/** The sides of several items together, in the fixed order of the apps. */
export function together(list) {
  const sum = new Map();
  for (const { app, main, moving, total } of list.flatMap((i) => i.sides)) {
    const side = sum.get(app) ?? { app, main: 0, moving: 0, total: 0 };
    side.main += main;
    side.moving += moving;
    side.total += total;
    sum.set(app, side);
  }
  return [...NAMES.keys()].filter((app) => sum.has(app)).map((app) => sum.get(app));
}

export const swatch = (app) => `<i class="sw s-${app || "none"}" aria-hidden="true"></i>`;

const layers = ({ main, moving, total }) =>
  `<i class="on" style="width:${(main / total) * 100}%"></i><i class="go" style="width:${(moving / total) * 100}%"></i>`;

const inWords = ({ app, main, moving, total }) =>
  `${NAMES.get(app)}: ${main} of ${total} on main${moving ? `, ${moving} under way` : ""}`;

/** One bar for a row of the table. Each app has a part of it, as wide as its share of the work. */
export function strip(i) {
  if (!i.sides.length) return "";
  const bar = i.sides
    .map(
      (side) =>
        `<span class="s-${side.app || "none"}" style="flex:${side.total}">${layers(side)}</span>`,
    )
    .join("");
  const names = i.sides
    .map(
      (side) =>
        `<span title="${esc(inWords(side))}">${swatch(side.app)}${NAMES.get(side.app)} <small>${side.main}/${side.total}</small></span>`,
    )
    .join("");
  return `<div class="strip" aria-hidden="true">${bar}</div><div class="names">${names}</div>`;
}

/** One bar for each app, under each other. */
export function lanes(sides) {
  if (!sides.length) return "";
  const lines = sides
    .map((side) => {
      const { app, main, moving, total } = side;
      const about = `${main} of ${total}${moving ? `<small>${moving} under way</small>` : ""}`;
      return `<div class="lane s-${app || "none"}" title="${esc(inWords(side))}"><span>${swatch(app)}${NAMES.get(app)}</span><span class="bar" aria-hidden="true">${layers(side)}</span><span class="n">${about}</span></div>`;
    })
    .join("");
  return `<div class="lanes">${lines}</div>`;
}
