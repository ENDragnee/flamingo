import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { shorten } from "../page/graph.js";

const key = (edges) =>
  edges
    .map((edge) => edge.join(">"))
    .sort()
    .join(" ");

/** The first version, which searched the graph again for every arrow: the answer to match. */
function searchEveryTime(edges) {
  const unique = [...new Map(edges.map((edge) => [edge.join(">"), edge])).values()];
  const above = (id) => unique.filter((edge) => edge[1] === id).map((edge) => edge[0]);
  const leads = (from, to, seen = new Set()) =>
    above(to).some((id) => id === from || (!seen.has(id) && seen.add(id) && leads(from, id, seen)));
  return unique.filter(([a, b]) => !above(b).some((id) => id !== a && leads(a, id)));
}

/** Every box in a row needs every box in each row before it, as tasks do across whole epics. */
function rows(count, wide) {
  const edges = [];
  for (let upper = 0; upper < count; upper += 1)
    for (let lower = upper + 1; lower < count; lower += 1)
      for (let a = 0; a < wide; a += 1)
        for (let b = 0; b < wide; b += 1) edges.push([`${upper}.${a}`, `${lower}.${b}`]);
  return edges;
}

describe("shorten", () => {
  it("leaves out an arrow that two others imply", () => {
    assert.equal(
      key(
        shorten([
          ["a", "b"],
          ["b", "c"],
          ["a", "c"],
        ]),
      ),
      "a>b b>c",
    );
  });

  it("keeps one of each arrow and every arrow nothing else implies", () => {
    const edges = [
      ["a", "c"],
      ["b", "c"],
      ["a", "c"],
    ];
    assert.equal(key(shorten(edges)), "a>c b>c");
  });

  it("stops on a loop", () => {
    const edges = [
      ["a", "b"],
      ["b", "a"],
      ["b", "c"],
    ];
    assert.equal(key(shorten(edges)), key(searchEveryTime(edges)));
  });

  it("gives the same arrows as searching again for every arrow", () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let round = 0; round < 50; round += 1) {
      const edges = [];
      for (let to = 1; to < 14; to += 1)
        for (let from = 0; from < to; from += 1)
          if (random() < 0.3) edges.push([`n${from}`, `n${to}`]);
      assert.equal(key(shorten(edges)), key(searchEveryTime(edges)));
    }
  });

  it("is quick when every task waits on whole epics", () => {
    const edges = rows(5, 25); // 6,250 arrows over 125 boxes, more than the board draws today.
    const started = performance.now();
    const kept = shorten(edges);
    assert.ok(performance.now() - started < 2000, "took longer than 2 seconds");
    assert.equal(kept.length, 4 * 25 * 25); // Only each row to the next.
  });
});
