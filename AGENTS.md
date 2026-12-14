<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Repository conventions

- Write commit messages in English using concise Conventional Commit-style subjects when practical.
- For any change to a user-visible screen, including copy, layout, or styling, create a mockup of the proposed change. Make the mockup match the app’s current UI as closely as possible outside the proposed change, using existing components, layout, and styles where applicable. Share the mockup with the requester and obtain their explicit approval before implementing the screen change.
- Before changing sync, local storage, Supabase migrations, authentication, backup/restore, deletion, or feeding timers, read `docs/engineering/implementation-guardrails-ko.md` and the related ADRs.
- Never introduce an unbounded retry, render/state-driven sync loop, pull-to-mutation feedback loop, destructive IndexedDB migration, or automatic conflict retry. Preserve the documented limits and their regression tests.
- Treat `docs/product/current-v0.3-spec-ko.md` as the source of truth for shipped behavior and `docs/product/roadmap-ko.md` as unshipped work. Update them when behavior or release status changes.
- For each production release with user-visible changes, such as adding or hiding a feature, changing behavior, or fixing a user-facing bug, update the app version once in `package.json`, `package-lock.json`, and `docs/product/current-v0.3-spec-ko.md`. Use a patch bump for routine releases and the planned version when a release has one. Documentation-only changes, test-only changes, and behavior-preserving refactors do not require a version bump.
- Implement and verify product changes in the primary agent. Delegate every Git command and GitHub CLI or GitHub MCP operation, including read-only checks, to `release` in `.codex/agents/release.toml` (gpt-6.1-terra, medium, fresh context). Pass the exact approved scope. Only this agent may execute these operations. Never bypass delegation through scripts, aliases, APIs, or other tools. If unavailable, stop the affected work and report the blocker without fallback.
- After the required reviews, delegate the push, CI checks, authorized merge, and production verification to `release`. A read-only request never authorizes a release.
- Review and trust the project PreToolUse hook in Codex via `/hooks` before relying on it. It requires Python 3 and checks the model for recognized shell commands and GitHub MCP calls. It cannot verify the agent identity or reasoning effort, or inspect arbitrary scripts. The delegation rule applies even when the hook misses a call.
- At the start of a change, classify its documentation impact using `docs/README.md`. Read only the mapped document sections, related ADRs, touched source files, and relevant tests; use `rg` to locate them. Do not scan every document or the whole codebase unless the change is genuinely cross-cutting or the user requests a full audit.
- At handoff, state whether documentation was updated or why no documentation update was needed.
- Preserve unrelated user changes in a dirty worktree and stage only files belonging to the current task.

## Elephant–Goldfish workflow

- Use the Elephant–Goldfish model for every repository change, including small fixes and documentation-only changes. The Elephant authors the plan and implements it. Keep the plan brief for small changes.
- Before making the change, have a fresh Goldfish subagent independently review the design or change plan. Repeat this review before implementing any material change to the design.
- After implementation and verification, have a separate fresh Goldfish subagent independently review the task's actual diff and relevant tests or verification results. Give each reviewer the relevant artifacts and repository context without sharing the author's conversation history.
- Resolve blocking findings and have a Goldfish re-review the affected changes before proceeding past either review. Record each review's scope, findings, and disposition in the PR or handoff. Treat the work as incomplete if a required independent review cannot run.
