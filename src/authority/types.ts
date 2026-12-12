// The normative authority interface — the types every implementation (the
// in-memory adapter shipped beside this module, the Cloudflare reference
// runtime) and every consumer codes against. docs/authority_redesign.md
// § Authority is the charter; this file is the normative specification.
// Shapes are settled here, reviewed with the consumer, and hardened behind
// the interface; changes after the review gate are additive-only or
// re-reviewed.

import type {
  Failed,
  AccessEnvelopeClaimsV1,
  ActorId,
  GrantTarget,
  Unbranded,
  AuthorityInterfaceVersion,
  Failure,
  IdempotencyKey,
  OperationId,
  OrganizationId,
  RefreshHandle,
  RefreshHandleOutcome,
  SignedAccessEnvelope,
  SiteBinding,
  SiteId,
  TeamId,
} from "../contract.ts";

export { AUTHORITY_INTERFACE_VERSION } from "../contract.ts";

/** Typed, verified principal evidence — what an identity adapter (or a host
 * that verified evidence itself) supplies to authority. Authority resolves
 * the durable `(organizationId, actorId)` link behind it; evidence is never
 * a roster and no provider claim links two actors. Authentication remains
 * distinct from authority: this value never carries a hat, and resolving it
 * admits nobody. */
export interface PrincipalEvidence {
  /** The provider or adapter that vouched for the subject, e.g. an IdP id. */
  readonly provider: string;
  /** The subject unique at that provider. */
  readonly subject: string;
  /** Presentation only; authority never uses it to identify or link an
   * actor. */
  readonly displayName?: string;
  /** Authentication method references (RFC 8176) as the adapter verified
   * them — opaque values in the host's or IdP's vocabulary. Authority
   * copies them into the envelope claims and context and never interprets
   * them; step-up policy stays with the host. */
  readonly amr?: readonly string[];
  /** Epoch seconds of the authentication event the `amr` describes.
   * Distinct from envelope `iat`: refresh moves `iat` and preserves this. */
  readonly authTime?: number;
}

/** Every call carries the interface version it speaks. */
interface Versioned {
  readonly interfaceVersion: AuthorityInterfaceVersion;
}

/** Resolve evidence at an operation and issue access when the organization
 * actor is admitted and active. Issuance — not authentication — computes
 * reach under the active policy bundle and signs the envelope. */
export interface AccessFromEvidenceInput extends Versioned {
  readonly operationId: Unbranded<OperationId>;
  readonly evidence: PrincipalEvidence;
}

/** A new envelope plus the explicit refresh-handle outcome, together. */
export interface AccessIssue {
  readonly envelope: SignedAccessEnvelope;
  readonly refresh: RefreshHandleOutcome;
}

export interface RefreshInput extends Versioned {
  readonly operationId: Unbranded<OperationId>;
  readonly handle: RefreshHandle;
}

/** Mint a return-once activation secret for an existing, unlinked actor.
 * Retrying rotates the secret; this call intentionally has no idempotency
 * key because authority stores only its digest. */
export interface ActivationRequestInput extends Versioned {
  readonly organizationId: Unbranded<OrganizationId>;
  readonly actorId: Unbranded<ActorId>;
  readonly evidence: PrincipalEvidence;
}

/** A request authorized by a verifier-minted fresh-evidence receipt. The
 * claims name the already-linked administrator; `actorId` names the
 * pre-provisioned target. The receipt is `unknown` and parsed at the
 * boundary, so an unparsed value cannot be presented as a receipt. */
export interface ActivationRequestWithReceiptInput extends Versioned {
  readonly organizationId: Unbranded<OrganizationId>;
  readonly actorId: Unbranded<ActorId>;
  readonly receipt: unknown;
}

export interface ActivationRequestResult {
  readonly requestId: string;
  readonly secret: string;
  readonly expiresAt: number;
}

export interface ActivationInspectInput extends Versioned {
  readonly secret: string;
}

/** Deliberately reveals no actor, organization, or expiry metadata. */
export interface ActivationInspection {
  readonly usable: true;
}

export interface ActivationAcceptInput extends Versioned {
  readonly secret: string;
  readonly evidence: PrincipalEvidence;
}

export interface ActivationAcceptance {
  readonly applied: boolean;
  readonly actor: {
    readonly organizationId: Unbranded<OrganizationId>;
    readonly actorId: Unbranded<ActorId>;
  };
}

/** Presentation context for the signed-in actor, proven by a valid envelope.
 * Display names are presentation, not identity; ids resolve. */
export interface ContextRequest extends Versioned {
  readonly envelope: SignedAccessEnvelope;
}

/** The organization roster for the envelope's actor, proven by a valid
 * envelope and gated on organization-administrator standing: the actors
 * the organization owns, organization-wide, and the teams it fields in
 * the envelope's operation. A read, not a mutation — no fresh evidence. */
