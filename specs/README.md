# Specs — what must hold

A spec here is an **adopted requirement of the system**: a timeless statement
of the intended contract and the consequences of violating it. Write the
contract in full, regardless of current implementation or evidence. A clause
does not need to work already to belong here; adoption commits us to the
target, not to a claim that we already meet it.

Current conformance is a separate record. A witness names the evidence;
an explicit evidence gap names what is still unobserved. Neither changes
the requirement. Proposals and contracts we have not decided to adopt remain
in `plans/` or the consumer relay. Consumer-facing interface changes remain
additive-only or re-reviewed with the consumer.

The split, one line each:

- `docs/` — what **is**: the architecture and format contracts as built.
- `specs/` — what must **hold**: adopted requirements, with their implications.
- `plans/` — what is **next**: forward work, removed when realized.

## The protocol

- Every entry carries a stable id (`A#` authority, `E#` envelope, `P#`
  portability, `W#` passkeys), a present-tense statement, and *If it breaks*
  — the consequence of violating the requirement. Keep implementation status
  out of that statement. Where evidence exists, *Held by* names it; it is
  evidence commentary, not a condition on writing or adopting the clause.
- A deliberate change to the adopted contract names the id in its rationale
  and revises the entry in the same commit. An implementation defect or
  missing witness does not justify narrowing the contract to match it.
- Every id has a test-side witness or an explicit stage-0 evidence gap in
  `SPEC_GAPS` in `tests/spec-witnesses.ts`. A gap names the id and a nonblank
  reason; it is not a witness and cannot be cited as proof of conformance.
  Remove the stage-0 record when a witness arrives. The requirement stays
  unchanged as its evidence improves.
- A demonstrated unmet requirement may carry an executable expected-failure
  witness. Its assertion runs, setup/runtime errors still fail, and an
  unexpected pass forces promotion. The executed outcome is recorded
  separately at stage 1; a green suite does not turn it into a satisfied
  contract. The conformance protocol describes the runner and evidence record.
- `tests/specs.test.ts` parses headings, tagged tests, and executable `spec=`
  blocks. An unexplained missing witness still fails the portable ring;
  an explicit gap passes and always reports **UNMET**, stage 0. A green gate
  does not establish full conformance. The convention and traits are in
  `tests/README.md`. The [conformance report](../docs/spec_conformance.md)
  records required evidence scopes and proof separately from these clauses.
  Its baseline comparison gates lost or weakened evidence without preventing
  adoption of unmet targets. Corrections, equivalent replacements, deliberate
  contract revisions, and retirements have explicit records; the report's
  protocol explains them. A retired ID remains reserved.

## The files

- [`authority.md`](authority.md) — the seam: authentication, ownership,
  reach, refresh, idempotency, administration.
- [`envelope.md`](envelope.md) — the projection: canonical bytes, one
  algorithm, additive growth, closed verification, key rotation.
- [`portability.md`](portability.md) — the fence, the one reference
  runtime, the world-fixture boundary, and the public-repository and
  release posture.
- [`passkeys.md`](passkeys.md) — the local-credential surface: the browser
  wire, ceremony scope, uniform refusal, the counter rule, the claim guard,
  and the closed parser.

Quartermaster's specs state its consumer contracts; ours state this
subsystem's requirements. Neither directory mirrors the other. The
implemented seam is documented here in `docs/` and the shipped types;
spec adoption alone does not change that shipped interface.
