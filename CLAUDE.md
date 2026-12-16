# CLAUDE.md

Shared project instructions (also used by GitHub Copilot):

@.github/copilot-instructions.md

## Commands

Package manager is pnpm.

- `pnpm test` — run tests (Vitest)
- `pnpm lint` — lint (oxlint)
- `pnpm build` — type-check and build
- `pnpm format` / `pnpm format:check` — Prettier
- `pnpm test:visual` — screenshot tests (docs/visual-tests.md); `-u` accepts changed images
- `pnpm shots` — saves the screenshot tests' views, or custom ones from a JSON file, without comparing them; `--compare <commit>` makes before-and-after images (docs/visual-tests.md)

Before finishing a change, run tests, lint, build and format check, and the visual tests if it could change what the 2D or 3D views look like. When reference images change, send the user each changed image, before and after (`pnpm shots --compare HEAD`), before committing. While trying out options, send custom shots and leave the visual tests until the user has chosen.

## Parallel sessions

- Only one session at a time should edit the main checkout. Use a git worktree for any other editing task; planning, review and questions can share the main checkout.
- In a worktree, run `pnpm install` first, and commit on its branch when asked to commit. Merge into `main` only when the user approves, after rebasing and rerunning the checks.
- Leave changes you didn't make alone, and don't include them in commits.
- Before starting, check whether other branches or worktrees are changing the same files. Make changes to `schema.json` in one session at a time.
- Record lasting decisions and their reasons in `docs/`, and planned work in `docs/todo.md`, so that new sessions don't depend on chat history.
