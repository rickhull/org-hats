// The Cloudflare receipt verifier (specs/authority.md A18): the
// runtime that mints receipts must also verify them, so a fresh-mode
// command can be driven by a receipt the consumer's deployment mints —
// which is the slice that moves their pin.
//
// The positive case was proven red against the by-name refusal this runtime
// carried while the verifier did not exist. The refusals that follow are
// each proven by deleting their own control, watching this suite fail, and
// restoring it — the same discipline as tests/fresh-receipt.test.ts.

import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  AUTHORITY_INTERFACE_VERSION,
  canonicalJson,
  createInMemoryAuthority,
  FRESH_RECEIPT_FORMAT,
  FRESH_RECEIPT_VERSION,
  isFailed,
  type ActivationRequestResult,
  type Failed,
  type FreshReceiptClaimsV1,
  type SignedFreshReceipt,
} from "org-hats/authority";
import { ed25519VerifyKey } from "org-hats/access";
import { CONFORMANCE_INVITEE, CONFORMANCE_PRINCIPALS, CONFORMANCE_WORLD } from "org-hats/conformance";
import type { Env } from "../src/env";
import type { StateRow } from "../src/state";
import { createCloudflareConformanceWorld } from "../src/conformance";
import { call } from "./helpers";
import {
  createCloudflareRuntime,
  createEphemeralSigner,
  verificationKeyOf,
  type CloudflareSigner,
} from "../src/runtime";

const HARBOR = CONFORMANCE_PRINCIPALS.dana.organizationId;
const DANA = CONFORMANCE_PRINCIPALS.dana.actorId;
const SAM = CONFORMANCE_PRINCIPALS.sam.actorId;
/** The conformance home operation, by id: the packaged conformance entry
 * exports the principals and the world, not the twin constants. */
const MERIDIAN = "op-9f2e6ad4";

const conformanceOrganizationIds = (): readonly string[] => [...new Set(
  CONFORMANCE_WORLD.fixtures.flatMap((fixture) =>
    fixture.snapshot.organizations.map((record) => record.organizationId),
  ),
)];

const nowSeconds = (): number => Math.floor(Date.now() / 1000);

/** The world's coordinators, plus a runtime whose signer the test holds, so
 * a receipt can be minted the way a producer mints one and forged the way a
 * forger would, from one key. */
const setup = async (): Promise<{
  readonly runtime: ReturnType<typeof createCloudflareRuntime>;
  readonly signer: CloudflareSigner;
}> => {
  await createCloudflareConformanceWorld(env);
  const signer = await createEphemeralSigner("receipt-verifier");
  const key = await verificationKeyOf(signer);
  const runtime = createCloudflareRuntime({
    env,
    signer,
    keys: new Map([[key.keyId, key]]),
    organizationIds: conformanceOrganizationIds(),
  });
  return { runtime, signer };
};

/** What a verifying producer attests, signed by the runtime's own key:
 * this principal proved itself at this operation, now, single-use and
 * short-lived. Overrides let one case differ from a good receipt in
 * exactly one respect; `tamper` rewrites the carried claims after signing,
 * so a forged receipt carries an authentic signature over different
 * claims — the forgery a verifier must catch. */
const mint = async (
  signer: CloudflareSigner,
  overrides: Partial<FreshReceiptClaimsV1> = {},
  tamper: (claims: FreshReceiptClaimsV1) => FreshReceiptClaimsV1 = (claims) => claims,
): Promise<SignedFreshReceipt> => {
  const claims: FreshReceiptClaimsV1 = {
    v: FRESH_RECEIPT_VERSION,
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: MERIDIAN,
    principal: { organizationId: HARBOR, actorId: DANA },
    jti: "receipt-1",
    iat: nowSeconds(),
    exp: nowSeconds() + 600,
    amr: ["webauthn", "uv"],
    ...overrides,
  };
  const signature = await signer.sign(canonicalJson(claims as never));
  return {
    format: FRESH_RECEIPT_FORMAT,
    v: FRESH_RECEIPT_VERSION,
    keyId: signer.keyId,
    claims: tamper(claims),
    signature,
  };
};

const rename = (
  runtime: ReturnType<typeof createCloudflareRuntime>,
  receipt: unknown,
  key: string,
  displayName = "Renamed",
): Promise<{ readonly ok: boolean; readonly failure?: { readonly kind: string; readonly detail?: string } }> =>
  runtime.command({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    idempotencyKey: key,
    kind: "update-actor",
    organizationId: HARBOR,
    actorId: SAM,
    displayName,
    authorization: { kind: "fresh-receipt", receipt },
  });

