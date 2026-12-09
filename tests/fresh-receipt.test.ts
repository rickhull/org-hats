// The fresh-evidence receipt seam (plans/fresh_evidence_receipt.md).
//
// This file holds one case on purpose. A receipt's refusal cases — second
// presentation, expired age, wrong principal, wrong operation, kind
// confusion — all pass vacuously while nothing verifies a receipt, because
// the runtime refuses every receipt it is handed. So the positive case is
// the only one whose failure is evidence at this stage, and the refusals
// join it after it is green, each proven by removing its own control.
//
// The receipt here is signed with the engine's own signer, which is what
// the minting producer will do. Verification is the authority-side contract
// and is deliberately tested independently of the eventual mint API shape.

import test from "node:test";
import assert from "node:assert/strict";

import {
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
import { fixedClock, webCryptoSigner } from "../src/authority/internal.ts";
import { asJson, buildCommand, createTestEngine, fixtureSnapshot, okOf } from "./helpers.ts";

const NOW = 1_700_000_000;

const ORG = organizationId("org-receipt");
const ADMIN = actorId("actor-receipt-admin");
const TARGET = actorId("actor-receipt-target");
const OP = operationId("op-receipt");
const SITE = siteId("site-receipt");
const TEAM = teamId("team-receipt");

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
    operations: [{ operationId: OP }],
    organizations: [{ organizationId: ORG }],
    actors: [
      { organizationId: ORG, actorId: ADMIN },
      { organizationId: ORG, actorId: TARGET },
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
    participations: [{ organizationId: ORG, operationId: OP, status: "active" }],
  }),
};

test("a valid fresh receipt authorizes a fresh-mode command", async () => {
  const clock = fixedClock(NOW);
  const signer = await webCryptoSigner("receipt-test");
  const engine = await createTestEngine({
    clock,
    signer,
    fixtures: [fixture],
    principalLinks: [
      { provider: "idp", subject: "receipt-admin", organizationId: ORG, actorId: ADMIN },
    ],
    orgAdmins: { [ORG]: [ADMIN] },
  });

  // What the verifying producer attests: this principal proved itself at
  // this operation, now, and the attestation is single-use and short-lived.
  const claims: FreshReceiptClaimsV1 = {
    v: FRESH_RECEIPT_VERSION,
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: OP,
    principal: { organizationId: ORG, actorId: ADMIN },
    jti: "receipt-positive-1",
    iat: NOW,
    exp: NOW + 600,
    amr: ["webauthn", "uv"],
  };
  const receipt: SignedFreshReceipt = {
    format: FRESH_RECEIPT_FORMAT,
    v: FRESH_RECEIPT_VERSION,
    keyId: signer.keyId,
    claims,
    signature: await signer.sign(canonicalJson(asJson(claims))),
  };

  const result = await engine.runtime.command(buildCommand(
    { kind: "update-actor", organizationId: ORG, actorId: TARGET, displayName: "Renamed" },
    { kind: "fresh-receipt", receipt },
    "receipt-positive-update",
  ));

  // The whole point of the slice: a receipt the issuer signed stands where
  // an unproven `fresh-evidence` value stands today.
  okOf(result);

  const roster = await engine.runtime.roster({
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    envelope: (await engine.runtime.accessFromEvidence({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: OP,
      evidence: { provider: "idp", subject: "receipt-admin" },
    }) as { envelope: Parameters<typeof engine.runtime.context>[0]["envelope"] }).envelope,
  });
  assert.ok(!("failure" in roster), "the admin can read the roster back");
  const renamed = roster.actors.find((entry) => entry.actorId === TARGET);
  assert.equal(renamed?.displayName, "Renamed", "the receipt-authorized write landed");
});
