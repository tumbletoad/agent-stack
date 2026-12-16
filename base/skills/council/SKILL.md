---
name: council
description: "Get independent reviews of one change or decision from three strong models of different vendors in parallel. Use when the owner asks for a council."
disable-model-invocation: true
---

# Council

**You own the outcome and the scope. The council advises.** Three Reviewers from different vendors judge the same thing in parallel. You decide on the evidence, not by counting votes.

## Before you convene

Fix known issues, address outstanding PR comments, and run the relevant checks first, so the council reviews your best version. If the owner wants to discard the implementation and explore new ideas, skip fixes to code that is being replaced.

## Members

Use the council that the local guide names. Without one, take the strongest available model from each of three vendors, at high effort. Members the owner names replace them. If a member is unavailable, say so and continue with the others. Never substitute a model silently.

## Convene

1. Start one fresh Reviewer per member, in parallel, as `../base-agent/coordination.md` says. A member on your own model is still a fresh session, never a fork.
2. Give each the same question, evidence, constraints, and decision criterion. Ask for a first judgment before it sees your preference or another member's answer. Ask for its strongest objection and what would settle it. For a code review, ask for a score out of 10.
3. Check each finding against the code as it arrives. Do not edit files while a member still reviews the same checkout.
4. Where members disagree, look for the fact that would settle it, and run a small experiment when that is possible.

## Rounds

One pass is one round. Run another only when you changed something material, and use fresh sessions. Stop after three rounds in any case, and show the owner what is still disputed, with both sides in two or three lines. Running out of rounds is not an approval.

Repeated reviews pull the scope outward. Keep it where the request put it.

## Record

```markdown
## Council review

Rounds: 2

| Member | Round 1 | Round 2 |
| --- | --- | --- |
| GPT Astra | 8/10 | 10/10 |
| Claude Fable | 7/10 | 9/10 |
| Gemini Neon | 7/10 | 9/10 |
```

If a member gives no score, write `no score`. Do not invent one.

**Reply:** your recommendation and the evidence that decided it, the score table, what you changed, what you declined and why, and any missing member or open objection.
