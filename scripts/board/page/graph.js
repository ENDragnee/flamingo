// Draws boxes in rows, with an arrow from each thing to the thing that needs it.
import { esc } from "./store.js";

const GAP_X = 12;

/**
 * nodes: { id, key, title, icon, className, attrs, tip, extra, height, dim, settled }
 * edges: [from, to]
 * options: { selected, min, max, gap }
 */
export function drawGraph(box, nodes, allEdges, options = {}) {
  const { selected: wanted, min = 124, max = 172, gap = 30 } = options;
  const width = Math.max(240, box.clientWidth);
  const perRow = Math.max(2, Math.floor((width + GAP_X) / (min + GAP_X)));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const heightOf = (id) => byId.get(id).height || 66;

  const edges = shorten(allEdges.filter(([a, b]) => byId.has(a) && byId.has(b) && a !== b));
  const above = (id) => edges.filter((edge) => edge[1] === id).map((edge) => edge[0]);
  const below = (id) => edges.filter((edge) => edge[0] === id).map((edge) => edge[1]);

  const linked = new Set(edges.flat());
  const alone = nodes.filter((node) => !linked.has(node.id));
  const layers = order(layer([...linked], above, below), above, below);
  const rows = layers.flatMap((ids) => {
    const lines = Math.ceil(ids.length / perRow);
    return Array.from({ length: lines }, (_, n) => ids.filter((_id, k) => k % lines === n));
  });

  const longest = Math.max(2, ...rows.map((row) => row.length));
  const w = Math.min(max, Math.floor((width + GAP_X) / Math.min(perRow, longest) - GAP_X));
  const x = {};
  const y = {};
  const rowOf = {};
  const rowTop = [];
  let bottom = 2;
  rows.forEach((row, n) => {
    rowTop[n] = bottom;
    placeRow(row, above, x, w, width).forEach((left, k) => {
      x[row[k]] = left;
      y[row[k]] = bottom;
      rowOf[row[k]] = n;
    });
    bottom += Math.max(...row.map(heightOf)) + gap;
  });
  if (rows.length) bottom -= gap - 6;

  let note = 0;
  if (alone.length) {
    if (rows.length) {
      note = bottom + 10;
      bottom += 36;
    }
    const columns = Math.max(1, Math.min(perRow, Math.floor((width + GAP_X) / (w + GAP_X))));
    alone.forEach((node, n) => {
      x[node.id] = (n % columns) * (w + GAP_X);
      y[node.id] = bottom + Math.floor(n / columns) * 76;
    });
    bottom += Math.ceil(alone.length / columns) * 76;
  }

  const selected = byId.has(wanted) ? wanted : null;
  const chain = selected
    ? new Set([...reach(selected, above), ...reach(selected, below)])
    : new Set();
  const lines = router({ rows, rowOf, rowTop, x, y, w, width, heightOf });

  const paths = edges
    .map(([a, b]) => {
      const on = chain.has(a) && chain.has(b);
      const faded = byId.get(a).dim || byId.get(b).dim;
      const className = [on && "on", !byId.get(a).settled && "un", faded && "dm"]
        .filter(Boolean)
        .join(" ");
      return [
        on,
        `<path class="${className}" d="${lines(a, b)}" marker-end="url(#${box.id}${on ? "on" : ""})"/>`,
      ];
    })
    .sort((a, b) => a[0] - b[0])
    .map((path) => path[1])
    .join("");
  const heads = ["", "on"]
    .map(
      (name) =>
        `<marker id="${box.id}${name}" class="${name}" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6.5" markerHeight="6.5" orient="auto"><path d="M0 0.5L8 4L0 7.5z"/></marker>`,
    )
    .join("");

  box.className = `g${selected ? " hl" : ""}`;
  box.style.height = `${bottom}px`;
  box.innerHTML = `<svg class="e" aria-hidden="true"><defs>${heads}</defs>${paths}</svg>${
    note
      ? `<div class="lone" style="position:absolute;top:${note - 8}px">Not linked to the others</div>`
      : ""
  }${nodes
    .map((node) => {
      const className = [
        "nd",
        node.className,
        node.id === selected && "sel",
        chain.has(node.id) && "on",
        node.dim && "dim",
      ];
      return `<button type="button" class="${className.filter(Boolean).join(" ")}" style="left:${x[node.id]}px;top:${y[node.id]}px;width:${w}px;height:${heightOf(node.id)}px" ${node.attrs} title="${esc(node.tip || node.title)}"><span class="h"><span class="id">${esc(node.key)}</span>${node.icon || ""}</span><b>${esc(node.title)}</b>${node.extra || ""}</button>`;
    })
    .join("")}`;
}

/**
 * Leave out an arrow that follows from two others.
 *
 * Each box's parents are listed once, and what lies above a box is worked out once. Searching
 * again for every arrow took 38 s for a feature that 122 others wait on (4,036 arrows).
 */
