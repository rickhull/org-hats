// The portable authority engine, in memory — the reference implementation of
// `AuthorityRuntime` (docs/authority_redesign.md § Authority).
//
// Two coordinators mirror the deployed shape: `organization.ts` owns actors,
// principal links, org-side participation, and invitations; `operation.ts`
// owns sites, teams, grants, policy, op-side participation, refresh records,
// and issuance. Between them is an outbox (`outbox.ts`) with visible partial
// states and retryable delivery — never a distributed transaction. This file
// is the wiring: bootstrap, the two coordinators, the version gate, and the
// dispatch that routes each command to the coordinator that owns it.
//
// Determinism: the clock and signer are injected; a fixed clock plus a
// fresh signer gives reproducible behavior (ids, failure kinds, receipts)
// without pinning signature bytes.
import { AUTHORITY_INTERFACE_VERSION, operationId, organizationId, } from "../contract.js";
import { counter, randomActivationSecret, systemClock, webCryptoSigner } from "./internal.js";
import { commandPolicy } from "./commands.js";
import { createOperationCoordinator } from "./operation.js";
import { createOrganizationCoordinator } from "./organization.js";
import { deliverPending } from "./outbox.js";
import { fail, failed } from "./result.js";
import { ACTOR_SERIAL_FLOOR, derivedActorSerial } from "./serial.js";
import { principalKey, snapshotOf as snapshotFrom, } from "./state.js";
const nextSigningKey = counter();
export const createInMemoryAuthority = async (config = {}) => {
    const clock = config.clock ?? systemClock();
    const signer = config.signer ?? (await webCryptoSigner(`key-${nextSigningKey()}`));
    if (signer.algorithm !== "Ed25519") {
        throw new Error("the envelope v1 signer must use Ed25519");
    }
    const lifetime = config.envelopeLifetimeSeconds ?? 900;
    // Fail fast, as a partial signing set does: an engine configured with a
    // lifetime that cannot bound `exp` can issue nothing, so constructing it
    // silently only moves the error to every later call. `assembleAccessClaims`
    // refuses the same values for runtimes that configure later.
    if (!Number.isInteger(lifetime) || lifetime <= 0) {
        throw new Error("envelopeLifetimeSeconds must be a positive whole number of seconds");
    }
    // Five minutes: a receipt authorizes one act, so its window is the
    // step-up's and not a session's. Short enough that a captured receipt is
    // rarely still live, long enough for a person to finish a form.
    const receiptLifetime = config.freshReceiptLifetimeSeconds ?? 300;
    if (!Number.isInteger(receiptLifetime) || receiptLifetime <= 0) {
        throw new Error("freshReceiptLifetimeSeconds must be a positive whole number of seconds");
    }
    const activationLifetime = config.activationLifetimeSeconds ?? 86_400;
    const activationSecret = config.activationSecret ?? randomActivationSecret;
    const configureActions = config.configureActions ?? ["configure"];
    const adminRoles = config.adminRoles ?? {};
    const orgAdmins = config.orgAdmins ?? {};
    let transportFailures = config.transportFailures ?? 0;
    const orgs = new Map();
    const ops = new Map();
    /** Verified-principal links, one engine-wide map keyed by the encoded
     * (provider, subject) pair: "a:b"/"c" and "a"/"b:c" are different links,
     * and one identity is never two actors — the guard must hold across
     * organizations, not just within one. */
    const principalLinks = new Map();
    const outbox = [];
    const delivered = new Set();
    const nextId = counter();
    for (const fixture of config.fixtures ?? []) {
        const op = fixture.snapshot.operations[0];
        if (op === undefined)
            throw new Error("a fixture needs an operation");
        // Ingress ownership: the fixture's nested objects are the caller's to
        // keep mutating, so nothing below retains a reference into it. A
        // readonly parameter type is erased at runtime; the copies are the
        // boundary (plans/type_safety.md slice 2).
        ops.set(op.operationId, {
            operationId: op.operationId,
            ...(op.longName !== undefined ? { longName: op.longName } : {}),
            ...(op.shortName !== undefined ? { shortName: op.shortName } : {}),
            ...(op.slug !== undefined ? { slug: op.slug } : {}),
            ...(op.bounded !== undefined ? { bounded: op.bounded } : {}),
            policy: {
                ...fixture.policy,
                actions: [...fixture.policy.actions],
                roles: fixture.policy.roles.map((role) => ({ ...role, actions: [...role.actions] })),
                readPolicy: { ...fixture.policy.readPolicy },
            },
            sites: fixture.snapshot.sites.map((s) => ({ ...s, aliases: [...s.aliases] })),
            teams: fixture.snapshot.teams.map((t) => ({ ...t, status: "active" })),
            grants: fixture.snapshot.grants.map((g) => ({ ...g, target: { ...g.target } })),
            participations: fixture.snapshot.participations.map((p) => ({ ...p })),
            invitations: new Map(),
            refreshRecords: [],
            accessRequests: [],
            audit: [{ at: clock.now(), by: "bootstrap", fact: `fixture ${fixture.snapshot.operations[0]?.operationId} loaded` }],
            claims: new Map(),
        });
        for (const organization of fixture.snapshot.organizations) {
            if (!orgs.has(organization.organizationId)) {
                orgs.set(organization.organizationId, {
                    organizationId: organization.organizationId,
                    ...(organization.longName !== undefined ? { longName: organization.longName } : {}),
                    ...(organization.shortName !== undefined ? { shortName: organization.shortName } : {}),
                    actors: [],
                    // Seeded below, once every fixture's actors are in: a counter set
                    // before the seed would mint onto a seeded serial.
                    nextActorSerial: ACTOR_SERIAL_FLOOR,
                    admins: [],
                    invitations: new Map(),
                    audit: [{ at: clock.now(), by: "bootstrap", fact: `organization ${organization.organizationId} created` }],
                    claims: new Map(),
                    activationRequests: [],
                });
            }
        }
        for (const actor of fixture.snapshot.actors) {
            const org = orgs.get(actor.organizationId);
            if (org !== undefined && !org.actors.some((a) => a.actorId === actor.actorId)) {
                org.actors.push({ ...actor });
            }
        }
    }
    // Seeding is a path into the roster that never passes through
    // `create-actor`, so it owes the counter the same guarantee the command
    // keeps: a fixture declaring `a-1001` must not have its actor minted over.
    // Derived after every fixture, because a later fixture can add actors to an
    // organization an earlier one created.
    for (const org of orgs.values()) {
        org.nextActorSerial = derivedActorSerial(org.nextActorSerial, org.actors.map((actor) => actor.actorId));
    }
    for (const link of config.principalLinks ?? []) {
        const org = orgs.get(link.organizationId);
        if (org === undefined || !org.actors.some((a) => a.actorId === link.actorId)) {
            throw new Error(`principal link names an unknown actor: ${link.organizationId}/${link.actorId}`);
        }
        // one identity is never two actors: a (provider, subject) may re-link
        // its own actor, never a different one — engine-wide, across
        // organizations
        const key = principalKey(link.provider, link.subject);
        const existing = principalLinks.get(key);
        if (existing !== undefined &&
            (existing.organizationId !== link.organizationId || existing.actorId !== link.actorId)) {
            throw new Error(`principal link ${key} already resolves to ${existing.organizationId}/${existing.actorId}, not ${link.organizationId}/${link.actorId}`);
        }
        principalLinks.set(key, {
            organizationId: link.organizationId,
            actorId: link.actorId,
        });
    }
    // Administrator standing is organization data from here on. The configured
    // record is a bootstrap seed, not a live writer: an organization appoints
    // and retires its own administrators through the typed commands.
    for (const [key, admins] of Object.entries(orgAdmins)) {
        const org = orgs.get(organizationId(key));
        if (org === undefined)
            throw new Error(`orgAdmins names an unknown organization: ${key}`);
        for (const admin of admins) {
            if (!org.actors.some((actor) => actor.actorId === admin)) {
                throw new Error(`orgAdmins names an unknown actor: ${key}/${admin}`);
            }
        }
        org.admins = [...admins];
    }
    const snapshotOf = (operationOf) => snapshotFrom(ops, orgs, operationOf);
    const operations = createOperationCoordinator({
        orgs,
        ops,
        principalLinks,
        outbox,
        clock,
        signer,
        nextId,
        lifetime,
        receiptLifetime,
        configureActions,
        snapshotOf,
    });
    const organizations = createOrganizationCoordinator({
        orgs,
        ops,
        principalLinks,
        outbox,
        clock,
        signer,
        nextId,
        adminRoles,
        configureActions,
        activationLifetime,
        activationSecret,
    });
    // The outbox drain. `failTransport` consumes the injected failures, so a
    // message whose attempt failed stays in the outbox for the next call.
    const deliver = () => deliverPending({
        orgs,
        ops,
        outbox,
        delivered,
        failTransport: () => {
            if (transportFailures > 0) {
                transportFailures -= 1;
                return true;
            }
            return false;
        },
        now: () => clock.now(),
    });
    const checkVersion = (v) => v !== AUTHORITY_INTERFACE_VERSION ? { kind: "wrong-interface-version" } : undefined;
    // --- the runtime ----------------------------------------------------------------------
    //
    // The version gate precedes the drain in every method: a call the runtime
    // refuses must not even deliver pending coordinator messages — a rejected
    // caller causes no side effects, and delivery is one.
    const runtime = {
        async activationRequest(input) {
            const versionFail = checkVersion(input.interfaceVersion);
            if (versionFail !== undefined)
                return failed(versionFail);
            await deliver();
            return organizations.activationRequest(input);
        },
        async activationRequestWithReceipt(input) {
            const versionFail = checkVersion(input.interfaceVersion);
            if (versionFail !== undefined)
                return failed(versionFail);
            await deliver();
            return organizations.activationRequestWithReceipt(input);
        },
        async activationInspect(input) {
            const versionFail = checkVersion(input.interfaceVersion);
            if (versionFail !== undefined)
                return failed(versionFail);
            await deliver();
            return organizations.activationInspect(input);
        },
        async activationAccept(input) {
            const versionFail = checkVersion(input.interfaceVersion);
            if (versionFail !== undefined)
                return failed(versionFail);
            await deliver();
            return organizations.activationAccept(input);
        },
        async accessFromEvidence(input) {
            const versionFail = checkVersion(input.interfaceVersion);
            if (versionFail !== undefined)
                return failed(versionFail);
            await deliver();
            return operations.accessFromEvidence(input);
        },
        async refresh(input) {
            const versionFail = checkVersion(input.interfaceVersion);
            if (versionFail !== undefined)
                return failed(versionFail);
            await deliver();
            return operations.refresh(input);
        },
        async context(input) {
            const versionFail = checkVersion(input.interfaceVersion);
            if (versionFail !== undefined)
                return failed(versionFail);
            await deliver();
            return operations.context(input);
        },
        async roster(input) {
            const versionFail = checkVersion(input.interfaceVersion);
            if (versionFail !== undefined)
                return failed(versionFail);
            await deliver();
            return organizations.roster(input);
        },
        async command(inputCommand) {
            const versionFail = checkVersion(inputCommand.interfaceVersion);
            if (versionFail !== undefined)
                return fail(versionFail.kind);
            await deliver();
            // request-access needs no administrator: the evidence is the request
            if (inputCommand.kind === "request-access")
                return operations.requestAccess(inputCommand);
            const policy = commandPolicy(inputCommand.kind);
            if (policy === undefined)
                return fail("invalid-command", "unknown command kind");
            // The descriptor owns which coordinator receives the command and
            // whether the caller's envelope must bind to an operation.
            const boundOperation = policy.operationBound && "operationId" in inputCommand
                ? operationId(inputCommand.operationId)
                : undefined;
            const principalOrFailure = await organizations.resolvePrincipal(inputCommand.authorization, boundOperation);
            if ("kind" in principalOrFailure)
                return fail(principalOrFailure.kind, principalOrFailure.detail);
            switch (policy.coordinator) {
                case "organization":
                    return organizations.command(inputCommand, principalOrFailure);
                case "operation":
                    return operations.command(inputCommand, principalOrFailure);
                case "by-participation":
                    return "by" in inputCommand && inputCommand.by === "operation"
                        ? operations.command(inputCommand, principalOrFailure)
                        : organizations.command(inputCommand, principalOrFailure);
                default: {
                    // A structurally unknown descriptor cannot route; the failure, not
                    // a throw, keeps the closed taxonomy for an untyped host.
                    policy.coordinator;
                    return fail("invalid-command", "unknown command kind");
                }
            }
        },
    };
    return {
        runtime,
        mintFreshReceipt: async (input) => {
            const wrongVersion = checkVersion(input.interfaceVersion);
            if (wrongVersion !== undefined)
                return failed(wrongVersion);
            return operations.mintFreshReceipt({
                operationId: input.operationId,
                evidence: input.evidence,
            });
        },
        verificationKey: async () => ({
            keyId: signer.keyId,
            algorithm: signer.algorithm,
            publicKey: await signer.publicKey(),
        }),
        drainOutbox: deliver,
        pendingOutbox: () => outbox.length,
        snapshotOf,
        invitationsOf: (organizationOf) => new Map([...(orgs.get(organizationOf)?.invitations.entries() ?? [])].map(([invitationId, invitation]) => [invitationId, { operationId: invitation.operationId, status: invitation.status }])),
        accessRequestsOf: (operationOf) => (ops.get(operationOf)?.accessRequests ?? []).map((request) => ({ ...request })),
    };
};
