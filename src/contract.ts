// The shared v1 vocabulary — identifiers, interface versions, the failure
// taxonomy, and the access-envelope contract.
//
// Both portable modules import from here and neither imports the other:
// authority fills an envelope, access verifies one, and this file is the
// shape they agree on (docs/authority_redesign.md § Access). It is pure data
// and pure functions, compiled with `types: []` alongside the core fence.
//
// Nothing here is re-exported from the v0.4 root (src/index.ts); it becomes
// public through the `org-hats/authority` and `org-hats/access` subpaths,
// whose names this specification pass settles.

// --- identifiers --------------------------------------------------------------

/**
 * v1 ids are caller-supplied and opaque — collision-resistant UUIDs in real
 * deployments. At runtime each is a plain string, so data stays open and
 * inspectable: the brand below is a compile-time phantom, erased entirely by
 * the compiler. `JSON.stringify` and `JSON.parse` see no difference, the
 * wire format is unchanged, and a stored id is still just text.
 *
 * What the brand buys is that a function expecting one of these cannot
 * silently accept another. The model's hot functions take three to five ids
 * positionally — `wearableGrants(snapshot, organizationId, actorId,
 * operationId)` — and with five aliases for `string` an argument-order slip
 * compiled clean.
 *
 * The consumer-facing surface keeps plain `string` id fields, spelled
 * `Unbranded<OrganizationId>` and so on so the kind stays readable: commands,
 * evidence, envelope claims, neutral access, and target references. A host
 * passes ids it read from its own records and must not need a constructor to
 * do it, and the wire format must not move. Each runtime converts at its own
 * command-handler seam, and `Unbranded` is also how data decoded from
 * storage or a fixture enters the domain.
 */
declare const brand: unique symbol;
type Branded<B extends string> = string & { readonly [brand]: B };

export type OrganizationId = Branded<"OrganizationId">;
export type ActorId = Branded<"ActorId">;
export type OperationId = Branded<"OperationId">;
export type SiteId = Branded<"SiteId">;
export type TeamId = Branded<"TeamId">;

/**
 * The same shape with plain-string ids: what hand-written data looks like
 * before it enters the domain. Derived from the branded types by a mapped
 * type, so it cannot drift from them the way a second hand-written shape
 * would.
 *
 * This is for data at a boundary — fixture snapshots, decoded storage rows,
 * a parsed request body — where writing a constructor call around every
 * literal would bury the structure the data exists to show. Coherence of
 * such data (does this organization id name a real organization?) is what
 * `invariantProblems` checks; the brand's job is the function boundaries,
 * where an argument-order slip would otherwise compile.
 */
export type Unbranded<T> = T extends Branded<string>
  ? string
  : T extends EpochSeconds
    ? number
    : T extends readonly (infer E)[]
      ? readonly Unbranded<E>[]
      : T extends object
        ? { readonly [K in keyof T]: Unbranded<T[K]> }
        : T;

/** The only way to make a branded id: a named, deliberate conversion at the
 * boundary where an opaque caller-supplied string becomes a domain id. */
export const organizationId = (raw: string): OrganizationId => raw as OrganizationId;
export const actorId = (raw: string): ActorId => raw as ActorId;
export const operationId = (raw: string): OperationId => raw as OperationId;
export const siteId = (raw: string): SiteId => raw as SiteId;
export const teamId = (raw: string): TeamId => raw as TeamId;

/** Seconds since the Unix epoch — never milliseconds. The one remaining
 * numeric mix-up with a real failure mode, so it carries the one remaining
 * numeric brand: code that expects an instant refuses a millisecond count
 * at compile time. Claims and public call inputs stay plain numbers
 * (`Unbranded<EpochSeconds>`); the brand lives on the internal clock seam
 * and the instants the engine and verifier reason about. Durations
 * (lifetimes, steps) are not instants and stay plain. */
export type EpochSeconds = number & { readonly [brand]: "EpochSeconds" };

/** The boundary conversion for the numeric brand, same rule as the ids:
 * one named, deliberate conversion — wherever a wall-clock or
 * caller-supplied number becomes an instant. Hosts never call this;
 * public inputs take plain numbers and the runtime converts. */
