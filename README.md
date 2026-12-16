# agent-stack

Shared rules and skills for coding agents: Claude Code, Codex, Antigravity, and Cursor. One source, loaded live by every agent on every machine.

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

A stack is a folder with a `manifest.json`, an entry point, a `local.md`, and optionally its own `skills/`. The manifest lists its layers:

```json
"layers": ["../agent-stack", "."]
```

- Every skill of every layer is linked into one skills folder.
- A skill in a later layer replaces the skill of the same name in an earlier one.
- `local.md` adds facts and smaller corrections. It wins over the base agent.
- The entry point is a template. It can use `{{skills}}`, `{{stack}}`, `{{machine}}`, and `{{tool}}`.

The links point at the checkouts, so a pull updates every agent on that machine.

## Set up your own stack

You need Node 22 or newer.

1. Clone this repository.
2. Copy `template/` to a folder next to it, such as `my-stack`, and make that a private repository.
3. Fill in `manifest.json` with your machine's hostname and the tools you use.
4. Fill in `local.md`.
5. In `my-stack`, preview the install:

   ```bash
   node ../agent-stack/scripts/sync.mjs
   ```

6. Install it:

   ```bash
   node ../agent-stack/scripts/sync.mjs --apply
   ```

The preview exits with code 2 when something would change or a reference is broken. The install replaces the global instruction file of each tool you list. It moves every file or skill it replaces to `~/.cache/agent-stack/backups/`.

If the skills folder already holds copies of these skills, the install stops and names them. Check them for edits you want to keep, then add `--migrate` to replace them with links.

Run the tests with `node --test scripts/*.test.mjs`.

## Credits

This stack builds on [pstack](https://github.com/cursor/plugins/tree/main/pstack) by Lauren Tan and [tstack](https://github.com/t3dotgg/tstack) by Theo Browne. Most principle skills are pstack's own text. See the [third-party notices](THIRD_PARTY_NOTICES.md).

[MIT](LICENSE)
