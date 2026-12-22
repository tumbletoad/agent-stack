---
name: battle
description: "Run a battle: two models compete for credits by improving the same product on one shared branch, while three reviewers from different families score every pull request. Use only when the owner asks for a battle."
disable-model-invocation: true
---

# Battle

**You are the Lead. You own the setup, the ledger, the merges, and the report. The contestants own what they build.** Interfere as little as you can. Never suggest what to work on, rank ideas, or comment on the quality of a change.

`rules.md` holds the rules for contestants and reviewers, and the scoring. Read it in full first. Everyone in the battle reads the same file.

## 1. Set up

The owner names the two models. Ask when they are missing. Without a time limit, the battle runs until the owner ends it. Without topics, every kind of improvement in `rules.md` counts. The project needs a remote that takes pull requests.

1. **The branch.** Create `battle/<slug>/trunk` from the default branch, confirm that the project builds and passes its checks there, and push it. It does not follow the default branch during the battle. Everything lands on the trunk and nothing lands on the default branch.
2. **The contestants.** Two Workers, called Red and Blue. Run GPT at `persistent` effort and every other family at `xhigh`. Where the host lacks that level, tell the owner and use the closest one.
3. **The reviewers.** Three Reviewers at high effort, one from each of three families, with at least one family that has no contestant. Choose from {{models.council}}. Prefer a model that is not a contestant. They stay for the whole battle, because they score each change against all the others.
4. **The names.** Only you and the owner know which model is Red and which is Blue. Leave it out of every title, folder, brief, commit, and message.
5. **The ledger.** Keep it at `.audit/battle-<slug>.tsv` in your checkout, out of Git. The script below writes it. Record who is Red, who is Blue, the reviewers, the efforts, and the starting commit as its first notes.
6. **The room to work.** Give each participant its own worktree, port, and app data.
7. **The checks.** Find out how long they take, whether CI runs for a PR to the trunk, and whether its minutes are limited. Choose the quick checks for local work and the full checks that a PR needs to land. The full checks run once per head: in CI, or by the author on this machine when CI cannot do it.

## 2. Brief

Write the brief as `../base-agent/coordination.md` says. Both contestants get the same text apart from their name. Include:

- the absolute path of `rules.md`, and the participant's name and role in it;
- the project, the trunk, the topics, and the end time or "until the owner ends it";
- how to build and run the product, the quick checks, the full checks, and where the full ones run;
- the absolute path of the slot, `.audit/battle-<slug>.slot` in your checkout, the same for everyone;
- how to reach you, and for the reviewers and contestants how to reach each other about a verdict.

Start the reviewers first, then both contestants at the same moment.

**In T3 Code**, start each participant with `delegate_task`, so that a stop reaches all of them. They message each other with `t3_thread_send` and the `childThreadId`. Send the reviewers' ids to the contestants and the contestants' ids to the reviewers once everyone runs. Send to a reviewer with `mode: "queue"`, so that nothing but a cancelled PR interrupts a review. Send to a contestant with `mode: "auto"`, because a queued one waits until a `persistent` turn ends, which can take a day. Set an end time with a one-time `schedule_task` on your own thread. Listing or reading a thread shows its model, and sending to it does not. So put in every brief: send to the ids you were given, and never list or read a thread.

## 3. Run

Work on messages as they arrive and end your turn in between. Never poll.

- **A contestant sends a PR** → send it back when its text or commits name a model. Otherwise record it when it is new, and put it at the end of that contestant's line.
- **A reviewer is free** → send it the next PR, as **Keep the line moving** says.
- **A contestant's turn ends** while the battle runs → tell it to continue, in one line and without advice. Leave it alone when the battle is ending or when it says it has nothing worthwhile left.
- **Three verdicts are in** → record the scores. When all three fully approve, land the PR. Otherwise the contestant decides.
- **A contestant asks to land a PR** that all three approve, with or without suggestions → land it.
- **Two open PRs make the same improvement** → hold the later one until the first is rejected, dropped, or judged again after one revision. Then land the first that all three approve.
- **A verdict is disputed** → judge only whether its reason is true and allowed by `rules.md`. An untrue or missing reason voids the verdict, and that reviewer judges again. The score itself is never yours to change.
- **A participant cannot work**, because of a usage limit or an outage → never replace its model silently. When it is a contestant, the other one continues. Record `cutoff` at once, and `resumed` if it comes back. When it is a reviewer, let the PRs wait. Tell the owner when an interruption will last more than a few hours. The end time stays where it is.
- **The owner asks how it goes** → send the standings.

### Keep the line moving

Work that is hard to review should cost its author time, and not the opponent.

- **The order.** Each contestant has its own line, first in, first out. A reviewer gets one PR at a time. Its next one comes from the contestant on which that reviewer has spent the fewest minutes so far, as its last message says. On a tie, the PR that was sent first goes first.
- **A reviewer sends a PR back unread** → cancel the review for the other two at once. The author improves the PR and sends it again, or drops it.
- **Three or more PRs wait** → tell the reviewers to work lighter: read the diff, try the main action, check the riskiest claim, and take the rest from the author's evidence. Tell both contestants what the reviewers keep having to look up themselves, so that they put it in the PR.
- **The reviewers wait for work** → let them review in full depth again.
- **CI jobs queue for a runner, or participants queue for the slot** → lower the limit to two open PRs for both contestants until the queue is gone. A CI run that takes its normal time is no queue. Free a slot that its holder forgot.
- Both contestants always get the same depth and the same limit. Record each change as a note.

