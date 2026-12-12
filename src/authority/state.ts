// The two coordinators' state shapes and the pure helpers they share.
//
// The in-memory engine is one process, so the organization coordinator and
// the operation coordinator hold their facts in two maps but can read each
// other for the checks the reference world does locally. The types make the
// ownership explicit: actors, principal links, invitations, and org audits
// are organization-side; sites, teams, grants, policy, refresh records,
// access requests, and op audits are operation-side. Participation is the
// one fact both sides carry, by design — the two halves meet at the model's
// transition function.
//
// Everything here is pure: no clock, signer, or storage. The coordinators
// supply those.

import {
  canonicalJson,
  type ActorId,
  type EpochSeconds,
  type IdempotencyKey,
  type JsonValue,
  type OperationId,
  type OrganizationId,
  type SiteId,
  type TeamId,
} from "../contract.ts";
import {
  applyParticipationEvent,
  type Grant,
  type Participation,
  type Snapshot,
} from "../model.ts";
import type { PolicyBundle } from "../policy.ts";
import type { AuthorityCommand, CommandResult } from "./types.ts";
import { fail, ok } from "./result.ts";

export interface AuditEvent {
  readonly at: EpochSeconds;
  readonly by: string;
  readonly fact: string;
}

export interface Claim {
  readonly payloadHash: string;
  readonly receiptApplied: boolean;
  /** The actor a `create-actor` under this key addressed. A claim records a
   * result, not only a hash, because a minted id is generated inside the act:
   * replaying the hash alone would tell a caller its retry was safe without
   * telling it which actor exists. Absent for every other command, and for a
   * claim written before the mint shipped — an explicit id is recoverable
   * from the payload, so the absence costs nothing. */
  readonly actorId?: string;
}

export interface OrgState {
  readonly organizationId: OrganizationId;
  readonly longName?: string;
  readonly shortName?: string;
  actors: { organizationId: OrganizationId; actorId: ActorId; displayName?: string; disabled?: boolean }[];
  /** The next actor serial this organization will mint. Coordinator state,
   * never model state: a `Snapshot` does not carry it, so no decision and no
   * verifier can see the mint. Monotonic — a number below it is retired,
   * whether its actor was disabled or never created at all. */
  nextActorSerial: number;
  /** Administrator standing, seeded at bootstrap and changed only by the
   * organization's own appoint/retire commands. */
  admins: ActorId[];
  /** Org-side invitations received from operations, by invitation id. */
  invitations: Map<string, { operationId: OperationId; status: "pending" | "accepted" }>;
  audit: AuditEvent[];
  claims: Map<IdempotencyKey, Claim>;
  activationRequests: ActivationRequest[];
}

export interface ActivationRequest {
  readonly requestId: string;
  readonly organizationId: OrganizationId;
  readonly actorId: ActorId;
  readonly secretHash: string;
  readonly issuedAt: EpochSeconds;
  readonly expiresAt: EpochSeconds;
  consumedAt?: EpochSeconds;
  revokedAt?: EpochSeconds;
}

export interface RefreshRecord {
  readonly handleHash: string;
  readonly operationId: OperationId;
  readonly organizationId: OrganizationId;
  readonly actorId: ActorId;
  /** The authentication facts of the issuing evidence; every refresh of
   * this handle chain re-issues them unchanged. */
  readonly amr?: readonly string[];
  readonly authTime?: number;
  revoked: boolean;
  superseded: boolean;
}

