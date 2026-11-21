# Later — deferred work

Items here are deferred, not implementation commitments. Promote small
actions to [`now.md`](now.md) when their revisit condition holds; create a
topic when the detail needs its own file. An item may also be deliberately
discarded without implementation.

- **Operation snapshot cache** — from [`snapshot_cache.md`](snapshot_cache.md).
  Revisit when a consumer approaches the scaled bench's state (about 10k
  grants), or deployed issue/refresh latency grows with state. The topic owns
  the model-scoped invalidation design and before/after evidence required.

- **Independent model-fit assessment** — the evidence limit is recorded in
  [`../docs/positioning.md`](../docs/positioning.md#evidence-of-fit-outside-the-reference-consumer).
  Revisit when an owner of a real use case outside Quartermaster is available
  to supply requirements and review the mapping. Gather requirements before
  choosing model entities; record clean mappings, forced mappings, unmet
  requirements, and host policy separately. Done when that owner reviews the
  assessment and the positioning states its result and limits. Publish only
  synthetic or approved non-identifying evidence; private source material
  stays in the consumer's repository. A new authored fixture alone does not
  complete this work.