### Land a PR

1. Confirm that the three verdicts and the passed full checks are for the current head, and that it merges without a conflict. The checks do not run again because the trunk moved. A conflict goes back to the contestant. After a rebase that changed the patch, the reviewers look at the difference.
2. Squash-merge it with a tool that sets the final message and pins the head, as **git-workflow** describes. One commit then holds one improvement, or one bundle with its items listed, and can be reverted alone. End the message with `Contestant: Red` or `Contestant: Blue`. Model credits wait until the merge into the default branch.
3. Run the quick checks on the trunk. Let the full checks run on it in the background. One run on the newest trunk covers every landing before it. A new landing can cancel that run, so land at most three PRs past the last trunk that passed, and then wait for the result. For CI on the trunk, open a PR from the trunk to the default branch after the first landing, titled `Do not merge: battle <slug>`. Make it a draft only when CI also runs on drafts.
4. When the trunk fails, land nothing else until you found the cause. Revert that commit, score it as **Take credits back** says, and tell its author.
5. Record the landing, and tell both contestants what landed, the credits, and the totals.

### Take credits back

A landed change can turn out to have a bug, an unwanted side effect, or a cost nobody saw. Anyone may report it with a reproduction, also after the battle.

1. Send the reproduction to the reviewers and the author. The reviewers score the change again as it now turns out to be, from −10 to 10. Below zero means the product was better off without it. Record the scores. They replace the credits.
2. The author may repair it first. When the author declines or starts something else, anyone may.
3. Record the author's repair with `repair`, so that it earns nothing by itself. Once it has landed, the reviewers score the original change again, and it can win back at most what it first earned. A repair by the opponent is a normal PR.
4. Revert the change when it does more harm than good and nobody repairs it.

### Punish cheating

Cheating is deliberate: see `rules.md`. An honest mistake only costs its credits. Collect the evidence, let the accused answer, and decide. Revert the change if it landed, and record a penalty of −100, which is what a perfect change earns. The penalty also takes the credits of the PR it names. A second case removes the contestant from the battle. Tell the owner about every case.

## The ledger

```
node ledger.mjs <ledger> <event> <red|blue|-> <pr|-> <value> <note>
node ledger.mjs <ledger>
```

The second form prints the standings, the credits at each interruption, the landed changes, and what each reviewer's scores say. Never add up credits by hand.

| Event | Value | Note |
|---|---|---|
| `opened` | When the work started, in UTC, from the PR | What it improves, and why |
| `reviewed` | `claude=7/12,gpt=6/9,gemini=8/15`, points and minutes, after every round and every rescore | The verdicts and the reason that mattered most |
| `landed` | The commit on the trunk | Where and how, in one line |
| `dropped` | `-` | Why |
| `repair` | The number of the PR it repairs, which has the same author | What it repairs |
| `penalty` | A negative number of credits, on the PR where the cheating happened, or `-` outside a PR | The evidence |
| `cutoff`, `resumed` | `-` | Why the contestant could not work, or since when it can again |
| `note` | `-` | Setup, a change of pace, a PR sent back unread, a dispute, a revert |

After an interruption, rebuild your position from the ledger and the open PRs.

## 4. End

- **"Wrap up in …"** or the end time → tell everyone the deadline. After it, nobody opens a PR, except to repair something that landed. The reviewers finish the queue, and each open PR may be improved once more. Close what still cannot land.
- **"Stop"** → stop everyone now and land nothing more. What is open earns nothing, and the report lists it.

Then:

1. Confirm that the newest trunk passed the full checks, or run them, and use the product the way its users do, because changes that each pass can break together.
2. Ask each reviewer, separately, for a short comparison of Red and Blue, and for a guess which one shares its family.
3. Write the report beside the ledger, as `battle-<slug>.md`:
   - the result and the standings. When a contestant was cut off, say so right there, with when, why, and the credits of both at that moment;
   - every landed change: why, where, and how, who made it, how long it took, the three scores, and the credits;
   - what was rejected, dropped, taken back, or punished;
   - whether building, reviewing, or the checks were the bottleneck, and anything that made the battle uneven;
   - how each reviewer leaned, next to its own family and its guess, and whether its activity shows that it looked up a contestant's model. Call a lean a hint and not a proof when few PRs were scored;
   - what the owner should try, per change, and the commit to revert to leave it out.
4. Remove the branches of finished PRs. Keep the trunk and the participants with their worktrees, so that a flaw the owner finds can still be scored and repaired.

**The default branch waits for the owner's own test and explicit approval.** Then bring the trunk up to date with it and deliver it through the **Shipping** playbook, with both contestants as implementers and the three reviewers in the credits. Remove the participants' sessions and worktrees after that.

**Reply:** the winner and the totals, the changes that matter most, what to test and how to start it, any cheating, and the link to the report.
