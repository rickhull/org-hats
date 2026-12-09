// The fresh-evidence receipt seam (plans/fresh_evidence_receipt.md).
//
// The positive case came first and was proven red before `receiptGate`
// existed: while nothing verified a receipt the runtime refused every one,
// so each refusal below would have passed for the wrong reason. Now that it
// is green, every refusal here has been proven by deleting its own control,
// watching this suite fail, and restoring the control.
//
// Receipts are signed with the engine's own signer, which is what a minting
// producer will do. Verification is the authority-side contract and is
// tested independently of the eventual mint API shape.

import test from "node:test";
import assert from "node:assert/strict";

import {
  ACCESS_ENVELOPE_FORMAT,
  actorId,
  canonicalJson,
  FRESH_RECEIPT_FORMAT,
  FRESH_RECEIPT_VERSION,
  operationId,
  organizationId,
  siteId,
  teamId,
  type FreshReceiptClaimsV1,
  type SignedFreshReceipt,
} from "../src/contract.ts";
import { AUTHORITY_INTERFACE_VERSION } from "../src/authority/types.ts";
import type { TwinFixture } from "../src/authority/twins.ts";
import { fixedClock, webCryptoSigner, type Signer } from "../src/authority/internal.ts";
import {
  asJson,
  buildCommand,
  createTestEngine,
  failureOf,
  fixtureSnapshot,
  issueAccess,
  okOf,
  type TestEngine,
} from "./helpers.ts";

const NOW = 1_700_000_000;

const ORG = organizationId("org-receipt");
const OTHER_ORG = organizationId("org-receipt-other");
const ADMIN = actorId("actor-receipt-admin");
const PLAIN = actorId("actor-receipt-plain");
const TARGET = actorId("actor-receipt-target");
const DISABLED = actorId("actor-receipt-disabled");
const OP = operationId("op-receipt");
const OTHER_OP = operationId("op-receipt-other");
const SITE = siteId("site-receipt");
const TEAM = teamId("team-receipt");

const ADMIN_EVIDENCE = { provider: "idp", subject: "receipt-admin" } as const;

const fixture: TwinFixture = {
  // `name` is a closed union of the twin fixtures; a suite-local world
  // borrows one, as the roster suite does.
  name: "invitee",
  policy: {
    format: 1,
    id: "policy-receipt",
    version: "1",
    actions: ["observe"],
    roles: [{ title: "member", actions: ["observe"] }],
    readPolicy: { organizations: "granted-teams" },
  },
  snapshot: fixtureSnapshot({
    operations: [{ operationId: OP }, { operationId: OTHER_OP }],
    organizations: [{ organizationId: ORG }, { organizationId: OTHER_ORG }],
    actors: [
      { organizationId: ORG, actorId: ADMIN },
      { organizationId: ORG, actorId: PLAIN },
      { organizationId: ORG, actorId: TARGET },
      { organizationId: ORG, actorId: DISABLED, disabled: true },
    ],
    sites: [{ siteId: SITE, operationId: OP, aliases: [] }],
    teams: [{ teamId: TEAM, siteId: SITE, organizationId: ORG }],
    grants: [{
      grantId: "grant-receipt-admin",
      operationId: OP,
      organizationId: ORG,
      actorId: ADMIN,
      role: "member",
      target: { kind: "team", teamId: TEAM },
      primary: true,
    }],
    participations: [
      { organizationId: ORG, operationId: OP, status: "active" },
      { organizationId: ORG, operationId: OTHER_OP, status: "active" },
    ],
  }),
};

const setup = async (): Promise<{
  readonly engine: TestEngine;
  readonly signer: Signer;
}> => {
  const signer = await webCryptoSigner("receipt-test");
  const engine = await createTestEngine({
    clock: fixedClock(NOW),
    signer,
    fixtures: [fixture],
    principalLinks: [
      { provider: "idp", subject: "receipt-admin", organizationId: ORG, actorId: ADMIN },
      { provider: "idp", subject: "receipt-disabled", organizationId: ORG, actorId: DISABLED },
    ],
    orgAdmins: { [ORG]: [ADMIN] },
  });
  return { engine, signer };
};

/** What the verifying producer attests: this principal proved itself at this
 * operation, now, single-use and short-lived. Overrides let one case differ
 * from a good receipt in exactly one respect. */
const mint = async (
  signer: Signer,
  overrides: Partial<FreshReceiptClaimsV1> = {},
  tamper: (claims: FreshReceiptClaimsV1) => FreshReceiptClaimsV1 = (claims) => claims,
): Promise<SignedFreshReceipt> => {
  const claims: FreshReceiptClaimsV1 = {
    v: FRESH_RECEIPT_VERSION,
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    principal: { organizationId: ORG, actorId: ADMIN },
    jti: "receipt-1",
    iat: NOW,
    exp: NOW + 600,
    amr: ["webauthn", "uv"],
    ...overrides,
  };
  // Signed before tampering, so a tampered receipt carries an authentic
  // signature over different claims — the forgery a verifier must catch.
  const signature = await signer.sign(canonicalJson(asJson(claims)));
  return {
    format: FRESH_RECEIPT_FORMAT,
    v: FRESH_RECEIPT_VERSION,
    keyId: signer.keyId,
    claims: tamper(claims),
    signature,
  };
};

