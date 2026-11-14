# Spec conformance — contract and evidence

`specs/` states adopted requirements independently of implementation. This
report records the evidence we have assessed for those requirements. A green
witness gate permits explicit gaps; it does not assert full conformance.

The repository evidence report is separate from the published
`org-hats/conformance` runtime inventory. It never runs workerd, requires an
account, reaches into a consumer checkout, or executes proof commands.

## Sources and ownership

| Source | Owns |
| --- | --- |
| `specs/*.md` | Timeless adopted clauses and stable IDs |
| `tests/spec-index.ts` and `tests/spec-witnesses.ts` | Discovered witnesses, supplementary witnesses, and explicit gaps |
| `tests/spec-judgments.ts` | Human judgments of required evidence scopes and recorded proof |
| `tests/spec-conformance.ts` | Evidence discovery, validation, and classification |
| `tests/expected-failure.ts` | Node runner helper that executes a designated failing assertion and rejects unexpected success |
| `tests/spec-transitions.ts` | Reasoned corrections, equivalent replacements, contract revisions, and retirements |
| `tests/spec-ratchet.ts` | Baseline parser and the one comparison rule used by the report, gate, and writer |
| `docs/spec-conformance.lock` | Generated historical snapshot and accepted transition records; never hand-edited |

No second spec parser or suite selector is introduced. Tests keep their
existing tier and trait conventions. Scopes are sets of obligations, not a
ranking: a portable test cannot replace a runtime transaction test, and a
runtime test cannot replace a compiler fence.

## Required evidence scopes

The audit in `SPEC_JUDGMENTS` names each clause's required scopes and explains
why. `portable` covers the in-memory domain and verifier; `runtime` covers
the reference runtime and durable coordinators; `static` covers compiler,
import, declaration, and repository checks. A clause can require several.
Each scope needs its own evidence; taking the strongest-looking tier is not
a substitute.

`browser` names an actual browser-dependent obligation. There is no browser
witness runner in this repository's index yet. W9 requires that scope
because it says the browser's JSON parser accepts the returned options
unchanged. Its runtime field-shape test does not perform that browser act.
Consumer browser evidence remains consumer-owned; this report does not
silently import it as a local witness.

`review` and `operator` identify human obligations. A clause containing either
is outside the automated stage order, even when it also carries executable
evidence. That is not an exemption from the contract or a claim it is met.
Its required scopes and executable witnesses remain visible in the report
and baseline so losing them cannot disappear behind the word `outside`.

## Classification

| State | What it says |
| --- | --- |
| **0** | An explicit stage-0 gap names what is unobserved. |
| **1** | An executed expected-failure witness demonstrates an unmet requirement at a required scope. |
| **unjudged** | The requirement is adopted; its required evidence has not been assessed yet. |
| **unverified** | No passing proof is recorded. A discovered tag, static path, or executable block alone cannot establish passing conformance. |
| **2** | Passing proof is recorded, but required scope or red proof is missing. |
| **3** | Passing and red proof are recorded for every demanded automated scope. |
| **outside** | The whole requirement includes review or an operator act; the report does not grade it as automated conformance. |

`unjudged` and `unverified` are knowledge states, not weaker numeric stages.
They prevent an inventory scan from inventing a test outcome. Skips and TODOs
are not proof. Unexecuted integration blocks remain named intent and cannot
be attested as passing witnesses.

A proof record names an exact discovered witness key, the command that
passed, and why that evidence covers the clause at the witness's scope.
Red proof additionally names the deliberately broken behavior, the observed
assertion or compiler failure, and a durable Markdown record in `docs/` or
`specs/`. The judgment attests to the clause's full obligation at that scope,
not merely that some tagged assertion passed. Several proofs may contribute.

These are authored assessments, not live test receipts. Recording a command
does not execute it; an obsolete result, a skipped assertion, or a claim
broader than its test is an incorrect assessment. The report validates record
shape and witness/reference existence, while the actual suites remain the
proof and review assesses their extent. New code or a changed requirement
can warrant renewed red proof even if the test keeps its name.

## Expected-failure witnesses

Use `expectedFailure` from `tests/expected-failure.ts` for a demonstrated
gap in an adopted requirement. It registers an ordinary Node test with an
`(expected failure)` display label. The setup callback returns the assertion
to execute:

```ts
expectedFailure("[P10] the validating boundary refuses an orphan site", () => {
  const definition = ownWorld(); // the suite's trusted fixture builder
  const orphan = {
    siteId: "site-orphan", operationId: "op-missing",
    longName: "Orphan Yard", aliases: [],
  };
  return () => assert.throws(() => defineWorld({
    ...definition,
    snapshot: { ...definition.snapshot, sites: [...definition.snapshot.sites, orphan] },
  }), /site site-orphan names the unknown operation op-missing/);
});
```

Setup runs outside the failure-catching boundary. Only an `AssertionError`
from the returned assertion makes the witness green; setup failures and
unexpected runtime exceptions still fail. Both callbacks can be async. The
helper offers no skip or TODO mode, and an assertion that succeeds fails the
suite with an unexpected-pass message requiring promotion. This helper is
for portable Node suites; runtime-specific expected failures need their own
runner support rather than importing it into workerd.

Discovery records the original supplied title as the witness key and marks
the witness `expectedFailure: true`. Record the executed outcome in
`SPEC_JUDGMENTS` with `outcome: "expected-failure"`, the actual command, and a
reason naming the demonstrated gap. The outcome must agree with the runner
mode and concern a required scope. Discovery alone remains unverified; a
green expected-failure test cannot be recorded as passing conformance.

An expected-failure record takes stage 1 over partial passing evidence for
an automated clause: one counterexample disproves the whole claim. Clauses
with review/operator obligations remain `outside`, with the failing fact
explicit in their evidence. Removing the recorded counterexample fails the
ratchet. So does converting an ordinary witness into an expected failure,
even if the ordinary witness had no passing assessment yet; equivalent
replacement cannot lower its assertion strength.

If a counterexample lowers an already passing numeric stage, the comparison
fails until a reasoned correction or deliberate contract revision accounts
for it. Adding a measured gap is not automatically an advance in conformance.
When the implementation meets the assertion, replace `expectedFailure` with
an ordinary test, execute the assertion directly, remove the expected-failure
outcome, and record passing evidence. That promotion is an evidence advance;
stage 3 still needs the required scope and red-proof record.

## Running the report

```sh
node bin/spec-conformance
node bin/spec-conformance --json
node bin/spec-conformance --write
```

The default report names required and available scopes, the state, and its
reason, followed by a distribution. JSON includes exact witness keys,
required-scope reasons, and proof provenance. A newly adopted clause need not
wait for the scope audit: it can carry an explicit gap and appear at stage 0.

The report compares current evidence with the tracked baseline. The same
comparison runs in `tests/specs.test.ts`, so `pnpm check` gates evidence
regressions. A green comparison does not mean every clause is at stage 3;
new adopted targets with explicit gaps remain legal.

`--write` updates the baseline atomically and deterministically after a
successful comparison, without timestamps. It accepts advances and explicit
reviewed transitions, preserves the existing file on failure, and refuses
to recreate a missing baseline over an unknown past. Restore a lost tracked
snapshot before checking or writing. A read-only report can still inspect
current evidence without a baseline; it cannot establish non-regression in
that case. Do not hand-edit the baseline to quiet a difference.

## Comparison verdicts

The comparison protects witness identity and passing/red proof independently
of the aggregate stage. Removing an unverified runtime witness still loses
evidence, and removing an executable witness from an `outside` clause still
fails even when a review witness remains. A replacement at another scope
cannot inherit the old witness's proof merely by keeping the clause tagged.

| Verdict | Meaning | Gate |
| --- | --- | --- |
| **REGRESSED** | A witness or recorded proof was lost, an ordinary assertion was weakened, a numeric stage fell, or a clause disappeared without retirement. | Fails |
| **UNREVIEWED** | Previously assessed required scopes changed without a bound correction or contract revision. | Fails |
| **ADVANCED** | Evidence increased without losing existing evidence or changing established demands. | Reports; writer can accept |
| **CORRECTED** | An explicit assessment correction changes authored judgments or proof records while preserving witnesses. | Reports; writer can accept |
| **REPLACED** | An explicit equivalent replacement preserves required scopes, ordinary assertion strength, and discovered/passing/red-proof coverage at each scope. | Reports; writer can accept |
| **REVISED** | A deliberate contract revision explicitly accounts for the changed assessment. | Reports; writer can accept |
| **RETIRED** | An explicit record withdraws the clause and permanently reserves its ID. | Reports; writer can accept |
| **NEW** | A newly adopted clause enters the inventory, including a target at stage 0. | Reports; writer can accept |
| **UPDATED** | Assessment metadata or an initial scope judgment changes without evidence loss. | Reports; writer can accept |

