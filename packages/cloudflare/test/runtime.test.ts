// The Cloudflare runtime's cross-coordinator decisions: one identity must
// resolve to exactly one actor, a disabled actor cannot command, and
// request-access asks as the evidence in the request — the same rules the
// in-memory reference engine enforces.

import { env } from "cloudflare:test";
import { AUTHORITY_INTERFACE_VERSION, canonicalJson, isFailed } from "org-hats/authority";
import {
  CONFORMANCE_PRINCIPALS,
  CONFORMANCE_WORLD,
} from "org-hats/conformance";
import { describe, expect, it, vi } from "vitest";
import type { Env } from "../src/env";
import { createCloudflareConformanceWorld } from "../src/conformance";
import {
  createCloudflareRuntime,
  createEphemeralSigner,
  evidenceFromProviderCode,
  runtimeFor,
  verificationKeyOf,
} from "../src/runtime";

const MERIDIAN = "op-9f2e6ad4";

const organization = (organizationId: string): DurableObjectStub =>
  env.ORGANIZATION.get(env.ORGANIZATION.idFromName(organizationId));
const operation = (operationId: string): DurableObjectStub =>
  env.OPERATION.get(env.OPERATION.idFromName(operationId));

const post = async (
  stub: DurableObjectStub,
  path: string,
  body: unknown,
): Promise<{ ok: boolean; value?: unknown; failure?: { kind: string; detail?: string } }> => {
  const response = await stub.fetch(`https://authority.internal${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await response.json()) as { ok: boolean; value?: unknown; failure?: { kind: string; detail?: string } };
};

const failingCoordinatorEnv = (): Env => ({
  ...env,
  AUTHORITY_ORGANIZATION_IDS: "org-unreachable",
  ORGANIZATION: {
    idFromName: (name: string) => name,
    get: () => ({ fetch: async () => { throw new Error("the coordinator is unavailable"); } }),
  },
  OPERATION: {
    idFromName: (name: string) => name,
    get: () => ({ fetch: async () => { throw new Error("the coordinator is unavailable"); } }),
  },
} as unknown as Env);

const conformanceOrganizationIds = (): readonly string[] => [...new Set(
  CONFORMANCE_WORLD.fixtures.flatMap((fixture) =>
    fixture.snapshot.organizations.map((record) => record.organizationId),
  ),
)];

describe("the Cloudflare runtime's cross-coordinator rules", () => {
  it("[A9] the roster read spans both coordinators and gates on standing", async () => {
    const world = await createCloudflareConformanceWorld(env);
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const sam = CONFORMANCE_PRINCIPALS.sam;
    const danaIssued = await world.runtime.accessFromEvidence({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      evidence: dana.evidence,
    });
    if (isFailed(danaIssued)) throw new Error(`issuance failed: ${danaIssued.failure.kind}`);

    const read = await world.runtime.roster({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      envelope: danaIssued.envelope,
    });
    if (isFailed(read)) throw new Error(`the administrator reads: ${read.failure.kind}`);
    // actors organization-wide from the organization object…
    expect(read.actors.map((actor) => [actor.actorId, actor.displayName])).toEqual([
      ["actor-3a91c4d8", "Sam Whitfield"],
      ["actor-8d3b77c1", "Dana Okafor"],
    ]);
    // …teams scoped to the envelope's operation from the operation object
    expect(read.teams).toEqual([{ teamId: "team-2e8c64b9", longName: "Yard crew", status: "active" }]);

    const context = await world.runtime.context({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      envelope: danaIssued.envelope,
    });
    if (isFailed(context)) throw new Error(`context failed: ${context.failure.kind}`);
    expect(context.administrator).toBe(true);

    const samIssued = await world.runtime.accessFromEvidence({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      evidence: sam.evidence,
    });
    if (isFailed(samIssued)) throw new Error(`issuance failed: ${samIssued.failure.kind}`);
    const refused = await world.runtime.roster({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      envelope: samIssued.envelope,
    });
    expect(refused).toMatchObject({ failure: { kind: "denied" } });
    const samContext = await world.runtime.context({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      envelope: samIssued.envelope,
    });
    if (isFailed(samContext)) throw new Error(`context failed: ${samContext.failure.kind}`);
    expect(samContext.administrator).toBe(false);
  }, 30_000);

  it("[E4][E7] context and commands refuse signed claims without expiry", async () => {
    await createCloudflareConformanceWorld(env);
    const signer = await createEphemeralSigner("key-missing-expiry");
    const key = await verificationKeyOf(signer);
    const runtime = createCloudflareRuntime({
      env: env as Env,
      signer,
      keys: new Map([[key.keyId, key]]),
      organizationIds: conformanceOrganizationIds(),
    });
    const issued = await runtime.accessFromEvidence({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      evidence: CONFORMANCE_PRINCIPALS.dana.evidence,
    });
    if (isFailed(issued)) throw new Error(`issuance failed: ${issued.failure.kind}`);
    const { exp: _exp, ...claims } = issued.envelope.claims;
    const envelope = {
      ...issued.envelope,
      claims: claims as never,
      signature: await signer.sign(canonicalJson(claims as never)),
    };
    const context = await runtime.context({ interfaceVersion: AUTHORITY_INTERFACE_VERSION, envelope });
    const command = await runtime.command({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      idempotencyKey: "missing-expiry",
      authorization: { kind: "access-envelope", envelope },
      kind: "select-hat",
      operationId: MERIDIAN,
      grantId: "g-mer-3",
    });
    expect.soft(context).toMatchObject({ failure: { kind: "unauthenticated" } });
    expect.soft(command).toMatchObject({ ok: false, failure: { kind: "unauthenticated" } });
  }, 30_000);

  it("[A13] fails refresh after unlink even when the revocation outbox has not drained", async () => {
    const world = await createCloudflareConformanceWorld(env);
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const issued = await world.runtime.accessFromEvidence({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      evidence: dana.evidence,
    });
    expect(isFailed(issued)).toBe(false);
    if (isFailed(issued) || issued.refresh.kind !== "rotated") return;

    const unlinked = await post(organization(dana.organizationId), "/unlink-principal", {
      actorId: dana.actorId,
      byActorId: dana.actorId,
      idempotencyKey: "runtime-unlink-without-drain",
    });
    expect(unlinked.ok).toBe(true);
    const refreshed = await world.runtime.refresh({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      handle: issued.refresh.handle,
    });
    expect(isFailed(refreshed)).toBe(true);
    if (isFailed(refreshed)) expect(refreshed.failure.kind).toBe("unauthenticated");
  }, 30_000);

  it("[A10] serializes one provider subject across concurrent organization claims", async () => {
    const firstId = "org-activation-race-a";
    const secondId = "org-activation-race-b";
    for (const organizationId of [firstId, secondId]) {
      const stub = organization(organizationId);
      await post(stub, "/reset", {});
      const bootstrapped = await post(stub, "/bootstrap", {
        organizationId,
        actors: [{ actorId: "actor-admin" }, { actorId: "actor-target" }],
        principalLinks: [{ provider: "idp", subject: `${organizationId}-admin`, actorId: "actor-admin" }],
        orgAdmins: ["actor-admin"],
      });
      expect(bootstrapped.ok).toBe(true);
    }
    const signer = await createEphemeralSigner("key-activation-race");
    const key = await verificationKeyOf(signer);
    const runtime = createCloudflareRuntime({
      env: env as Env,
      signer,
      keys: new Map([[key.keyId, key]]),
      organizationIds: [firstId, secondId],
    });
    const issue = (organizationId: string) => runtime.activationRequest({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      organizationId,
      actorId: "actor-target",
      evidence: { provider: "idp", subject: `${organizationId}-admin` },
    });
    const [first, second] = await Promise.all([issue(firstId), issue(secondId)]);
    expect(isFailed(first)).toBe(false);
    expect(isFailed(second)).toBe(false);
    if (isFailed(first) || isFailed(second)) return;

    const claim = { provider: "idp", subject: "one-raced-subject" };
    const results = await Promise.all([
      runtime.activationAccept({ interfaceVersion: AUTHORITY_INTERFACE_VERSION, secret: first.secret, evidence: claim }),
      runtime.activationAccept({ interfaceVersion: AUTHORITY_INTERFACE_VERSION, secret: second.secret, evidence: claim }),
    ]);
    expect(results.filter((result) => !isFailed(result))).toHaveLength(1);
    expect(results.filter((result) => isFailed(result)).map((result) => isFailed(result) && result.failure.kind)).toEqual(["denied"]);

    const winner = isFailed(results[0]!)
      ? { organizationId: secondId, secret: second.secret }
      : { organizationId: firstId, secret: first.secret };
    const loser = winner.organizationId === firstId
      ? { organizationId: secondId, secret: second.secret }
      : { organizationId: firstId, secret: first.secret };
    const replay = await runtime.activationAccept({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      secret: winner.secret,
      evidence: claim,
    });
    expect(isFailed(replay)).toBe(false);
    if (!isFailed(replay)) expect(replay.applied).toBe(false);

    await post(organization(loser.organizationId), "/revoke-activation", {
      actorId: "actor-target",
      byActorId: "operator",
      operator: true,
      idempotencyKey: "revoke-losing-activation",
    });
    const terminal = await runtime.activationAccept({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      secret: loser.secret,
      evidence: claim,
    });
    expect(isFailed(terminal)).toBe(true);
    if (isFailed(terminal)) expect(terminal.failure.kind).toBe("unauthenticated");
  }, 30_000);

  it("request-access asks as the evidence it carries, not the shell authorization", async () => {
    const world = await createCloudflareConformanceWorld(env);
    const invitee = CONFORMANCE_PRINCIPALS.inviteeLead;
    const result = await world.runtime.command({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      idempotencyKey: "runtime-request-own-evidence",
      kind: "request-access",
      operationId: MERIDIAN,
      evidence: invitee.evidence,
      note: "the request's own evidence",
      // The shell authorization names a different linked principal. The
      // request's own evidence is the request; the envelope only proves a
      // caller exists.
      authorization: {
        kind: "fresh-evidence",
        evidence: CONFORMANCE_PRINCIPALS.dana.evidence,
        operationId: MERIDIAN,
      },
    });
    expect(result.ok).toBe(true);

    const response = await operation(MERIDIAN).fetch("https://authority.internal/snapshot");
    const snapshot = (await response.json()) as {
      value: { accessRequests: { organization_id: string; actor_id: string; note?: string }[] };
    };
    const queued = snapshot.value.accessRequests.find((request) => request.note === "the request's own evidence");
    expect(queued).toBeDefined();
    expect(queued?.organization_id).toBe(invitee.organizationId);
    expect(queued?.actor_id).toBe(invitee.actorId);
  }, 30_000);

  it("refuses a disabled actor's fresh-evidence command while the projection is stale", async () => {
    const world = await createCloudflareConformanceWorld(env);
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const sam = CONFORMANCE_PRINCIPALS.sam;
    const org = organization(dana.organizationId);
    const disabled = await post(org, "/disable", {
      actorId: dana.actorId,
      byActorId: dana.actorId,
      idempotencyKey: "runtime-disable-dana",
    });
    expect(disabled.ok).toBe(true);
    // the operation's projection has not received the roster yet: its own
    // actor row still says enabled. The live organization read is the gate.

    const result = await world.runtime.command({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      idempotencyKey: "runtime-disabled-command",
      kind: "disable-actor",
      organizationId: dana.organizationId,
      actorId: sam.actorId,
      authorization: { kind: "fresh-evidence", evidence: dana.evidence, operationId: MERIDIAN },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.kind).toBe("not-admitted");

    const actor = await (await org.fetch(
      `https://authority.internal/actor?actorId=${encodeURIComponent(sam.actorId)}`,
    )).json() as { value?: { disabled: boolean } };
    expect(actor.value?.disabled).toBe(false);
  }, 30_000);

  it("warns on host-asserted fresh evidence and can refuse it before the break [A18]", async () => {
    const { runtime } = await createCloudflareConformanceWorld(env);
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const sam = CONFORMANCE_PRINCIPALS.sam;
    const command = (idempotencyKey: string) => ({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      idempotencyKey,
      kind: "update-actor" as const,
      organizationId: dana.organizationId,
      actorId: sam.actorId,
      displayName: "Host Asserted",
      authorization: { kind: "fresh-evidence" as const, evidence: dana.evidence, operationId: MERIDIAN },
    });

    // Opt-in refusal first: with the switch absent the command lands; the
    // switch turns the legacy kind into a named refusal.
    const signer = await createEphemeralSigner("host-asserted-refuse");
    const key = await verificationKeyOf(signer);
    const refusing = createCloudflareRuntime({
      env: env as Env,
      signer,
      keys: new Map([[key.keyId, key]]),
      organizationIds: conformanceOrganizationIds(),
      refuseHostAssertedFreshEvidence: true,
    } as unknown as Parameters<typeof createCloudflareRuntime>[0]);
    const refused = await refusing.command(command("host-asserted-refused"));
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.failure.kind).toBe("denied");
      expect(refused.failure.detail ?? "").toContain("host-asserted");
    }

    // The warning fires on the legacy kind with the switch off, so a
    // deployment can see residual use before the break.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const allowed = await runtime.command(command("host-asserted-allowed"));
      expect(allowed.ok).toBe(true);
      const logged = warn.mock.calls.map((args) => String(args[0])).join("\n");
      expect(logged).toContain("host-asserted-fresh-evidence");
    } finally {
      warn.mockRestore();
    }
  }, 30_000);

  it("runtimeFor reads the refusal switch from the environment [A18]", async () => {
    await createCloudflareConformanceWorld(env);
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const sam = CONFORMANCE_PRINCIPALS.sam;
    const envWithDirectory = {
      ...env,
      AUTHORITY_ORGANIZATION_IDS: conformanceOrganizationIds().join(","),
    } as Env;
    const command = (idempotencyKey: string) => ({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      idempotencyKey,
      kind: "update-actor" as const,
      organizationId: dana.organizationId,
      actorId: sam.actorId,
      displayName: "Env Wired",
      authorization: { kind: "fresh-evidence" as const, evidence: dana.evidence, operationId: MERIDIAN },
    });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // Default: the switch is off through runtimeFor, so the legacy kind is
      // accepted and nothing changes for a deployment that does not opt in.
      const allowed = await (await runtimeFor(envWithDirectory)).command(command("env-switch-off"));
      expect(allowed.ok).toBe(true);

      // The env variable reaches the runtime the upstream entrypoint builds.
      const refusing = await runtimeFor({
        ...envWithDirectory,
        AUTHORITY_REFUSE_HOST_ASSERTED_FRESH_EVIDENCE: "1",
      } as Env);
      const refused = await refusing.command(command("env-switch-on"));
      expect(refused.ok).toBe(false);
      if (!refused.ok) {
        expect(refused.failure.kind).toBe("denied");
        expect(refused.failure.detail ?? "").toContain("host-asserted");
      }
    } finally {
      warn.mockRestore();
    }
  }, 30_000);

  it("returns unavailable when a coordinator cannot be reached", async () => {
    const signer = await createEphemeralSigner("key-unavailable");
    const key = await verificationKeyOf(signer);
    const runtime = createCloudflareRuntime({
      env: failingCoordinatorEnv(),
      signer,
      keys: new Map([[key.keyId, key]]),
      organizationIds: ["org-unreachable"],
    });
    const issued = await runtime.accessFromEvidence({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      evidence: CONFORMANCE_PRINCIPALS.dana.evidence,
    });
    expect(isFailed(issued)).toBe(true);
    if (!isFailed(issued)) return;
    expect(issued.failure.kind).toBe("unavailable");
  }, 30_000);

  it("returns unavailable when the organization directory cannot be read during the exchange", async () => {
    const result = await evidenceFromProviderCode(failingCoordinatorEnv(), {
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      issuer: "https://idp.example",
      clientId: "client",
      redirectUri: "https://host.example/callback",
      code: "code-1",
      codeVerifier: "a".repeat(43),
      expectedNonce: "nonce-1",
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.kind).toBe("unavailable");
  });

  it("refuses an ambiguous principal link instead of resolving the first organization", async () => {
    await createCloudflareConformanceWorld(env);
    const ambiguousOrganization = "org-ambiguous-runtime";
    const org = organization(ambiguousOrganization);
    await post(org, "/reset", {});
    const bootstrapped = await post(org, "/bootstrap", {
      organizationId: ambiguousOrganization,
      actors: [{ actorId: "actor-ambiguous" }],
      principalLinks: [{
        provider: CONFORMANCE_PRINCIPALS.dana.evidence.provider,
        subject: CONFORMANCE_PRINCIPALS.dana.evidence.subject,
        actorId: "actor-ambiguous",
      }],
      orgAdmins: [],
      sealedIdpConfig: "sealed:test",
    });
    expect(bootstrapped.ok).toBe(true);

    const signer = await createEphemeralSigner("key-ambiguous");
    const key = await verificationKeyOf(signer);
    const runtime = createCloudflareRuntime({
      env: env as Env,
      signer,
      keys: new Map([[key.keyId, key]]),
      // the duplicate is last: a first-match resolver would return Harbor
      organizationIds: [...conformanceOrganizationIds(), ambiguousOrganization],
    });
    const issued = await runtime.accessFromEvidence({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      evidence: CONFORMANCE_PRINCIPALS.dana.evidence,
    });
    expect(isFailed(issued)).toBe(true);
    if (!isFailed(issued)) return;
    expect(issued.failure.kind).toBe("unavailable");
    expect(issued.failure.detail).toMatch(/ambiguous/);
  }, 30_000);
});

