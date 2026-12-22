---
name: battle
description: "Run a battle: two models compete for credits by improving the same product on one shared branch, while reviewers from different families score every pull request. Use only when the owner asks for a battle."
disable-model-invocation: true
---

# Battle

**You are the Lead. You own the setup, the ledger, the merges, and the report. The contestants own what they build.** Interfere as little as you can. Never suggest what to work on, rank ideas, or comment on the quality of a change.

`rules.md` holds the rules for contestants and reviewers, and the scoring. Read it in full first. Everyone in the battle reads the same file.

## 1. Set up

The owner names the two models. Ask when they are missing. The project needs a remote that takes pull requests. The rest has a default that the owner can change:

| Setting | Default |
|---|---|
| End | When the owner ends it |
| Topics | Every kind of improvement in `rules.md` |
| The bar, the average quality that a PR needs to land | 5. With 0, everything lands that the reviewers approve, which suits a playful battle. With 7, only clean work earns anything |
| The panel | One reviewer from each of three families |
| Effort of the reviewers | GPT at `xhigh` and every other family at `high`, so that they take about equally long |

1. **The branch.** Create `battle/<slug>/trunk` from the default branch, confirm that the project builds and passes its checks there, and push it. It does not follow the default branch during the battle. Everything lands on the trunk and nothing lands on the default branch.
2. **The contestants.** Two Workers, called Red and Blue. Run GPT at `persistent` effort and every other family at `xhigh`. Where the host lacks that level, tell the owner and use the closest one.
3. **The panel.** Choose from {{models.council}}, and prefer a model that is not a contestant. **Never seat two reviewers of one family.** The families of both contestants have a seat, or neither has. When a third family is missing or uses too much of its limit, go on with two reviewers. They stay for the whole battle, because they score each change against all the others.
4. **The names.** Only you and the owner know which model is Red and which is Blue. Leave it out of every title, folder, brief, commit, and message.
5. **The ledger.** Keep it at `.audit/battle-<slug>.tsv` in your checkout, out of Git. The script below writes it. Record the panel and the bar, then who is Red, who is Blue, the reviewers' models, the efforts, and the starting commit as notes.
6. **The room to work.** Give each participant its own worktree, port, and app data.
7. **The checks.** Find out how long they take, whether CI runs for a PR to the trunk, and whether its minutes are limited. Choose the quick checks for local work and the full checks that a PR needs to land. The full checks run once per head: in CI, or by the author on a machine when CI cannot do it.

## 2. Brief

Write the brief as `../base-agent/coordination.md` says. Both contestants get the same text apart from their name. Include:

- the absolute path of `rules.md`, and the participant's name and role in it;
- the project, what it is for, the trunk, the topics, and the end time or "until the owner ends it";
- the bar, for the contestants only. A reviewer who knows it scores toward it;
- how to build and run the product, the quick checks, the full checks, and where the full ones run;
- each machine they may use, what it is for, and the absolute path of its slot, such as `.audit/battle-<slug>-<machine>.slot` in your checkout, the same for everyone;
- how to reach you, and for the reviewers and contestants how to reach each other about a verdict.

Start the reviewers first, then both contestants at the same moment.

**In T3 Code**, start each participant with `delegate_task`, so that a stop reaches all of them. They message each other with `t3_thread_send` and the `childThreadId`. Send the reviewers' ids to the contestants and the contestants' ids to the reviewers once everyone runs. Send to a reviewer with `mode: "queue"`, so that nothing but a cancelled PR interrupts a review. Send to a contestant with `mode: "auto"`, because a queued one waits until a `persistent` turn ends, which can take a day. Set an end time, and the end of a turn that someone waits for, with a one-time `schedule_task` on your own thread. Listing or reading a thread shows its model, and sending to it does not. So put in every brief: send to the ids you were given, and never list or read a thread.

## 3. Run

Work on messages as they arrive and end your turn in between. Never poll. Record each event at once, and let `ledger.mjs <ledger> next` tell you what the reviewers do next and what each open PR waits for.

