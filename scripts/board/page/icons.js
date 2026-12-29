// Every state has its own shape, so none depends on colour alone.

const line = 'stroke="currentColor" stroke-width="1.6" fill="none"';
const thin = 'stroke="currentColor" stroke-width="1.5" fill="none"';
const ring = `<circle cx="8" cy="8" r="6.2" ${line}/>`;

const SHAPES = {
  done: '<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4.9 8.3l2.1 2.1 4.1-4.6" stroke="var(--bg)" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  check: `<circle cx="8" cy="8" r="6.2" ${line} stroke-dasharray="2.7 2.2"/><path d="M5.4 8.2l1.8 1.8 3.4-3.8" ${line} stroke-linecap="round" stroke-linejoin="round"/>`,
  building: `${ring}<path d="M8 3.8a4.2 4.2 0 010 8.4z" fill="currentColor"/>`,
  built: `${ring}<circle cx="8" cy="8" r="4.2" fill="currentColor"/>`,
  partly: `<circle cx="8" cy="8" r="6.2" stroke="currentColor" stroke-width="1.6" fill="none" opacity=".45"/><path d="M8 2.6a5.4 5.4 0 110 10.8" stroke="currentColor" stroke-width="3.4" fill="none"/>`,
  ready: ring,
  blocked: `${ring}<path d="M4.8 8h6.4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  clock: `${ring}<path d="M8 4.8V8l2.2 1.6" ${line} stroke-linecap="round"/>`,
  wrong:
    '<circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M5.6 5.6l4.8 4.8m0-4.8l-4.8 4.8" stroke="var(--bg)" stroke-width="1.7" stroke-linecap="round"/>',
  merged: `<circle cx="4.5" cy="3.6" r="1.9" ${thin}/><circle cx="4.5" cy="12.4" r="1.9" ${thin}/><circle cx="11.6" cy="8.6" r="1.9" ${thin}/><path d="M4.5 5.6v4.8M4.8 5.4c.6 2 2.4 3 4.8 3.1" ${thin}/>`,
  pull: `<circle cx="4.2" cy="3.6" r="1.9" ${thin}/><circle cx="4.2" cy="12.4" r="1.9" ${thin}/><circle cx="11.8" cy="12.4" r="1.9" ${thin}/><path d="M4.2 5.6v4.8M11.8 10.4V6.2c0-1.4-.8-2.2-2.2-2.2H7.8" ${thin}/>`,
  look: `<path d="M1.8 8S4 3.9 8 3.9 14.2 8 14.2 8 12 12.1 8 12.1 1.8 8 1.8 8z" ${thin} stroke-linejoin="round"/><circle cx="8" cy="8" r="1.9" fill="currentColor"/>`,
  guide: `<path d="M8 4.2C6.6 3.1 4.6 2.8 2.2 3v9.4c2.4-.2 4.4.1 5.8 1.2 1.4-1.1 3.4-1.4 5.8-1.2V3C11.4 2.8 9.4 3.1 8 4.2zM8 4.2v9.4" ${thin} stroke-linejoin="round"/>`,
  plan: `<circle cx="8" cy="8" r="6.2" ${line} stroke-dasharray="2.4 2.4"/>`,
};

export const icon = (shape, colour = shape) =>
  `<svg class="ic ${colour}" viewBox="0 0 16 16" aria-hidden="true">${SHAPES[shape]}</svg>`;

export const caret =
  '<svg class="cv" viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2l4 4-4 4" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const tool = (path) =>
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
const frame = '<rect x="1.7" y="2.7" width="12.6" height="10.6" rx="2"/>';
export const sideBySide = tool(`${frame}<path d="M8 2.7v10.6"/>`);
export const oneAbove = tool(`${frame}<path d="M1.7 8h12.6"/>`);
export const menu = tool('<path d="M2 4h12M2 8h12M2 12h12"/>');
export const widen = tool('<path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5l-4.5 4.5M2.5 13.5L7 9"/>');
export const narrow = tool('<path d="M6.5 2.5v4h-4M9.5 13.5v-4h4M6.5 6.5l-4-4M9.5 9.5l4 4"/>');