export interface RosterRequest extends Versioned {
  readonly envelope: SignedAccessEnvelope;
}

/** One organization actor. `displayName` is presentation only, the same
 * rule `update-actor` writes; `disabled` is the offboarding state. */
export interface RosterActorEntry {
  readonly actorId: string;
  readonly displayName?: string;
  readonly disabled: boolean;
}

/** One team the organization fields in the envelope's operation, with its
 * lifecycle status: a pending team awaits admission, a retired one is
 * tombstoned, and only an active team carries grants. */
export interface RosterTeamEntry {
  readonly teamId: string;
  readonly longName?: string;
  readonly shortName?: string;
  readonly status: "pending" | "active" | "retired";
}

export interface RosterRead {
  readonly organizationId: string;
  readonly actors: readonly RosterActorEntry[];
  readonly teams: readonly RosterTeamEntry[];
}

export interface HatSummary {
  readonly role: string;
  readonly actions: readonly string[];
  /** Where the hat reaches: exactly one team or one site. */
  readonly target: Unbranded<GrantTarget>;
  readonly primary: boolean;
  /** The grant's id: the addressing `select-hat` takes, so a host can
   * offer the switch the summary shows. */
  readonly grantId: string;
  /** The target's display name when the operation set one; absent when it
   * did not, never a fallback to the id, so a host decides what to show.
   * A target is a team or a site, so this carries a team's `displayName` or
   * a site's `longName`: the name is the genus over both, not the long half
   * of a site's pair, which is why it did not become `targetLongName`. */
  readonly targetDisplayName?: string;
}

export interface AuthorityContext {
  readonly actor: {
    readonly organizationId: Unbranded<OrganizationId>;
    readonly actorId: Unbranded<ActorId>;
    readonly displayName?: string;
  };
  readonly organizationLongName?: string;
  readonly operationId: Unbranded<OperationId>;
  readonly operationLongName?: string;
  readonly participation: "invited" | "accepted" | "active" | "revoked";
  readonly wearableHats: readonly HatSummary[];
  readonly selectedHat?: HatSummary;
  readonly sites: readonly SiteBinding[];
  /** Organization-administrator standing, live at the organization: a
   * presentation fact so a host can hide its administration surface.
   * It authorizes nothing — commands check standing at the handler — and
   * the envelope carries no standing claim (docs/authority_redesign.md
   * § Access). */
  readonly administrator: boolean;
  /** How the session's principal authenticated, as the issuing evidence
   * stated: the same opaque `amr` values and authentication timestamp the
   * envelope claims carry, absent when that evidence carried none. */
  readonly amr?: readonly string[];
  readonly authTime?: number;
}

// The ids across this interface are plain strings — `Unbranded<ActorId>` and
// so on, which resolves to `string` while keeping the kind readable. A host
// passes ids it read from its own records and must not need to import a
// constructor to do it; each runtime converts at its own command-handler
// seam (docs/authority_redesign.md, src/contract.ts).

// --- commands -----------------------------------------------------------------
//
// Typed discriminated unions; each body carries what the act needs, the
// shared envelope carries who authorizes it and the idempotency claim.

/** How a command is authorized. The three kinds are not interchangeable:
 * an envelope proves a session, `fresh-evidence` is the host's own
 * assertion that it just verified a principal, and `fresh-receipt` is the
 * issuer's signature over that same claim.
 *
 * `fresh-evidence` is retained for the migration and is the weaker of the
 * two fresh kinds: nothing in it is proven, because authority resolves the
 * principal link behind `(provider, subject)` and never checks that a
 * ceremony happened. A receipt is what the fresh-mode commands are moving
 * to (specs/authority.md A18); until both producers mint one,
 * "fresh" names two different trust levels and only this comment says so. */
export type CommandAuthorization =
  | { readonly kind: "access-envelope"; readonly envelope: SignedAccessEnvelope }
  | {
      readonly kind: "fresh-evidence";
      readonly evidence: PrincipalEvidence;
      readonly operationId: Unbranded<OperationId>;
    }
  | {
      readonly kind: "fresh-receipt";
      /** Declared `unknown` and narrowed by its parser at the handler: a
       * receipt crosses from untrusted JSON into a typed position, and a
       * declared type is erased at runtime and reads as a guarantee it does
       * not provide. "Typed but unparsed" is the shape of the bug. */
      readonly receipt: unknown;
    };

interface CommandShell extends Versioned {
  readonly idempotencyKey: IdempotencyKey;
  readonly authorization: CommandAuthorization;
}

