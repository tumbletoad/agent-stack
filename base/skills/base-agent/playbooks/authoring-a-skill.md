### Authoring or modifying a skill

**You own the skill's voice.**

1. Edit the source, never an installed copy. A skill of the stack belongs to a layer, and **manage-stack** says which one and how to override a lower one. A project skill lives in that project.
2. Decide what the file is for. A skill steers behavior. A list of facts or specifications is a data file, and the skill points at it. Write a path relative to the file that names it. A layer never names what only a higher layer has. It says "the guides" instead. A path from a skill to a file elsewhere in its layer starts with the `layer` placeholder, in double braces.
3. Validate the skill: frontmatter has `name` and `description`, referenced files exist, cross-skill links resolve. The description says what the skill does and when to use it, because agents choose a skill by it. A skill that should load only when named has `disable-model-invocation: true` and an `agents/openai.yaml` with `allow_implicit_invocation: false`. `node app/stack.mjs status` in the stack reports a broken reference.
4. Test cases if structural, including one where the skill should stay out. Skip if subjective.
5. Land it. For a stack, follow that repository's `AGENTS.md`, then install as **manage-stack** says. For a project skill, run **Opening a PR**.

Avoid rule creep. A single correction earns no new line, and a new line replaces an old one where it can. Keep only prose that changes a decision. Lean is not the same as compressed: keep the structure, the concrete detail, and the one example that makes a rule usable. Tell it to do the thing and skip the reason. Explain only when the rule is confusing without one. Match tone to scope. Point at structural sources (types, READMEs, config) per the **principle-encode-lessons-in-structure** skill. Delegate to other skills by path. Don't restate.

Write in the voice of the skills around it: short declarative sentences, one name per thing, the trigger before the action, a bold ownership line on top, and a **Reply:** line at the end. Put one rule in one bullet, and use a table for a lookup. Do not restyle a skill you were not asked to change.

**Reply:** summary of the skill, key design decisions, validation notes.
