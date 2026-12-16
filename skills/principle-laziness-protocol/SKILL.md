---
name: principle-laziness-protocol
description: "Apply when refactoring, evaluating diff size, sequencing an addition or rewrite, or tempted to add abstractions, layers, or signal threading. Remove dead weight first, then bias toward deletion and the smallest change that solves the problem."
disable-model-invocation: true
---

# Laziness Protocol

Deletion comes first. A small, lean, clean, and focused codebase is one of the most important things here. Leave the design slightly simpler behind the same or smaller surface than you found it.

- **Subtract before you add.** Remove dead code, redundant validators, and stub references, then build on the simpler base. Cut before you polish.
- **Design for observed usage.** Add no speculative validators, parsers, or guards beyond what the spec demands.
- **Consolidate decisions.** Do not repeat the same choice in several places. Put it behind one source of truth and pass the result as a simple flag.
- **Minimize the diff.** Make the smallest change that solves the problem. Fewer lines beat "elegant" boilerplate.
- **Serve the common case.** Size the problem by how the thing is normally used, then solve that. Name a rare corner in one line and leave it. A second rule or special case for one feature is a sign to simplify, not to add a third.
