import { type ActorId, type AuthorityInterfaceVersion, type OperationId, type OrganizationId, type SignedFreshReceipt, type Unbranded, type VerificationKeyMaterial } from "../contract.js";
import type { Snapshot } from "../model.js";
import { type Clock, type Signer } from "./internal.js";
import type { WorldFixture } from "./world.js";
import type { AuthorityRuntime, PrincipalEvidence, Failed } from "./types.js";
export type SignerLike = Signer;
export type ClockLike = Clock;
/** Administration is declared policy, never a hardcoded role title. The
 * host states which role titles administer an operation; those titles stay
 * configuration, and an operation with none has no administering role title
 * — administration then rests solely on holding a hat that carries one of
 * `configureActions`. Organization administrator standing is different: the
 * configured `orgAdmins` record seeds it at bootstrap, and the organization
 * then appoints and retires its own administrators through its commands. */
export interface InMemoryAuthorityConfig {
    readonly fixtures?: readonly WorldFixture[];
    /** Verified-principal links created at bootstrap: evidence resolution
     * never creates an actor or a link implicitly. */
    readonly principalLinks?: readonly {
        readonly provider: string;
        readonly subject: string;
        readonly organizationId: OrganizationId;
        readonly actorId: ActorId;
    }[];
    /** Defaults to the wall clock. Tests inject a fixed clock for
     * determinism; verifiers should pass `now` when the issuer's clock is
     * not the verifier's. */
    readonly clock?: ClockLike;
    /** Only Ed25519 is accepted for envelope v1. Defaults to a fresh Ed25519
     * key with a distinct id per engine. The in-memory engine is single-signer;
     * rotation is the Cloudflare runtime's concern (T6.4). */
    readonly signer?: SignerLike;
    readonly envelopeLifetimeSeconds?: number;
    /** How long a minted fresh receipt stands. Defaults to 300 seconds. */
    readonly freshReceiptLifetimeSeconds?: number;
    /** Defaults to 24 hours. */
    readonly activationLifetimeSeconds?: number;
    /** Test seam; production defaults to 128 cryptographic random bits. */
    readonly activationSecret?: () => string;
    /** Actions that confer site-configuration reach (default `["configure"]`). */
    readonly configureActions?: readonly string[];
    readonly adminRoles?: Readonly<Record<OperationId, readonly string[]>>;
    /** Seeds organization administrator standing at bootstrap. It names actors
     * the fixtures already declare, and it is not a live writer: the
     * organization's appoint/retire commands own standing afterwards. */
    readonly orgAdmins?: Readonly<Record<OrganizationId, readonly ActorId[]>>;
    /** Fault injection: the first N outbox deliveries fail and stay pending. */
    readonly transportFailures?: number;
}
export type { VerificationKeyMaterial } from "../contract.js";
/** What a verifier states when it mints: the operation it verified at, the
 * principal evidence it *itself* proved, and the authentication facts that
 * proof established.
 *
 * This is not on `AuthorityRuntime` and must not be. A receipt means the
 * issuer verified this principal just now, which holds only when the minter
 * is the verifier; a mint reachable by a host would be a receipt-minting
 * oracle, signing host assertions into issuer signatures
 * (plans/fresh_evidence_receipt.md). It sits beside `runtime` with
 * `drainOutbox` and `snapshotOf` — affordances of the in-memory adapter,
 * which is a reference and a test seam rather than a host boundary. In the
 * Cloudflare runtime the equivalent is module-private and called only by the
 * two sites that verify: the WebAuthn assertion and the provider exchange. */
export interface MintFreshReceiptInput {
    readonly interfaceVersion: AuthorityInterfaceVersion;
    readonly operationId: Unbranded<OperationId>;
    readonly evidence: PrincipalEvidence;
}
export interface InMemoryAuthorityHandle {
    readonly runtime: AuthorityRuntime;
    /** Mint a single-use fresh-evidence receipt for a principal this caller
     * has verified. See `MintFreshReceiptInput` for why this is not a runtime
     * method. */
    mintFreshReceipt(input: MintFreshReceiptInput): Promise<SignedFreshReceipt | Failed>;
    /** The public verification key to distribute to verifiers before issuance. */
    verificationKey(): Promise<VerificationKeyMaterial>;
    /** Deliver pending outbox messages (retries included); returns delivered count. */
    drainOutbox(): Promise<number>;
    /** Messages still awaiting delivery — the visible partial state. */
    pendingOutbox(): number;
    /** Assemble the operation's current view as a model Snapshot. */
    snapshotOf(operationId: OperationId): Snapshot | undefined;
    /** The operation's pending access requests, copied — the administrator's
     * `admit` queue, each with the requester's note when one was sent. */
    accessRequestsOf(operationId: OperationId): readonly {
        requestId: string;
        organizationId: OrganizationId;
        actorId: ActorId;
        note?: string;
    }[];
    /** The organization's invitation inbox, by invitation id. */
    invitationsOf(organizationId: OrganizationId): ReadonlyMap<string, {
        operationId: OperationId;
        status: string;
    }>;
}
export declare const createInMemoryAuthority: (config?: InMemoryAuthorityConfig) => Promise<InMemoryAuthorityHandle>;
