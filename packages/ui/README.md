# @waldo/ui

Design system: shadcn components on Base UI (from maya-flix `@etm/ui`), themed with the v2
prototype's tokens. Exports source; `apps/web` compiles it.

- `@waldo/ui/globals.css`: Tailwind, tokens and base styles. Import it once from the app's
  global stylesheet.
- `@waldo/ui/components/<name>`: components. Add more with the shadcn CLI from this folder
  (`pnpm dlx shadcn@latest add <name>`); `components.json` points it here.
- `@waldo/ui/lib/utils`: `cn()`.

Status tones (`ready`, `waiting`, `preparing`, `trouble`) are Tailwind colours: `bg-ready-soft`,
`text-ready`, and so on. Interactive controls are at least 44 px tall.