export const epochSeconds = (raw: number): EpochSeconds => raw as EpochSeconds;

/** What a grant reaches: one team, or a site and every team at it.
 *
 * Declared here beside `TargetRef` because it is target vocabulary both the
 * model and the command surface need. Exactly one of the two kinds, which is
 * the point: the pair of independent optionals it replaces could express
 * neither-or-both, so both runtimes carried matching runtime checks for a
 * state the type should have ruled out. */
export type GrantTarget =
  | { readonly kind: "team"; readonly teamId: TeamId }
  | { readonly kind: "site"; readonly siteId: SiteId };

/** Where an act lands. `operation` is the whole undertaking; `site` and
 * `team` narrow it. Hosts map their own records onto these — a report's
 * team, a page's site — and never widen a target the envelope did not name.
 *
 * Declared here because both portable modules need it and neither imports
 * the other: the model reaches a target through a grant, the access module
 * checks one against precomputed reach. It was written out twice,
 * identically, with nothing keeping the two in step if one gained a
 * variant. */
export type TargetRef =
  | { readonly kind: "operation" }
  | { readonly kind: "site"; readonly siteId: Unbranded<SiteId> }
  | { readonly kind: "team"; readonly teamId: Unbranded<TeamId> };

/** An idempotency key is derived from the caller's intent. Retrying a
 * command with the same key claims the original result rather than applying
 * twice; authority checks the payload matches the claim. */
export type IdempotencyKey = string;

/** An opaque refresh handle, hashed at rest by the issuer. Only authority
 * ever resolves one. */
export type RefreshHandle = string;

// --- the public seam, asserted ---------------------------------------------------
//
// Erased at compile time and free at runtime: these fail the build if an id
// on the consumer-facing surface ever becomes branded. A host passes ids it
// read from its own records, so every one of these must accept a plain
// `string` — that is what keeps branding an internal change rather than an
// interface change.

/** True only when a plain `string` is assignable to `T`. */
type AcceptsPlainString<T> = string extends T ? true : false;
export type AssertPlainId<T extends true> = T;

type _ClaimsAreAssignableFromStrings = AssertPlainId<
  AcceptsPlainString<AccessEnvelopeClaimsV1["operationId"]>
>;
type _ClaimsActorIsPlain = AssertPlainId<
  AcceptsPlainString<AccessEnvelopeClaimsV1["actor"]["organizationId"]>
>;
type _ClaimsTeamIdsArePlain = AssertPlainId<
  AcceptsPlainString<AccessEnvelopeClaimsV1["memberTeamIds"][number]>
>;
type _SiteBindingIsPlain = AssertPlainId<AcceptsPlainString<SiteBinding["siteId"]>>;
type _TargetRefIsPlain = AssertPlainId<
  AcceptsPlainString<Extract<TargetRef, { kind: "team" }>["teamId"]>
>;

// --- versions -----------------------------------------------------------------

/** The authority interface version. Every runtime call carries it, and a
 * mismatch is the `wrong-interface-version` failure, never a silent
 * reinterpretation. An envelope records it as provenance — which interface
 * issued the claims — but `verify` never gates reading on it: the envelope
 * outlives the call signatures that produced it, so a command-surface break
 * must not strand live sessions. The envelope's own version pair is what
 * gates. */
export const AUTHORITY_INTERFACE_VERSION = 4 as const;
export type AuthorityInterfaceVersion = typeof AUTHORITY_INTERFACE_VERSION;

/** The interface version as envelope claims record it: which runtime
 * interface issued them. Provenance, not a gate — `verify` never refuses a
 * live envelope over it, so the field is `number` rather than the
 * call-surface literal: a parsed envelope may carry a historical value
 * after the interface moves. Calls keep `AuthorityInterfaceVersion`. */
export type IssuerInterfaceVersion = number;

/** The envelope and claims format version. This, with the format marker and
 * the envelope's own `v`, is what `verify` gates reading on. It moves only
 * when the meaning of the claims changes, never for a command-surface
 * change. */
export const ACCESS_ENVELOPE_VERSION = 1 as const;
export const ACCESS_ENVELOPE_FORMAT = "org-hats.access" as const;

