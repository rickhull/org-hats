# Spec conformance ratchet

## Goal

Write timeless specs without regard for current conformance. A spec states
the intended contract in full, including behavior the system does not yet
implement. Evidence describes how far the implementation meets that contract;
it does not determine which clauses we are allowed to write.

This replaces `specs/README.md`'s requirement that specs be distilled after
implementation and that a new invariant already hold. Narrowing a contract
to fit existing tests makes the contract read as satisfied and hides the
work still owed. An evidence-only ratchet over existing invariants would
leave that restriction in place and would not meet this goal.

## Intended separation

- `specs/` states adopted requirements in present tense, with stable IDs and
  consequences of violation. Implementation progress does not rewrite them.
- `docs/` records the implemented architecture and current conformance.
- `plans/` holds proposals, implementation steps, and decisions still owed.
  Adoption of a requirement is distinct from its implementation.

A clause may be adopted with no witness. That is an explicit gap, with a
reason, rather than an exemption hidden from the inventory. A passing gate
means the evidence has not regressed; it does not mean every adopted
requirement is satisfied. A gap cannot be cited as proof of conformance.
Changing an adopted contract remains a visible decision naming its IDs;
changing evidence alone does not change the contract. Consumer-facing
interface changes retain the additive-only or consumer re-review rule.

## Evidence model

Use the preliminary stages as the design vocabulary:

| Stage | Meaning |
| --- | --- |
| 0 | Unobserved; a reason records the gap. |
| 1 | An executable expected failure demonstrates the gap. |
| 2 | Passing evidence does not meet the clause's required scope. |
| 3 | Passing evidence meets the required scope and has recorded red proof. |

Keep review and operator evidence explicit rather than pretending they are
automated proof. Preserve existing IDs, executable blocks, and the portable
and runtime fences. An integration block without an executor is recorded
evidence intent, not an executed witness.

Reuse `tests/spec-index.ts` for discovery. Human judgments record the evidence
a claim demands and red-proof provenance; derive what the tree can compute.
Do not sort P/S/I1/I2/I3/X/R into a universal strength order: a compiler fence
and a runtime transaction test prove different kinds of claims. File location
or a discovered tag alone proves neither execution nor sensitivity to a defect.

Keep authored judgments separate from a generated, reviewed baseline.
Report actual evidence regressions separately from advances and honest
classification corrections. A baseline writer must not silently accept a
regression. Losing executable evidence in favor of review must remain visible.

## Ordered slices

### 1. Make an unwitnessed adopted clause legal

Implemented: `specs/README.md` permits adopted requirements before their
implementation. `SPEC_GAPS` in `tests/spec-witnesses.ts` records stage-0
reasons; the witness gate always reports these clauses as UNMET. Unknown,
duplicate, blank, and already-witnessed gap records fail. The requirement
and its current evidence stay separate.

Closing evidence: `tests/spec-gaps.test.ts` runs the real gate over temporary
contracts. Its acceptance test failed against the original gate with
`A999: no witness`, then passed with the gap record and failed without it.
Removing the missing-witness control made that acceptance test fail again;
restoring it returned the focused suite to green. Existing published clauses
retain their witnesses; no production gap is invented for the fixture.
`pnpm check` passes all 270 tests, compiler fences, and portable examples.

### 2. Classify evidence and report current conformance

Define required evidence scopes and red-proof records; audit the existing
clauses without granting stage 3 merely because a tag exists. Derive the
report from shared discovery and separate judgments. Introduce the generated
baseline with its explicit writer. This slice follows slice 1.

Done when the report distinguishes unobserved, insufficient, fully proved,
and review evidence, including an unexecuted integration block, and repeated
baseline generation is deterministic. Classification corrections are visible
without implying the implementation changed. Keep report tooling separate
from the published `org-hats/conformance` runtime inventory.

### 3. Gate evidence regressions

Compare computed evidence with the baseline using one authoritative rule.
Preserve all existing unknown-ID, stale-path, block, and portable/runtime
checks. Define explicit handling for contract revision, retirement, and
correction so updating the baseline is not the routine cure for lost proof.
This slice follows slice 2.

Done when removing a witness or replacing it with evidence of insufficient
scope fails; an advance and an honest correction receive distinct reports;
and an unexplained missing witness still fails. Prove each control red by
removing it and restoring it, with no temporary mutation left behind.

### 4. Add executable expected failures

Choose a runner-supported mechanism that makes an unexpected pass fail;
skips and TODO annotations alone do not demonstrate the gap. This follows
slice 1 and integrates with the classification introduced in slice 2.

Done when a real adopted unmet clause has a witness whose expected failure
keeps the suite green and whose success forces promotion bookkeeping. Keep
the portable suite independent of workerd and accounts.

## Verification and completion

Each executable slice runs its focused red/green checks and `pnpm check`;
changes to workerd execution also run the relevant Cloudflare checks,
sequentially. Review the contract and gap-report wording after slices 1–2
before making the comparison a gate. Documentation-only planning needs text
inspection, not application tests.

The work is complete when a full adopted contract can be written before its
implementation, gaps remain visible without making the suite permanently
red, and loss or weakening of earned proof fails the gate. Retire this topic
after moving the implemented protocol and conformance rules into `specs/`
and `docs/`.

## References

Quartermaster's read-only `plans/spec_ratchet.md`, `docs/conformance.md`, and
`checks/witness_state.sh` provide the comparison. Its regression gate and
required-browser-ring audit are implemented; admitting unwitnessed clauses
and expected failures remains forward work there. Reassess that state before
borrowing implementation details. Our goal includes freedom to write unmet
requirements from the first slice, regardless of the peer's slice order.
