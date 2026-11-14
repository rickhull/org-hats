# Later — deferred work

Items here are deferred, not implementation commitments. Promote small
actions to [`now.md`](now.md) when their revisit condition holds; create a
topic when the detail needs its own file. An item may also be deliberately
discarded without implementation.

- **Spec conformance ratchet** — evaluate Quartermaster's per-clause
  conformance approach for our invariant specs. Separate the intended
  contract from its current evidence: stages 0 (unobserved), 1 (expected
  failure), 2 (passing below the required test ring), and 3 (passing at the
  required ring, with red proof); keep review and operator evidence explicit.
  Preserve existing IDs, executable spec blocks, and portable/runtime fences.
  Derive what the witness index can compute; record human judgments separately
  from a generated baseline, and distinguish evidence regression from an
  honest correction of its classification. Revisit when we need to state an
  unmet target in full or track evidence strength across changes. Before
  implementation, resolve how that fits `specs/README.md`'s current
  already-held-invariant contract. Done when the adopted design reports gaps
  honestly, proves a lost or weakened witness fails the gate, distinguishes
  advances and corrections, and retains the existing missing-witness checks.
  Reference: Quartermaster's `plans/spec_ratchet.md`, `docs/conformance.md`,
  and `checks/witness_state.sh` in its read-only peer checkout; reassess their
  current state rather than assuming the ring audit or remaining slices landed.
- **Operation snapshot cache** — from [`snapshot_cache.md`](snapshot_cache.md).
  Revisit when a consumer approaches the scaled bench's state (about 10k
  grants), or deployed issue/refresh latency grows with state. The topic owns
  the model-scoped invalidation design and before/after evidence required.
