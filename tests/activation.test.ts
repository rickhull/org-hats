// Activation and principal recovery at the portable authority seam.

import test from "node:test";
import assert from "node:assert/strict";

import { actorId, isFailed, operationId, organizationId, siteId, teamId, type Failed } from "../src/contract.ts";
import { fixedClock } from "../src/authority/internal.ts";
import type { ActivationRequestResult, PrincipalEvidence } from "../src/authority/types.ts";
import { AUTHORITY_INTERFACE_VERSION } from "../src/authority/types.ts";
import type { TwinFixture } from "../src/authority/twins.ts";
import { buildCommand, createTestEngine, failureOf, fixtureSnapshot, handleOf, okOf } from "./helpers.ts";

const ORG = organizationId("org-activation");
const OTHER_ORG = organizationId("org-other");
const ADMIN = actorId("actor-admin");
const PLAIN = actorId("actor-plain");
const TARGET = actorId("actor-target");
const OTHER = actorId("actor-other");
const OP = operationId("op-activation");
const SITE = siteId("site-activation");
const TEAM = teamId("team-activation");
const ADMIN_EVIDENCE = { provider: "idp", subject: "admin" } as const;
const PLAIN_EVIDENCE = { provider: "idp", subject: "plain" } as const;
const TARGET_EVIDENCE = { provider: "idp", subject: "target" } as const;
const OTHER_EVIDENCE = { provider: "idp", subject: "other" } as const;

const fixture: TwinFixture = {
  name: "invitee",
  policy: {
    format: 1,
    id: "policy-activation",
    version: "1",
    actions: ["observe"],
    roles: [{ title: "member", actions: ["observe"] }],
    readPolicy: { organizations: "granted-teams" },
  },
  snapshot: fixtureSnapshot({
    operations: [{ operationId: OP }],
    organizations: [{ organizationId: ORG }, { organizationId: OTHER_ORG }],
    actors: [
      { organizationId: ORG, actorId: ADMIN },
      { organizationId: ORG, actorId: PLAIN },
      { organizationId: ORG, actorId: TARGET },
      { organizationId: OTHER_ORG, actorId: OTHER },
    ],
    sites: [{ siteId: SITE, operationId: OP, aliases: [] }],
    teams: [{ teamId: TEAM, siteId: SITE, organizationId: ORG }],
    grants: [{
      grantId: "grant-target",
      operationId: OP,
      organizationId: ORG,
      actorId: TARGET,
      role: "member",
      target: { kind: "team", teamId: TEAM },
      primary: true,
    }],
    participations: [
      { organizationId: ORG, operationId: OP, status: "active" },
      { organizationId: OTHER_ORG, operationId: OP, status: "active" },
    ],
  }),
};

const setup = async (transportFailures = 0) => {
  const clock = fixedClock(1_700_000_000);
  const secrets = ["AAAAAAAAAAAAAAAAAAAAAA", "BBBBBBBBBBBBBBBBBBBBBB", "CCCCCCCCCCCCCCCCCCCCCC"];
  const engine = await createTestEngine({
    clock,
    activationLifetimeSeconds: 60,
    activationSecret: () => secrets.shift() ?? "DDDDDDDDDDDDDDDDDDDDDD",
    transportFailures,
    fixtures: [fixture],
    principalLinks: [
      { provider: "idp", subject: "admin", organizationId: ORG, actorId: ADMIN },
      { provider: "idp", subject: "plain", organizationId: ORG, actorId: PLAIN },
      { provider: "idp", subject: "other", organizationId: OTHER_ORG, actorId: OTHER },
    ],
    orgAdmins: { [ORG]: [ADMIN] },
  });
  return { engine, clock };
};

const request = (evidence: PrincipalEvidence = ADMIN_EVIDENCE) => ({
  interfaceVersion: AUTHORITY_INTERFACE_VERSION,
  organizationId: ORG,
  actorId: TARGET,
  evidence,
});

const cmd = buildCommand;

test("[A16] activation request returns a secret once; inspection discloses only usability", async () => {
  const { engine } = await setup();
  const issued = await engine.runtime.activationRequest(request());
  assert.ok(!isFailed(issued));
  assert.equal(issued.secret, "AAAAAAAAAAAAAAAAAAAAAA");
  assert.equal(issued.expiresAt, 1_700_000_060);

  const inspected = await engine.runtime.activationInspect({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: issued.secret,
  });
  assert.deepEqual(inspected, { usable: true });
  assert.equal("actorId" in inspected, false);
  assert.equal("expiresAt" in inspected, false);
});

test("request retry rotates instead of replaying plaintext", async () => {
  const { engine } = await setup();
  const first = await engine.runtime.activationRequest(request());
  const second = await engine.runtime.activationRequest(request());
  assert.ok(!isFailed(first) && !isFailed(second));
  assert.notEqual(first.requestId, second.requestId);
  assert.notEqual(first.secret, second.secret);
  assert.equal(failureOf(await engine.runtime.activationInspect({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: first.secret,
  })).kind, "unauthenticated");
  assert.deepEqual(await engine.runtime.activationInspect({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: second.secret,
  }), { usable: true });
});