/** How deep a v1 claims payload may nest, leaf scalar included.
 *
 * Canonical bytes are an input to the signature check, so a verifier
 * canonicalizes claims it has not verified yet, and `canonicalJson` recurses.
 * Without a bound, a deeply nested payload is a stack overflow reachable with
 * nothing but a public key id and no valid signature.
 *
 * The number comes from the format, not from a runtime's stack: every
 * synthetic envelope nests to exactly 5 — the smallest and the largest, a 20x
 * spread in bytes — because depth is fixed by the closed claims shape while
 * breadth scales with an actor's reach. 8 keeps headroom so an additive
 * optional claim (E3) can nest without moving `ACCESS_ENVELOPE_VERSION`.
 * `tests/envelope-size.test.ts` pins the issued depth so a shape that grows
 * past the headroom fails there rather than at a verifier.
 *
 * Breadth is deliberately not bounded here: the authority legitimately issues
 * claims too large for a cookie, and the host refuses those at issuance
 * against its own budget. */
export const ACCESS_CLAIMS_MAX_DEPTH = 8;

/** The nesting depth of a value, leaf scalar included: `{ v: 1 }` is 2.
 *
 * The walk is iterative on an explicit stack. A recursive depth check would
 * overflow on exactly the input it exists to refuse, which is the defect
 * rather than the guard. */
export const accessClaimsDepth = (value: unknown): number => {
  let deepest = 0;
  const pending: { readonly node: unknown; readonly depth: number }[] = [{ node: value, depth: 1 }];
  while (pending.length > 0) {
    const next = pending.pop();
    if (next === undefined) break;
    const { node, depth } = next;
    if (depth > deepest) deepest = depth;
    if (typeof node !== "object" || node === null) continue;
    for (const child of Array.isArray(node) ? node : Object.values(node)) {
      pending.push({ node: child, depth: depth + 1 });
    }
  }
  return deepest;
};

// --- the closed failure taxonomy -------------------------------------------------
//
// One closed list covers the session and command surfaces. New failure kinds
// are interface-version changes; nothing may grow this list silently. The
// deploying host owns the product response to every kind — org-hats names
// the failure, never the page.
//
//   unavailable            the runtime could not be reached or is degraded
//   unauthenticated        the caller presented no usable authority
//   not-admitted           the actor is known but not admitted here
//   expired                an envelope or refresh handle passed its lifetime
//   wrong-interface-version  the caller's declared version is unsupported
//   wrong-binding          right proof, wrong operation or site
//   invalid-signature      envelope verification failed
//   invalid-command        the command failed validation before any commit
//   denied                 a valid command the policy refuses; `detail`
//                          carries the denial reason (core vocabulary)

export type FailureKind =
  | "unavailable"
  | "unauthenticated"
  | "not-admitted"
  | "expired"
  | "wrong-interface-version"
  | "wrong-binding"
  | "invalid-signature"
  | "invalid-command"
  | "denied";

export interface Failure {
  readonly kind: FailureKind;
  /** One sentence a host can show or log; for `denied`, the denial reason in
   * the core's vocabulary. */
  readonly detail?: string;
}

/** A session-surface failure, as a value — never an exception. Same closed
 * taxonomy as commands; the host owns the product response. */
export interface Failed {
  readonly failure: Failure;
}

/** Narrow a session result — `AccessIssue | Failed`, `Verified | Failed`,
 * `AuthorityContext | Failed` — to its failure arm. The session surface has
 * no `ok` discriminant; property presence is the discriminator, and this
 * names it once instead of every caller spelling the `in` check. Command
 * results keep their `ok` discriminant and do not use this. Narrowing a
 * typed union is all this does — it parses nothing. */
export const isFailed = <S extends object>(result: S | Failed): result is Failed =>
  "failure" in result;

// --- the access envelope ---------------------------------------------------------

/** A site the envelope admits, by permanent id and the aliases the operation
 * authority has made current. Aliases are routing decoration; ids resolve. */
export interface SiteBinding {
  readonly siteId: Unbranded<SiteId>;
  readonly aliases: readonly string[];
}

