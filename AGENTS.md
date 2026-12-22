# Agent Stack

**Someone asks you to set up, update, or change their stack → follow `base/skills/manage-stack/SKILL.md`, not the rest of this file.** The same goes for a clone that has a `personal/` folder or a company's layer. Private facts belong in those layers, never in `base/`.

The rest is for work on the base itself: the public, shared part of an agent setup. Agents write and maintain it for agents. Read `base/skills/base-agent/SKILL.md` first. `VISION.md` says what the project aspires to be.

## What belongs here

- A rule, role, playbook, or skill that would help anyone.
- Nothing private. No person, machine, address, account, employer, customer, or private project, in files or in commit messages. Those go in a private stack.
- No fixed model assignments. The defaults in `base/layer.json` describe the kind of model and name current ones as examples. Skills use the `models.*` settings instead of naming a model.
- Call the person the agents work for "the owner".

## Before you change anything

- Run `git pull --ff-only` before you read or edit.
- Draft a larger change in a separate worktree. Only the clone registered by `node app/stack.mjs setup` can install.
- For a skill or an instruction file, follow `base/skills/base-agent/playbooks/authoring-a-skill.md`.
- A rule lives in one place: the base agent for every agent, `roles/` for one role, a skill or playbook for one kind of task.
- Keep the notices in `THIRD_PARTY_NOTICES.md` complete when you take text from another project.

## Delivery

1. Run `node --test app/*.test.mjs`. It checks the base references and exercises the commands in temporary homes and Git repositories.
2. Commit and push directly to `main`. This repository takes no pull requests from its own agents. Line endings are LF.
3. In a private stack, preview upstream changes with `node app/stack.mjs update`. Add `--yes` to merge and install the preview.
