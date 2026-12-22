# Agent Stack

**Decide once how your coding agents work. Make it your own, and keep getting updates.**

Coding agents do better work when they know how you want it done. But everyone writes those instructions from zero, every tool wants its own copy, and from the moment you change someone else's setup, you stop getting their improvements.

Agent Stack gives you a ready-made base of rules and skills, and a way to build your own on top of it:

- **A base that works.** How agents divide work, check it, write about it, and decide when to ask you.
- **Layers on top.** A company adds what its people share, and you add what is yours. The higher layer always wins, so you can change anything.
- **Updates without losing your changes.** Improvements to the base come in when you want them, and your own versions stay in place.
- **One setup for every tool.** Claude Code, Codex, Antigravity, Cursor, and Grok all follow the same rules.
- **A small local app.** See what your agents follow and where it comes from, change it, and install it. It needs Git and Node, and nothing else.

![The Overview page: the active layers on the left, and the coding agents found on this computer on the right](docs/overview.png)

The base knows nothing about you. Your accounts, machines, and private skills stay in your own private repository. [The vision](VISION.md) describes where this is going.

## Let your agent set it up

Paste this into your coding agent:

```text
Set up Agent Stack for me. Clone https://github.com/tumbletoad/agent-stack and follow its AGENTS.md. Keep the instructions and skills I already have, and show me what will change before you install anything.
```

It sorts what you already have into your own layer, waits for your approval, and offers to save the result in a private repository of your own.

## Build your own stack

Prefer to do it by hand? You need Git, Node 22 or newer, and an empty private repository. Don't use GitHub's fork button, because a fork of a public repository is public too.

1. Clone this repository: `git clone https://github.com/tumbletoad/agent-stack ~/agent-stack`. Any folder works.
2. In that folder, run `node app/stack.mjs setup`. It adds a `personal/` layer for your own rules and skills. It also disconnects the clone from this repository, so you can't push private things here.
3. Run `node app/stack.mjs open`. Look around, change what you want, and install from the **Changes** page. You see every change before it happens.
4. Commit, and push to your private repository: `git add -A`, `git commit -m "Start my stack"`, `git remote add origin <your repository>`, `git push -u origin main`.

Do you already have skills, for example only in Codex? **Import** on the **Skills** page copies them to your layer, so you can keep them in Git. The next install makes them available to all your agents. It removes the old copies after a backup, and asks first when a copy differs.

From then on the repository is yours. The **Changes** page brings in updates from this base when you ask for them and keeps your own versions. Push afterwards to save them. On another computer, clone your own repository and run `setup` there.

### For a team

Put a layer such as `company/` between the two, in the team's own repository. Its `layer.json` has `"on": "base"` and this repository's address as `from`. Everyone clones the team's repository, runs `setup`, and gets a personal layer on top.

If you maintain that repository, run `node app/stack.mjs setup --maintainer` instead. Your clone stays connected to the team's repository, and an edit in `company/` works on your computer after an install. Your `personal/` folder stays out of every commit, so nobody else gets it and nothing backs it up. To keep its history, make `personal/` a private Git repository of its own. An update brings in both your colleagues' changes and the base's. This works for a clone of Agent Stack itself too.

## What is in the base

| Part | What it does |
|---|---|
| [Base agent](base/skills/base-agent/SKILL.md) | The file every agent reads first: roles, non-negotiables, principles, autonomy, and working rules |
| [Roles](base/skills/base-agent/roles) | Director, Lead, Worker, Reviewer, and Scout, and what each one owns |
| [Coordination](base/skills/base-agent/coordination.md) | When to delegate, what a brief contains, and how many agents to run |
| [Playbooks](base/skills/base-agent/playbooks) | Steps for one kind of task, such as a bug fix, a refactoring, or shipping a PR |
| `principle-*` skills | One engineering principle each, read when a line in the base agent is not enough |
| Other skills | Git workflow, technical writing, benchmarks, plan review, council, swarm, a battle between two models, and a decision log |

## How the layers work

A layer is a folder at the repository root with a `layer.json`. Its `on` names the layer below. The highest value wins for each setting, skill switch and file under `skills/`. The highest `entry.md` names the guides agents read in place. A layer's `from` gives the Git address for updates to the layers below it.

## Commands

Use Node 22 or newer and Git. Run `node app/stack.mjs` with a command from this table.

| Command | What it does |
|---|---|
| `status [--json] [--variant name]` | Show layers, settings, skills, provider homes, changes and checks |
| `setup` | Register this clone. Choose a parent with `--variant name` and select homes with `--home .codex --home .claude`. Name the tool for another folder, as in `--home claude=.work/claude`. Add `--maintainer` to keep the remote and leave `personal/` out of Git |
| `apply [--json]` | Preview an install. Run again with `--yes` to install what you saw |
| `update [--json]` | Fetch and preview without changing anything. Run again with `--yes` to commit pending edits locally, merge and install. Nothing gets pushed |
| `restore` | Undo the last install. Stops if a target changed since then |
| `import [name...] [--json]` | Copy skills that a tool already has into your layer. Without a name, list them. Add `--from .codex` when the versions differ |
| `copy name/file` | Copy one file from a lower layer into yours and mark it reviewed |
| `reviewed name` | Mark the skill's current originals as reviewed |
| `open` | Open the local page. Use `--no-browser` to print the address only. Ctrl+C stops the server |

Use `--variant name` with `status`, `open`, `import`, `copy` or `reviewed` to select the top layer in a developer checkout. For `import`, `copy` and `reviewed`, `--layer name` selects an editable layer. The default is the top layer.

Start with a fresh clone. If it has no `personal/`, `setup` creates it and moves the remote address to `personal/layer.json` so you can't push private edits upstream. An existing personal clone keeps its remote.

Skills install as folders in `~/.agents/skills`. Claude gets links. Instructions go in a marked block. Add `--replace path` to the approval command or use `--append path` to keep unmarked instructions. Use the home-relative paths in the preview. Use `--replace-all` to replace all conflicts shown. A changed preview needs fresh approval.

`~/.agent-stack/` holds the registration, installed copy and backups. Checks are advisory. The JSON `errors` list identifies blockers. Run `node --test app/*.test.mjs` for the base checks and temporary install and Git tests.

## Credits

This stack builds on [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan and [tstack](https://github.com/t3dotgg/tstack) by Theo Browne. Most principle skills are pstack's own text. See the [third-party notices](THIRD_PARTY_NOTICES.md).

[MIT](LICENSE)
