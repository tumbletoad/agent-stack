---
name: show-me-your-work
description: "Keep a reviewable decision trail for long-running or unattended work: a TSV log with one row per decision (what, why, evidence, result). Use for autonomous or multi-phase runs, or work the owner reviews after stepping away."
disable-model-invocation: true
---

# Show me your work

**You keep one log that lets someone else resume or challenge the work.** Use the project's own log when it has one.

## The format

A single TSV file, one row per decision. Cells stay single-line. Evidence is a pointer, not prose. `references/decision-log-template.tsv` holds the header row.

- **ts.** ISO8601 timestamp.
- **phase.** The phase or workstream.
- **decision.** What was chosen or done, one line.
- **why.** The reason in plain words.
- **evidence.** A link or path that proves it: commit SHA, PR number, `file:line`, or an artifact, trace, or screenshot path. Never a paragraph.
- **result.** The outcome: `tests green`, `reverted`, `pixel-diff 0`, `INCONCLUSIVE`, `open`.

```
ts	phase	decision	why	evidence	result
2026-05-24T09:40:00Z	harness	took screenshots of the old version before changing anything	so we can compare old against new and catch any visual change	scripts/snapshot.sh, baseline/	saved 120 reference screenshots
2026-05-24T11:15:00Z	widget	moved the widget styles over without changing how it looks	keep the change small and the result identical	commit 7c21e0a, pixel-diff 0	looks identical, tests pass
2026-05-24T12:30:00Z	widget	threw out a helper's work because its screenshots were blank	checked the real files instead of trusting its summary	worktree reset	reverted, tightened the instructions for next time
```

## Logging a row

Run `scripts/log.sh <logfile> <phase> <decision> <why> <evidence> <result>`. It stamps `ts`, writes the header on first use, strips stray tabs and newlines, and quotes a cell that a spreadsheet would read as a formula.

- Write each entry the way you would tell a teammate what you did.
- Log decision points and checkpoints, not every action: a fork chosen, a unit completed with its check, a pivot or revert with its trigger, a blocker, a rejected idea that changed the direction. For a loop, one row per iteration.
- Note the model, the effort, and the input revision where they matter for repeating a check.
- Append only. A wrong call gets a new row that supersedes it.
- Keep secrets, raw chat, and other projects' details out.

## Where it lives

By default the log stays out of git. Keep it at `decisions.tsv` in the work folder, or `.audit/<task-slug>.tsv` when several efforts run at once. Commit it only when a reviewer needs the trail to trust the result.

## Before you hand back

Walk the rows against what actually happened. Each row maps to a real decision, its evidence opens and shows what the row claims, and no fork or abandoned approach that shaped the work is missing. Correct the log with a new row, not the story.

**Reply:** link the trail, then list under **Attention** what deserves a second look: weak evidence, a skipped check, or a choice that looks risky in hindsight. "Nothing" is a valid answer.
