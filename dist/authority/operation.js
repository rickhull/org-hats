// The operation coordinator: sites, teams, grants, policy, op-side
// participation, refresh records, access requests, and the operation's
// audit.
//
// It owns the session surface — issuance from evidence, refresh, and
// presentation context — and the acts the operation owns: inviting an
// organization, admitting an actor, granting and revoking hats, and
// choosing a primary hat.
//
// It reads the organization map for the two facts a decision needs locally:
// the actor exists and is not disabled. The reference world shares one
// process; the deployed shape projects those facts into the operation
// instead (docs/authority_redesign.md § State ownership).
import { ACCESS_ENVELOPE_FORMAT, ACCESS_ENVELOPE_VERSION, actorId, asJson, AUTHORITY_INTERFACE_VERSION, canonicalJson, FRESH_RECEIPT_FORMAT, FRESH_RECEIPT_VERSION, parseAccessEnvelope, isFailed, operationId, organizationId, siteId, teamId, } from "../contract.js";
import { applyParticipationEvent, firstByRank, wearableGrants, } from "../model.js";
import { actionsOf } from "../policy.js";
import { isFreshAuthorization, sha256Hex } from "./internal.js";
import { assembleAccessClaims, authenticationFactsOf } from "./claims.js";
import { checkClaim, commitClaim, principalKey, revokeParticipation, revokeRefreshRecords, } from "./state.js";
import { fail, ok } from "./result.js";
import { displayLabelFailure, identifierFailure } from "./validation.js";
export const createOperationCoordinator = (deps) => {
    const { orgs, ops, principalLinks, outbox, clock, signer, nextId, lifetime, receiptLifetime, configureActions, snapshotOf, } = deps;
    // --- issuance -----------------------------------------------------------------------
    const buildEnvelope = (op, organizationId, actorId, auth) => {
        const org = orgs.get(organizationId);
        const actor = org?.actors.find((a) => a.actorId === actorId);
        if (org === undefined || actor === undefined)
            return { kind: "unauthenticated" };
        if (actor.disabled)
            return { kind: "not-admitted", detail: "actor disabled" };
        const snapshot = snapshotOf(op.operationId);
        if (snapshot === undefined)
            return { kind: "wrong-binding" };
        return assembleAccessClaims({
            snapshot,
            policy: op.policy,
            operationId: op.operationId,
            organizationId,
            actorId,
            configureActions,
            envelopeLifetimeSeconds: lifetime,
            issuedAt: clock.now(),
            ...(auth !== undefined ? { auth } : {}),
        });
    };
    const issue = async (op, organizationId, actorId, auth) => {
        const claims = buildEnvelope(op, organizationId, actorId, auth);
        if ("kind" in claims)
            return { ok: false, failure: claims };
        const signature = await signer.sign(canonicalJson(asJson(claims)));
        const envelope = {
            format: ACCESS_ENVELOPE_FORMAT,
            v: ACCESS_ENVELOPE_VERSION,
            keyId: signer.keyId,
            claims,
            signature,
        };
        const handle = `rh-${nextId()}`;
        op.refreshRecords.push({
            handleHash: await sha256Hex(handle),
            operationId: op.operationId,
            organizationId,
            actorId,
            ...(auth?.amr !== undefined ? { amr: [...auth.amr] } : {}),
            ...(auth?.authTime !== undefined ? { authTime: auth.authTime } : {}),
            revoked: false,
            superseded: false,
        });
        return { envelope, refresh: { kind: "rotated", handle } };
    };
    // --- the session surface ------------------------------------------------------------
    const accessFromEvidence = async (input) => {
        // the seam: the request carries plain strings, `op.operationId` is
        // the domain id from here down
        const op = ops.get(operationId(input.operationId));
        if (op === undefined)
            return { failure: { kind: "wrong-binding", detail: "unknown operation" } };
        const link = principalLinks.get(principalKey(input.evidence.provider, input.evidence.subject));
        if (link === undefined) {
            return { failure: { kind: "unauthenticated", detail: "no principal link for this evidence" } };
        }
        const result = await issue(op, link.organizationId, link.actorId, authenticationFactsOf(input.evidence));
        return isFailed(result) ? { failure: result.failure } : result;
    };
    /** The receipt mint. The caller is the verifier — the WebAuthn assertion
     * or the provider exchange — and states which principal it proved. The
     * same admission checks issuance applies run here, so a receipt is never
     * minted for an actor who could not be issued an envelope: a disabled
     * actor cannot step up. */
    const mintFreshReceipt = async (input) => {
        const op = ops.get(operationId(input.operationId));
        if (op === undefined)
            return { failure: { kind: "wrong-binding", detail: "unknown operation" } };
        const link = principalLinks.get(principalKey(input.evidence.provider, input.evidence.subject));
        if (link === undefined) {
            return { failure: { kind: "unauthenticated", detail: "no principal link for this evidence" } };
        }
        const org = orgs.get(link.organizationId);
        const actor = org?.actors.find((a) => a.actorId === link.actorId);
        if (org === undefined || actor === undefined)
            return { failure: { kind: "unauthenticated" } };
        if (actor.disabled)
            return { failure: { kind: "not-admitted", detail: "actor disabled" } };
        const iat = clock.now();
        const claims = {
            v: FRESH_RECEIPT_VERSION,
            interfaceVersion: AUTHORITY_INTERFACE_VERSION,
            operationId: op.operationId,
            principal: { organizationId: link.organizationId, actorId: link.actorId },
            jti: `fr-${nextId()}`,
            iat,
            exp: iat + receiptLifetime,
            // The verifier's own facts, copied and never interpreted — the same
            // rule the envelope claims follow. A step-up consumer reads these to
            // tell presence from verification.
            ...(input.evidence.amr !== undefined ? { amr: [...input.evidence.amr] } : {}),
        };
        return {
            format: FRESH_RECEIPT_FORMAT,
            v: FRESH_RECEIPT_VERSION,
            keyId: signer.keyId,
            claims,
            signature: await signer.sign(canonicalJson(asJson(claims))),
        };
    };
    const refresh = async (input) => {
        const op = ops.get(operationId(input.operationId));
        if (op === undefined)
            return { failure: { kind: "wrong-binding", detail: "unknown operation" } };
        const hash = await sha256Hex(input.handle);
        const record = op.refreshRecords.find((r) => r.handleHash === hash);
        if (record === undefined)
            return { failure: { kind: "unauthenticated", detail: "unknown refresh handle" } };
        if (record.revoked)
            return { failure: { kind: "unauthenticated", detail: "refresh handle revoked" } };
        if (record.superseded)
            return { failure: { kind: "unauthenticated", detail: "refresh handle superseded" } };
        if (![...principalLinks.values()].some((link) => link.organizationId === record.organizationId && link.actorId === record.actorId)) {
            record.revoked = true;
            return { failure: { kind: "unauthenticated", detail: "actor has no principal link" } };
        }
        // Supersede before issue, deliberately: the handle was consumed by
        // this attempt, and if issuance then fails — the actor disabled, the
        // participation revoked — the old handle must not survive to be
        // refreshed again. One attempt, one handle; fail closed rather than
        // risk two live handles.
        record.superseded = true;
        // the authentication event, not the envelope, survives the chain
        const result = await issue(op, record.organizationId, record.actorId, authenticationFactsOf(record));
        return isFailed(result) ? { failure: result.failure } : result;
    };
    const context = async (input) => {
        const parsed = parseAccessEnvelope(input.envelope);
        if ("kind" in parsed)
            return { failure: parsed };
        const { signature, claims } = parsed;
        if (!(await signer.verify(canonicalJson(asJson(claims)), signature))) {
            return { failure: { kind: "invalid-signature" } };
        }
        if (clock.now() >= claims.exp)
            return { failure: { kind: "expired" } };
        const op = ops.get(operationId(claims.operationId));
        const snapshot = op !== undefined ? snapshotOf(op.operationId) : undefined;
        if (op === undefined || snapshot === undefined)
            return { failure: { kind: "wrong-binding" } };
        // the same seam, on the context path
        const organizationId_ = organizationId(claims.actor.organizationId);
        const actorId_ = actorId(claims.actor.actorId);
        const wearable = wearableGrants(snapshot, organizationId_, actorId_, op.operationId);
        const actor = orgs.get(organizationId_)?.actors.find((a) => a.actorId === actorId_);
        const orgName = orgs.get(organizationId_)?.longName;
        const participation = snapshot.participations.find((p) => p.organizationId === organizationId_);
        // the hat in force: the same ranking issuance used (primary, then
        // role, target, grant id). The envelope cannot name the worn grant, so
        // the context resolves it the way every default-hat chooser does —
        // never by a role match, which is arbitrary when two grants share a
        // role.
        const selected = firstByRank(wearable);
        // The target's display name is operation state a host would otherwise
        // need a round trip to read; absent when unset, never the id. A target is
        // a team or a site, so this reads either one's `longName` — the field
        // stays `targetDisplayName` because it names the genus over both, not the
        // long half of either pair. The short form is deliberately not composed
        // here: a host picks the half its slot can fit.
        const nameOf = (target) => target.kind === "team"
            ? snapshot.teams.find((t) => t.teamId === target.teamId)?.longName
            : snapshot.sites.find((s) => s.siteId === target.siteId)?.longName;
        // Presentation still may not invent an action list. A grant naming a
        // role the bundle dropped makes the context unanswerable, not empty.
        const hats = [];
        for (const g of wearable) {
            const role = actionsOf(op.policy, g.role);
            if (!role.found) {
                return { failure: { kind: "unavailable", detail: `the policy bundle no longer carries the role "${g.role}"` } };
            }
            const targetDisplayName = nameOf(g.target);
            hats.push({
                role: g.role,
                actions: [...role.actions],
                target: g.target,
                primary: g.primary === true,
                grantId: g.grantId,
                ...(targetDisplayName !== undefined ? { targetDisplayName } : {}),
            });
        }
        const selectedDisplayName = selected === undefined ? undefined : nameOf(selected.target);
        return {
            actor: {
                organizationId: organizationId_,
                actorId: actorId_,
                ...(actor?.displayName !== undefined ? { displayName: actor.displayName } : {}),
            },
            ...(orgName !== undefined ? { organizationLongName: orgName } : {}),
            operationId: op.operationId,
            ...(op.longName !== undefined ? { operationLongName: op.longName } : {}),
            participation: participation?.status ?? "revoked",
            // standing read live at the organization: presentation for hiding a
            // surface, never an authorization — the commands check at the handler
            administrator: orgs.get(organizationId_)?.admins.includes(actorId_) ?? false,
            wearableHats: hats,
            // absent when no wearable grant matches the envelope's hat: the
            // context cannot name a target it does not hold
            ...(selected === undefined
                ? {}
                : {
                    selectedHat: {
                        role: claims.hat.role,
                        actions: [...claims.hat.actions],
                        target: selected.target,
                        primary: selected.primary === true,
                        grantId: selected.grantId,
                        ...(selectedDisplayName !== undefined
                            ? { targetDisplayName: selectedDisplayName }
                            : {}),
                    },
                }),
            sites: [...claims.sites],
            ...(claims.amr !== undefined ? { amr: [...claims.amr] } : {}),
            ...(claims.auth_time !== undefined ? { authTime: claims.auth_time } : {}),
        };
    };
    // --- operation commands -------------------------------------------------------------
    /** request-access needs no administrator: the evidence is the request. */
    /** The operation-scoped preamble shared by the simple administered
     * commands. Owner, the fresh-mode team writes and select-hat keep their
     * own standing rules below; fresh mode is satisfied by either fresh
     * authorization kind (`isFreshAuthorization`). */
    const operationFor = (operation) => {
        const op = ops.get(operationId(operation));
        return op === undefined
            ? { failure: { kind: "wrong-binding", detail: "unknown operation" } }
            : op;
    };
    const operationAdmin = (operation, principal) => {
        const op = operationFor(operation);
        if ("failure" in op)
            return op;
        if (!principal.adminOfOperation) {
            return { failure: { kind: "denied", detail: "the caller does not administer this operation" } };
        }
        return op;
    };
    const requestAccess = (input) => {
        if (input.kind !== "request-access")
            return fail("invalid-command", "wrong coordinator");
        const op = ops.get(operationId(input.operationId));
        if (op === undefined)
            return fail("wrong-binding", "unknown operation");
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        const link = principalLinks.get(principalKey(input.evidence.provider, input.evidence.subject));
        if (link === undefined)
            return fail("unauthenticated", "no principal link for this evidence");
        commitClaim(op.claims, input);
        const requestId = `ar-${nextId()}`;
        op.accessRequests.push({
            requestId,
            organizationId: link.organizationId,
            actorId: link.actorId,
            ...(input.note !== undefined ? { note: input.note } : {}),
        });
        op.audit.push({
            at: clock.now(),
            by: `${link.organizationId}/${link.actorId}`,
            fact: `access request ${requestId}${input.note !== undefined ? `: ${input.note}` : ""}`,
        });
        return ok(input.idempotencyKey, true);
    };
    const invite = (input, principal) => {
        if (input.kind !== "participation-invite")
            return fail("invalid-command", "wrong coordinator");
        const op = operationFor(input.operationId);
        if ("failure" in op)
            return { ok: false, failure: op.failure };
        const org = orgs.get(organizationId(input.organizationId));
        if (org === undefined)
            return fail("wrong-binding", "unknown organization");
        if (!principal.adminOfOperation)
            return fail("denied", "the caller does not administer this operation");
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        const invitee = organizationId(input.organizationId);
        const invited = applyParticipationEvent(op.participations, invitee, op.operationId, { kind: "invite", by: "operation" });
        if (!invited.ok)
            return fail("denied", invited.problem);
        commitClaim(op.claims, input);
        const invitationId = `inv-${nextId()}`;
        op.invitations.set(invitationId, { organizationId: invitee, status: "invited" });
        op.participations = [...invited.participations];
        outbox.push({
            id: `ob-${nextId()}`, target: invitee,
            kind: "invitation", invitationId, operationId: op.operationId,
            organizationId: invitee,
        });
        op.audit.push({ at: clock.now(), by: `${principal.organizationId}/${principal.actorId}`, fact: `invitation ${invitationId} to ${input.organizationId}` });
        return ok(input.idempotencyKey, true);
    };
    const revokeOperationParticipation = (input, principal) => {
        if (input.kind !== "participation-revoke")
            return fail("invalid-command", "wrong coordinator");
        if (input.by !== "operation")
            return fail("invalid-command", "wrong coordinator");
        const op = operationAdmin(input.operationId, principal);
        if ("failure" in op)
            return { ok: false, failure: op.failure };
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        const revoked = revokeParticipation(op, organizationId(input.organizationId), "operation");
        if (!revoked.ok)
            return fail("denied", revoked.problem);
        commitClaim(op.claims, input);
        for (const record of op.refreshRecords) {
            if (record.organizationId === input.organizationId)
                record.revoked = true;
        }
        op.audit.push({ at: clock.now(), by: `${principal.organizationId}/${principal.actorId}`, fact: `participation ${input.organizationId} revoked` });
        return ok(input.idempotencyKey, true);
    };
    const admit = (input, principal) => {
        if (input.kind !== "admit")
            return fail("invalid-command", "wrong coordinator");
        const op = operationAdmin(input.operationId, principal);
        if ("failure" in op)
            return { ok: false, failure: op.failure };
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        const actor = orgs.get(organizationId(input.organizationId))?.actors.find((a) => a.actorId === input.actorId);
        if (actor === undefined)
            return fail("invalid-command", "unknown actor");
        commitClaim(op.claims, input);
        op.accessRequests = op.accessRequests.filter((r) => !(r.organizationId === input.organizationId && r.actorId === input.actorId));
        op.audit.push({ at: clock.now(), by: `${principal.organizationId}/${principal.actorId}`, fact: `admitted ${input.organizationId}/${input.actorId}` });
        return ok(input.idempotencyKey, true);
    };
    const grantHat = (input, principal) => {
        if (input.kind !== "grant-hat")
            return fail("invalid-command", "wrong coordinator");
        const op = operationAdmin(input.operationId, principal);
        if ("failure" in op)
            return { ok: false, failure: op.failure };
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        if (!actionsOf(op.policy, input.role).found)
            return fail("invalid-command", `unknown role "${input.role}"`);
        // A grant stands on an actor and a participation. Without these
        // two the command commits a grant `invariantProblems` would flag
        // live — "names an unknown actor", "has no participation to stand
        // on" — which is a snapshot the model says cannot exist.
        const granteeOrganization = organizationId(input.organizationId);
        const granteeActor = actorId(input.actorId);
        const grantee = orgs.get(granteeOrganization)?.actors.find((a) => a.actorId === granteeActor);
        if (grantee === undefined)
            return fail("invalid-command", "unknown actor");
        if (!op.participations.some((p) => p.organizationId === granteeOrganization && p.status === "active")) {
            return fail("denied", "the organization does not actively participate in this operation");
        }
        // What remains is existence. "Exactly one target" is no longer a
        // check: `GrantTarget` is a two-arm union, so neither-and-both are
        // unrepresentable, and the four guards this replaced — one pair
        // per runtime — are gone with them.
        const grantTarget = input.target.kind === "team"
            ? { kind: "team", teamId: teamId(input.target.teamId) }
            : { kind: "site", siteId: siteId(input.target.siteId) };
        if (grantTarget.kind === "team" &&
            !op.teams.some((t) => t.teamId === grantTarget.teamId && t.status === "active")) {
            return fail("invalid-command", "unknown team");
        }
        if (grantTarget.kind === "site" && !op.sites.some((s) => s.siteId === grantTarget.siteId)) {
            return fail("invalid-command", "unknown site");
        }
        commitClaim(op.claims, input);
        const grantId = `g-${nextId()}`;
        const grant = {
            grantId,
            operationId: op.operationId,
            organizationId: granteeOrganization,
            actorId: granteeActor,
            role: input.role,
            target: grantTarget,
            ...(input.primary === true ? { primary: true } : {}),
        };
        if (input.primary === true) {
            op.grants = op.grants.map((g) => {
                if (g.organizationId !== granteeOrganization || g.actorId !== granteeActor)
                    return g;
                const { primary: _dropped, ...rest } = g;
                return rest;
            });
        }
        op.grants.push(grant);
        op.audit.push({ at: clock.now(), by: `${principal.organizationId}/${principal.actorId}`, fact: `grant ${grantId} (${input.role}) to ${input.organizationId}/${input.actorId}` });
        return ok(input.idempotencyKey, true);
    };
    const revokeGrant = (input, principal) => {
        if (input.kind !== "revoke-grant")
            return fail("invalid-command", "wrong coordinator");
        const op = operationAdmin(input.operationId, principal);
        if ("failure" in op)
            return { ok: false, failure: op.failure };
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        const grant = op.grants.find((g) => g.grantId === input.grantId);
        if (grant === undefined)
            return fail("invalid-command", "unknown grant");
        commitClaim(op.claims, input);
        op.grants = op.grants.map((g) => (g.grantId === input.grantId ? { ...g, revoked: true } : g));
        revokeRefreshRecords(op, grant.organizationId, grant.actorId);
        op.audit.push({ at: clock.now(), by: `${principal.organizationId}/${principal.actorId}`, fact: `grant ${input.grantId} revoked; refresh records revoked` });
        return ok(input.idempotencyKey, true);
    };
    const selectHat = (input, principal) => {
        if (input.kind !== "select-hat")
            return fail("invalid-command", "wrong coordinator");
        const op = operationFor(input.operationId);
        if ("failure" in op)
            return { ok: false, failure: op.failure };
        const selectsOwn = op.grants.some((g) => g.grantId === input.grantId &&
            g.organizationId === principal.organizationId &&
            g.actorId === principal.actorId);
        if (!principal.adminOfOperation && !selectsOwn) {
            return fail("denied", "an actor selects their own hat or an administrator does");
        }
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        const grant = op.grants.find((g) => g.grantId === input.grantId);
        if (grant === undefined)
            return fail("invalid-command", "unknown grant");
        const snapshot = snapshotOf(op.operationId);
        if (snapshot === undefined)
            return fail("wrong-binding", "unknown operation");
        const wearable = wearableGrants(snapshot, grant.organizationId, grant.actorId, op.operationId);
        if (!wearable.some((g) => g.grantId === grant.grantId)) {
            return fail("denied", "the grant is not wearable");
        }
        commitClaim(op.claims, input);
        op.grants = op.grants.map((g) => {
            if (g.grantId === input.grantId)
                return { ...g, primary: true };
            if (g.organizationId === grant.organizationId && g.actorId === grant.actorId) {
                const { primary: _dropped, ...rest } = g;
                return rest;
            }
            return g;
        });
        op.audit.push({ at: clock.now(), by: `${principal.organizationId}/${principal.actorId}`, fact: `primary hat set to grant ${input.grantId}` });
        return ok(input.idempotencyKey, true);
    };
    const requestTeam = (input, principal) => {
        if (input.kind !== "request-team")
            return fail("invalid-command", "wrong coordinator");
        const op = operationFor(input.operationId);
        if ("failure" in op)
            return { ok: false, failure: op.failure };
        if (!isFreshAuthorization(input.authorization)) {
            return fail("denied", "team changes require fresh evidence");
        }
        if (!principal.adminOfOrganization) {
            return fail("denied", "the caller does not administer this organization");
        }
        if (principal.organizationId !== organizationId(input.organizationId))
            return fail("wrong-binding");
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        const idFailure = identifierFailure(input.teamId, "team id");
        if (idFailure !== undefined)
            return { ok: false, failure: idFailure };
        if (input.longName !== undefined) {
            const nameFailure = displayLabelFailure(input.longName, "team long name");
            if (nameFailure !== undefined)
                return { ok: false, failure: nameFailure };
        }
        if (input.shortName !== undefined) {
            const nameFailure = displayLabelFailure(input.shortName, "team short name");
            if (nameFailure !== undefined)
                return { ok: false, failure: nameFailure };
        }
        const organization = organizationId(input.organizationId);
        if (!op.participations.some((p) => p.organizationId === organization && p.status === "active")) {
            return fail("denied", "the organization does not actively participate in this operation");
        }
        if (!op.sites.some((s) => s.siteId === siteId(input.siteId))) {
            return fail("invalid-command", "unknown site");
        }
        if (op.teams.some((t) => t.teamId === input.teamId)) {
            return fail("invalid-command", "team id already exists");
        }
        op.teams.push({
            teamId: teamId(input.teamId),
            siteId: siteId(input.siteId),
            organizationId: organization,
            ...(input.longName !== undefined ? { longName: input.longName } : {}),
            ...(input.shortName !== undefined ? { shortName: input.shortName } : {}),
            status: "pending",
        });
        commitClaim(op.claims, input);
        op.audit.push({
            at: clock.now(),
            by: `${principal.organizationId}/${principal.actorId}`,
            fact: `team ${input.teamId} requested by ${organization}`,
        });
        return ok(input.idempotencyKey, true);
    };
    const admitTeam = (input, principal) => {
        if (input.kind !== "admit-team")
            return fail("invalid-command", "wrong coordinator");
        const op = operationAdmin(input.operationId, principal);
        if ("failure" in op)
            return { ok: false, failure: op.failure };
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        const team = op.teams.find((candidate) => candidate.teamId === input.teamId);
        if (team === undefined)
            return fail("invalid-command", "unknown team");
        if (team.status === "retired")
            return fail("invalid-command", "team is retired");
        if (team.status === "pending") {
            team.status = "active";
            op.audit.push({
                at: clock.now(),
                by: `${principal.organizationId}/${principal.actorId}`,
                fact: `team ${team.teamId} admitted by ${team.organizationId}`,
            });
        }
        commitClaim(op.claims, input);
        return ok(input.idempotencyKey, true);
    };
    const updateTeam = (input, principal) => {
        if (input.kind !== "update-team")
            return fail("invalid-command", "wrong coordinator");
        const op = operationFor(input.operationId);
        if ("failure" in op)
            return { ok: false, failure: op.failure };
        if (!isFreshAuthorization(input.authorization)) {
            return fail("denied", "team changes require fresh evidence");
        }
        if (!principal.adminOfOrganization) {
            return fail("denied", "the caller does not administer this organization");
        }
        const team = op.teams.find((candidate) => candidate.teamId === input.teamId);
        if (team === undefined)
            return fail("invalid-command", "unknown team");
        if (principal.organizationId !== team.organizationId) {
            return fail("denied", "the caller does not administer this team's organization");
        }
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        const longFailure = displayLabelFailure(input.longName, "team long name");
        if (longFailure !== undefined)
            return { ok: false, failure: longFailure };
        const shortFailure = displayLabelFailure(input.shortName, "team short name");
        if (shortFailure !== undefined)
            return { ok: false, failure: shortFailure };
        if (team.status === "retired")
            return fail("invalid-command", "team is retired");
        // Both labels are written in one act, so a caller that omits one clears
        // it. The audit records which halves moved, because "labels updated" over
        // a two-field write does not say what a reader needs to know.
        const moved = [];
        if ((team.longName ?? null) !== input.longName) {
            if (input.longName === null)
                delete team.longName;
            else
                team.longName = input.longName;
            moved.push("long name");
        }
        if ((team.shortName ?? null) !== input.shortName) {
            if (input.shortName === null)
                delete team.shortName;
            else
                team.shortName = input.shortName;
            moved.push("short name");
        }
        if (moved.length > 0) {
            op.audit.push({
                at: clock.now(),
                by: `${principal.organizationId}/${principal.actorId}`,
                fact: `team ${team.teamId} ${moved.join(" and ")} updated`,
            });
        }
        commitClaim(op.claims, input);
        return ok(input.idempotencyKey, true);
    };
    const retireTeam = (input, principal) => {
        if (input.kind !== "retire-team")
            return fail("invalid-command", "wrong coordinator");
        const op = operationFor(input.operationId);
        if ("failure" in op)
            return { ok: false, failure: op.failure };
        const team = op.teams.find((candidate) => candidate.teamId === input.teamId);
        if (team === undefined)
            return fail("invalid-command", "unknown team");
        const owner = isFreshAuthorization(input.authorization) &&
            principal.adminOfOrganization &&
            principal.organizationId === team.organizationId;
        if (!principal.adminOfOperation && !owner) {
            if (principal.adminOfOrganization && principal.organizationId === team.organizationId) {
                return fail("denied", "owner retirement requires fresh evidence");
            }
            return fail("denied", "the caller does not administer this team");
        }
        const replay = checkClaim(op.claims, input);
        if (replay !== undefined)
            return replay;
        if (team.status !== "retired") {
            const affected = op.grants.filter((grant) => grant.revoked !== true && grant.target.kind === "team" && grant.target.teamId === team.teamId);
            team.status = "retired";
            op.grants = op.grants.map((grant) => affected.includes(grant) ? { ...grant, revoked: true } : grant);
            const grantees = new Set(affected.map((grant) => `${grant.organizationId}/${grant.actorId}`));
            for (const grant of affected)
                revokeRefreshRecords(op, grant.organizationId, grant.actorId);
            op.audit.push({
                at: clock.now(),
                by: `${principal.organizationId}/${principal.actorId}`,
                fact: `team ${team.teamId} retired; ${affected.length} grants revoked for ${grantees.size} actors`,
            });
        }
        commitClaim(op.claims, input);
        return ok(input.idempotencyKey, true);
    };
    return {
        accessFromEvidence,
        mintFreshReceipt,
        refresh,
        context,
        requestAccess,
        command(input, principal) {
            switch (input.kind) {
                case "participation-invite": return invite(input, principal);
                case "participation-revoke": return revokeOperationParticipation(input, principal);
                case "admit": return admit(input, principal);
                case "grant-hat": return grantHat(input, principal);
                case "revoke-grant": return revokeGrant(input, principal);
                case "select-hat": return selectHat(input, principal);
                case "request-team": return requestTeam(input, principal);
                case "admit-team": return admitTeam(input, principal);
                case "update-team": return updateTeam(input, principal);
                case "retire-team": return retireTeam(input, principal);
                default: return fail("invalid-command", "not an operation command");
            }
        },
    };
};