/**
 * The v1 claims — the compact facts a host needs for local decisions and
 * nothing else (docs/envelope.md is the format contract):
 *
 * - `readableOrganizationIds` / `readableTeamIds` are precomputed by the
 *   issuer under the active policy bundle; a verifier never rebuilds reach;
 * - `hat` is the selected, worn hat: its role's actions and where it reaches;
 * - `memberTeamIds` supports site-local views without a grant query; neutral
 *   access exposes it as `teamReach()`.
 */
export interface AccessEnvelopeClaimsV1 {
  readonly v: typeof ACCESS_ENVELOPE_VERSION;
  readonly interfaceVersion: IssuerInterfaceVersion;
  readonly operationId: Unbranded<OperationId>;
  readonly actor: {
    readonly organizationId: Unbranded<OrganizationId>;
    readonly actorId: Unbranded<ActorId>;
  };
  readonly hat: {
    readonly role: string;
    readonly actions: readonly string[];
    readonly teamIds: readonly Unbranded<TeamId>[];
    readonly siteIds: readonly Unbranded<SiteId>[];
  };
  readonly memberTeamIds: readonly Unbranded<TeamId>[];
  readonly sites: readonly SiteBinding[];
  readonly readableOrganizationIds: readonly Unbranded<OrganizationId>[];
  readonly readableTeamIds: readonly Unbranded<TeamId>[];
  readonly configurableSiteIds: readonly Unbranded<SiteId>[];
  /** Epoch seconds. `exp` bounds the revocation window. */
  readonly iat: number;
  readonly exp: number;
  /** Authentication method references (RFC 8176), opaque host/IdP
   * vocabulary copied from the principal evidence at issuance and preserved
   * through refresh. Authority never interprets the values; absent means
   * the issuing evidence carried none. */
  readonly amr?: readonly string[];
  /** Epoch seconds of the authentication event the `amr` describes — the
   * OIDC `auth_time` claim name, carried verbatim. Preserved through
   * refresh, unlike `iat`, which describes this envelope; absent means the
   * issuing evidence carried none. */
  readonly auth_time?: number;
}

/** The public half of a signing key, as an operator distributes it. The
 * private key never leaves the issuer. */
export interface VerificationKeyMaterial {
  readonly keyId: string;
  readonly algorithm: string;
  /** Standard base64 raw public bytes. */
  readonly publicKey: string;
}

/** The signed envelope as it travels: opaque to product code, verified by the
 * access module. The signature is unpadded base64url Ed25519 over the UTF-8
 * bytes of `canonicalJson(claims)`, with `keyId` naming the signing key. */
export interface SignedAccessEnvelope {
  readonly format: typeof ACCESS_ENVELOPE_FORMAT;
  readonly v: typeof ACCESS_ENVELOPE_VERSION;
  readonly keyId: string;
  readonly claims: AccessEnvelopeClaimsV1;
  readonly signature: string;
}

// --- fresh-evidence receipts ---------------------------------------------------
//
// A receipt is the runtime's own statement that it verified a principal just
// now. It exists because `fresh-evidence` carries a `PrincipalEvidence` the
// host fills in and nothing proves: authority resolves the principal link
// behind `(provider, subject)` and never checks that any ceremony occurred,
// so a host that can reach the authority can authorize any fresh-mode
// command for any linked subject. The receipt moves that claim from the
// host's assertion to the issuer's signature
// (plans/fresh_evidence_receipt.md).
//
// Its format marker is distinct from the envelope's and the claims carry no
// reach, so neither verifier can be fed the other's payload: an envelope
// grants access and a receipt authorizes one act, and a value that did both
// would be a session that never expires.

/** The receipt format and claims version, moving only when the meaning of
 * the claims changes. Separate from the envelope's pair on purpose: the two
 * payloads are signed with the same key and must stay mutually
 * unparseable. */
export const FRESH_RECEIPT_VERSION = 1 as const;
export const FRESH_RECEIPT_FORMAT = "org-hats.fresh" as const;

/** What the issuer attests: this principal proved itself at this operation
 * at `iat`, and the attestation is spent once or expires at `exp`.
 *
 * There is no hat, no reach, and no team here. A receipt authorizes an act;
 * it never admits anyone to anything. */
