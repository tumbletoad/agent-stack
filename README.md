# agent-stack

Shared rules and skills for coding agents: Claude Code, Codex, Antigravity, and Cursor.

It holds how agents should work. It holds nothing about you. Your accounts, machines, models, and private skills go in a stack of your own, layered on top of this one.

## What is in it

| Part | What it does |
|---|---|
| [Base agent](base/skills/base-agent/SKILL.md) | The file every agent reads first: roles, non-negotiables, principles, autonomy, and working rules |
| [Roles](base/skills/base-agent/roles) | Director, Lead, Worker, Reviewer, and Scout, and what each one owns |
| [Coordination](base/skills/base-agent/coordination.md) | When to delegate, what a brief contains, and how many agents to run |
| [Playbooks](base/skills/base-agent/playbooks) | Steps for one kind of task, such as a bug fix, a refactoring, or shipping a PR |
| `principle-*` skills | One engineering principle each, read when a line in the base agent is not enough |
| Other skills | Git workflow, technical writing, benchmarks, plan review, council, swarm, and a decision log |

## How the layers work

A layer is a folder at the repository root with a `layer.json`. Its `on` names the layer below. The highest value wins for each setting, skill switch and file under `skills/`. The highest `entry.md` names the guides agents read in place. A layer's `from` gives the Git address for updates to the layers below it.

## Commands

Use Node 22 or newer and Git. Run `node app/stack.mjs` with a command from this table.

| Command | What it does |
|---|---|
| `status [--json]` | Show layers, settings, skills, provider homes, changes and checks |
| `setup` | Register this clone. Choose a parent with `--variant name` and select homes with `--home .codex --home .claude` |
| `apply` | Preview an install. Run again with `--yes` to install what you saw |
| `update` | Commit pending edits locally, fetch and preview. Run again with `--yes` to merge and install. Nothing gets pushed |
| `restore` | Undo the last install. Stops if a target changed since then |
| `copy name/file` | Copy the file to your layer and record the original Git blob |
| `reviewed name` | Mark the skill's current originals as reviewed |

Start with a fresh clone. If it has no `personal/`, `setup` creates it and moves the remote address to `personal/layer.json` so you can't push private edits upstream. An existing personal clone keeps its remote.

Skills install as folders in `~/.agents/skills`. Claude gets links. Instructions go in a marked block. For each conflict, add `--replace path` to the approval command or use `--append path` to keep unmarked instructions. Use the home-relative paths in the preview. A changed preview needs fresh approval.

`~/.agent-stack/` holds the registration, installed copy and backups. Run `node --test` for the base checks and temporary install and Git tests.

## Credits

This stack builds on [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan and [tstack](https://github.com/t3dotgg/tstack) by Theo Browne. Most principle skills are pstack's own text. See the [third-party notices](THIRD_PARTY_NOTICES.md).

[MIT](LICENSE)