export interface OpState {
  readonly operationId: OperationId;
  readonly longName?: string;
  readonly shortName?: string;
  readonly slug?: string;
  readonly bounded?: boolean;
  policy: PolicyBundle;
  sites: {
    siteId: SiteId;
    operationId: OperationId;
    longName?: string;
    shortName?: string;
    path?: string;
    aliases: readonly string[];
  }[];
  teams: {
    teamId: TeamId;
    siteId: SiteId;
    organizationId: OrganizationId;
    longName?: string;
    shortName?: string;
    /** Only `active` teams enter a snapshot; pending and retired stay in
     * operation state for audit, idempotency, and id-reuse refusal. */
    status: "pending" | "active" | "retired";
  }[];
  grants: Grant[];
  participations: Participation[];
  /** Op-side invitation records, by invitation id. */
  invitations: Map<string, { organizationId: OrganizationId; status: "invited" | "accepted" }>;
  refreshRecords: RefreshRecord[];
  accessRequests: { requestId: string; organizationId: OrganizationId; actorId: ActorId; note?: string }[];
  audit: AuditEvent[];
  claims: Map<IdempotencyKey, Claim>;
}

/** One message between the coordinators, as a discriminated union: each
 * kind carries exactly the fields its delivery reads, so an incomplete
 * variant — an actor-disabled message with no actor identifiers, which
 * delivery would consume without revoking the intended refresh records —
 * cannot be constructed in checked code. */
export type OutboxMessage =
  | {
    readonly id: string;
    readonly target: string;
    readonly kind: "invitation";
    readonly invitationId: string;
    readonly operationId: OperationId;
    readonly organizationId: OrganizationId;
  }
  | {
    readonly id: string;
    readonly target: string;
    readonly kind: "acceptance";
    readonly invitationId: string;
    readonly operationId: OperationId;
    readonly organizationId: OrganizationId;
  }
  | {
    readonly id: string;
    readonly target: string;
    readonly kind: "actor-disabled";
    readonly operationId: OperationId;
    readonly organizationId: OrganizationId;
    readonly actorId: ActorId;
  }
  | {
    readonly id: string;
    readonly target: string;
    readonly kind: "actor-unlinked";
    readonly operationId: OperationId;
    readonly organizationId: OrganizationId;
    readonly actorId: ActorId;
  };

/** A resolved caller, after evidence or envelope verification. */
export interface Principal {
  readonly organizationId: OrganizationId;
  readonly actorId: ActorId;
  readonly adminOfOperation: boolean;
  readonly adminOfOrganization: boolean;
}

/** The shape both coordinators' command surfaces expose. The engine gates a
 * call (version, delivery, principal resolution) before handing it to the
 * coordinator that owns the act; the coordinator owns authorization,
 * idempotency, and the mutation. One shape means a handler can move between
 * coordinators without changing the dispatch. */
export type CommandHandler = (input: AuthorityCommand, principal: Principal) => CommandResult;

export interface PrincipalLink {
  readonly organizationId: OrganizationId;
  readonly actorId: ActorId;
}

/** The principal-link key: the (provider, subject) pair encoded as JSON, so
 * no split of the two strings can collide with another — ":" concatenation
 * made `"a:b"/"c"` and `"a"/"b:c"` the same link. */
export const principalKey = (provider: string, subject: string): string => JSON.stringify([provider, subject]);

/** Assemble one operation's view. Every list is copied: the snapshot is a
 * caller's to hold and mutate, and a shared array would make engine state
 * the caller's to corrupt. `readonly` on the type says the same thing; this
 * is the runtime half. */