export interface FreshReceiptClaimsV1 {
  readonly v: typeof FRESH_RECEIPT_VERSION;
  readonly interfaceVersion: IssuerInterfaceVersion;
  readonly operationId: Unbranded<OperationId>;
  readonly principal: {
    readonly organizationId: Unbranded<OrganizationId>;
    readonly actorId: Unbranded<ActorId>;
  };
  /** Single-use id. The issuer stores its digest, never the receipt, and a
   * second presentation is refused on the stored digest — the same shape
   * `RefreshRecord` uses for handles. */
  readonly jti: string;
  /** Epoch seconds. `iat` is when the issuer verified the principal, not
   * when the host asked; `exp` is the issuer's own bound on freshness, so
   * "fresh" stops meaning whatever `authTime` a caller supplied. */
  readonly iat: number;
  readonly exp: number;
  /** Authentication method references (RFC 8176) as the verifying producer
   * stated them, copied verbatim and never interpreted. A step-up consumer
   * reads these to tell presence from verification. */
  readonly amr?: readonly string[];
}

/** The signed receipt as it travels: opaque to the host, which forwards it
 * and cannot forge it. Unpadded base64url Ed25519 over the UTF-8 bytes of
 * `canonicalJson(claims)`, with `keyId` naming the signing key. */
export interface SignedFreshReceipt {
  readonly format: typeof FRESH_RECEIPT_FORMAT;
  readonly v: typeof FRESH_RECEIPT_VERSION;
  readonly keyId: string;
  readonly claims: FreshReceiptClaimsV1;
  readonly signature: string;
}

/** A signed envelope that has passed the gate: the verifier, the context, and
 * command authorization all read these three fields and never the input they
 * came from. */
export interface ParsedAccessEnvelope {
  readonly keyId: string;
  readonly signature: string;
  readonly claims: AccessEnvelopeClaimsV1;
}

const isRecordLike = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStringArray = (value: unknown): boolean =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");

/** The complete required shape of v1 claims, checked before the claims can
 * wear the type. A correctly signed envelope whose issuer supplied
 * `{v: 1, exp: 200}` is not an attack — the signature is real — but it was
 * never a readable claims object, and handing it to `verify` as one moved
 * the failure from this gate to an accessor that threw. Optional claims
 * (`amr`, `auth_time`) and unknown additive claims (E3) are exempt: only the
 * fields every v1 reader depends on are required. Types are checked, not
 * values: id spellings and roster membership stay the issuer's to mean. */
const accessClaimsShapeFailure = (claims: object): Failure | undefined => {
  const record = claims as Record<string, unknown>;
  if (typeof record.interfaceVersion !== "number" || !Number.isInteger(record.interfaceVersion)) {
    return { kind: "unauthenticated", detail: "the claims carry no interface version" };
  }
  if (typeof record.operationId !== "string") {
    return { kind: "unauthenticated", detail: "the claims carry no operation id" };
  }
  const actor = record.actor;
  if (
    !isRecordLike(actor) ||
    typeof actor.organizationId !== "string" ||
    typeof actor.actorId !== "string"
  ) {
    return { kind: "unauthenticated", detail: "the claims carry no actor binding" };
  }
  const hat = record.hat;
  if (
    !isRecordLike(hat) ||
    typeof hat.role !== "string" ||
    !isStringArray(hat.actions) ||
    !isStringArray(hat.teamIds) ||
    !isStringArray(hat.siteIds)
  ) {
    return { kind: "unauthenticated", detail: "the claims carry no worn hat" };
  }
  if (
    !isStringArray(record.memberTeamIds) ||
    !isStringArray(record.readableOrganizationIds) ||
    !isStringArray(record.readableTeamIds) ||
    !isStringArray(record.configurableSiteIds)
  ) {
    return { kind: "unauthenticated", detail: "the claims carry incomplete reach facts" };
  }
  if (
    !Array.isArray(record.sites) ||
    !record.sites.every(
      (site) =>
        isRecordLike(site) &&
        typeof site.siteId === "string" &&
        isStringArray(site.aliases),
    )
  ) {
    return { kind: "unauthenticated", detail: "the claims carry no site bindings" };
  }
  if (typeof record.iat !== "number" || !Number.isFinite(record.iat)) {
    return { kind: "unauthenticated", detail: "the claims carry no finite issued-at" };
  }
  return undefined;
};

