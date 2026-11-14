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
| `docs/spec-conformance.lock` | Generated historical snapshot; never hand-edited |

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
| **unjudged** | The requirement is adopted; its required evidence has not been assessed yet. |
| **unverified** | No passing proof is recorded. A discovered tag, static path, or executable block alone cannot establish passing conformance. |
| **2** | Passing proof is recorded, but required scope or red proof is missing. |
| **3** | Passing and red proof are recorded for every demanded automated scope. |
| **outside** | The whole requirement includes review or an operator act; the report does not grade it as automated conformance. |

`unjudged` and `unverified` are knowledge states, not weaker numeric stages.
They prevent an inventory scan from inventing a passing test outcome. Stage 1
awaits an executable expected-failure mechanism; skips and TODOs are not proof.
Unexecuted integration blocks remain named intent and cannot be attested as
passing witnesses.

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

The writer creates the baseline atomically and deterministically, without
timestamps. In this reporting slice it creates a new snapshot or reproduces
an identical one; it refuses to overwrite a changed snapshot. The comparison
policy for advances, corrections, retirement, and regressions is still
forward work in [the ratchet plan](../plans/spec_ratchet.md). There is no
evidence-regression gate yet, and a green report does not mean every clause
is at stage 3. Do not hand-edit the baseline to quiet a difference.

## Initial assessment

All 44 adopted clauses have required-scope judgments. Six include review or
operator obligations: E3, E5, P3, P4, P5, and P6. Historical test tags retain
their witnesses without receiving inferred passing or red proof. The initial
proof record is P8; the remaining 37 automated clauses are unverified, not
declared broken. This is a conservative statement about recorded evidence,
not a claim that the existing passing suites stopped working.

P8's command is `pnpm check`. In separate negative controls, a temporary
TypeScript file under `tests/` and then under `examples/` contained
`export const p8NegativeControl: string = 123;`. Each independently stopped
the gate at the tests/examples compiler fence with TS2322, “Type 'number' is
not assignable to type 'string'.” Both probes were removed; the same gate
passes with the original test and example tree restored. No application
source or distribution artifact is changed by that proof.
