# Later — deferred work

Items here are deferred, not implementation commitments. Promote small
actions to [`now.md`](now.md) when their revisit condition holds; create a
topic when the detail needs its own file. An item may also be deliberately
discarded without implementation.

- **Operation snapshot cache** — from [`snapshot_cache.md`](snapshot_cache.md).
  Revisit when a consumer approaches the scaled bench's state (about 10k
  grants), or deployed issue/refresh latency grows with state. The topic owns
  the model-scoped invalidation design and before/after evidence required.