/** The envelope gate shared by the verifier and the runtime's command and
 * context authorization. The format marker, the envelope's own version, and
 * the claims' version must agree before a signature is trusted or claims are
 * read. The claims' `interfaceVersion` is provenance and is deliberately not
 * checked here.
 *
 * It returns the parsed envelope rather than a verdict about one, so the
 * obligation to gate before reading is discharged by the only expression that
 * yields a claim. A caller that reads `envelope.claims` directly is working
 * around the gate; it read claims one statement before the gate once, and
 * returning the value is what makes the mistake unnatural rather than merely
 * forbidden. E4 is the statement a reimplementation inherits; this is the
 * shape that holds for this one. */
export const parseAccessEnvelope = (envelope: unknown): ParsedAccessEnvelope | Failure => {
  // The parameter is `unknown` because the envelope is untrusted input: a host
  // decodes it from a cookie or a request body, and the declared type is erased
  // before it arrives. This gate is the only thing between that input and a
  // field read, so it owns the structural checks too — a non-object envelope or
  // an absent claims payload is a closed failure here, never an exception out
  // of a caller that promised a failure as a value.
  // Structure first, and it is `unauthenticated`, not a version disagreement:
  // a non-object envelope declares no version, so the caller presented no
  // usable authority. Only something recognizable as an envelope can disagree
  // with us about a version. The distinction is what a host shows a person
  // whose bearer cookie was truncated — clear it and sign in again, not a 500.
  if (typeof envelope !== "object" || envelope === null || Array.isArray(envelope)) {
    return { kind: "unauthenticated", detail: "not a readable access envelope" };
  }
  const candidate = envelope as { readonly format?: unknown; readonly v?: unknown; readonly claims?: unknown };
  if (candidate.format !== ACCESS_ENVELOPE_FORMAT) {
    return { kind: "wrong-interface-version", detail: "not a recognized access envelope" };
  }
  if (candidate.v !== ACCESS_ENVELOPE_VERSION) {
    return { kind: "wrong-interface-version", detail: "unrecognized envelope version" };
  }
  const claims = candidate.claims;
  if (typeof claims !== "object" || claims === null || Array.isArray(claims)) {
    return { kind: "unauthenticated", detail: "the envelope carries no claims" };
  }
  if ((claims as { readonly v?: unknown }).v !== ACCESS_ENVELOPE_VERSION) {
    return { kind: "wrong-interface-version", detail: "envelope and claims disagree on the version" };
  }
  // Depth last, and before any caller canonicalizes: the version pair is two
  // comparisons, while this walks the payload. Over the bound the claims are
  // unreadable rather than a version we disagree about, so the answer is the
  // same `unauthenticated` as an envelope that was never an object.
  if (accessClaimsDepth(claims) > ACCESS_CLAIMS_MAX_DEPTH) {
    return { kind: "unauthenticated", detail: "the claims nest deeper than the format allows" };
  }
  // The carriage fields last, and for the same reason as the claims: an absent
  // `keyId` or `signature` used to fail closed only by accident downstream —
  // an unknown key id, or a decode that threw inside the Ed25519 key and was
  // caught there. Parsing them here makes the refusal the gate's own and names
  // it honestly: an envelope missing its signature is unreadable, not
  // mis-signed.
  const carriage = envelope as { readonly keyId?: unknown; readonly signature?: unknown };
  if (typeof carriage.keyId !== "string" || carriage.keyId.length === 0) {
    return { kind: "unauthenticated", detail: "the envelope names no key id" };
  }
  if (typeof carriage.signature !== "string" || carriage.signature.length === 0) {
    return { kind: "unauthenticated", detail: "the envelope carries no signature" };
  }
  // Comparing a clock with an absent or nonnumeric expiry can never bound
  // access. Parse its shape here; authentic, elapsed integer expiries remain
  // the verifier's `expired` decision after the signature check.
  const exp = (claims as { readonly exp?: unknown }).exp;
  if (typeof exp !== "number" || !Number.isInteger(exp)) {
    return { kind: "unauthenticated", detail: "the claims carry no finite whole-number expiry" };
  }
  const shape = accessClaimsShapeFailure(claims);
  if (shape !== undefined) return shape;
  return {
    keyId: carriage.keyId,
    signature: carriage.signature,
    claims: claims as AccessEnvelopeClaimsV1,
  };
};