A correction cannot cover removed witnesses. An equivalent replacement
cannot lower required scopes or any previously present evidence coverage;
its reason explains why the new assertion observes the same obligation.
A revision accompanies a deliberate change to the spec, with the affected
ID and rationale. An implementation defect does not justify narrowing the
contract. Consumer-facing changes retain the consumer re-review rule.

## Recording a deliberate change

First run the report against the changed tree. It prints the before/after
assessment fingerprints on each verdict; JSON exposes them as `from` and
`to`. Record the decision in `SPEC_TRANSITIONS` in
`tests/spec-transitions.ts`:

```ts
{
  id: "A7",
  kind: "correction", // or replacement, revision, retirement
  from: "<the report's 64-character from fingerprint>",
  to: "<the report's 64-character to fingerprint>",
  why: "Explain the specific correction or deliberate contract change.",
}
```

Retirement uses `to: null` and requires the clause to be absent. Other kinds
require a present clause. Duplicate pending decisions, blank reasons, and
decisions that do not match both assessments fail. Fingerprints normalize
property order and evidence ordering; they bind the assessment, not the
semantic interpretation of the spec's prose. Review the associated spec
change when a record declares a contract revision.

Run the report again, then `node bin/spec-conformance --write`. The generated
baseline retains the accepted decision and its reason. An accepted source
record may stay or be removed; it is consumed and cannot authorize another
loss. Retired IDs cannot re-enter as new clauses. Review the declaration and
generated baseline together, then run `pnpm check`.

## Comparison evidence

`tests/spec-conformance.test.ts` removes P8's red proof in an isolated
fixture and proves the report, real portable gate, and writer all fail while
the old baseline remains intact. It also proves same-stage runtime witness
loss, executable loss while the original review-witness gate still passes,
advances, bound corrections and revisions, equivalent replacement,
retirement, and continued adoption of unmet clauses.

The comparison, gate-integration, writer-refusal, correction, replacement,
binding, retirement, baseline-parser, and original missing-witness controls
were temporarily removed and their tests failed. The controls were restored
and their file hashes matched the pre-control values. `pnpm check` passes
the portable tests and examples. Expected-failure controls additionally prove
that setup/runtime errors stay red, unexpected passes fail, stage-1 metadata
survives baseline parsing, and positive assertions cannot be weakened into
expected failures. Guard-removal controls are restored to their original
hashes after each proof.
`pnpm check` passes all 301 tests and portable examples.

## Current assessment

All 44 adopted clauses have required-scope judgments. Six include review or
operator obligations: E3, E5, P3, P4, P5, and P6. Historical test tags retain
their witnesses without receiving inferred passing or red proof. The initial
fully proved clause is P8. P10 has a demonstrated stage-1 gap; the remaining
36 automated clauses are unverified, not declared broken. This is a
conservative statement about recorded evidence, not a claim that the
existing passing suites stopped working.

P8's command is `pnpm check`. In separate negative controls, a temporary
TypeScript file under `tests/` and then under `examples/` contained
`export const p8NegativeControl: string = 123;`. Each independently stopped
the gate at the tests/examples compiler fence with TS2322, “Type 'number' is
not assignable to type 'string'.” Both probes were removed; the same gate
passes with the original test and example tree restored. No application
source or distribution artifact is changed by that proof.

## P10 orphan-site validation gap

`defineWorld` accepts a fixture containing an extra site whose operation ID
does not exist when no team references that site. The current validator
reaches the site/operation check through team traversal; the existing
cross-reference test covers a referenced site, leaving this case unobserved.
P10 already requires refusal of an incoherent world. Its statement remains
unchanged; the failed assertion records current conformance separately.

`node --test tests/world.test.ts` first ran the new assertion as an ordinary
test and failed with **Missing expected exception**. The same assertion now
runs through `expectedFailure` and is green because that refusal remains
unmet. In an isolated source copy, adding a check over every site makes the
real witness fail with **unexpectedly passed**. No application source is
changed by this evidence work.

The follow-up in `plans/now.md` closes this validation gap and promotes the
witness. It concerns host-authored fixture validation; existing healthy
fixtures continue to pass their checks. The green suite records the known
gap, rather than claiming the validator already refuses it.
