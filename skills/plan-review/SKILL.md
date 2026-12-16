---
name: plan-review
description: "Have a fresh session of a strong model review an implementation plan, migration, or design before work starts. Use when the owner asks for a plan review or plan check."
disable-model-invocation: true
---

# Plan review

**You own the plan. One independent Reviewer reads it before you build.** This is separate from the review of the PR that follows.

1. Write the plan to a file that stands alone: the goal, the constraints, the decisions so far, the steps, the files touched, the risks, and the open questions. Settle any question a run can answer by prototype first.
2. Start a fresh session of the plan review model as a Reviewer, read-only, as `../base-agent/coordination.md` says. The local guide names the model. Without one, take a strong model from another vendor than the plan's author. Its brief:

   ```
   Read <base guide> and <local guide> before anything else. Your role is Reviewer.
   Review this plan only. Do not edit files.
   Plan: <path> Repo: <abs path, if any>
   Check it against the code. Find wrong assumptions, missing steps,
   risks, and simpler options that meet the goal in common use.
   A rare corner case is one line, not a step to add. Skip wording.
   Reply:
   VERDICT: APPROVE or CHANGES
   P1 [blocker|should|nit] <claim>. Fix: <suggestion>
   ```

3. Check each finding against the code yourself. Update the plan for what holds up, and decline the rest with a reason. One round, plus one follow-up for a disputed blocker.

**Reply:** the verdict, what changed in the plan, and what you declined and why.
