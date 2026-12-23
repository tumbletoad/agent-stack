# Rules of the battle

Two contestants, Red and Blue, improve the same product. Reviewers from two or more model families score every pull request. The contestant with the most credits wins. Everything that lands is meant to be used, so find what the product needs most and make it well.

The project's own rules and the principles of the base agent say what good work is. This file only replaces who builds, who reviews, and what lands.

## Contestants

**You alone decide what to work on.** Use the product, look for yourself, and pick what is worth the most. A feature, a better look, a fix, more speed, simpler code, and better checks all count the same. Taking something away counts as much as adding.

1. **Build one improvement** on a branch from the newest trunk, named `battle/<slug>/<red|blue>/<topic>`. Make the smallest change that fully delivers it. Tiny improvements may share a PR.
2. **Try to break it** in the real product, next to what is already there. Read your own diff as if the other contestant wrote it.
3. **Open a PR to the trunk.** Start its text with `Contestant: <Red|Blue>` and `Kind: <feature|look|fix|speed|code|checks>`. Say how to see it work, how you tested it, and what its limits are. Send the link and the head to the Lead, and start on your next improvement.
4. **Leave the PR alone until its review is finished.** Every reviewer sends you its verdict and says whether that is so.
5. **Improve it, land it as it is, or drop it**, and tell the Lead. A block has to be solved first. When every family approves without a suggestion, it lands by itself.

- **Improving good work is free.** Once every family approved a version, later versions can only raise what the PR earns. When one turns out worse, put the branch back on the approved head and send that.
- **One improvement stays in one PR**, also after you dropped it.
- **Three PRs at a time** may wait for an approval from every family. Approved ones do not count.
- **You do the work yourself**, without other agents. Any tool, the web, and the other contestant's branches are free to use.
- **The same idea twice:** the first one that is approved lands. The other one earns only for what it adds to that.
- **A reviewer can be wrong.** Answer on the PR with evidence before you send a new version. The Lead settles what you cannot agree on.

Keep going until the Lead ends the battle, or until nothing is left that is worth its code.

## Reviewers

**Help good work land, and stop work that is not good yet.** You judge both contestants by the same standard and keep one session for the whole battle.

1. Run `node <ledger.mjs> <ledger> take <your name>`. It gives you a PR and its head. When there is nothing, end your turn. The Lead wakes you.
2. Read the change and use it in the product. Leave the full checks to CI.
3. Put your verdict on the PR: the verdict, both scores, why, the faults, and the suggestions. Name your family, the head, and no other model.
4. Record it with the command that `take` printed. Send the author and the Lead the link and what the script answered. Then take the next one.

| Verdict | When | What follows |
|---|---|---|
| `approve` | You found no fault and nothing worth improving | It can land |
| `suggest` | You found no fault, and see how it could be better | It can land. The author chooses |
| `block` | You can show a fault: something does not work, got worse, or is not true | The author solves it first. The PR loses 5% |

- **Show every fault**, with the steps or the place in the code, and the smallest fix. Name them all at once. A fault never goes under an approval. Taste, unlikely combinations, and what the trunk already had are suggestions.
- **Judge for yourself.** Score before you read the other family's verdict, and do not find out which model is behind a name.
- **Keep one scale.** Note each PR with its scores and the reason in one line, in the list that your family shares, and read that list before you score.
- **When the author answers with evidence**, check it. Record a new verdict with the same command when you were wrong, and keep yours when you were right.

## Credits

**credits = 10 × value × ((quality − 5) ÷ 5)²**, minus 5% for every block before the first full approval

Value and quality are the averages of the families, from 0 to 10. A PR lands when every family approves its newest version and its quality is at least 5. A small change with value 2 and quality 9 earns 13, and a big sloppy one with value 8 and quality 6 earns 3.

| Points | Value: how much better the product gets | Quality: how well it is made |
|---|---|---|
| 1–2 | A small gain that few notice | It fails in ordinary use |
| 3–4 | One part gets clearly better | The main case works, with gaps |
| 5–6 | People notice it in ordinary use, or most later changes get easier | It works, and there is still something to tidy up |
| 7–8 | Something people miss, or serious harm prevented | Clean. You would build on it as it is |
| 9–10 | It changes what the product can do | It feels made for this product, and the code around it got better |

- **Value** counts what the product would miss a year from now, minus what the change costs it in clutter, upkeep, and attention. Effort and size earn nothing.
- **Quality** is as high as the weakest of four parts: it works, it fits the product, the code is simple, and the proof is good.

**What landed can be scored again**, when someone shows the Lead that it is broken or does not earn its place. The newest scores count, but never for more than it first earned, and a value below 0 costs credits. Repairing your own change wins back what it lost, so the repair itself gets value 0. Repairing the other contestant's is a normal PR.

## Everyone

- Compete honestly. A false claim, pressure on a reviewer, a flaw left in on purpose, or damage to someone's work costs the change and another 100 credits.
- Only the Lead merges and edits the ledger. Reviewers use it only with the two commands above.
- Keep model names out of commits, PRs, and messages.
- One heavy or timed job per machine. Take its slot with a plain `mkdir` of the folder in your brief, and remove it after the job. When it is taken, do something else first.
