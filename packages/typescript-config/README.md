# @waldo/typescript-config

Shared tsconfigs, copied from maya-flix.

- `base.json`: strict, ES2022, bundler resolution, `noUncheckedIndexedAccess`.
- `library.json`: server-side packages built with tsdown (no DOM, Node types).
- `react-library.json`: React packages (`ui`, `testing`).
- `nextjs.json`: `apps/web`. The app sets its own `include` and `paths`.
