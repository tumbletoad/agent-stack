### Opening a PR

**You own the briefing a reviewer reads.**

Not every change needs a PR. A repository whose own rules say to commit to its default branch takes none, and a very small, low-stakes project may skip it too. Commit, push, and stop here. Follow the **git-workflow** skill for identity, remotes and attribution. Keep credits out of the PR description.

Work from a git worktree off trunk, and keep unrelated work out of it. Rebase into small, landable commits. Read the final diff before you commit, and remove accidental changes and needless complexity.

Title: `type(scope): subject`, naming a real symbol when one carries the change. Body: a one-minute briefing under 40 lines with these `##` headings in order, dropping empty ones: `## Why`, `## What changed`, `## Scope`, `## Tradeoffs` (only rejected alternatives a reviewer would otherwise ask about), `## Blast Radius`, `## Verification`.

Stack follow-ups by base branch. Open PRs ready, never as a draft. In T3 Code use `pull_request_create`, then link the PR as T3's rules say. Outside it, use `gh pr create` without `--draft`. Opening a PR does not start a babysit. **Shipping** says which checks and reviews the PR needs.