/** A signed receipt that has passed its parse: the gate reads these three
 * fields and never the input they came from. */
export interface ParsedFreshReceipt {
  readonly keyId: string;
  readonly signature: string;
  readonly claims: FreshReceiptClaimsV1;
}

/** Parse an untrusted receipt. The parameter is `unknown` because a receipt
 * arrives from a host request body: a declared type is erased before it gets
 * here and would read as a guarantee it does not provide.
 *
 * The format marker is checked before anything else, which is what keeps a
 * receipt and an envelope from being fed to each other's verifier. Both are
 * signed with the same key, so marker confusion is the one failure a valid
 * signature would not catch. */
export const parseFreshReceipt = (receipt: unknown): ParsedFreshReceipt | Failure => {
  if (typeof receipt !== "object" || receipt === null || Array.isArray(receipt)) {
    return { kind: "unauthenticated", detail: "not a readable fresh receipt" };
  }
  const candidate = receipt as { readonly format?: unknown; readonly v?: unknown; readonly claims?: unknown };
  if (candidate.format !== FRESH_RECEIPT_FORMAT) {
    return { kind: "wrong-interface-version", detail: "not a recognized fresh receipt" };
  }
  if (candidate.v !== FRESH_RECEIPT_VERSION) {
    return { kind: "wrong-interface-version", detail: "unrecognized fresh receipt version" };
  }
  const claims = candidate.claims;
  if (typeof claims !== "object" || claims === null || Array.isArray(claims)) {
    return { kind: "unauthenticated", detail: "the receipt carries no claims" };
  }
  if ((claims as { readonly v?: unknown }).v !== FRESH_RECEIPT_VERSION) {
    return { kind: "wrong-interface-version", detail: "receipt and claims disagree on the version" };
  }
  const carriage = receipt as { readonly keyId?: unknown; readonly signature?: unknown };
  if (typeof carriage.keyId !== "string" || carriage.keyId.length === 0) {
    return { kind: "unauthenticated", detail: "the receipt names no key id" };
  }
  if (typeof carriage.signature !== "string" || carriage.signature.length === 0) {
    return { kind: "unauthenticated", detail: "the receipt carries no signature" };
  }
  const shape = claims as {
    readonly operationId?: unknown;
    readonly principal?: unknown;
    readonly jti?: unknown;
    readonly iat?: unknown;
    readonly exp?: unknown;
    readonly amr?: unknown;
  };
  if (typeof shape.operationId !== "string" || shape.operationId.length === 0) {
    return { kind: "unauthenticated", detail: "the receipt names no operation" };
  }
  // A receipt with no single-use id can never be spent, so an absent `jti`
  // is an unreadable receipt rather than a replayable one.
  if (typeof shape.jti !== "string" || shape.jti.length === 0) {
    return { kind: "unauthenticated", detail: "the receipt carries no single-use id" };
  }
  for (const [field, value] of [["iat", shape.iat], ["exp", shape.exp]] as const) {
    if (typeof value !== "number" || !Number.isInteger(value)) {
      return { kind: "unauthenticated", detail: `the receipt carries no finite whole-number ${field}` };
    }
  }
  const principal = shape.principal;
  if (typeof principal !== "object" || principal === null || Array.isArray(principal)) {
    return { kind: "unauthenticated", detail: "the receipt names no principal" };
  }
  const named = principal as { readonly organizationId?: unknown; readonly actorId?: unknown };
  if (typeof named.organizationId !== "string" || named.organizationId.length === 0) {
    return { kind: "unauthenticated", detail: "the receipt's principal names no organization" };
  }
  if (typeof named.actorId !== "string" || named.actorId.length === 0) {
    return { kind: "unauthenticated", detail: "the receipt's principal names no actor" };
  }
  if (shape.amr !== undefined) {
    if (!Array.isArray(shape.amr) || shape.amr.some((value) => typeof value !== "string")) {
      return { kind: "unauthenticated", detail: "the receipt's amr is not a list of strings" };
    }
  }
  // The claims are returned as a copy the caller cannot race. The gate
  // awaits the signature check with the claims in hand, and an in-process
  // caller that rewrote them mid-await would swap the principal the
  // signature covered. The envelope path snapshots for the same reason
  // (src/access/verify.ts); here the parser is the boundary, so every gate
  // — present and future — inherits the defense rather than restating it.
  // Structural rather than JSON round-trip: a hostile extra field a
  // JSON.stringify would throw on must not turn a closed refusal into an
  // exception.
  return {
    keyId: carriage.keyId,
    signature: carriage.signature,
    claims: claimsCopy(claims) as FreshReceiptClaimsV1,
  };
};

