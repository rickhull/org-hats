import type { EvidenceScope, SpecJudgment, SpecProof } from "./spec-conformance.ts";
import type { SpecId } from "./spec-witnesses.ts";

// Human judgments of the evidence each adopted contract demands. Discovery
// supplies the witnesses; it cannot decide the extent of a requirement.
// Existing tags retain their witnesses without being promoted to proof by
// this inventory. Proofs below name actual passing and negative controls.
const demand = (
  id: SpecId,
  requires: readonly EvidenceScope[],
  why: string,
  proofs: readonly SpecProof[] = [],
): SpecJudgment => ({ id, requires, why, proofs });

export const SPEC_JUDGMENTS: readonly SpecJudgment[] = [
  demand("A1", ["portable", "runtime"], "Evidence must not create authority in either implementation."),
  demand("A2", ["portable", "runtime"], "The model's ownership and partial states also need durable outbox, alarm, and restore evidence."),
  demand("A3", ["portable", "static"], "Use cases run through the public interface; the type surface excludes storage APIs."),
  demand("A4", ["portable", "static"], "Behavior pins refusal mapping while compilation pins the closed taxonomy."),
  demand("A5", ["portable", "runtime"], "Both issuers compute reach; the portable verifier consumes signed facts without reconstructing policy."),
  demand("A6", ["portable", "runtime"], "Issuance and refresh preserve authentication facts in both engines, including passkey evidence."),
  demand("A7", ["portable", "runtime"], "Portable races do not demonstrate durable consume-and-install or cross-coordinator revocation."),
  demand("A8", ["portable", "runtime"], "Portable idempotency semantics and the durable transaction's co-commit are distinct obligations."),
  demand("A9", ["portable", "runtime"], "Declared administration and live standing must hold through both engines and runtime bootstrap."),
  demand("A10", ["portable", "runtime"], "Actor-scoped identity also needs the durable subject guard's cross-organization exclusivity."),
  demand("A11", ["static"], "The portable type and import boundary excludes provider-issued credentials."),
  demand("A12", ["portable", "runtime"], "Routing validation in the model does not demonstrate durable authority-owned backfill and export."),
  demand("A13", ["portable", "runtime"], "The runtime's live organization read and lost-notice failure need coordinator evidence."),
  demand("A14", ["portable", "runtime"], "Portable predicates and claims do not demonstrate runtime command standing and fresh-evidence enforcement."),
  demand("A15", ["portable", "runtime"], "Queue review must not grant authority through either implementation."),
  demand("A16", ["portable", "runtime"], "Activation's return-once semantics also require durable atomic consume and minimal stored state."),
  demand("A17", ["portable", "runtime"], "Team ownership, admission, and retirement effects must hold at the durable operation boundary too."),

  demand("E1", ["portable", "runtime"], "The single algorithm and declared-algorithm refusal apply to both issuers as well as verification."),
  demand("E2", ["portable", "runtime"], "Exact bytes and immutable verified claims are portable; runtime issuance must use the same encoding."),
  demand("E3", ["portable", "review"], "An old verifier can accept descriptive claims; deciding whether a new claim widens authority and needs a version is review."),
  demand("E4", ["portable", "runtime"], "Ordered closed-value refusals apply at the verifier and runtime context and command boundaries."),
  demand("E5", ["portable", "runtime", "operator"], "Parsing and key publication are executable; distributing keys before switching and retiring them is an operator act."),
  demand("E6", ["portable", "static"], "Neutral target behavior and the exclusion of presentation entities need both behavioral and type-surface evidence."),
  demand("E7", ["portable", "runtime"], "Expiry shape and boundary checks apply to verification, context, and authorization in both engines."),
  demand("E8", ["portable", "runtime"], "Envelope reading and runtime interface mismatch are different gates and must remain independent."),

  demand("P1", ["static"], "The compiler and import fence enforce the portable source boundary."),
  demand("P2", ["static"], "Repository scripts and CI modes must keep workerd, accounts, and network out of portable execution."),
  demand("P3", ["review"], "Adding a second adapter only for a committed consumer is an architectural decision, not a test outcome."),
  demand("P4", ["review"], "Whether each binding remains part of the standard deployment surface is an architecture review."),
  demand("P5", ["static", "review"], "Fixture fences help, but whether committed material identifies real people requires review."),
  demand("P6", ["static", "operator"], "Manifest and tag checks cannot prove that nobody moved a remote tag or bypassed the release policy."),
  demand("P7", ["static"], "The consumer declaration fence and compile-time assertions enforce plain public IDs."),
  demand("P8", ["static"], "The tests/examples compiler pass enforces fixture compatibility.", [{
    witness: "static:tsconfig.tests.json",
    command: "pnpm check",
    why: "The gate compiles the test and example tree; independent ill-typed probes in each tree fail that compiler pass.",
    red: {
      change: "Add an exported string assigned a number, first under tests/ and independently under examples/.",
      failure: "Each probe stops pnpm check at the tests/examples fence with TS2322; removing both returns the full gate to green.",
      reference: "docs/spec_conformance.md",
    },
  }]),
  demand("P9", ["portable", "runtime"], "Parsing obligations include portable wire input and runtime storage, policy, provider, and HTTP boundaries."),
  demand("P10", ["portable"], "The public defineWorld boundary is portable and must validate both host input and the synthetic worlds.", [{
    witness: "test:tests/world.test.ts:[P10] defineWorld refuses an unreferenced site whose operation is unknown",
    command: "node --test tests/world.test.ts tests/model.test.ts tests/policy.test.ts",
    why: "The portable world, model, and policy suites cover fixture validation, named refusals, the one-operation rule, and healthy twins; the orphan-site case now receives the same named refusal.",
    red: {
      change: "Run the orphan-site refusal as an ordinary test before validating every site's operation independently of team traversal.",
      failure: "The ordinary world test fails with Missing expected exception before the fix; all 33 focused world/model/policy tests pass after it.",
      reference: "docs/spec_conformance.md",
    },
  }]),

  demand("W1", ["runtime"], "The runtime's returned option fields and the host-wire conversions are observable without performing a ceremony."),
  demand("W2", ["runtime"], "Ordered ceremony verification and uniform refusals are runtime behavior."),
  demand("W3", ["runtime"], "Challenge scope, consume, and counter ordering require the durable ceremony coordinators."),
  demand("W4", ["runtime"], "The verifier must re-derive RP and origin bindings from ceremony bytes at the runtime boundary."),
  demand("W5", ["runtime"], "Counter acceptance and the organization's compare-and-set require runtime evidence."),
  demand("W6", ["runtime"], "Claim consumption and actor-wide identity reset cross the runtime's enrollment and link boundaries."),
  demand("W7", ["runtime"], "The closed parser and signature verifier are implemented and tested in the runtime package."),
  demand("W8", ["runtime"], "Verified passkey evidence must reach the ordinary runtime issuance and revocation path."),
  demand("W9", ["runtime", "browser"], "Runtime field-shape checks cannot prove that the browser's own JSON parser accepts the result unchanged."),
];
