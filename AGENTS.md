<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Repository conventions

- Write commit messages in English using concise Conventional Commit-style subjects when practical.
- Before changing sync, local storage, Supabase migrations, authentication, backup/restore, deletion, or feeding timers, read `docs/engineering/implementation-guardrails-ko.md` and the related ADRs.
- Never introduce an unbounded retry, render/state-driven sync loop, pull-to-mutation feedback loop, destructive IndexedDB migration, or automatic conflict retry. Preserve the documented limits and their regression tests.
- Treat `docs/product/current-v0.2-spec-ko.md` as the source of truth for shipped behavior and `docs/product/roadmap-ko.md` as unshipped work. Update them when behavior or release status changes.
- At the start of a change, classify its documentation impact using `docs/README.md`. Read only the mapped document sections, related ADRs, touched source files, and relevant tests; use `rg` to locate them. Do not scan every document or the whole codebase unless the change is genuinely cross-cutting or the user requests a full audit.
- At handoff, state whether documentation was updated or why no documentation update was needed.
- Preserve unrelated user changes in a dirty worktree and stage only files belonging to the current task.
