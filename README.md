# agent-stack

Shared rules and skills for coding agents: Claude Code, Codex, Antigravity, Cursor, and Grok.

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

## Build your own stack

You need Git, Node 22 or newer, and an empty private repository. Don't use GitHub's fork button, because a fork of a public repository is public too.

1. Clone this repository: `git clone https://github.com/tumbletoad/agent-stack ~/agent-stack`. Any folder works.
2. In that folder, run `node app/stack.mjs setup`. It adds a `personal/` layer for your own rules and skills. It also disconnects the clone from this repository, so you can't push private things here.
3. Run `node app/stack.mjs open`. Look around, change what you want, and install from the **Changes** page. You see every change before it happens.
4. Commit, and push to your private repository: `git add -A`, `git commit -m "Start my stack"`, `git remote add origin <your repository>`, `git push -u origin main`.

From then on the repository is yours. The **Changes** page brings in updates from this base when you ask for them and keeps your own versions. Push afterwards to save them. On another computer, clone your own repository and run `setup` there.

Your coding agent can do all of this. Give it this page and ask it to set up your stack.

For a team, put a layer such as `company/` between the two, in the team's own repository. Its `layer.json` has `"on": "base"` and this repository's address as `from`. Everyone clones the team's repository and gets a personal layer on top. Whoever maintains it takes base updates with `git pull --no-rebase https://github.com/tumbletoad/agent-stack main`, and does not run `setup` in that clone.

## How the layers work

A layer is a folder at the repository root with a `layer.json`. Its `on` names the layer below. The highest value wins for each setting, skill switch and file under `skills/`. The highest `entry.md` names the guides agents read in place. A layer's `from` gives the Git address for updates to the layers below it.

## Commands

Use Node 22 or newer and Git. Run `node app/stack.mjs` with a command from this table.

| Command | What it does |
|---|---|
| `status [--json] [--variant name]` | Show layers, settings, skills, provider homes, changes and checks |
| `setup` | Register this clone. Choose a parent with `--variant name` and select homes with `--home .codex --home .claude`. Name the tool for another folder, as in `--home claude=.work/claude` |
| `apply [--json]` | Preview an install. Run again with `--yes` to install what you saw |
| `update [--json]` | Fetch and preview without changing anything. Run again with `--yes` to commit pending edits locally, merge and install. Nothing gets pushed |
| `restore` | Undo the last install. Stops if a target changed since then |
| `copy name[/file]` | Copy one file from below and mark it reviewed. Omit the file to import a whole outside skill |
| `reviewed name` | Mark the skill's current originals as reviewed |
| `open` | Open the local page. Use `--no-browser` to print the address only. Ctrl+C stops the server |

Use `--variant name` with `status`, `open`, `copy` or `reviewed` to select the top layer in a developer checkout. For `copy` and `reviewed`, `--layer name` selects an editable layer. The default is the top layer.

Start with a fresh clone. If it has no `personal/`, `setup` creates it and moves the remote address to `personal/layer.json` so you can't push private edits upstream. An existing personal clone keeps its remote.

Skills install as folders in `~/.agents/skills`. Claude gets links. Instructions go in a marked block. Add `--replace path` to the approval command or use `--append path` to keep unmarked instructions. Use the home-relative paths in the preview. Use `--replace-all` to replace all conflicts shown. A changed preview needs fresh approval.

`~/.agent-stack/` holds the registration, installed copy and backups. Checks are advisory. The JSON `errors` list identifies blockers. Run `node --test app/*.test.mjs` for the base checks and temporary install and Git tests.

## Credits

This stack builds on [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan and [tstack](https://github.com/t3dotgg/tstack) by Theo Browne. Most principle skills are pstack's own text. See the [third-party notices](THIRD_PARTY_NOTICES.md).

[MIT](LICENSE)
