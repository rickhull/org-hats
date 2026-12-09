import { type OperationId, type OrganizationId, type SignedFreshReceipt, type Unbranded } from "../contract.js";
import { type Snapshot } from "../model.js";
import { type Clock, type Signer } from "./internal.js";
import type { AccessFromEvidenceInput, AccessIssue, AuthorityCommand, AuthorityContext, CommandResult, ContextRequest, Failed, PrincipalEvidence, RefreshInput } from "./types.js";
import { type OpState, type OrgState, type OutboxMessage, type CommandHandler, type PrincipalLink } from "./state.js";
export interface OperationDeps {
    readonly orgs: Map<OrganizationId, OrgState>;
    readonly ops: Map<OperationId, OpState>;
    readonly principalLinks: Map<string, PrincipalLink>;
    readonly outbox: OutboxMessage[];
    readonly clock: Clock;
    readonly signer: Signer;
    readonly nextId: () => number;
    readonly lifetime: number;
    /** How long a minted fresh receipt stands. Short by intent: it authorizes
     * one act, so its window is the step-up's, not a session's. */
    readonly receiptLifetime: number;
    readonly configureActions: readonly string[];
    readonly snapshotOf: (operationId: OperationId) => Snapshot | undefined;
}
export interface OperationCoordinator {
    accessFromEvidence(input: AccessFromEvidenceInput): Promise<AccessIssue | Failed>;
    /** Mint a receipt for a principal the caller verified. Issuance lives
     * here beside envelope issuance; verification lives in the organization
     * coordinator beside the envelope gate, which is the same split. */
    mintFreshReceipt(input: {
        readonly operationId: Unbranded<OperationId>;
        readonly evidence: PrincipalEvidence;
    }): Promise<SignedFreshReceipt | Failed>;
    refresh(input: RefreshInput): Promise<AccessIssue | Failed>;
    context(input: ContextRequest): Promise<AuthorityContext | Failed>;
    requestAccess(input: AuthorityCommand): CommandResult;
    command: CommandHandler;
}
export declare const createOperationCoordinator: (deps: OperationDeps) => OperationCoordinator;