describe("the service-binding surface and the operator bypass", () => {
  // The organization coordinator's `activationRequest` skips the administrator
  // check when its input carries `operator: true`. That is deliberate — it is
  // how the ops surface mints a first administrator for an organization with
  // nobody to authorize it — and it is why the ops route is gated by a token.
  //
  // The runtime surface must never be a second way in, and it is held shut
  // three times over: the runtime checks `adminOfOrganization` itself, the
  // coordinator independently checks `isAdmin(byActorId)`, and `byActorId`
  // comes from resolved evidence rather than caller input — so the relay body
  // is built field by field and a smuggled `operator: true` is dropped.
  //
  // Any one of those is sufficient, which this test demonstrates the hard
  // way: removing the runtime check alone changes nothing, because the
  // coordinator refuses with the same detail, and spreading the caller's
  // input alone changes nothing, because the runtime refuses first. It takes
  // both to open the gate, and then this fails. Defence in depth is the
  // claim, so the combination is what is witnessed.
  it("does not let a binding caller smuggle `operator` past the admin check", async () => {
    const world = await createCloudflareConformanceWorld(env);
    // Sam is in Dana's organization and is not one of its administrators.
    const sam = CONFORMANCE_PRINCIPALS.sam;

    const smuggled = await world.runtime.activationRequest({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      organizationId: sam.organizationId,
      actorId: sam.actorId,
      evidence: sam.evidence,
      // not part of the portable input type; types are erased, so a caller
      // can send it regardless
      operator: true,
    } as never);
    expect(isFailed(smuggled)).toBe(true);
    if (!isFailed(smuggled)) throw new Error("unreachable");
    expect(smuggled.failure.kind).toBe("denied");
    expect(smuggled.failure.detail).toBe("the caller does not administer this organization");

    // Positive control: the same call as an administrator gets past the
    // standing check, so the denial above is about standing and not about
    // some unrelated refusal that would mask a real bypass.
    const admin = CONFORMANCE_PRINCIPALS.dana;
    const asAdmin = await world.runtime.activationRequest({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      organizationId: admin.organizationId,
      actorId: admin.actorId,
      evidence: admin.evidence,
    });
    // `denied` covers both "not an administrator" and "already has a
    // principal link", so the control is the detail: an administrator must
    // never be refused for standing.
    if (isFailed(asAdmin)) {
      expect(asAdmin.failure.detail).not.toBe("the caller does not administer this organization");
    }
  });
});