const actorView = async (actorId: string): Promise<{ displayName?: string } | undefined> => {
  const response = await env.ORGANIZATION.get(env.ORGANIZATION.idFromName(HARBOR)).fetch(
    `https://authority.internal/actor?actorId=${encodeURIComponent(actorId)}`,
  );
  const body = (await response.json()) as { value?: { displayName?: string } };
  return body.value;
};

/** The operator surface the restore drill runs through, scoped to what this
 * suite needs: export and restore of one organization. */
const OPS_TOKEN = { authorization: "Bearer test-ops-token" };
interface Snapshot {
  readonly coordinator: string;
  readonly schemaVersion: string;
  readonly tables: Record<string, StateRow[]>;
}
const exportOrganization = async (id: string): Promise<Snapshot> => {
  const response = await SELF.fetch(
    `https://authority.internal/ops/export?coordinator=organization&id=${encodeURIComponent(id)}`,
    { headers: OPS_TOKEN },
  );
  expect(response.status).toBe(200);
  return (await response.json()) as Snapshot;
};
const restoreOrganization = async (id: string, snapshot: unknown) => {
  const response = await SELF.fetch("https://authority.internal/ops/restore", {
    method: "POST",
    headers: { ...OPS_TOKEN, "content-type": "application/json" },
    body: JSON.stringify({ coordinator: "organization", id, snapshot }),
  });
  return { status: response.status, body: (await response.json()) as { ok?: boolean; failure?: { kind: string; detail?: string } } };
};

