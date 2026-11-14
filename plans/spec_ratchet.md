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

The implemented report also names `unjudged` and `unverified` as knowledge
states: an adopted clause may await its required-scope assessment, and a
discovered tag cannot establish a passing outcome. Neither is a numeric
stage. A requirement containing review or an operator act remains `outside`
the automated stage order, with its executable evidence still recorded.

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

Implemented: `tests/spec-judgments.ts` audits required evidence scopes for all
44 clauses. `node bin/spec-conformance` reports from shared discovery;
`--json` exposes exact witnesses and authored proof; `--write` creates
`docs/spec-conformance.lock` atomically and deterministically. Rules and the
initial audit are in `docs/spec_conformance.md`, separate from the published
runtime inventory.

Closing evidence: `tests/spec-conformance.test.ts` proves discovery alone
does not establish a pass, portable proof cannot satisfy a runtime demand,
every required scope needs red proof for stage 3, review remains explicit,
and unexecuted blocks and stale references cannot be attested as proof. The
fixtures prove stage 0, 2, and 3, unverified and outside states, and unchanged
baseline regeneration. P8's tests/examples compiler fence was independently
proved red with temporary ill-typed files in each tree, then green after
both probes were removed; the record seeds the one initial stage-3 clause.
The remaining distribution is 37 unverified and six outside; historical tags
were not retroactively promoted to proof.
`pnpm check` passes all 280 tests, compiler fences, and portable examples.

### 3. Gate evidence regressions

Implemented: `tests/spec-ratchet.ts` owns the parsed baseline and comparison
used by the report, portable witness gate, and writer. It protects witness
identity and passing/red proof even when the aggregate stage is unchanged or
the clause is `outside`. Required-scope changes are explicit. The writer
accepts advances, new clauses, metadata updates, and reviewed corrections,
equivalent replacements, contract revisions, and retirements; regressions,
unreviewed scope changes, and missing/malformed baselines fail closed.

`tests/spec-transitions.ts` binds each reasoned decision to the exact old and
new assessments. The generated baseline keeps accepted records, preventing
replay; retirement permanently reserves the ID. Corrections preserve
witnesses; replacements preserve requirements and per-scope evidence. The
implemented workflow and verdicts live in `docs/spec_conformance.md`.

Closing evidence: fixtures remove P8's red proof and fail the report, real
portable gate, and writer; remove a runtime witness while the stage stays 2;
and remove an executable witness while the original review-witness gate
still passes. Other fixtures prove advances versus corrections, bound
revisions, replacements, retirement, and adoption of a new unmet target.
Removing the guards makes their tests fail, restoring them matches the
pre-control hashes, and `pnpm check` passes all 294 tests and examples.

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
