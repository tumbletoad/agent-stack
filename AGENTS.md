# agent-stack

The public, shared part of an agent setup. Agents write and maintain it for agents. Read `base/skills/base-agent/SKILL.md` first. This file adds only what is specific to this repository.

## What belongs here

- A rule, role, playbook, or skill that would help anyone.
- Nothing private. No person, machine, address, account, employer, customer, or private project, in files or in commit messages. Those go in a private stack.
- No model assignments. Write "the local guide names the model", and say what to do without one.
- Call the person the agents work for "the owner".

## Before you change anything

- Run `git pull --ff-only` before you read or edit.
- Agents read this checkout directly, so a saved edit is live at once. Draft a larger change in a separate worktree.
- For a skill or an instruction file, follow `base/skills/base-agent/playbooks/authoring-a-skill.md`.
- A rule lives in one place: the base agent for every agent, `roles/` for one role, a skill or playbook for one kind of task.
- Keep the notices in `THIRD_PARTY_NOTICES.md` complete when you take text from another project.

## Delivery

1. Run `node --test scripts/*.test.mjs`. It also checks that every path and skill name in this repository resolves.
2. Commit and push directly to `main`. This repository takes no pull requests from its own agents. Line endings are LF.
3. After you add, rename, or remove a skill, run the sync in each private stack that uses this one.
