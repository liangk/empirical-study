# Criteria: do the memory rules belong in a default scan?

Written 2027-01-01, before any finding was read for this question.

Stage 2 scored the rules on the repositories that they were tuned on: 87 of 108 were leaks. Here they are scored on
applications that they have never seen.

- The labels are those of `criteria.md`, amendments included. `tp` is a leak on some path, a rare one too.
- **Held out:** the 52 applications of the caching story. None is in this story's corpus.
- The rules are frozen as they are. No tuning set is used, because nothing is changed first.
- All findings are read if there are 60 or fewer, otherwise 60, at most 4 from one application.
- A second reader labels the same findings without seeing the first labels. Where the two differ, the code is read again and the reason is written down.
- **The bar:** `tp` is at least half. `unsure` counts as not real. The rules are scored together, because most have only a
  few findings. A rule with 5 or more findings and none real goes off by itself.