test("[A16] accept binds the verified subject atomically and replays for that subject only", async () => {
  const { engine } = await setup();
  const issued = await engine.runtime.activationRequest(request());
  assert.ok(!isFailed(issued));
  const accepted = await engine.runtime.activationAccept({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: issued.secret,
    evidence: TARGET_EVIDENCE,
  });
  assert.ok(!isFailed(accepted));
  assert.deepEqual(accepted, {
    applied: true,
    actor: { organizationId: ORG, actorId: TARGET },
  });

  const replay = await engine.runtime.activationAccept({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: issued.secret,
    evidence: TARGET_EVIDENCE,
  });
  assert.ok(!isFailed(replay));
  assert.equal(replay.applied, false);

  const different = await engine.runtime.activationAccept({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: issued.secret,
    evidence: { provider: "idp", subject: "different" },
  });
  assert.equal(failureOf(different).kind, "unauthenticated");

  const access = await engine.runtime.accessFromEvidence({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    evidence: TARGET_EVIDENCE,
  });
  assert.ok(!isFailed(access));
});

test("expiry and a subject owned by another actor fail without consuming the request", async () => {
  const { engine, clock } = await setup();
  const conflict = await engine.runtime.activationRequest(request());
  assert.ok(!isFailed(conflict));
  const refused = await engine.runtime.activationAccept({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: conflict.secret,
    evidence: { provider: "idp", subject: "other" },
  });
  assert.equal(failureOf(refused).kind, "denied");
  assert.deepEqual(await engine.runtime.activationInspect({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: conflict.secret,
  }), { usable: true }, "a conflicting subject does not spend the request");

  clock.advance(60);
  const expiredInspect = await engine.runtime.activationInspect({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: conflict.secret,
  });
  const expiredAccept = await engine.runtime.activationAccept({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: conflict.secret,
    evidence: TARGET_EVIDENCE,
  });
  assert.deepEqual(failureOf(expiredInspect), failureOf(expiredAccept));
  assert.equal(failureOf(expiredAccept).kind, "unauthenticated");
});

test("revocation is idempotent and leaves the actor enabled and unlinked", async () => {
  const { engine } = await setup();
  const issued = await engine.runtime.activationRequest(request());
  assert.ok(!isFailed(issued));
  const revoke = cmd(
    { kind: "revoke-activation", organizationId: ORG, actorId: TARGET },
    { kind: "fresh-evidence", evidence: ADMIN_EVIDENCE, operationId: OP },
    "revoke-activation-1",
  );
  okOf(await engine.runtime.command(revoke));
  const replay = await engine.runtime.command(revoke);
  assert.ok(replay.ok && replay.receipt.applied === false);
  assert.equal(failureOf(await engine.runtime.activationInspect({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: issued.secret,
  })).kind, "unauthenticated");
});

test("[A13] unlink preserves grants and refresh fails even when outbox delivery is lost", async () => {
  const { engine } = await setup(1);
  const issued = await engine.runtime.activationRequest(request());
  assert.ok(!isFailed(issued));
  const accepted = await engine.runtime.activationAccept({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: issued.secret,
    evidence: TARGET_EVIDENCE,
  });
  assert.ok(!isFailed(accepted));
  const access = await engine.runtime.accessFromEvidence({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    evidence: TARGET_EVIDENCE,
  });
  assert.ok(!isFailed(access));

  okOf(await engine.runtime.command(cmd(
    { kind: "unlink-principal", organizationId: ORG, actorId: TARGET },
    { kind: "fresh-evidence", evidence: ADMIN_EVIDENCE, operationId: OP },
    "unlink-target-1",
  )));
  assert.equal(failureOf(await engine.runtime.accessFromEvidence({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    evidence: TARGET_EVIDENCE,
  })).kind, "unauthenticated");
  assert.equal(failureOf(await engine.runtime.refresh({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    handle: handleOf(access.refresh),
  })).kind, "unauthenticated");
  assert.equal(engine.snapshotOf(OP)?.grants.some((grant) => grant.actorId === TARGET), true);

  const replacement = await engine.runtime.activationRequest(request());
  assert.ok(!isFailed(replacement), "the enabled, unlinked actor can be activated again");
});

test("activation request refuses the wrong organization, a non-administrator, and a linked actor", async () => {
  const { engine } = await setup();

  const wrongOrg = await engine.runtime.activationRequest(request(OTHER_EVIDENCE));
  assert.equal(failureOf(wrongOrg).kind, "wrong-binding");

  const issued = await engine.runtime.activationRequest(request());
  assert.ok(!isFailed(issued));
  const accepted = await engine.runtime.activationAccept({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: issued.secret,
    evidence: TARGET_EVIDENCE,
  });
  assert.ok(!isFailed(accepted));

  const nonAdmin = await engine.runtime.activationRequest(request(TARGET_EVIDENCE));
  assert.equal(failureOf(nonAdmin).kind, "denied");
  assert.match(failureOf(nonAdmin).detail ?? "", /does not administer/);

  const linked = await engine.runtime.activationRequest(request());
  assert.equal(failureOf(linked).kind, "denied");
  assert.match(failureOf(linked).detail ?? "", /already has a principal link/);
});

