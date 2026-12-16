### Shipping

**You own what lands.** Use **git-workflow** to choose how a change is delivered. This playbook starts once it is a PR.

## What a PR needs

Decide the two separately, for the PR as a whole. A project's stricter rules and its required checks always win.

| Change | CI | Independent review |
|---|---|---|
| Substantial implementation | Yes | Yes |
| Non-code change, such as a rewritten policy or guide | Optional | Yes |
| Trivial correction that is obviously right from the diff, such as a typo | Optional | Optional |

## Review

1. Give a fresh session of the review model the Reviewer role, the goal, the base and head SHAs, the scope, and the proof so far. The local guide names that model. Without one, take a strong model that did not write the code. Use a separate session even when the same model wrote it.
2. One reviewer is the default. Add a second only when you can finish this sentence: "I would change my decision if we found ___."
3. Read the diff and check the result yourself. For each material finding, reproduce it, fix it, or say with evidence why the current approach stays.
4. A change after the review gets the same treatment: a focused review of the new part and the earlier concerns, unless the new part is an obvious correction.
5. Write down who implemented, who reviewed, and which head was reviewed, as it happens. Applying someone's patch or running scripted checks earns no review credit.

## Landing

1. **Merge only on the owner's go for this run or a standing rule of the project.** A green check, an approval, and a babysit are not permission.
2. Confirm the exact head, the intended base, and every check and review that applies. A verdict covers a patch. After a rebase, compare `git patch-id` at the reviewed SHA with the current head before you trust an older verdict.
3. Merge with a tool that sets the final message and pins the head, as **git-workflow** describes.
4. Read the PR back for the result (`pull_request_read` or `gh pr view <pr> --json state,mergedAt,baseRefName`). A merge command can report success when a queue only accepted the PR.
5. Follow the project's own install and release steps.

## A stack

- Land bottom-up, one PR at a time. Stop at the first PR that lacks its review, because the ones above it contain its code.
- On GitHub a PR whose base is still its parent's branch merges into that branch, not into trunk. After a merge, retarget the next PR with `gh pr edit <pr> --base <trunk>`, move its patch onto the merge result, and push with `--force-with-lease`.
- Check each dependent branch against the new base, including the behavior the two changes have together.
- Leave the rest of the stack alone while it lands. If a merge stalls, find out why before you change anything.
- Wait with `watch_pull_request` in T3 Code or `gh pr checks <pr> --watch`. Never poll.

**Reply:** what landed and how you confirmed it, who reviewed each PR and at which head, what you declined and why, and what the next PR needs.
