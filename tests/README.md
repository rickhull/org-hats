# Tests

The suites are the executable specification. Run one suite with
`node --test tests/<file>.test.ts`, all of them with `pnpm test`; `pnpm check`
adds the compiler fence, the Cloudflare-import guard, both examples, and the
release-metadata guard. `pnpm verify` is the full local gate (`bin/verify`):
`bin/check-dist` (build and freshness), `pnpm check`, then the Cloudflare
workerd suites. A clean commit that passes records the local gate cache, so
the next pre-push does not repeat the portable gate.

CI backends call the repository-owned `ci/run <portable|cloudflare>`
contract. It performs the frozen install, scrubs inherited Cloudflare
credentials, and runs the mode's gates; workflow YAML owns only runner setup
and the annotated-tag repair imposed by checkout actions.

## Rings

- **Ring 0 — targeted.** `node --test tests/<file>.test.ts` for one portable
  suite; `pnpm --filter org-hats-cloudflare exec vitest run test/<file>.test.ts`
  for one workerd suite. Use while iterating; this is where a change's own
  evidence should come from.
- **Ring 1 — portable.** `pnpm check` (fences, test/example typecheck,
  portable suites, both examples, tag audit).
- **Ring 2 — workspace.** `pnpm check-dist && pnpm check:cloudflare` when
  `src/`, `dist/`, `package.json`, or `packages/cloudflare/` changes.
  `check-dist` cleans and rebuilds `dist/`; run it before the workerd suites
  and never concurrently with `pnpm check` in the same checkout.
- **Ring 3 — full.** `pnpm verify` (ring 2 plus ring 1; records the local
  gate cache for a clean commit) and `bin/release` for a release, which
  publishes by default. Codeberg CI is manual-dispatch evidence; GitHub CI is
  release-time evidence. Neither is the live gate. A Cloudflare tag also
  passes `bin/check-artifact`.

`pnpm test:tools` runs the release and harness suites alone
(`release-tools.test.ts`, `gate-cache.test.ts`, `artifact-check.test.ts`,
`tooling-policy.test.ts`, `git-guards.test.ts`, and `ci-run.test.ts`); they
use Node, bash, git, and rg from the project shell. Use it alone for a
fast loop; ring 1 runs them too.

Pre-push runs the portable gate before the canonical NAS push. Codeberg CI is
manual-dispatch evidence; GitHub CI is release-time evidence. The workerd suite
runs in ring 2, `pnpm verify`, `bin/release`, and the GitHub mirror job; it is
not part of the Codeberg manual job.

## Coverage

`pnpm coverage` runs Node's built-in coverage over `src/` with the same
portable suites as `pnpm test`. It is opt-in, not a gate; no threshold is
enforced.

Baseline, 2026-10-31, after the guard and gap-closing work:
**99.41% lines / 88.56% branches / 99.68% functions** over `src/`. Remaining
paths are deferred as defensive or contract-unreachable: `verifyKeyOf` and
the platform-crypto catch arms in both verifiers; the conformance harness's
assertion and runner failure branches; the command descriptor's typed default
arm, the `firstByRank` final tie, and the context's stale-role branch; and
the organization authorization helper's untriggered unknown-organization and
fallback-detail arms.

The workerd ring has no coverage provider. Cloudflare's vitest-plugin
coverage documentation was unavailable when evaluated (404), and there is no
threshold to justify a dev dependency; the portable baseline plus the named
workerd suites cover that seam for now.

## Spec witnesses

Every adopted requirement in `specs/` has a named witness or an explicit
evidence gap. A witness is:

- an **executable block** in the spec, fenced as
  ` ```js spec=A7 traits=portable,smoke `;
- a test title carrying the id in brackets, `test("[A7] …")` or
  `it("[A13] …")`;
- an executed expected-failure assertion registered as
  `expectedFailure("[<id>] …", arrange)`, where setup returns the assertion;
- a conformance case, static gate, or review claim in
  `tests/spec-witnesses.ts`; or
- the same tag in a `packages/cloudflare/test/*.test.ts` title.

`tests/specs.test.ts` is the gate. It parses `### A#`/`E#`/`P#`/`W#` headings,
tagged titles, and `spec=` blocks; checks the supplementary table; and fails
on an unexplained unwitnessed spec, an unknown id or trait, a stale
static/review path, a failing portable block, or an integration-only id
without a reason.
`SPEC_REPORT=1 node --test tests/specs.test.ts` prints the matrix on success.

An adopted clause may precede its implementation. Record its stage-0 gap in
`SPEC_GAPS` in `tests/spec-witnesses.ts` as `{ id, why }`, with a nonblank
reason. The gap is not a witness. The gate always prints its ID, stage 0,
and **UNMET** reason, even without `SPEC_REPORT`; a green gate does not mean
the contract is satisfied. Duplicate gaps, unknown IDs, blank reasons, and
gaps whose IDs already have witnesses fail. Remove the stage-0 record when
a witness arrives, without narrowing the requirement to fit that witness.
An unexecuted integration block remains recorded evidence intent, not proof
that the clause was executed.

`node bin/spec-conformance` reports required and available evidence scopes
without running the suites. `--json` includes exact witness keys and authored
proof provenance and comparison verdicts; `--write` updates the deterministic
baseline after the shared comparison succeeds. `tests/spec-judgments.ts`
records required scopes and passing/red proof; discovered tags alone remain
**unverified**.
See [Spec conformance](../docs/spec_conformance.md) for the model and the
initial audit. `tests/spec-ratchet.ts` supplies the same comparison to the
report, writer, and a test in `tests/specs.test.ts`: lost witnesses or proof
fail, including executable loss from an `outside` clause. Changes to existing
required scopes need an explicit correction or revision. Reasoned records in
`tests/spec-transitions.ts` bind the exact old and new assessments; accepted
records survive in the baseline and cannot authorize a later regression.
Missing or malformed baselines fail the gate and writer. Advances and new
unmet requirements remain legal.

`expectedFailure` from `tests/expected-failure.ts` executes setup outside its
failure-catching boundary and runs the returned assertion. Only that
assertion's `AssertionError` establishes the gap; setup/runtime errors stay
red, and an unexpected pass fails with a promotion message. The runner marks
these tests `(expected failure)` instead of implying passing conformance.
Record `outcome: "expected-failure"` in the executed proof to report stage 1;
the record must match the helper mode and a required scope. Skips/TODOs do
not establish a gap. An ordinary witness cannot be silently weakened into
an expected failure. See [Spec conformance](../docs/spec_conformance.md) for
the complete lifecycle and P10's orphan-site regression and promotion.

`spec-gaps.test.ts` runs the real witness gate over temporary spec fixtures:
an explicit gap passes and reports unmet conformance, while an unexplained
absence or an invalid gap record fails. It needs no workerd or account.
`spec-conformance.test.ts` exercises the report and writer over temporary
contracts, including scope mismatch, missing red proof, unexecuted blocks,
stale provenance, review obligations, deterministic snapshots, regressions,
advances, explicit corrections/replacements/revisions, and terminal retirement.
`spec-expected-failure.test.ts` runs the Node helper in isolated test files,
proving real assertion execution, unexpected-pass refusal, and rejection of
setup assertions and runtime exceptions.

Portable blocks run through `tests/spec-runtime.ts`, which exposes the public
runtime and conformance fixtures. A block that needs a coordinator declares
`traits=integration` and is recorded but not executed by the portable gate
until the workerd runner exists.

The tiers are **P** portable (`tests/spec-*.test.ts`), **S** in-memory smoke,
**I1/I2/I3** workerd, **X** static/tool, and **R** review. Tag the test that
would fail if the invariant broke; do not tag for coverage.

### Spec suites

Witness traits also select focused loops — views over the witness index, not
rings; `pnpm check` and `pnpm check:cloudflare` remain the gates:

- `pnpm spec:unit` — unit witnesses; today the gate file executing the unit
  blocks. Pure-function layers witnessed from S-tier files join when
  `tests/spec-*.test.ts` files exist.
- `pnpm spec:smoke` — the in-memory domain suites, the conformance
  inventory, and the portable executable blocks.
- `pnpm spec:integration` — the workerd files carrying tagged witnesses
  (vitest, inside the Cloudflare package).
- `pnpm spec:static` — the runnable side of the static witnesses (the tool
  and docs fences); commands and review documents it names but does not
  run are printed to stderr by the selector.

`bin/spec-suite <name>` (`tests/spec-index.ts`) prints a suite's files from
the same discovery the gate uses, so the index and the selectors cannot
drift. Traits come from the tier (`P→unit`, `S→smoke`, `I1/I2→integration`,
`I3→concurrency`, `X→static`, `R→review`) or, for executable blocks, from
the fence info string, where `portable` names the ring, not a suite. A
suite that selects nothing or mixes node and vitest files fails closed.

## Smoke

`pnpm test:smoke` (`pnpm typecheck && pnpm test`, about five seconds) is the
quick cross-domain lane: the compiler surface of `src/` plus every portable
domain — contract, model, policy, engine, claims, verification, keys, the
vertical path, the scenarios, and the conformance inventory — in one
`node --test` process.

The portable suite is already smoke-sized: all of it runs in ~5 s, and a
single file costs ~0.3 s of Node startup, so a subset saves pennies while
dropping a domain — run it whole or not at all. The workerd side is the
opposite trade: the vitest harness floor is ~4–5 s and marginal files are
cheap (all fifteen files run in ~28 s; the conformance file alone, which
runs the full public inventory through the deployed coordinators, in
~12 s), so a workerd subset buys almost nothing. Either skip ring 2 or run
it whole.

The root suites and `examples/` are typechecked by `tsconfig.tests.json` as
part of `bin/check`; the consumer surface is the separate
`tsconfig.consumer.json` fence against `dist/`. `pnpm typecheck:tests` is the
targeted command.
`pnpm typecheck` is a fast standalone check of the build config. It is a
subset of what `tsconfig.tests.json` and `bin/check-dist` already compile, so
it is a convenience, not an additional gate. A fixture that drifts from the
public types fails the gate instead of failing at runtime.

- `contract.test.ts` — canonical JSON, byte codecs, version constants.
- `model.test.ts` — decisions, worn-hat selection, participation transitions.
- `policy.test.ts` — policy-bundle validation, including read-policy axes.
- `readreach.test.ts` — read reach under both policies and generated states.
- `twins.test.ts` — the structural properties of the synthetic twins.
- `world.test.ts` — the `defineWorld` boundary: a coherent own world, each
  refusal branch, and every twin revalidated.
- `engine.test.ts` — issuance, refresh, participation, idempotency, disable.
- `claims.test.ts` — the shared claims assembler: hat, reach, configuration,
  lifetime, and authentication facts, including the absent cases.
- `access.test.ts` — the verifier and the golden envelope vectors.
- `types.test.ts` — compile-only surface assertions: plain ids, closed
  unions, version literals, claims provenance. Nothing runs; the aliases
  fail `tsconfig.tests.json` in `bin/check`.
- `keyset.test.ts` — verification-key set parsing, serialization, rotation.
- `vertical.test.ts` — evidence → issuance → key distribution → verification.
- `envelope-size.test.ts` — the carriage boundary: encoded envelope sizes
  against the host's stated budget in `docs/consumer-session.md`.
- `scenarios.test.ts` — the twin scenarios end-to-end.
- `activation.test.ts` — request, inspect, accept, rotation, expiry, unlink,
  and refresh revocation at the portable seam.
- `roster.test.ts` — actor creation and renaming, administrator appointment,
  the usable-successor retirement rule, and the unguarded offboarding disable.
- `teams.test.ts` — request/admit, active-only projection, authorization
  split, and retirement's grant and refresh effects.
- `helpers.ts` — shared fixture boundary, result narrowing, test engine,
  command/authorization builders, and access issuance.
- `conformance.test.ts` — runs the public inventory from `src/conformance.ts`;
  the cases live by family under `src/conformance/`, with one exported list.
- `specs.test.ts` — the spec-witness gate: every published invariant has an
  executable block, a tagged test, or a table witness, and every witness
  names a live spec; every spec suite resolves to files that exist.
- `spec-runtime.ts` — the injected harness for portable `spec` blocks; it
  calls the public runtime and does not reimplement policy.
- `spec-index.ts` — discovery shared by the gate and `bin/spec-suite`: spec
  headings, blocks, tagged titles, and the tier→trait suite selection.
- `docs.test.ts` — the documentation fence: links resolve, every cited
  case id ships, every case has an inventory row with its title verbatim,
  and every twin id cited in the story docs exists in a fixture.
- `schema-parity.test.ts` — the schema/spec guard: every coordinator
  schema module's CREATE TABLE columns equal its export spec, and every table
  is exported or on a recorded allowance; fails naming the column and the
  direction of the drift.
- `command-inventory.test.ts` — the command policy guard:
  `src/authority/commands.ts` states one row per `AuthorityCommand` kind
  (coordinator, operation binding, authorization mode, required standing);
  the test verifies it against the type union, the portable dispatch, the
  runtime's route table and standing enforcement, the coordinators' standing
  checks, and a behavioral denial matrix on the in-memory engine.
- `failure-mapping.test.ts` — the consumer mapping guard: the example's
  product response names exactly the closed failure taxonomy in both its
  switch and its run-time walk, every mapping a complete literal triple,
  the `never` default in place, and `detail` never read.
- `generative.test.ts` — 100 seeded states, seeded roster/team command
  sequences, duplicate commands, partial failure and outbox replay.
- `concurrency.test.ts` — signer-paused interleavings: revocation during
  refresh and issuance, a pending outbox notice, and two refreshes of one
  handle, all against the A7/A13 bounds.
- `release-tools.test.ts` — the release-tag guard against throwaway
  repositories, both tag families.
- `gate-cache.test.ts` — the local per-commit gate marker, and its
  invalidation by dirt, a new commit, or a changed toolchain.
- `artifact-check.test.ts` — the Cloudflare artifact gate: the
  production config, the annotated tag, and the version match.
- `tooling-policy.test.ts` — required compiler tooling fails closed, and
  operational scripts never confuse ripgrep replacement with recursion.
- `git-guards.test.ts` — the Codex and Pi command classifiers plus the shared
  deny/approval lists carried by all three agent harnesses.
- `ci-run.test.ts` — the repository-owned CI modes, checkout preconditions,
  credential scrubbing, and exact gate order.

The inventory ships as `org-hats/conformance`; `tests/conformance.test.ts` is
only its in-memory runner. A case that cannot be expressed through the public
interface is a design bug, not a test gap.

`fixtures/envelope-vectors.json` carries a committed **test-only** Ed25519
keypair; it has never signed real authority. Every fixture is synthetic: no
customer names, rosters, or real-person data.

## Running suites in parallel

Don't, for the Cloudflare ring. There is one `vitest.config.ts` and one
`wrangler.jsonc`, and workerd runs with Durable Object bindings and local
persistence, so two concurrent suite runs in this checkout contend on a shared
runtime rather than on files — disjoint file sets do not make them safe. Give a
parallel writer its own git worktree, at the cost of a per-worktree install of
workerd and esbuild, or run serially.

The portable ring has no such constraint: `node --test tests/<file>.test.ts`
is independent per file.

One discipline that is not optional. A new test written for a guard that
already holds is not evidence until the guard has been removed and the test
shown to fail — a passing new test proves nothing by itself, and will
occasionally pass for a reason that does not exist. Remove the guard, watch it
fail, restore the guard, and confirm the tree is unmodified. `AGENTS.md` states
this as a rule; it is here because this is where it gets applied.
