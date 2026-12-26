// The text a person pastes into a new session to start on an item.
import { epic, item } from './store.js';

const name = (i) => `${i.ref} ${i.title}`.trim();

/** A feature closes with its last check, not with a merge, so its pull request only names it. */
const link = (i) =>
  i.issue
    ? ` Put "${i.kind === 'feature' ? 'Part of' : 'Closes'} #${i.issue}" in its description.`
    : '';

/** The line in a commit that marks a task as finished before it has a pull request. */
const done = (i) =>
  i.issue && i.kind !== 'feature'
    ? ` When it is finished and its checks pass, put "Closes #${i.issue}" in the last commit message.`
    : '';

export function brief(i) {
  const about = i.epic === '00' ? '' : ` (EPIC-${i.epic} ${epic(i.epic).name})`;
  const waits = [...i.unmet.map((id) => name(item(id))), i.outside].filter(Boolean);
  const held = i.held.map(item).slice(0, 6).map(name);
  return [
    `Work on ${name(i)}${about}.`,
    '',
    `What: ${i.text || i.title}`,
    `Where it is written down: ${i.url}`,
    i.branch ? `Branch: ${i.branch}, from a fresh origin/main` : null,
    waits.length ? `Still waiting for: ${waits.join('; ')}` : 'Nothing blocks it.',
    held.length ? `It holds up: ${held.join('; ')}` : null,
    '',
    i.branch
      ? `Work on exactly that branch and commit each step: the board shows the work from there.${done(i)}`
      : null,
    `Read AGENTS.md first. Work in a git worktree and open one pull request into main.${link(i)} Do not merge it.`,
  ]
    .filter((line) => typeof line === 'string')
    .join('\n');
}

export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    document.body.append(field);
    field.select();
    document.execCommand('copy');
    field.remove();
  }
}