describe("the Cloudflare runtime's receipt verifier", () => {
  it("a valid fresh receipt authorizes a fresh-mode command [A18]", async () => {
    const { runtime, signer } = await setup();
    const result = await rename(runtime, await mint(signer), "receipt-positive");
    expect(result.ok, JSON.stringify(result.failure)).toBe(true);

    const sam = await actorView(SAM);
    expect(sam?.displayName, "the receipt-authorized write landed").toBe("Renamed");
  }, 30_000);

  it("a receipt is spent once: the second presentation is refused [A18]", async () => {
    const { runtime, signer } = await setup();
    const receipt = await mint(signer, { jti: "receipt-spend" });
    const first = await rename(runtime, receipt, "receipt-spend-1", "First");
    expect(first.ok, JSON.stringify(first.failure)).toBe(true);
    // A different idempotency key, so this is a second act and not a retry
    // claiming the first one's result.
    const replay = await rename(runtime, receipt, "receipt-spend-2", "Second");
    expect(replay.ok).toBe(false);
    if (replay.ok) return;
    expect(replay.failure?.kind).toBe("unauthenticated");
    expect(replay.failure?.detail).toMatch(/already spent/);
  }, 30_000);

  it("an elapsed receipt is refused", async () => {
    const { runtime, signer } = await setup();
    const before = nowSeconds();
    const stale = await mint(signer, { jti: "receipt-expired", iat: before - 1200, exp: before - 600 });
    const result = await rename(runtime, stale, "receipt-expired");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure?.kind).toBe("expired");
  }, 30_000);

  it("a receipt dated in the future is refused", async () => {
    const { runtime, signer } = await setup();
    const at = nowSeconds();
    const ahead = await mint(signer, { jti: "receipt-future", iat: at + 60, exp: at + 600 });
    const result = await rename(runtime, ahead, "receipt-future");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure?.kind).toBe("unauthenticated");
    expect(result.failure?.detail).toMatch(/future/);
  }, 30_000);

  it("a receipt's principal cannot be swapped after signing", async () => {
    const { runtime, signer } = await setup();
    // Minted for the administrator, rewritten to name a plain actor. Without
    // the signature check this would authorize a roster write as someone the
    // producer never verified.
    const swapped = await mint(
      signer,
      { jti: "receipt-swapped" },
      (claims) => ({ ...claims, principal: { organizationId: HARBOR, actorId: SAM } }),
    );
    const result = await rename(runtime, swapped, "receipt-swapped");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure?.kind).toBe("invalid-signature");
  }, 30_000);

  it("a receipt naming an unknown key id is refused as unverified", async () => {
    const { runtime } = await setup();
    // Signed by a key this runtime never distributed — not a bad signature
    // but an unknown one, the rotation case the envelope verifier also
    // separates so the failure names what was actually wrong.
    const stranger = await createEphemeralSigner("receipt-stranger");
    const unsigned = await mint(stranger, { jti: "receipt-stranger" });
    const result = await rename(runtime, unsigned, "receipt-stranger");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure?.kind).toBe("invalid-signature");
    expect(result.failure?.detail).toMatch(/unknown key id/);
  }, 30_000);

  it("a disabled actor cannot spend a receipt", async () => {
    const { runtime, signer } = await setup();
    const receipt = await mint(signer, { jti: "receipt-disabled" });
    // Disabled after minting — the mint refuses a disabled actor, so the
    // disable gate is the one being proven here: the live organization read,
    // not the receipt, is the revocation promise.
    const disabled = await call(
      env.ORGANIZATION.get(env.ORGANIZATION.idFromName(HARBOR)),
      "POST",
      "/disable",
      { actorId: DANA, byActorId: DANA, idempotencyKey: "receipt-disable-dana" },
    );
    expect(disabled.body.ok).toBe(true);
    const result = await rename(runtime, receipt, "receipt-disabled");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure?.kind).toBe("not-admitted");
  }, 30_000);

  it("an org-scoped command accepts a receipt minted at any operation", async () => {
    const { runtime, signer } = await setup();
    // The roster commands at the centre of this — create-actor,
    // update-actor, appoint-administrator, unlink-principal,
    // revoke-activation — are organization-coordinated and not
    // operation-bound, so the runtime passes no expected operation and the
    // receipt's operation is deliberately not a guard: the receipt attests
    // that this principal proved itself, administrator standing is held at
    // the organization rather than per operation, and the envelope path
    // already treats org-scoped acts the same way.
    const elsewhere = await mint(signer, { jti: "receipt-org-scoped", operationId: "op-61a8e3f2" });
    const result = await rename(runtime, elsewhere, "receipt-org-scoped", "Elsewhere");
    expect(result.ok, JSON.stringify(result.failure)).toBe(true);
  }, 30_000);

  it("a receipt minted for one operation does not authorize a command in another", async () => {
    const { runtime, signer } = await setup();
    const elsewhere = await mint(signer, { jti: "receipt-wrong-op", operationId: "op-61a8e3f2" });
    const result = await runtime.command({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      idempotencyKey: "receipt-wrong-op",
      kind: "request-team",
      operationId: MERIDIAN,
      organizationId: HARBOR,
      teamId: "team-receipt-new",
      siteId: "site-e4a1c9b3",
      authorization: { kind: "fresh-receipt", receipt: elsewhere },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure?.kind).toBe("wrong-binding");
  }, 30_000);

  it("the two signed formats are not interchangeable", async () => {
    const { runtime, signer } = await setup();
    const receipt = await mint(signer, { jti: "receipt-format" });
    const issued = await runtime.accessFromEvidence({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      evidence: CONFORMANCE_PRINCIPALS.dana.evidence,
    });
    expect(!("failure" in issued), JSON.stringify("failure" in issued ? issued.failure : undefined)).toBe(true);
    if ("failure" in issued) return;

    // A receipt where an envelope belongs. Both are signed with the same
    // kind of key, so only the format marker distinguishes them.
    const receiptAsEnvelope = await runtime.command({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      idempotencyKey: "receipt-as-envelope",
      kind: "update-actor",
      organizationId: HARBOR,
      actorId: SAM,
      displayName: "Nope",
      authorization: { kind: "access-envelope", envelope: receipt as never },
    });
    expect(receiptAsEnvelope.ok).toBe(false);
    if (receiptAsEnvelope.ok) return;
    expect(receiptAsEnvelope.failure?.kind).toBe("wrong-interface-version");

    // An envelope where a receipt belongs.
    const asReceipt = await rename(runtime, issued.envelope, "envelope-as-receipt");
    expect(asReceipt.ok).toBe(false);
    if (asReceipt.ok) return;
    expect(asReceipt.failure?.kind).toBe("wrong-interface-version");
    expect(asReceipt.failure?.detail).toMatch(/fresh receipt/);
  }, 30_000);

  it("accepts a receipt the portable engine minted, and spends it once [A18]", async () => {
    // The real cross-runtime check: the two runtimes sign byte-identical
    // payloads by construction, so a Cloudflare-signature-over-Cloudflare-
    // canonicalization test would only agree with itself. What matters is
    // the deployed verifier accepting what the reference engine mints —
    // and the minted receipt being single-use here too.
    await createCloudflareConformanceWorld(env);
    const engine = await createInMemoryAuthority({
      fixtures: CONFORMANCE_WORLD.fixtures,
      principalLinks: CONFORMANCE_WORLD.principalLinks,
      orgAdmins: CONFORMANCE_WORLD.orgAdmins,
    });
    const material = await engine.verificationKey();
    const key = await ed25519VerifyKey(material.keyId, material.publicKey);
    const signer = await createEphemeralSigner("receipt-cross-runtime-unused");
    const runtime = createCloudflareRuntime({
      env,
      signer,
      keys: new Map([[key.keyId, key]]),
      organizationIds: conformanceOrganizationIds(),
    });
    const minted = await engine.mintFreshReceipt({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      evidence: { ...CONFORMANCE_PRINCIPALS.dana.evidence, amr: ["webauthn", "uv"] },
    });
    expect(!("failure" in minted), JSON.stringify("failure" in minted ? minted.failure : undefined)).toBe(true);
    if ("failure" in minted) return;

    const first = await rename(runtime, minted, "receipt-cross-runtime", "Portable");
    expect(first.ok, JSON.stringify(first.failure)).toBe(true);
    const sam = await actorView(SAM);
    expect(sam?.displayName, "the portable-minted receipt's write landed").toBe("Portable");

    const replay = await rename(runtime, minted, "receipt-cross-runtime-replay", "Again");
    expect(replay.ok).toBe(false);
    if (replay.ok) return;
    expect(replay.failure?.kind).toBe("unauthenticated");
    expect(replay.failure?.detail).toMatch(/already spent/);
  }, 30_000);

  it("a spent receipt is still spent after export, wipe, and restore [A18]", async () => {
    // A single-use control the drill forgot would turn recovery into a
    // replay window: a receipt spent before a wipe would spend again after
    // the restore, inside its own lifetime. The portable engine records
    // that as a limit — its spent set is coordinator memory, forgotten by
    // restore — and this deployment is the one that can afford not to.
    const { runtime, signer } = await setup();
    const receipt = await mint(signer, { jti: "receipt-restore" });
    const first = await rename(runtime, receipt, "receipt-restore-1", "First");
    expect(first.ok, JSON.stringify(first.failure)).toBe(true);

    const snapshot = await exportOrganization(HARBOR);
    expect(snapshot.tables["spent_receipts"]?.length).toBe(1);
    await call(env.ORGANIZATION.get(env.ORGANIZATION.idFromName(HARBOR)), "POST", "/reset", {});
    const restored = await restoreOrganization(HARBOR, snapshot);
    expect(restored.body.ok, JSON.stringify(restored.body.failure)).toBe(true);

    const replay = await rename(runtime, receipt, "receipt-restore-2", "Second");
    expect(replay.ok).toBe(false);
    if (replay.ok) return;
    expect(replay.failure?.kind).toBe("unauthenticated");
    expect(replay.failure?.detail).toMatch(/already spent/);
  }, 60_000);

  it("a fresh receipt authorizes an activation request for a pre-provisioned target [A16]", async () => {
    const { runtime, signer } = await setup();
    const admin = CONFORMANCE_PRINCIPALS.inviteeAdmin;
    const organization = admin.organizationId;
    const linked = new Set(
      CONFORMANCE_WORLD.principalLinks
        .filter((link) => link.organizationId === organization)
        .map((link) => link.actorId),
    );
    const target = CONFORMANCE_INVITEE.snapshot.actors
      .map((actor) => actor.actorId)
      .find((actorId) => !linked.has(actorId));
    expect(target, "an unclaimed actor in the invitee organization").toBeDefined();
    if (target === undefined) return;

    const receipt = await mint(signer, {
      jti: "activation-receipt",
      principal: { organizationId: organization, actorId: admin.actorId },
    });
    const method = (runtime as unknown as {
      activationRequestWithReceipt?: (input: unknown) => Promise<ActivationRequestResult | Failed>;
    }).activationRequestWithReceipt;
    expect(method, "the runtime exposes activationRequestWithReceipt").toBeDefined();
    if (method === undefined) return;

    const request = {
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      organizationId: organization,
      actorId: target,
      receipt,
    };
    const issued = await method(request);
    if (isFailed(issued)) throw new Error(`activation request failed: ${issued.failure.kind}`);

    const accepted = await runtime.activationAccept({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      secret: issued.secret,
      evidence: { provider: "idp", subject: "invitee-receipt-claim" },
    });
    if (isFailed(accepted)) throw new Error(`accept failed: ${accepted.failure.kind}`);
    expect(accepted.applied).toBe(true);
    expect(accepted.actor).toEqual({ organizationId: organization, actorId: target });

    // The receipt is spent: a second presentation is refused.
    const replay = await method(request);
    expect(isFailed(replay)).toBe(true);
    if (isFailed(replay)) expect(replay.failure.kind).toBe("unauthenticated");
  }, 30_000);
});