const rename = (receipt: unknown, key: string, to = "Renamed") =>
  buildCommand(
    { kind: "update-actor", organizationId: ORG, actorId: TARGET, displayName: to },
    { kind: "fresh-receipt", receipt },
    key,
  );

test("a valid fresh receipt authorizes a fresh-mode command [A18]", async () => {
  const { engine, signer } = await setup();
  okOf(await engine.runtime.command(rename(await mint(signer), "receipt-positive")));

  const issue = await issueAccess(engine, ADMIN_EVIDENCE, OP);
  const roster = await engine.runtime.roster({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    envelope: issue.envelope,
  });
  assert.ok(!("failure" in roster), "the admin can read the roster back");
  const renamed = roster.actors.find((entry) => entry.actorId === TARGET);
  assert.equal(renamed?.displayName, "Renamed", "the receipt-authorized write landed");
});

test("a command declaring interface version 4 is refused once the interface is 5 [A18]", async () => {
  const { engine, signer } = await setup();
  // The receipt is the interface-5 addition. A runtime that speaks only 4
  // would accept the new authorization kind and then mishandle it, so the
  // declared version is what refuses the call first — before a receipt is
  // read as an envelope. Proven red before the bump: at interface 4 this
  // command is accepted and the write lands.
  const v4 = { ...rename(await mint(signer), "receipt-v4"), interfaceVersion: 4 as never };
  const result = await engine.runtime.command(v4);
  assert.equal(failureOf(result).kind, "wrong-interface-version");
});

test("the engine mints a receipt a fresh-mode command accepts", async () => {
  const { engine } = await setup();
  // The mint is an engine sibling, never a runtime method: a host receives
  // only `runtime`, so it cannot mint. Here the adapter is the verifier.
  const minted = await engine.mintFreshReceipt({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    evidence: { ...ADMIN_EVIDENCE, amr: ["webauthn", "uv"], authTime: NOW },
  });
  assert.ok(!("failure" in minted), `mint failed: ${JSON.stringify(minted)}`);
  assert.equal(minted.format, FRESH_RECEIPT_FORMAT);
  assert.equal(minted.claims.principal.actorId, ADMIN, "bound to the verified principal");
  assert.equal(minted.claims.operationId, OP);
  assert.deepEqual(minted.claims.amr, ["webauthn", "uv"], "the verifier's facts travel");
  assert.ok(minted.claims.exp > minted.claims.iat, "bounded in age");

  okOf(await engine.runtime.command(rename(minted, "receipt-minted", "Minted")));
  // Single use holds for a minted receipt too, not only a hand-built one.
  const replay = await engine.runtime.command(rename(minted, "receipt-minted-2", "Again"));
  assert.equal(failureOf(replay).kind, "unauthenticated");
});

test("a disabled actor cannot step up: the mint refuses", async () => {
  const { engine } = await setup();
  // The mint applies the admission checks issuance applies, so offboarding
  // closes the step-up path too. Without this a disabled administrator
  // could still be handed a signed receipt and spend it on a roster write.
  const refused = await engine.mintFreshReceipt({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    evidence: { provider: "idp", subject: "receipt-disabled" },
  });
  assert.ok("failure" in refused, "a disabled actor was minted a receipt");
  assert.equal(refused.failure.kind, "not-admitted");
});

test("a receipt is spent once: the second presentation is refused [A18]", async () => {
  const { engine, signer } = await setup();
  const receipt = await mint(signer);
  okOf(await engine.runtime.command(rename(receipt, "receipt-spend-1", "First")));
  // A different idempotency key, so this is a second act and not a retry
  // claiming the first one's result.
  const replay = await engine.runtime.command(rename(receipt, "receipt-spend-2", "Second"));
  assert.equal(failureOf(replay).kind, "unauthenticated");
  assert.match(failureOf(replay).detail ?? "", /already spent/);
});

test("an elapsed receipt is refused", async () => {
  const { engine, signer } = await setup();
  const stale = await mint(signer, { iat: NOW - 1200, exp: NOW - 600 });
  const result = await engine.runtime.command(rename(stale, "receipt-expired"));
  assert.equal(failureOf(result).kind, "expired");
});

test("a receipt dated in the future is refused", async () => {
  const { engine, signer } = await setup();
  const ahead = await mint(signer, { iat: NOW + 60, exp: NOW + 600 });
  const result = await engine.runtime.command(rename(ahead, "receipt-future"));
  assert.equal(failureOf(result).kind, "unauthenticated");
  assert.match(failureOf(result).detail ?? "", /future/);
});

