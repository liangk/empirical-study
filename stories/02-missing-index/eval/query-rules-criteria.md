# Labelling criteria: the three query rules

Written 2026-12-31, before any finding of `index/missing-filter-index`, `index/missing-composite` or
`index/missing-sort-index` was read. The foreign-key rule was checked against Prisma's parser in this story.
These three never were, and they make 1,915 of the 8,818 findings of a default scan of 51 applications.

## The question

**Does the query, as it is written, make the database read a table that grows from one end to the other,
because no index can narrow it down, and would an ordinary index change that?**

The database is the one the schema names. "Index" is any index: a primary key, `@unique`, `@@unique`,
`@@index`, or one that a migration adds in SQL.

## Labels

The first that fits.

| Label | Meaning |
|---|---|
| `fp-tooling` | The query is in a test, a seed, a migration, a script, an example |
| `fp-not-column` | What the finding names is not a column of that table: a relation, a list of another model |
| `fp-served` | An index narrows the query already: another condition that has to hold as well (`AND`) is on the leading column of an index. Every branch of an `OR` has to be narrowed. For a sort: the rows that are sorted are few, because the filter is served |
| `fp-no-index-helps` | An ordinary index would not be used: `contains`, `endsWith`, `not`, or a value that most rows have |
| `fp-small` | The table holds settings, plans, features or the like, and does not grow with use |
| `unsure` | It depends on what the repository does not say |
| `tp` | None of the above |

"Served" does not ask how many rows are left. A user with 100,000 rows of their own is possible, and not in the
code. So a composite index in place of a single one counts as `fp-served`.

## The bar

As in the later stories: a rule stays in the default scan if at least half of its findings are real on
applications that were not used to build it. Tuning: the 51 applications of the loops story. Held out: the 52
applications of the caching story (`../11-caching/data/new-apps.tsv`), scored once.
