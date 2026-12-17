---
name: manage-stack
description: "Set up, update, customize, or repair the owner's agent stack: the layers of shared skills, guides, and settings that every coding agent on the machine uses. Use when the owner wants to install or update the stack, change or switch off one of its skills, or asks why an agent follows a certain rule."
---

# Manage the stack

**You keep the owner's agent setup working and current, and you never lose an edit.** Talk about it in plain words. Many owners don't know git, layers, or skills, so say what changes for them.

## How it fits together

A stack is one git repository with one folder per layer, such as `base/`, a company's layer, and `personal/`. The higher layer wins, per file, per setting, and per switch. The installed checkout is the `checkout` in `~/.agent-stack/machine.json`. Run the commands from there.

| `node app/stack.mjs …` | Does |
|---|---|
| `status` | Shows the layers, skills, settings, and what needs attention. `--json` gives all of it. `errors` block an install, `checks` only inform |
| `update` | Shows what comes in and changes nothing. `--yes` commits the owner's pending edits locally, merges, and installs. Nothing is pushed |
| `apply` | Shows what an install would change. `--yes` does it |
| `restore` | Undoes the last install |
| `import` | Lists the skills on this computer that are not in the stack, and where each one is. `import <skill>...` copies them into the owner's layer. Add `--from <provider folder>` when the versions differ. The next install gives them to every provider and removes the old copies |
| `copy <skill>/<file>` | Copies a file from a lower layer into the owner's layer |
| `reviewed <skill>` | Records that the owner's version was compared with the current original |
| `open` | Opens the page where the owner can look around, edit, and install with one button |
| `setup --maintainer` | For someone who develops a shared stack. It keeps the clone connected to that stack's repository and leaves `personal/` out of Git |
| `setup --home <tool>=<folder>` | Adds a provider folder that was not found. Name every other folder again with its own `--home`, because the list replaces the old one |

- Edit only in the layers that `status` calls editable. Never edit an installed copy in `~/.agents/skills`.
- `--yes` follows the owner's approval of what the command showed. A request such as "update my stack" covers an update without conflicts.
- A conflict is a file the stack did not install, or one that was edited after the install. Look at it first. Then choose per path with `--replace <path>`, or `--append <path>` to keep existing instructions. `--replace-all` accepts every conflict that was shown. Replaced files are backed up.
- In a repository with several own layers, add `--layer <name>` to `import`, `copy`, and `reviewed`.
- After a change, run `status`, then `apply`.

## Set up

1. Clone the repository the owner named to `~/agent-stack`, unless the machine has a fixed place for it. Run `setup`. It adds `personal/` when the stack has none.
2. Run `status`. Ask which providers and which variant to use only when there is a choice.
3. Look at the instruction files and skills the owner has now, without changing them. Never open credentials or sessions. Sort what you find:

   | Found | Do |
   |---|---|
   | The same as a skill in the stack | Use the one in the stack |
   | A changed version of it | Make it an override, or a line in `personal/guide.md` when it is only a fact |
   | Something of the owner's own | `import` a skill. Put a rule in `personal/guide.md` |
   | A rule that contradicts the stack | Show both and ask |

4. Write `personal/guide.md` with the facts agents need. Ask only for what you can't find out.
5. Show what `apply` would change and what it would replace. Install after approval. Keep the old setup until the owner says it can go.
6. Start a fresh session of each provider and check that it finds the base agent and the guides.
7. Offer to save the stack in a private repository of the owner's own, so it has a backup and works on another computer. It becomes `origin`. Create it only after a yes, and never as a fork, because a fork of a public repository is public.
8. Explain in a few sentences where the owner's own things live, how to update, and how to undo. Show the layers as a small picture.

## Update

1. Run `update` and read what comes in. Tell the owner what will be different in daily use, most noticeable first. Skip wording changes.
2. `status` lists the owner's files whose original changed. For every one, compare three texts: the original at the last review (`git cat-file blob <reviewed hash>`), the original now, and the owner's version.

   | Case | Do |
   |---|---|
   | The changes are in different places | Combine them, and say so |
   | Both changed the same rule | Show both in one line each, recommend one, and ask |
   | The new original now does what the override was for | Propose to delete the override |
   | The original is gone or renamed | Propose to move the override along, or to keep it as the owner's own skill |
   | The lower layer added a skill with the name of one of the owner's | Show what each does, and ask which to use |

3. Run `reviewed <skill>` after you settled a skill. Never run it to silence a notice.
4. Check settings whose default changed while the owner has another value. Mention one only when it matters.
5. Install, and report in a few sentences.

When the update stops on a conflict, read both sides, resolve it in a way that loses nothing, and run it again.

## Customize

Choose the smallest change that does it.

| The owner wants | Change |
|---|---|
| Another model or number | `settings` in the layer's `layer.json` |
| A skill off, or another layer's version of it | `skills` in `layer.json`: `"off"`, `"on"`, or the layer's name |
| Agents to know a fact or a small preference | A line in the layer's `guide.md` |
| A skill to work differently | `copy` the one file, then edit it |
| Something new | A new skill in the layer's `skills/`, as the **Authoring a skill** playbook of **base-agent** says |

Copy only the files you change. The others keep getting updates.

## Choose the layer

- A change only the owner wants goes in `personal/`.
- A change the whole company needs goes in the company's layer, and one that helps anyone goes in the base. Make it in a clone of that layer's own repository, following its rules, and let it come back with an update. In a maintainer's checkout, edit the layer directly. Offer this. Don't publish the owner's private facts with it.
- **A maintainer's checkout** has the shared repository as `origin`, and `status --json` marks `personal` as `local`. What you commit outside `personal/` reaches everyone who uses that stack, so keep the owner's own facts in `personal/`. Git doesn't back that folder up. Offer to make it a private repository of its own.
- A lower layer never names what only a higher layer has.
- A stack built on a private one is as private as that one. Never push it to a public place.

## When an agent behaves oddly

Run `status`. Look for an uninstalled change, a file edited in the installed folder, a broken reference, or an instruction file without the stack's block. An edit in the installed folder is the owner's work, so move it into a layer before you install over it. `restore` brings back what was there before the last install.

**Reply:** what changed for the owner, what you decided and why, what needs a choice, and how to undo it.