test("a receipt's principal cannot be swapped after signing", async () => {
  const { engine, signer } = await setup();
  // Minted for the administrator, rewritten to name a plain actor. Without
  // the signature check this would authorize a roster write as someone the
  // producer never verified.
  const swapped = await mint(signer, {}, (claims) => ({
    ...claims,
    principal: { organizationId: ORG, actorId: PLAIN },
  }));
  const result = await engine.runtime.command(rename(swapped, "receipt-swapped"));
  assert.equal(failureOf(result).kind, "invalid-signature");
});

test("a receipt's principal cannot be swapped while the signature is being checked [A18]", async () => {
  // The static swap above is caught by the signature check. This is the
  // same attack through the async window: the gate holds the parsed claims
  // by reference and awaits `signer.verify`, and an in-process caller can
  // rewrite them while the gate is suspended. The envelope path snapshots
  // its claims before awaiting the key (src/access/verify.ts); the receipt
  // gate must not defend less.
  const inner = await webCryptoSigner("receipt-race");
  // Signed for the plain actor, who administers nothing: the signature
  // covers these claims and only these claims.
  const receipt = await mint(inner, { principal: { organizationId: ORG, actorId: PLAIN } });
  let raced = false;
  const racing: Signer = {
    keyId: inner.keyId,
    algorithm: inner.algorithm,
    publicKey: () => inner.publicKey(),
    sign: (payload) => inner.sign(payload),
    verify: async (payload, signature) => {
      raced = true;
      (receipt.claims as { principal: unknown }).principal = {
        organizationId: ORG,
        actorId: ADMIN,
      };
      return inner.verify(payload, signature);
    },
  };
  const engine = await createTestEngine({
    clock: fixedClock(NOW),
    signer: racing,
    fixtures: [fixture],
    principalLinks: [
      { provider: "idp", subject: "receipt-admin", organizationId: ORG, actorId: ADMIN },
      { provider: "idp", subject: "receipt-disabled", organizationId: ORG, actorId: DISABLED },
    ],
    orgAdmins: { [ORG]: [ADMIN] },
  });
  // Without the snapshot this passes as the administrator — a receipt
  // signed for a plain actor authorizing a roster write. The gate must use
  // the claims the signature covered, and the plain actor is refused.
  const result = await engine.runtime.command(rename(receipt, "receipt-race"));
  assert.ok(raced, "the gate awaited the signer, so the race window is real");
  assert.equal(failureOf(result).kind, "denied");
});

test("an org-scoped command accepts a receipt minted at any operation", async () => {
  const { engine, signer } = await setup();
  // The roster commands at the centre of this — create-actor, update-actor,
  // appoint-administrator, unlink-principal, revoke-activation — are
  // organization-coordinated and not operation-bound, so the engine passes
  // no `boundTo` and the receipt's operation is deliberately not a guard.
  //
  // That is the right answer rather than an oversight: the receipt attests
  // that this principal proved itself, administrator standing is held at the
  // organization rather than per operation, and the envelope path already
  // treats org-scoped acts the same way. The operation binding constrains
  // operation-bound commands, which the next case covers.
  const elsewhere = await mint(signer, { operationId: OTHER_OP });
  okOf(await engine.runtime.command(rename(elsewhere, "receipt-org-scoped", "Elsewhere")));
});

test("a receipt minted for one operation does not authorize a command in another", async () => {
  const { engine, signer } = await setup();
  const elsewhere = await mint(signer, { operationId: OTHER_OP });
  const result = await engine.runtime.command(buildCommand(
    { kind: "request-team", operationId: OP, organizationId: ORG, teamId: teamId("team-new"), siteId: SITE },
    { kind: "fresh-receipt", receipt: elsewhere },
    "receipt-wrong-op",
  ));
  assert.equal(failureOf(result).kind, "wrong-binding");
});

test("the two signed formats are not interchangeable", async () => {
  const { engine, signer } = await setup();
  const receipt = await mint(signer);
  const issue = await issueAccess(engine, ADMIN_EVIDENCE, OP);

  // A receipt where an envelope belongs. Both are signed with the same key,
  // so only the format marker distinguishes them.
  const asEnvelope = await engine.runtime.command(buildCommand(
    { kind: "update-actor", organizationId: ORG, actorId: TARGET, displayName: "Nope" },
    { kind: "access-envelope", envelope: receipt as never },
    "receipt-as-envelope",
  ));
  assert.equal(failureOf(asEnvelope).kind, "wrong-interface-version");

  // An envelope where a receipt belongs.
  const asReceipt = await engine.runtime.command(rename(issue.envelope, "envelope-as-receipt", "Nope"));
  assert.equal(failureOf(asReceipt).kind, "wrong-interface-version");
  assert.match(failureOf(asReceipt).detail ?? "", /fresh receipt/);
  assert.equal(issue.envelope.format, ACCESS_ENVELOPE_FORMAT, "the envelope was well-formed");
});
