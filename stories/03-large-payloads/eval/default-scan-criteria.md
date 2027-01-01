# Criteria: which payload rules belong in a default scan?

Written 2027-01-01, before any finding was read for this question.

The labels are those of `criteria.md`, unchanged, for each of the six rules. In short, a `tp` is a real query, in code that serves
users, that returns a number of rows that grows with data and that nothing bounds. "Few in practice" without a reason in the code is `unsure`.

What is new is the question. In Stages 1 and 2 the rules were scored on the repositories that they were corrected on. Here each rule
is scored on applications that it has never seen, and has to be right in at least half of its findings to stay in a
default scan.

- **Tuning:** the 51 applications of the loops story.
- **Held out:** the 52 applications of the caching story. None is among this story's 283 repositories.
- The rules are frozen before the held-out set is scanned.
- Sample: up to 40 findings of `unbounded-query`, and up to 30 of each other rule, at most 4 of a rule from one application.
- A second reader labels the same findings from the criteria without seeing the first labels.
- **The bar, for each rule:** `tp` is at least half of its sample. `unsure` counts as not real here, which is stricter than
  the precision in `criteria.md`. Both are reported.
- A rule with fewer than 5 held-out findings can't show that it passes. It becomes experimental.
