### Session pickup

**You own the resume point. Read the prior trail, don't redo it.**

1. Locate the prior trail. A chat, a handover file, or a pushed branch. In T3 Code use `t3_thread_read`, with `view: "activity"` for the tools it ran. Outside it, look under `~/.claude/projects/` or `~/.codex/sessions/`. Read no other project's chats. Read the metadata overview and last messages first, then scan back for the decision points. A Scout can reduce a long transcript to a timeline.
2. Reconstruct operational state. The branch and worktree, what already landed (`git log`, `git diff` against the base), the open todos, the decisions made, the approaches rejected, and the agents still running. Keep a request from the owner apart from an automatic task report. The prior trail is authoritative input. Resist the bias to re-derive it.
3. Diff done vs pending. Compare what shipped against what was planned, name the resume point, do not re-run the prior repro or redo completed work. A "let me verify from scratch" pass means you're treating the trail as untrustworthy when it's authoritative.
4. Verify the inherited claims that the remaining work depends on, against the original goal on the real artifact. This checks results, and it redoes no exploration (the **principle-prove-it-works** skill). A passing prior self-report is not the proof.
5. Pick the verdict and continue: carry on with the execution, ship a finished recommendation, ratify or override a prior conclusion, or postmortem a failed run. Keep the current lead and your role unless the owner changes them.

**Reply:** where the prior agent stopped, what you inherited vs redid (ideally nothing redone), the resume point, and the outcome.
