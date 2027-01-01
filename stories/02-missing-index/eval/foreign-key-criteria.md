# Criteria: does `index/missing-fk-index` belong in a default scan?

Written 2027-01-01, before any finding was read for this question.

Stage 1 showed that the parser reads foreign keys and indexes exactly as Prisma does. So a finding is right about the
schema. This asks whether the index would be used.

| Label | Meaning |
|---|---|
| `tp` | No index leads with the foreign key, and the database needs one: the product filters or joins on the column (a `where` on it or on the relation, an `include` or `select` from the parent), or it deletes parents, which makes the database look for the children. And the table with the key grows with use. |
| `fp-indexed` | An index leads with the key already: in the schema, in a SQL migration, or made by the database. |
| `fp-unused` | Nothing in the product reads by the key, and parents are not deleted. |
| `fp-few` | The table stays small by construction: one row per setting, plan, provider or kind. A reason in the code or the schema is needed. |
| `fp-tooling` | The schema of a test, an example, a template or a tool. |
| `unsure` | The code does not say. |

- A `select` of a to-one relation (`post.author`) uses the key of the parent, which has an index. It does not count.
- A delete of the parent counts if the code has one, or if the parent is itself deleted by a cascade from something the code deletes.
- "Grows with use" as in the payload story.

- **Held out:** the 52 applications of the caching story, those with a Prisma schema.
- The rule is frozen as it is.
- Up to 60 findings, at most 4 from one application.
- A second reader labels the same findings without seeing the first labels.
- **The bar:** `tp` is at least half. `unsure` counts as not real.
