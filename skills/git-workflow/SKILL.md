---
name: git-workflow
description: Git identity, remotes, commits, merges and attribution. Use before creating or cloning a repo, changing a remote, committing, pushing, writing a PR or merging, or when git identity or authentication looks wrong.
---

# Git workflow

**You own the identity on every commit you make.** The local guide names the accounts, the email per machine, and where repositories live.

## Identity

- Before the first commit in a repo, check `git config user.email` against the rule for this machine and this project. Fix a stale override in a repo the owner owns.
- Keep personal and work identities apart. Never commit a personal project with a work email, or the other way around.
- Do not rewrite historical commits as part of an identity change.

## Remotes

- A new repo is private unless the owner says otherwise.
- Before a repo goes public, review its tree and its whole history for private facts, secrets, and private email addresses. Rewriting history is a separate decision for the owner.
- Never resolve an old repository URL by name alone. After a rename, the name can point at a different repository.

## Commits, branches and merges

Choose the workflow and merge method for the task, following the repository's rules. Neither a PR nor a squash merge is a global requirement. In a very small, low-stakes project you may commit directly to `main` without independent review.

- Use a short imperative subject. Explain the reason and any material limits when they are not obvious.
- Keep PR descriptions free of credits. Omit tool signatures and lists of branch commits.
- End an individual commit, including a direct commit to main, with one `Co-authored-by` per lab. Name only the models that wrote that change. Writers from one lab share a line, as in `Co-authored-by: Claude Opus 5.5, Claude Fable 5.2 <noreply@anthropic.com>`.
- A project's own rules live in its `AGENTS.md`, such as tag and release rules. They win over this skill.

## When a PR creates a merge or squash commit

Use the PR title and a short description. Leave a blank line, then write these three trailers in order.

- `Implemented-by:` lists the principal implementers. Applying someone else's patch unchanged does not count.
- `Reviewed-by:` lists every model that reviewed or gave feedback, including clean reviews. Exclude self-review, packaging and running scripted checks alone. A separate session of the same model qualifies.
- `Merged-by:` names the model that initiated the merge.

Use full model names, most involved first, separated by commas. List each model once per role. It can hold several roles. Write `None` for an absent role. Finish with one `Co-authored-by` per lab in first appearance order, such as `Co-authored-by: OpenAI <noreply@openai.com>`.

Run `credits.mjs` with Node 22+ and `commit "writers"` or `merge "implementers" "reviewers" "merger"` for the trailers. Use `body` instead of `merge` to append them to a description on stdin.

Pass the final body and verified head SHA to a merge tool that accepts both. On GitHub use `commit_message` and `expected_head_sha` with `github_merge_pull_request` where available and permitted. Outside T3 Code, `gh pr merge` takes `--body-file` and `--match-head-commit`. If the available tool cannot set the message, report the limitation before merging. Check the landed commit's trailers.
