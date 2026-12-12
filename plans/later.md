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

- **Verifier-bound activation acceptance** — from
  [`activation_evidence.md`](activation_evidence.md). The federated
  first-login `activationAccept` still takes host-asserted evidence, so a
  compromised host holding a valid activation secret can bind a
  provider/subject it names; the residual risk is in
  [`../docs/threat_model.md`](../docs/threat_model.md). Passkey enrollment is
  already verifier-bound. Preferred replacement: a combined
  exchange-and-activate method (the runtime verifies the ID token and binds
  with the secret); a verifier-minted token is the fallback for a decoupled
  flow. Revisit when the OIDC fallback is enabled for a consumer, when a
  consumer needs federated first-login, or at the next interface break that
  removes the evidence-taking accept. Done when the trusted path lands with
  its refusals proven red and Quartermaster records adoption.

- **Refuse host-asserted fresh evidence** — from the retired fresh-evidence
  receipt topic. The `fresh-evidence` authorization kind still resolves
  host-asserted `PrincipalEvidence` that nothing proves, so a host reaching
  the authority can authorize a fresh-mode command with no ceremony; the
  signed, single-use receipt is the replacement (`specs/authority.md` A18).
  The warning and opt-in refusal switch are the bridge: shipped in
  `cloudflare-v0.24.0` and deployable from `cloudflare-v0.25.1` via
  `AUTHORITY_REFUSE_HOST_ASSERTED_FRESH_EVIDENCE`; Quartermaster will report
  residual warnings from the local composition and the deployed watch. The
  removal itself is deferred. Refusing the old kind is a non-additive
  interface change, so it waits for
  the next authority-interface break and Quartermaster's re-review. Done when
  `isFreshAuthorization` no longer accepts the unproven kind and a command
  presenting it is refused, proven red before the change.

- **Mint-only actor ids** — from [`actor_mint.md`](actor_mint.md). The
  optional `actorId` on `create-actor` is an interface-5 bridge: it exists so
  Quartermaster's tenant deploy can follow the authority pin without a window
  in which actor creation is broken. Removing it takes the field, the host's
  explicit-id path, and the duplicate-refusal vector with it, and batching
  non-additive changes at a crossing is what crossings are for. Revisit at the
  next authority-interface break; Quartermaster will ask for it there, and it
  is not by itself a reason to cross. Done when `create-actor` requires an
  absent `actorId`, the bridge comment is gone, and Quartermaster records
  adoption.