const claimsCopy = <T>(value: T): T => {
  if (Array.isArray(value)) return value.map((child: unknown) => claimsCopy(child)) as T;
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([name, child]) => [name, claimsCopy(child)]),
    ) as T;
  }
  return value;
};

/** What happened to the refresh handle alongside a new envelope. A host never
 * infers session state; the issuer states it. */
export type RefreshHandleOutcome =
  | { readonly kind: "kept" }
  | { readonly kind: "rotated"; readonly handle: RefreshHandle }
  | { readonly kind: "revoked" };

// --- canonical JSON -----------------------------------------------------------
//
// The encoding half of the envelope contract: object keys sorted, no
// whitespace, arrays in order, numbers and strings as JSON renders them.
// Both issuer and verifier use this function; a host that reimplements it
// gets it wrong the day the format changes.

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/** The one named conversion at the signing seam: structured claims become
 * the JSON model canonical serialization addresses. TypeScript cannot see
 * an interface as an index-signature record, so the cast is deliberate and
 * lives here rather than inline at every sign and verify. */
export const asJson = (value: unknown): JsonValue => value as JsonValue;

const isRecord = (value: JsonValue): value is { readonly [key: string]: JsonValue } =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const canonicalJson = (value: JsonValue): string => {
  if (isRecord(value)) {
    const keys = Object.keys(value).sort();
    const body = keys
      .map((key) => {
        // the key comes from the object itself, so the lookup cannot miss
        const inner: JsonValue = value[key] ?? null;
        return `${JSON.stringify(key)}:${canonicalJson(inner)}`;
      })
      .join(",");
    return `{${body}}`;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return JSON.stringify(value);
};

// --- byte codecs ------------------------------------------------------------------
//
// The signed bytes must be exact, so UTF-8 and base64 are owned, not
// borrowed from a platform: both issuer and verifier encode through these,
// and a host never reimplements them.

export const utf8 = (text: string): Uint8Array => {
  const bytes: number[] = [];
  for (const char of text) {
    const cp = char.codePointAt(0) ?? 0;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return Uint8Array.from(bytes);
};

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export const base64Encode = (bytes: Uint8Array): string => {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = i + 1 < bytes.length ? (bytes[i + 1] ?? 0) : 0;
    const b2 = i + 2 < bytes.length ? (bytes[i + 2] ?? 0) : 0;
    out += BASE64[b0 >> 2];
    out += BASE64[((b0 & 3) << 4) | (b1 >> 4)];
    out += i + 1 < bytes.length ? BASE64[((b1 & 15) << 2) | (b2 >> 6)] : "=";
    out += i + 2 < bytes.length ? BASE64[b2 & 63] : "=";
  }
  return out;
};

export const base64Decode = (text: string): Uint8Array => {
  const clean = text.replace(/=+$/, "");
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    const value = BASE64.indexOf(char);
    if (value < 0) throw new Error("invalid base64");
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 255);
    }
  }
  return Uint8Array.from(bytes);
};

/** Unpadded base64url (RFC 4648 §5), the signature and handle encoding —
 * safe in cookies and URLs without escaping. Public keys stay standard
 * base64 because they are configuration, not transport. */
export const base64UrlEncode = (bytes: Uint8Array): string =>
  base64Encode(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const base64UrlDecode = (text: string): Uint8Array =>
  base64Decode(text.replace(/-/g, "+").replace(/_/g, "/"));
