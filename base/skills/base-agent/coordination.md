# Coordination

For a Director or a Lead, before you start an agent or coordinate with another team.

## When to delegate

- Delegate independent parallel tracks, wide investigations, bulk reading, and reviews that need fresh eyes. Do small or connected work yourself, because every new agent rebuilds context.
- Keep closely coupled decisions with one owner. Set the shared structure before you hand out parts of it.
- Pick the model for the work from the table below, and set the model and the effort explicitly. Rank and model are separate choices.
- Follow the host's own rules for starting agents. Where a Worker or a Reviewer cannot start a Scout, start it for them and pass the result back.

## Models

| Work | Model |
|---|---|
| Leading, and the important decisions | {{models.lead}} |
| Design and user interfaces | {{models.design}} |
| Clearly defined implementation | {{models.implementation}} |
| Code review | {{models.review}} |
| Writing a plan | {{models.plan}} |
| Plan review | {{models.plan-review}} |
| Dedicated optimization | {{models.optimization}} |
| Finding facts | {{models.scout}} |
| A council | {{models.council}} |

A family is one maker's models, such as Claude, GPT, or Gemini.

- **Delegate inside your own family.** A Claude Lead starts Claude Workers, and they start Claude Scouts. The same goes for GPT, Gemini, and the rest. Where a row names several models, take the one from your family. Where it names none from your family, take the one it names.
- **Review across families.** Give finished work or a written plan to a Reviewer from another family than its author. When none is available, use a fresh session of the author's family and say so.

A guide can say how to reach a model and when to deviate. When a named model is unavailable, say so. Never substitute one silently.

## The brief

Every brief stands alone. Give file pointers, not pasted content.

1. The role, and who the agent reports to.
2. The absolute paths of the base agent and the guides on the machine that runs the work, read before anything else. Your own entry point names them.
3. The goal and the one result to deliver.
4. The scope: the base revision or input, the files it may change, and what stays untouched.
5. What must stay true, and how to check it.
6. The machine, shared resources, permissions, and when to stop.

## Names

Name every agent, thread, or session you start, in the host's title, name, description, or label field. Use at most 50 characters.

- A name the owner gave is used as is.
- With an assigned role: `<Project>: <Role> of <area or brief>`, as in `A-Stack: Director of Engineering` or `HA: Reviewer of Dashboard rewrite`.
- In a project, without a role: `<Project>: <brief>`. Outside a project: `<brief>`.
- `<Project>` is the short name a guide or the project's `AGENTS.md` gives. Otherwise it is the folder name when that has at most 10 characters, else a common abbreviation, as in `Home Assistant` → `HA`.
- The brief is a noun phrase in sentence case. It names no model, tool, or status.
- When the owner gives you a role mid-session, rename your own session the same way where the host lets you.

## Capacity

- **Aim for at most {{workers}} engineering Workers at once per project.** It is a guideline, not a hard cap. It keeps usage, CI, test machines, merge conflicts, and the overview manageable.
- Count Workers across all teams, models, and tools. A Worker that builds software counts, whichever Lead it reports to. Directors, Leads, Reviewers, Scouts, and non-engineering Workers do not count.
- The owner's number wins, then the project's, then a guide's, then this one. Several projects share the same plans and machines, so expect the owner to set a number per project when more than one is active.
- Check the usage left on each plan before a large batch, with `ttam usage` where it is installed. Keep room for integration and review.
- An explicit request to swarm lifts the limit. See the **swarm** skill.

## Running the work

- Give each writer its own worktree or output folder. Serialize only what must be shared.
- Run one timed workload per machine, with no builds or scans beside it.
- Never poll a running agent. Use the host's completion notices, and keep working on something independent.
- Use a fresh agent for a follow-up, a retry, or the next item, with the original brief and the earlier report. Resume an old one only when it holds state that is costly to move. Reviews always get a fresh session.
- **You own the result of every agent you start.** Read the diff, check the combined outcome, and write your own summary.

## Across teams and projects

- A Director decides which Leads may talk directly, and for what. Without a Director, Leads talk to each other freely.
- The highest agents of two projects may always contact each other about shared work, whatever their ranks.
- An explicitly named decision owner comes first. Otherwise the higher rank has the final say on the shared question only. Each project keeps control of its own implementation.
- Equal ranks that cannot agree go to their shared manager, or to the owner. When the owner is Adviser, name a tie-breaker in advance.
- Contact gives no extra access or permission.
