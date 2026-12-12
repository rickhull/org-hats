// The portable authority engine — a deep module, not a repository.
//
// Charter (docs/authority_redesign.md § Authority): it owns the complete
// organizational use cases — participation workflows, admission and grants,
// hat selection, evidence resolution, refresh and envelope issuance — behind
// one runtime interface with a closed failure taxonomy. Persistence is an
// internal seam; the in-memory adapter ships beside it in this package and
// no adapter SPI is published.
//
// The normative specification: the runtime surface, the policy-bundle
// vocabulary, and the synthetic twins as data. The in-memory engine
// implements these types; nothing here is speculative.
//
// Bootstrapping a test or local world: `org-hats/conformance` exposes
// CONFORMANCE_WORLD (fixtures, principal links, org admins) and
// createInMemoryConformanceWorld(). That world returns a built verifier
// map, which is right for exercising verification; use `verificationKey()`
// material when the test is key-configuration parsing. A host's own world
// enters through `defineWorld`, which validates before the engine loads it.

export type {
  AccessFromEvidenceInput,
  AccessIssue,
  ActivationAcceptInput,
  ActivationAcceptance,
  ActivationInspectInput,
  ActivationInspection,
  ActivationRequestInput,
  ActivationRequestResult,
  ActivationRequestWithReceiptInput,
  AdmissionCommand,
  AuthorityCommand,
  AuthorityCommandBody,
  AuthorityContext,
  RosterActorEntry,
  RosterRead,
  RosterRequest,
  RosterTeamEntry,
  AuthorityRuntime,
  CommandAuthorization,
  CommandReceipt,
  CommandResult,
  ContextRequest,
  GrantCommand,
  HatSummary,
  OrganizationCommand,
  ParticipationCommand,
  PrincipalEvidence,
  RefreshInput,
} from "./types.ts";
export { AUTHORITY_INTERFACE_VERSION } from "./types.ts";
export { COMMAND_POLICY, commandPolicy } from "./commands.ts";
export type { CommandCoordinator, CommandMode, CommandPolicy, CommandStanding } from "./commands.ts";

export type {
  OrganizationReadPolicy,
  PolicyBundle,
  PolicyProblem,
  PolicyRole,
  ReadPolicy,
} from "../policy.ts";
export { actionsOf, validatePolicyBundle } from "../policy.ts";

export type { TwinFixture } from "./twins.ts";
export type { WorldDefinition, WorldFixture } from "./world.ts";
export { defineWorld } from "./world.ts";
export {
  AIRLIFT,
  DANA_OKAFOR,
  FESTIVAL,
  FESTIVAL_BOOTH_COUNT,
  HARBOR_LOGISTICS,
  PROFESSIONAL_OPERATION,
  TWINS,
} from "./twins.ts";

export {
  // The minted-actor-id format, shared with the second runtime for the same
  // reason `isFreshAuthorization` is: a host reads `a-1001` off a receipt and
  // keeps it, so two implementations that disagreed about the next number, or
  // about whether `a-01001` is a serial, would hand one organization two
  // rosters. The adapter-local validators stay local; a format a caller
  // stores does not.
  ACTOR_SERIAL_FLOOR,
  actorSerialId,
  actorSerialOf,
  advancedActorSerial,
  derivedActorSerial,
  mintActorSerial,
} from "./serial.ts";

export { createInMemoryAuthority } from "./engine.ts";
export { assembleAccessClaims } from "./claims.ts";
export type { AccessClaimsInput, AuthenticationFacts } from "./claims.ts";
export {
  // The fresh-mode kind rule, shared with the second runtime: its command
  // gate asks the same question the portable gates do, and a copied
  // two-kind literal is a control that drifts — it drifted once on the
  // portable side already (src/authority/internal.ts).
  isFreshAuthorization,
  // The digest primitive both receipt gates hash their spend ids with, the
  // way both sign with `canonicalJson`: one rule across runtimes, not two
  // implementations that agree by accident.
  sha256Hex,
} from "./internal.ts";
export type {
  ClockLike,
  InMemoryAuthorityConfig,
  InMemoryAuthorityHandle,
  SignerLike,
  VerificationKeyMaterial,
} from "./engine.ts";

export type {
  AccessEnvelopeClaimsV1,
  ActorId,
  EpochSeconds,
  Failed,
  Failure,
  FreshReceiptClaimsV1,
  GrantTarget,
  FailureKind,
  IdempotencyKey,
  IssuerInterfaceVersion,
  JsonValue,
  OperationId,
  OrganizationId,
  ParsedFreshReceipt,
  RefreshHandle,
  RefreshHandleOutcome,
  SiteBinding,
  SiteId,
  SignedAccessEnvelope,
  SignedFreshReceipt,
  TeamId,
  Unbranded,
} from "../contract.ts";
export {
  ACCESS_ENVELOPE_FORMAT,
  ACCESS_ENVELOPE_VERSION,
  actorId,
  canonicalJson,
  epochSeconds,
  // The receipt format, its parser, and its claims travel to any runtime that
  // mints or verifies one. A second runtime implements the same normative
  // interface, so the marker and the parser are shared rather than restated —
  // the format marker is the only thing keeping a receipt and an envelope out
  // of each other's verifier (specs/authority.md A18).
  FRESH_RECEIPT_FORMAT,
  FRESH_RECEIPT_VERSION,
  isFailed,
  operationId,
  organizationId,
  parseFreshReceipt,
  siteId,
  teamId,
} from "../contract.ts";