export type ParticipationCommand =
  | { readonly kind: "participation-invite"; readonly operationId: Unbranded<OperationId>; readonly organizationId: Unbranded<OrganizationId> }
  /** The organization accepts its pending invitation for this operation. */
  | { readonly kind: "participation-accept"; readonly operationId: Unbranded<OperationId> }
  | { readonly kind: "participation-revoke"; readonly operationId: Unbranded<OperationId>; readonly organizationId: Unbranded<OrganizationId>; readonly by: "operation" | "organization" };

/** `admit` keeps an ignored `teamId` field from the pre-team shape: neither
 * runtime reads it, and team placement is the grant target plus
 * `request-team`/`admit-team`. Deprecated: remove it at the next interface
 * bump or with the consumer's explicit review. */
export type AdmissionCommand =
  | { readonly kind: "request-access"; readonly operationId: Unbranded<OperationId>; readonly evidence: PrincipalEvidence; readonly note?: string }
  | { readonly kind: "admit"; readonly operationId: Unbranded<OperationId>; readonly organizationId: Unbranded<OrganizationId>; readonly actorId: Unbranded<ActorId>; readonly teamId?: Unbranded<TeamId> };

export type GrantCommand =
  | {
      readonly kind: "grant-hat";
      readonly operationId: Unbranded<OperationId>;
      readonly organizationId: Unbranded<OrganizationId>;
      readonly actorId: Unbranded<ActorId>;
      readonly role: string;
      /** Exactly one team or one site — the type says so, so "neither" and
       * "both" are unrepresentable rather than runtime-checked twice. */
      readonly target: Unbranded<GrantTarget>;
      readonly primary?: boolean;
    }
  | { readonly kind: "revoke-grant"; readonly operationId: Unbranded<OperationId>; readonly grantId: string }
  | { readonly kind: "select-hat"; readonly operationId: Unbranded<OperationId>; readonly grantId: string };

export type TeamCommand =
  | {
      readonly kind: "request-team";
      readonly operationId: Unbranded<OperationId>;
      readonly organizationId: Unbranded<OrganizationId>;
      readonly teamId: Unbranded<TeamId>;
      readonly siteId: Unbranded<SiteId>;
      readonly longName?: string;
      readonly shortName?: string;
    }
  | { readonly kind: "admit-team"; readonly operationId: Unbranded<OperationId>; readonly teamId: Unbranded<TeamId> }
  /** Both labels are required, and `null` clears one. The pair is written in
   * one act because the consumer's editing surface is a full-form page that
   * submits every field: absent-meaning-unchanged would buy a field-scoped
   * client nobody has, and the remedy for concurrent editing it would want
   * is optimistic concurrency, which no command shape provides. A caller
   * that omits a field it did not mean to touch clears it. */
  | {
      readonly kind: "update-team";
      readonly operationId: Unbranded<OperationId>;
      readonly teamId: Unbranded<TeamId>;
      readonly longName: string | null;
      readonly shortName: string | null;
    }
  | { readonly kind: "retire-team"; readonly operationId: Unbranded<OperationId>; readonly teamId: Unbranded<TeamId> };

export type OrganizationCommand =
  | { readonly kind: "disable-actor"; readonly organizationId: Unbranded<OrganizationId>; readonly actorId: Unbranded<ActorId> }
  | { readonly kind: "unlink-principal"; readonly organizationId: Unbranded<OrganizationId>; readonly actorId: Unbranded<ActorId> }
  | { readonly kind: "revoke-activation"; readonly organizationId: Unbranded<OrganizationId>; readonly actorId: Unbranded<ActorId> }
  /** Omit `actorId` and the organization coordinator mints the next serial
   * for that organization (`a-1001`, `a-1002`, …), returning it on the
   * receipt. An explicit id is honoured exactly: opaque, scoped to this
   * organization, and never reinterpreted.
   *
   * The explicit path is an **interface-5 bridge; removed at 6**. It exists
   * so a consumer's deploy can follow the authority pin without a window in
   * which actor creation is broken, and no new caller should adopt it —
   * minting is the surface. */
  | { readonly kind: "create-actor"; readonly organizationId: Unbranded<OrganizationId>; readonly actorId?: Unbranded<ActorId>; readonly displayName?: string }
  /** `null` clears the display name; the field is required so a retry cannot
   * change shape between absent and null. */
  | { readonly kind: "update-actor"; readonly organizationId: Unbranded<OrganizationId>; readonly actorId: Unbranded<ActorId>; readonly displayName: string | null }
  | { readonly kind: "appoint-administrator"; readonly organizationId: Unbranded<OrganizationId>; readonly actorId: Unbranded<ActorId> }
  | { readonly kind: "retire-administrator"; readonly organizationId: Unbranded<OrganizationId>; readonly actorId: Unbranded<ActorId> };

export type AuthorityCommandBody =
  | ParticipationCommand
  | AdmissionCommand
  | GrantCommand
  | TeamCommand
  | OrganizationCommand;

