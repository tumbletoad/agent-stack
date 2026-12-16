### Worktree cleanup

**You own the disk and the safety gates. Nothing in use and nothing uncommitted is lost.**

1. Snapshot and audit. Record free disk space, then list the worktrees from `git worktree list` in each repository and from `t3_worktree_list` in T3 Code. Never hand-type a path, since a typed path misses a worktree that lives somewhere you did not expect. For each worktree, record size, age, merge state against its PR base, uncommitted work, untracked and ignored content (`git status --short --ignored`), PR state, and the newest thread that used it. For more than a handful, build a script that prints the table.
2. The audit is advice, not permission. Running and pinned threads are the real artifact. Get that set from `t3_thread_list`, across all projects and with subagent threads included, or from the owner, and cross-check every candidate. A thread in use wins over a `merged` flag.
3. Verify usage before deleting. For a worktree whose newest thread is recent, or anything you doubt, read that thread and find out whether it is ongoing and which worktrees it touches. Hand a long read to a Scout. A repro tree spawned by a running thread is in use even when its name appears nowhere else.
4. Pause on irreversible loss. Tracked uncommitted edits are work in progress. Show the diff and get a decision first, since removing a clean worktree is recoverable from its branch but uncommitted work is gone. Untracked scratch is safe to drop, but name the files. Ignored content is not all build output: sources, settings, saves, release files, and local notes that exist nowhere else are kept or moved out before the worktree goes. Clean and merged and not-in-use proceeds. Work in progress and in-use pause. Active checkouts, current build trees, and parallel attempts of a running effort are protected.
5. Prune the confirmed set. Per path, `git worktree remove --force <path>`. If the directory survives on ignored build output, remove it, then `git worktree prune`. Delete the merged branch too, local and remote. Unmerged branch refs survive, so no commits are lost. Confirm with the disk figure and a fresh list.
6. Other reclaimers. Build output of finished efforts, package caches (pnpm, npm, uv, cargo), and leftover agent sessions and probe folders of finished tasks. Clear only caches the owner has not said to keep.

This is the one playbook that deletes user state with no code review to catch a slip, so the gates above are the review.

**Reply:** free space before and after with the space reclaimed, the worktrees pruned, and a one-line reason for each held back (in use by which thread, or uncommitted work).
