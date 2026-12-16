---
name: swarm
description: "Lift the usual limit on parallel agents and fan out as many as stay productive. Use only when the owner asks to swarm a task."
disable-model-invocation: true
---

# Swarm

**The owner's request to swarm lifts every lane limit, global and project, for this task.** A Director or a Lead may then start as many agents as stay productive. A number the owner gives for this run still holds. Ordinary delegation never uses this skill.

What stays in force: the roles, the host's tool limits, one timed workload per machine, and your duty to integrate the work.

## 1. Frame

- State what done looks like and the one report or artifact the swarm returns.
- Choose the shape. Split the task into independent slices, race several agents on the same brief, or mix both. For a race, declare the rule first: first pass, rank all, or best-of.
- Size the swarm to the seams in the work. Merge slices that share files or context. Stop adding agents when coordinating one costs more than it saves.

## 2. Fan out

- Start the independent agents together, in the background. Brief each one as `../base-agent/coordination.md` says.
- Give every writer its own worktree or output folder.
- When agents verify or measure commits, name the exact SHAs and the method in the brief, and have each result repeat them.
- Ask for `PASS`, `ISSUES`, or `BLOCKED`, with evidence. An agent that can prove one defect lists every defect it can prove.

## 3. Aggregate

- Drop a result that does not show its inputs and method, and run that slice once more. A second miss is a gap. A gap is not a pass.
- For coverage, every slice needs a result. For a race, apply the rule you declared.
- Check the combined result yourself. The usual limits return when the task ends.

**Reply:** one report with a result table, each issue in one line, the gaps and dropouts, and the race rule when you used one.