test("revoke-activation and unlink-principal refuse an access envelope", async () => {
  const { engine } = await setup();
  const issued = await engine.runtime.activationRequest(request());
  assert.ok(!isFailed(issued));
  const accepted = await engine.runtime.activationAccept({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: issued.secret,
    evidence: TARGET_EVIDENCE,
  });
  assert.ok(!isFailed(accepted));
  const access = await engine.runtime.accessFromEvidence({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    evidence: TARGET_EVIDENCE,
  });
  assert.ok(!isFailed(access));
  const envelope = { kind: "access-envelope" as const, envelope: access.envelope };

  const revoke = await engine.runtime.command(cmd(
    { kind: "revoke-activation", organizationId: ORG, actorId: TARGET },
    envelope,
    "revoke-via-envelope",
  ));
  assert.equal(failureOf(revoke).kind, "denied");
  assert.match(failureOf(revoke).detail ?? "", /fresh evidence/);

  const unlink = await engine.runtime.command(cmd(
    { kind: "unlink-principal", organizationId: ORG, actorId: TARGET },
    envelope,
    "unlink-via-envelope",
  ));
  assert.equal(failureOf(unlink).kind, "denied");
  assert.match(failureOf(unlink).detail ?? "", /fresh evidence/);
});

test("refresh fails closed on a missing principal link before delivery revokes the handle", async () => {
  const { engine } = await setup(1);
  const issued = await engine.runtime.activationRequest(request());
  assert.ok(!isFailed(issued));
  const accepted = await engine.runtime.activationAccept({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    secret: issued.secret,
    evidence: TARGET_EVIDENCE,
  });
  assert.ok(!isFailed(accepted));
  const access = await engine.runtime.accessFromEvidence({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    evidence: TARGET_EVIDENCE,
  });
  assert.ok(!isFailed(access));

  okOf(await engine.runtime.command(cmd(
    { kind: "unlink-principal", organizationId: ORG, actorId: TARGET },
    { kind: "fresh-evidence", evidence: ADMIN_EVIDENCE, operationId: OP },
    "unlink-before-refresh",
  )));

  const refreshed = await engine.runtime.refresh({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    handle: handleOf(access.refresh),
  });
  assert.equal(failureOf(refreshed).kind, "unauthenticated");
  assert.match(failureOf(refreshed).detail ?? "", /actor has no principal link/);
  assert.equal(engine.pendingOutbox(), 1, "the unlink notice is still waiting to revoke the handle");
});


/** The receipt-taking request is additive: an older runtime does not have
 * it, which is the point. The cast lets the test prove it exists before the
 * implementation does. */
const withReceipt = (engine: { readonly runtime: unknown }) => {
  const method = (engine.runtime as {
    activationRequestWithReceipt?: (input: unknown) => Promise<ActivationRequestResult | Failed>;
  }).activationRequestWithReceipt;
  assert.ok(method !== undefined, "the runtime exposes activationRequestWithReceipt");
  return method;
};

const mintReceipt = (engine: Awaited<ReturnType<typeof setup>>["engine"], evidence: PrincipalEvidence) =>
  engine.mintFreshReceipt({ interfaceVersion: AUTHORITY_INTERFACE_VERSION, operationId: OP, evidence });

const receiptRequest = (receipt: unknown) => ({
  interfaceVersion: AUTHORITY_INTERFACE_VERSION,
  organizationId: ORG,
  actorId: TARGET,
  receipt,
});

test("[A16] a fresh receipt authorizes an activation request, and is spent once", async () => {
  const { engine } = await setup();
  const receipt = await mintReceipt(engine, ADMIN_EVIDENCE);
  assert.ok(!isFailed(receipt));

  const issued = await withReceipt(engine)(receiptRequest(receipt));
  assert.ok(!isFailed(issued), `request failed: ${isFailed(issued) ? issued.failure.kind : ""}`);
  const result = issued as ActivationRequestResult;
  assert.equal(result.secret, "AAAAAAAAAAAAAAAAAAAAAA");
  assert.equal(result.expiresAt, 1_700_000_060);

  const replay = await withReceipt(engine)(receiptRequest(receipt));
  assert.equal(failureOf(replay).kind, "unauthenticated");
  assert.match(failureOf(replay).detail ?? "", /already spent/);
});

test("[A16] activation by receipt refuses a non-admin and another organization", async () => {
  const { engine } = await setup();

  const plain = await mintReceipt(engine, PLAIN_EVIDENCE);
  assert.ok(!isFailed(plain));
  const denied = await withReceipt(engine)(receiptRequest(plain));
  assert.equal(failureOf(denied).kind, "denied");
  assert.match(failureOf(denied).detail ?? "", /does not administer/);

  const other = await mintReceipt(engine, OTHER_EVIDENCE);
  assert.ok(!isFailed(other));
  const wrongOrganization = await withReceipt(engine)(receiptRequest(other));
  assert.equal(failureOf(wrongOrganization).kind, "wrong-binding");
});
