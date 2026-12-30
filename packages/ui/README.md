# @waldo/ui

Design system: shadcn components on Base UI (from maya-flix `@etm/ui`), themed with the v3
prototype's tokens (DEC-0029), which the v4 prototype shares (DEC-0031). Exports source; `apps/web` compiles it.

- `@waldo/ui/globals.css`: Tailwind, tokens and base styles. Import it once from the app's
  global stylesheet. The app sets `--font-figtree` with `next/font`.
- `@waldo/ui/components/<name>`: components (`button`, `input`, `password-input`, `label`, `badge`, `money`, `sheet`). Icons come from `lucide-react`. Add
  more with the shadcn CLI from this folder (`pnpm dlx shadcn@latest add <name>`);
  `components.json` points it here.
- `@waldo/ui/lib/utils`: `cn()`.

Status tones (`ready`, `waiting`, `preparing`, `trouble`) are Tailwind colours: `bg-ready-soft`,
`text-ready`, and so on. Each role has a colour too, strong and soft: `role-waiter`,
`role-cashier`, `role-bar`, `role-kitchen`, `role-front-desk`, `role-housekeeping`, `role-stock`,
`role-admin` (`bg-role-bar-soft text-role-bar`). Light only. Interactive controls are at least
44 px tall, and inputs use 16 px text so phones do not zoom on focus.
