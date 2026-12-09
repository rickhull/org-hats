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

- **Refuse host-asserted fresh evidence** — from the retired fresh-evidence
  receipt topic. The `fresh-evidence` authorization kind still resolves
  host-asserted `PrincipalEvidence` that nothing proves, so a host reaching
  the authority can authorize a fresh-mode command with no ceremony; the
  signed, single-use receipt is the replacement (`specs/authority.md` A18).
  The warning and opt-in refusal switch are the bridge and ship in the next
  `cloudflare-v*`; the removal itself is deferred. Refusing the old kind is
  a non-additive interface change, so it waits for
  the next authority-interface break and Quartermaster's re-review. Done when
  `isFreshAuthorization` no longer accepts the unproven kind and a command
  presenting it is refused, proven red before the change.
