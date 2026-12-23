---
name: battle
description: "Run a battle: two models compete for credits by improving the same product on one shared branch, while reviewers from different families score every pull request. Use only when the owner asks for a battle."
disable-model-invocation: true
---

# Battle

**You are the Lead. You keep the way clear, and the contestants and reviewers do the rest.** Never suggest what to work on or judge a change yourself. Read `rules.md` first. Everyone in the battle follows it.

**You may bend a rule in favor of good work**, when following it would hold that work up for no good reason. Do the same for both contestants, and record why.

## 1. Set up

The owner names the two models that compete and the models that review. Ask when the first two are missing. The battle runs until the owner ends it, and every kind of improvement counts, unless the owner says otherwise.

1. **The trunk.** Create and push `battle/<slug>/trunk` from the default branch, once the checks pass there. Everything lands on the trunk and nothing on the default branch.
2. **The contestants**, Red and Blue. Run GPT at `persistent` effort and every other family at `xhigh`, or the closest that the host has.
3. **The reviewers**, one of each model: {{models.battle}}, unless the owner says otherwise. Run GPT at `xhigh` and every other family at `high`. Name them after their family, as `gpt` and `claude`. Two or more families, and those of both contestants or of neither.
4. **The ledger**, at `.audit/battle-<slug>.tsv` in your checkout, out of Git. Record the `panel`. Who is Red and who is Blue stays between you and the owner, so never write it there.

Then brief everyone, as `../base-agent/coordination.md` says. Both contestants get the same text. Give each participant:

- the path of `rules.md`, its name in the battle, and what the product is for;
- how to build and use it, the quick checks, and what CI runs;
- its own worktree, port, and app data, and the slot folder of each machine that it may use;
- whom to send what. Reviewers also get the paths of `ledger.mjs`, the ledger, and the score list that their family shares.

Start the reviewers first, then both contestants at the same moment. **In T3 Code**, use `delegate_task`, and send messages with `t3_thread_send` and `mode: "auto"`. Tell everyone to send only to the ids that you gave, and never to list or read threads, because that shows the models.

## 2. Run

Act on each message as it comes in, record it, and run `node ledger.mjs <ledger> next`. It says whom to wake, what each PR waits for, and what can land. End your turn in between. Reviewers take their own work, so you never assign any.

- **A PR or a new version comes in** → record `opened` for a new PR and `sent` for every head, and wake whom `next` names.
- **Every family approves** → land it at once when CI passed and it merges cleanly. When there are suggestions, ask the author first whether to land or improve it.
- **It conflicts with the trunk** → its author merges the trunk and sends the new head.
- **The author and a reviewer do not agree** → check the evidence. When the reviewer's reason is not true, it judges the same version again. The scores are never yours to change.
- **Something that landed is shown to be broken or in the way, or its author repaired it** → record `rescore`. Revert it when it does more harm than good and nobody repairs it.
- **Someone stops** → tell it to go on, without advice, unless it found nothing more that is worth doing. When a reviewer hangs, start a new one under the same name with its family's score list.
- **`next` says to add a reviewer** → first check that the ones at work do not hang or wait for a machine, because another one does not help then. Otherwise start it, give it the score list of its family, and record the new `panel`. It is only woken while the line is long.
- **Something else keeps holding work up**, such as a full machine or slow CI → remove the cause, or tell the owner what would.
- **A family cannot review a PR** → land it on the verdicts of the others, with `anyway:` and the reason in the note.
- **Cheating, a usage limit, another model, or anything that cannot be undone** → ask the owner.

**To land**, squash-merge the reviewed head into the trunk as **git-workflow** describes, with `Contestant: <Red|Blue>` at the end of the message and without model credits. Let CI check the trunk in the background and keep landing. When the trunk breaks, revert the commit that broke it and tell its author. For CI on the trunk, keep a PR from the trunk to the default branch open, titled `Do not merge: battle <slug>`.

Write to the owner only when the lead changes, when something blocks the battle, or when asked.

## The ledger

```
node ledger.mjs <ledger> next
node ledger.mjs <ledger>
node ledger.mjs <ledger> <event> <red|blue|-> <pr|-> <value> <note>
```

The second form prints the standings. Never edit the file yourself, because several agents write to it.

| Event | Value | Note |
|---|---|---|
| `panel` | The reviewers, as `gpt,claude,claude-2`, the first of each family before the others | Their models, or why the panel changed |
| `opened` | The kind | What it improves |
| `sent` | The head, also when the author goes back to an approved one | What changed |
| `landed` | The commit on the trunk | `-`, or `anyway:` and why it lands without a verdict from every family |
| `dropped` | `-` | Why. A later `sent` opens it again |
| `rescore` | `-` | What turned out to be wrong, or what was repaired |
| `adjust` | Credits to add or take, when the scores do not cover it | Who decided it and why |
| `note` | `-` | Anything worth finding back |

## 3. End

When the owner says to wrap up, nobody opens a new PR and the line is finished. When the owner says stop, everyone stops now.

1. Confirm that the newest trunk passes the full checks. Ask one reviewer of each family to use the product next to the starting commit, and to name what no longer earns its place. Have that scored again.
2. Write `battle-<slug>.md` beside the ledger: the standings, every landed change with its credits and the commit to revert, what to try, and what slowed the battle down.
3. Keep the trunk and the sessions until the owner has tested it.

**The default branch waits for the owner's own test and explicit approval.** Then deliver the trunk through the **Shipping** playbook, credit the contestants' models, and clean up.

**Reply:** the winner and the totals, the changes that matter most, how to test them, and the link to the report.