export const snapshotOf = (
  ops: ReadonlyMap<OperationId, OpState>,
  orgs: ReadonlyMap<OrganizationId, OrgState>,
  operationId: OperationId,
): Snapshot | undefined => {
  const op = ops.get(operationId);
  if (op === undefined) return undefined;
  return {
    organizations: [...orgs.values()].map((org) => ({
      organizationId: org.organizationId,
      ...(org.longName !== undefined ? { longName: org.longName } : {}),
      ...(org.shortName !== undefined ? { shortName: org.shortName } : {}),
    })),
    actors: [...orgs.values()].flatMap((org) => org.actors.map((actor) => ({ ...actor }))),
    operations: [...ops.values()].map((o) => ({
      operationId: o.operationId,
      ...(o.longName !== undefined ? { longName: o.longName } : {}),
      ...(o.shortName !== undefined ? { shortName: o.shortName } : {}),
      ...(o.slug !== undefined ? { slug: o.slug } : {}),
      ...(o.bounded !== undefined ? { bounded: o.bounded } : {}),
    })),
    // Egress ownership: every nested object is copied, not shared — a
    // caller that assigns a readonly grant to a mutable structural type and
    // flips `revoked` reaches its own copy, never engine state. The arrays
    // of flat rows (actors, teams) were already fresh objects; the sites,
    // grants, and participations below were shared until this copy
    // (plans/type_safety.md slice 2).
    sites: op.sites.map((s) => ({ ...s, aliases: [...s.aliases] })),
    teams: op.teams
      .filter((team) => team.status === "active")
      .map((team) => ({
        teamId: team.teamId,
        siteId: team.siteId,
        organizationId: team.organizationId,
        ...(team.longName !== undefined ? { longName: team.longName } : {}),
        ...(team.shortName !== undefined ? { shortName: team.shortName } : {}),
      })),
    grants: op.grants.map((g) => ({ ...g, target: { ...g.target } })),
    participations: op.participations.map((p) => ({ ...p })),
  };
};

export const payloadHash = (command: AuthorityCommand): string => {
  const { idempotencyKey: _k, authorization: _a, ...rest } = command;
  return canonicalJson(rest as JsonValue);
};

/** A retry claims its earlier result; the same key with a different payload
 * is a misuse, not a retry. Checking is pure — the claim is committed with
 * the mutation it guards, so a denied command never poisons its key. */
export const checkClaim = (
  claims: Map<IdempotencyKey, Claim>,
  command: AuthorityCommand,
): CommandResult | undefined => {
  const existing = claims.get(command.idempotencyKey);
  if (existing === undefined) return undefined;
  if (existing.payloadHash !== payloadHash(command)) {
    return fail("invalid-command", "idempotency key reused with a different payload");
  }
  // The recorded result, then the payload: a claim written before the mint
  // shipped has no stored id, and an explicit create's id is in the payload
  // it replayed. Reading the payload second is what makes the upgrade total
  // rather than leaving pre-upgrade keys replaying without an actor.
  const recorded = existing.actorId
    ?? (command.kind === "create-actor" ? command.actorId : undefined);
  return ok(command.idempotencyKey, false, recorded);
};

export const commitClaim = (
  claims: Map<IdempotencyKey, Claim>,
  command: AuthorityCommand,
  actorId?: string,
): void => {
  claims.set(command.idempotencyKey, {
    payloadHash: payloadHash(command),
    receiptApplied: true,
    ...(actorId !== undefined ? { actorId } : {}),
  });
};

/** Revoke one organization's participation through the state machine.
 *
 * Revoking twice is a safe retry rather than a failure: the state the caller
 * asked for is the state that holds, and a retry under a fresh idempotency
 * key must not read as an error. "Not participating" is a different thing
 * and stays a denial. Whether a repeat is idempotent is the adapter's
 * policy; that `revoked` never moves back is the model's, and
 * `applyParticipationEvent` is what enforces it. */
export const revokeParticipation = (
  op: OpState,
  organizationId: OrganizationId,
  by: "operation" | "organization",
): { ok: true } | { ok: false; problem: string } => {
  const current = op.participations.find(
    (p) => p.organizationId === organizationId && p.operationId === op.operationId,
  );
  if (current === undefined) return { ok: false, problem: "the organization is not participating" };
  if (current.status === "revoked") return { ok: true };
  const revoked = applyParticipationEvent(op.participations, organizationId, op.operationId, {
    kind: "revoke",
    by,
  });
  if (!revoked.ok) return revoked;
  op.participations = [...revoked.participations];
  return { ok: true };
};

export const revokeRefreshRecords = (
  op: OpState,
  organizationId: OrganizationId,
  actorId: ActorId,
): void => {
  for (const record of op.refreshRecords) {
    if (record.organizationId === organizationId && record.actorId === actorId) record.revoked = true;
  }
};
