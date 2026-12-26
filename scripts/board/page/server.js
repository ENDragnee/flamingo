// Talks to scripts/board/server.py. Reading happens on a timer, writing only from a click.
import { store } from "./store.js";

const token = document.querySelector("meta[name=board-token]").content;
const GONE = { kind: "stopped", text: "The board server is not running." };

const post = (action, body) =>
  fetch(`/api/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Board-Token": token },
    body: JSON.stringify(body),
  });

const contents = (board) => board && JSON.stringify({ ...board, at: "" });

/** Get the board. Answers whether anything in it changed. */
export async function load() {
  let changed = false;
  try {
    const have = encodeURIComponent(store.version);
    const answer = await (await fetch(`/api/board?have=${have}`)).json();
    if (answer.board) {
      changed = contents(store.board) !== contents(answer.board);
      store.board = answer.board;
    }
    store.version = answer.version;
    store.error = answer.error;
    store.refreshing = answer.refreshing;
    store.files = answer.files;
  } catch {
    store.error = GONE;
    store.refreshing = false;
  }
  return changed;
}

export async function refreshNow() {
  try {
    await post("refresh", {});
    store.refreshing = true;
  } catch {
    store.error = GONE;
  }
}

/** Run one change on GitHub. `step` hears { done, total } after each issue. */
export async function write(action, body, step) {
  let last = { error: GONE.text };
  try {
    const answer = await post(action, body);
    const reader = answer.body.pipeThrough(new TextDecoderStream()).getReader();
    let text = "";
    for (;;) {
      const { value, done } = await reader.read();
      text += value ?? "";
      const lines = text.split("\n");
      text = done ? "" : lines.pop();
      for (const line of lines.filter(Boolean)) {
        last = JSON.parse(line);
        if (last.total) step(last);
      }
      if (done) break;
    }
  } catch {
    return {
      error: "The connection to the board server broke. Reload the page to see what was closed.",
    };
  }
  return last.result || last.error
    ? last
    : { error: "The board server stopped before it finished. Reload the page." };
}