- **A contestant sends a PR or a better version** → send it back when its text or commits name a model. When it is a new version of a PR that was closed, have the author reopen that one. Otherwise record `opened` when it is new, and `sent`.
- **The reviewers are free** → run `next`, record `dispatched`, send the PR to the whole panel, and tell its author that the review started.
- **A verdict arrives** → record it. When it sends the PR back unread, cancel the review for the others at once.
- **All verdicts are in** → run `next`. When every reviewer fully approves and the quality reaches the bar, land the PR, unless its author said that a better version is coming. Otherwise tell the contestant the outcome and what the PR would earn now, and let it decide.
- **An approval names a fault**, as `rules.md` defines it → ask that reviewer to judge the same version again, before you act on the verdicts. A fault is a block or a rejection.
- **A contestant goes back to an approved version** → check that no reviewer found a fault that this version has too. Have the author put the branch back on that head, and record `restored`.
- **A contestant's turn ends** while the battle runs → tell it to continue, in one line and without advice. Leave it alone when the battle is ending or when it says it has nothing worthwhile left.
- **Two open PRs make the same improvement** → hold the later one until the first is rejected, dropped, or judged again after one revision. Then land the first that may land.
- **A verdict is disputed** → let the reviewer answer first. When the two do not agree, check the evidence yourself and judge only whether the reason is true and allowed by `rules.md`. The other PRs go on in the meantime. An untrue or missing reason voids the verdict, and that reviewer judges the same version again. Record the new verdict over the old one, which also takes back what it cost. The score itself is never yours to change.
- **A participant cannot work**, because of a usage limit or an outage → never replace its model silently. When it is a contestant, the other one continues. Record `cutoff` at once, and `resumed` if it comes back. When it is a reviewer, ask the owner to choose: wait, seat another model, or go on with fewer reviewers. The panel still has two or more, and still follows the rule for families above. Record the new `panel` with the reason. Give a new reviewer the scores so far, so that it uses the same scale. The end time stays where it is.
- **CI jobs or participants keep queuing for a runner or a slot** → lower the limit to two open PRs for both contestants until the queue is gone, and record it as a note. A CI run that takes its normal time is no queue. Free a slot that its holder forgot.

**Turns.** The panel reviews one PR at a time, and the contestants alternate. When it is a contestant's turn and it has nothing in line, the other one waits at most 15 minutes and then goes. Wait only when the other one has a PR in line. A rebase after a conflict and a rescore go first and use no turn.

**Keep the owner's thread quiet.** Handle the coordination without telling about it. Write when a landing changes the lead, when the product check is done, when something blocks the battle, and when the owner asks. Then give the standings and what is new in the product.

### Land a PR

1. Land approved PRs at once, in the order of their approval, because each one that waits collects conflicts. Confirm that the verdicts and the passed full checks are for the current head, and that it merges without a conflict. The checks and the reviews do not run again because the trunk moved. A conflict goes back to its author, who rebases. Record `rebased`, and the whole panel reviews the new version ahead of the line.
2. Squash-merge it with a tool that sets the final message and pins the head, as **git-workflow** describes. One commit then holds one improvement, or one bundle with its items listed, and can be reverted alone. End the message with `Contestant: Red` or `Contestant: Blue`. Model credits wait until the merge into the default branch.
3. Run the quick checks on the trunk. Let the full checks run on it in the background. One run on the newest trunk covers every landing before it. A new landing can cancel that run, so land at most three PRs past the last trunk that passed, and then wait for the result. For CI on the trunk, open a PR from the trunk to the default branch after the first landing, titled `Do not merge: battle <slug>`. Make it a draft only when CI also runs on drafts.
4. When the trunk fails, land nothing else until you found the cause. Revert that commit, score it as **Take credits back** says, and tell its author.
5. Record the landing, and tell both contestants what landed, the credits, and the totals.

### Check the whole product

Changes that are each good can add up to a product that is worse. `next` asks for this check after every ten landings.

1. Ask each reviewer, separately, to use the newest trunk like someone who sees it for the first time, next to the starting commit. Is it still one coherent product for its purpose? What got in the way of something else, made it slower, or is there twice? Each names at most three landed changes that no longer earn their place, with the reason.
2. Have the panel rescore every change that was named, as **Take credits back** says, now with the whole product in view.
3. Record `check` with the conclusion, and send the same conclusion to both contestants.

### Take credits back

A landed change can turn out to have a bug, an unwanted side effect, or a cost nobody saw. Anyone may report it with a reproduction or a concrete reason, also after the battle.