export function shorten(edges) {
  const unique = [...new Map(edges.map((edge) => [edge.join(">"), edge])).values()];
  const parents = new Map();
  for (const [from, to] of unique) {
    if (!parents.has(to)) parents.set(to, []);
    parents.get(to).push(from);
  }
  const ancestors = new Map();
  const above = (id) => {
    if (!ancestors.has(id)) {
      const found = new Set();
      const next = [...(parents.get(id) ?? [])];
      while (next.length) {
        const up = next.pop();
        if (found.has(up)) continue;
        found.add(up);
        next.push(...(parents.get(up) ?? []));
      }
      ancestors.set(id, found);
    }
    return ancestors.get(id);
  };
  return unique.filter(([a, b]) => !parents.get(b).some((id) => id !== a && above(id).has(a)));
}

function layer(ids, above, below) {
  const depth = {};
  const find = (id, trail = []) =>
    trail.includes(id)
      ? 0
      : (depth[id] ??= 1 + Math.max(-1, ...above(id).map((up) => find(up, [...trail, id]))));
  ids.forEach((id) => find(id));
  // A root sits just above its first child, not at the very top.
  for (const id of ids) {
    if (!above(id).length && below(id).length) {
      depth[id] = Math.max(0, Math.min(...below(id).map((down) => depth[down])) - 1);
    }
  }
  const layers = [];
  ids.forEach((id) => (layers[depth[id]] ??= []).push(id));
  return layers.filter(Boolean);
}

/** Order each layer by the average place of its neighbours, a few times over, so few lines cross. */
function order(layers, above, below) {
  const at = {};
  for (let sweep = 0; sweep < 6; sweep += 1) {
    const upwards = sweep % 2 === 1;
    for (const ids of upwards ? [...layers].reverse() : layers) {
      ids.forEach((id, k) => (at[id] ??= (k + 0.5) / ids.length));
      const target = new Map(
        ids.map((id) => {
          const near = (upwards ? below(id) : above(id))
            .map((other) => at[other])
            .filter((v) => v != null);
          return [id, near.length ? near.reduce((a, b) => a + b) / near.length : at[id]];
        }),
      );
      ids.sort((a, b) => target.get(a) - target.get(b));
      ids.forEach((id, k) => (at[id] = (k + 0.5) / ids.length));
    }
  }
  return layers;
}

/** Each box goes under the ones it needs, then moves aside until none overlap. */
function placeRow(row, above, x, w, width) {
  const free = (width - row.length * w) / (row.length + 1);
  const lefts = row.map((id, k) => {
    const parents = above(id).filter((up) => x[up] != null);
    return parents.length
      ? parents.reduce((sum, up) => sum + x[up], 0) / parents.length
      : free * (k + 1) + w * k;
  });
  for (let k = 0; k < lefts.length; k += 1)
    lefts[k] = Math.max(lefts[k], k ? lefts[k - 1] + w + GAP_X : 0);
  let limit = width - w;
  for (let k = lefts.length - 1; k >= 0; k -= 1) {
    lefts[k] = Math.min(lefts[k], limit);
    limit = lefts[k] - w - GAP_X;
  }
  return lefts;
}

function reach(from, next, seen = new Set([from])) {
  for (const id of next(from)) if (!seen.has(id)) reach(id, next, seen.add(id));
  return seen;
}

/** Lines run through the gaps between boxes. Lines that share a gap are set 3 px apart. */
function router({ rows, rowOf, rowTop, x, y, w, width, heightOf }) {
  const used = {};
  return (from, to) => {
    let px = x[from] + w / 2;
    let py = y[from] + heightOf(from);
    let path = `M${px} ${py}`;
    const endX = x[to] + w / 2;
    const curve = (nx, ny) => {
      const bend = Math.max(9, (ny - py) / 2);
      path += `C${px} ${py + bend} ${nx} ${ny - bend} ${nx} ${ny}`;
      px = nx;
      py = ny;
    };
    for (let row = rowOf[from] + 1; row < rowOf[to]; row += 1) {
      const lefts = rows[row].map((id) => x[id]).sort((a, b) => a - b);
      const foot = rowTop[row] + Math.max(...rows[row].map(heightOf)) + 3;
      const want = px + (endX - px) * 0.5;
      const gaps = lefts
        .map((left, k) => [k ? lefts[k - 1] + w : -6, left])
        .filter(([a, b]) => b - a >= 8)
        .map(([a, b]) => [a + 4, b - 4]);
      gaps.push([lefts.at(-1) + w + 4, width + 1]);
      const [, best, gap] = gaps
        .filter(([a, b]) => b >= a)
        .map((g) => {
          const at = Math.max(g[0], Math.min(g[1], want));
          return [Math.abs(at - want) + Math.abs(at - px) * 0.3, at, g];
        })
        .sort((a, b) => a[0] - b[0])[0] ?? [0, want, [want, want]];
      const lane = `${row}:${Math.round(best / 4)}`;
      used[lane] = (used[lane] || 0) + 1;
      const aside = (used[lane] - 1) * 3 * (used[lane] % 2 ? 1 : -1);
      const at = Math.max(gap[0] - 2, Math.min(gap[1] + 2, best + aside));
      curve(at, rowTop[row] - 3);
      path += `L${at} ${foot}`;
      py = foot;
    }
    curve(endX, y[to] - 1);
    return path;
  };
}