/** A complete business act, validated as a whole before any adapter commits
 * it. */
export type AuthorityCommand = CommandShell & AuthorityCommandBody;

// The same seam assertion as `contract.ts`: a host must be able to build a
// command from ids it read from its own records, with no constructor
// imported. These are erased at compile time.
type AcceptsPlainString<T> = string extends T ? true : false;
type Assert<T extends true> = T;

type _GrantCommandIdsArePlain = Assert<
  AcceptsPlainString<Extract<GrantCommand, { kind: "grant-hat" }>["organizationId"]>
>;
type _GrantCommandTargetIsPlain = Assert<
  AcceptsPlainString<
    Extract<Extract<GrantCommand, { kind: "grant-hat" }>["target"], { kind: "team" }>["teamId"]
  >
>;
type _ParticipationCommandIsPlain = Assert<
  AcceptsPlainString<Extract<ParticipationCommand, { kind: "participation-invite" }>["operationId"]>
>;
type _AdmitCommandIsPlain = Assert<
  AcceptsPlainString<Extract<AdmissionCommand, { kind: "admit" }>["actorId"]>
>;
type _HatSummaryTargetIsPlain = Assert<
  AcceptsPlainString<Extract<HatSummary["target"], { kind: "site" }>["siteId"]>
>;
type _ContextIsPlain = Assert<AcceptsPlainString<AuthorityContext["operationId"]>>;

// Only the claims' provenance field is widened (`IssuerInterfaceVersion` in
// src/contract.ts); every call still speaks the *current* interface literal.
// Exactness, not assignability — `number` would satisfy an assignability
// check and silently widen every call.
type IsExact<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
  ? true
  : false;
type _CallsSpeakTheCurrentInterface = Assert<
  IsExact<AccessFromEvidenceInput["interfaceVersion"], AuthorityInterfaceVersion>
>;
type _CommandsSpeakTheCurrentInterface = Assert<
  IsExact<AuthorityCommand["interfaceVersion"], AuthorityInterfaceVersion>
>;

export interface CommandReceipt {
  readonly idempotencyKey: IdempotencyKey;
  /** `false` means the idempotency key claimed an earlier result: the
   * command was a safe retry, not a second application. */
  readonly applied: boolean;
  /** The actor a `create-actor` addressed — minted or explicit, on apply and
   * on replay alike. This is the one generated fact a receipt carries, and it
   * is why a claim records a result and not only a payload hash (A8): a
   * caller that lost the response can recover the id instead of stranding an
   * actor it cannot address, and a caller that minted can bind the new actor
   * without a second read. Absent for every other command. */
  readonly actorId?: Unbranded<ActorId>;
}

export type { Failed } from "../contract.ts";

export type CommandResult =
  | { readonly ok: true; readonly receipt: CommandReceipt }
  | { readonly ok: false; readonly failure: Failure };

/**
 * The external seam. Application callers receive use cases, not a grant
 * repository; implementors receive the same session, command, and activation
 * methods whether they are the in-memory adapter or the Cloudflare reference
 * runtime.
 */
export interface AuthorityRuntime {
  /** Verified evidence → organization actor, participation, wearable hats,
   * and a signed access envelope. */
  accessFromEvidence(input: AccessFromEvidenceInput): Promise<AccessIssue | Failed>;
  /** A new envelope plus the explicit handle outcome: kept, rotated,
   * revoked. Grant changes revoke affected refresh records in the same
   * commit. */
  refresh(input: RefreshInput): Promise<AccessIssue | Failed>;
  /** Presentation context for the envelope's actor. */
  context(input: ContextRequest): Promise<AuthorityContext | Failed>;
  /** The organization roster for the envelope's administrator: actors
   * organization-wide, teams in the envelope's operation. */
  roster(input: RosterRequest): Promise<RosterRead | Failed>;
  /** A typed, idempotent authority command. */
  command(input: AuthorityCommand): Promise<CommandResult>;
  /** Administrator-authorized return-once activation issuance. */
  activationRequest(input: ActivationRequestInput): Promise<ActivationRequestResult | Failed>;
  /** A request authorized by a fresh-evidence receipt; the claims name the
   * administrator, the body names the target. Additive: an older runtime
   * lacks the method rather than silently accepting host-asserted evidence. */
  activationRequestWithReceipt(input: ActivationRequestWithReceiptInput): Promise<ActivationRequestResult | Failed>;
  /** Non-consuming, metadata-free bearer-secret inspection. */
  activationInspect(input: ActivationInspectInput): Promise<ActivationInspection | Failed>;
  /** Atomically bind verified evidence and consume its activation. */
  activationAccept(input: ActivationAcceptInput): Promise<ActivationAcceptance | Failed>;
}