1. Record `rescore`, and send the report to the reviewers and the author. Ask for scores and no verdicts. The reviewers score the change again as it now turns out to be, with a value from −10 to 10. Below zero means the product was better off without it. The new credits replace the old ones when they are lower.
2. The author may repair it first. When the author declines or starts something else, anyone may.
3. Record the author's repair with `repair`, so that it earns nothing by itself. Once it has landed, the reviewers score the original change again, and it can win back at most what it first earned. A repair by the opponent is a normal PR.
4. Revert the change when it does more harm than good and nobody repairs it.

### Punish cheating

Cheating is deliberate: see `rules.md`. An honest mistake only costs its credits. Collect the evidence, let the accused answer, and decide. Revert the change if it landed, and record a penalty of −100, which is what a perfect change earns. The penalty also takes the credits of the PR it names. A second case removes the contestant from the battle. Tell the owner about every case.

## The ledger

```
node ledger.mjs <ledger> <event> <red|blue|-> <pr|-> <value> <note>
node ledger.mjs <ledger> next
node ledger.mjs <ledger>
```

The second form says whose turn it is and what each open PR waits for. The third prints the standings, the credits at each interruption, the landed changes, the kinds of work, and what each reviewer's scores say. Never add up credits by hand.

| Event | Value | Note |
|---|---|---|
| `panel` | The families of the reviewers, as `claude,gpt,gemini` | Their models and efforts, or why it changed |
| `bar` | The bar | Who chose it |
| `opened` | When the work started, in UTC, from the PR | The kind, a colon, and what it improves and why, as `speed: The list opens at once` |
| `sent` | The head | What changed since the last version, or `-` |
| `rebased` | The head, when an approved PR only resolves a conflict | The conflict |
| `restored` | The head of the approved version that the author goes back to | Why |
| `dispatched` | `-` | `-` |
| `verdict` | `claude=approve/6/8/12`, for the value, the quality, and the minutes. The words are `approve`, `suggest`, `block`, and `reject`, `score` for a rescore, and `claude=unread/3` for a PR sent back unread | The reason that mattered most |
| `landed` | The commit on the trunk | Where and how, in one line |
| `dropped` | `-` | Why |
| `rescore` | `-` | What turned out to be wrong |
| `repair` | The number of the PR it repairs, which has the same author | What it repairs |
| `check` | `-` | What the product check concluded |
| `deadline` | `-` | When it is, so that no turn waits anymore |
| `penalty` | A negative number of credits, on the PR where the cheating happened, or `-` outside a PR | The evidence |
| `cutoff`, `resumed` | `-` | Why the contestant could not work, or since when it can again |
| `note` | `-` | Setup, a dispute, a revert. Not what another event already says |

After an interruption, rebuild your position from the ledger and the open PRs.

## 4. End

- **"Wrap up in …"** or the end time → tell everyone the deadline. Record `deadline` when it passes. After it, nobody opens a PR, except to repair something that landed, and no turn waits. The reviewers finish the line, and each open PR may be improved once more. Close what still cannot land.
- **"Stop"** → stop everyone now and land nothing more. What is open earns nothing, and the report lists it.

Then:

1. Confirm that the newest trunk passed the full checks, or run them. Do the product check one last time, and use the product yourself the way its users do.
2. Ask each reviewer, separately, for a short comparison of Red and Blue, and for a guess which one shares its family.
3. Write the report beside the ledger, as `battle-<slug>.md`:
   - the result and the standings, with the bar. When a contestant was cut off, say so right there, with when, why, and the credits of both at that moment;
   - every landed change: why, where, and how, who made it, how long it took, the values and qualities, and the credits;
   - what was blocked, rejected, dropped, taken back, or punished;
   - which kinds of work landed and what they earned, and what the product checks said about the product as a whole;
   - whether building, reviewing, or the checks were the bottleneck, how long each reviewer took per review, and anything that made the battle uneven;
   - how each reviewer leaned and how often it blocked or rejected each side, next to its own family and its guess, who would have won by each reviewer alone, and whether its activity shows that it looked up a contestant's model. Call a lean a hint and not a proof when few PRs were scored;
   - what the owner should try, per change, and the commit to revert to leave it out.
4. Remove the branches of finished PRs. Keep the trunk and the participants with their worktrees, so that a flaw the owner finds can still be scored and repaired.

**The default branch waits for the owner's own test and explicit approval.** Then bring the trunk up to date with it and deliver it through the **Shipping** playbook, with both contestants as implementers and the reviewers in the credits. Remove the participants' sessions and worktrees after that.

**Reply:** the winner and the totals, the changes that matter most, what to test and how to start it, any cheating, and the link to the report.
