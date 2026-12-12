import {
  ACCESS_ENVELOPE_FORMAT,
  ACCESS_ENVELOPE_VERSION,
  AUTHORITY_INTERFACE_VERSION,
  canonicalJson,
  commandPolicy,
  FRESH_RECEIPT_FORMAT,
  FRESH_RECEIPT_VERSION,
  isFailed,
  isFreshAuthorization,
  parseFreshReceipt,
  sha256Hex,
  type AccessEnvelopeClaimsV1,
  type AccessFromEvidenceInput,
  type AccessIssue,
  type ActivationAcceptInput,
  type ActivationAcceptance,
  type ActivationInspectInput,
  type ActivationInspection,
  type ActivationRequestInput,
  type ActivationRequestResult,
  type ActivationRequestWithReceiptInput,
  type AuthorityCommand,
  type AuthorityContext,
  type AuthorityRuntime,
  type CommandResult,
  type ContextRequest,
  type FreshReceiptClaimsV1,
  type HatSummary,
  type Failure,
  type PrincipalEvidence,
  type RefreshInput,
  type RosterRead,
  type RosterRequest,
  type SignedAccessEnvelope,
  type SignedFreshReceipt,
} from "org-hats/authority";
import {
  base64Decode,
  base64Encode,
  base64UrlEncode,
  ed25519VerifyKey,
  parseVerifyKeySet,
  serializeVerifyKeySet,
  utf8,
  verify,
  verifyKeysOf,
  type Failed,
  type VerifyKey,
  type VerifyKeySet,
} from "org-hats/access";
import { firstByRank, type ActiveGrant } from "org-hats";
import type { Env } from "./env";
import { subjectGuardName } from "./subject-guard";

/** The signing half the portable engine keeps internal. The Cloudflare
 * runtime signs at the Worker boundary; the operation coordinator never sees
 * the private key. */
export interface CloudflareSigner {
  readonly keyId: string;
  sign(payload: string): Promise<string>;
  publicKey(): Promise<string>;
}

export const createEphemeralSigner = async (keyId = `key-${crypto.randomUUID()}`): Promise<CloudflareSigner> => {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  return {
    keyId,
    sign: async (payload) =>
      base64UrlEncode(new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, pair.privateKey, utf8(payload)))),
    publicKey: async () =>
      base64Encode(new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer)),
  };
};

export const verificationKeyOf = async (signer: CloudflareSigner): Promise<VerifyKey> =>
  ed25519VerifyKey(signer.keyId, await signer.publicKey());

/** A signer from deployment configuration, or the ephemeral dev signer.
 *
 * The three signing variables travel as a set: none means the development
 * fallback, a partial set is a configuration error — a deployment that
 * meant to configure signing must not serve silently ephemeral — and a
 * full set is proven a pair at signer construction: the private half signs
 * a fixed probe the public half must verify, so a mismatch is an error
 * here, not an outage discovered when envelopes stop verifying. */
export const signerFromEnv = async (env: Env): Promise<CloudflareSigner> => {
  const key = env.AUTHORITY_SIGNING_KEY;
  const publicKeyRaw = env.AUTHORITY_SIGNING_PUBLIC_KEY;
  const keyId = env.AUTHORITY_SIGNING_KEY_ID;
  if (key === undefined || publicKeyRaw === undefined || keyId === undefined) {
    const present = [
      ...(key === undefined ? [] : ["AUTHORITY_SIGNING_KEY"]),
      ...(publicKeyRaw === undefined ? [] : ["AUTHORITY_SIGNING_PUBLIC_KEY"]),
      ...(keyId === undefined ? [] : ["AUTHORITY_SIGNING_KEY_ID"]),
    ];
    throw new Error(
      `partial signing-key configuration: ${present.join(", ")} set; configure all three or none`,
    );
  }
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    base64Decode(key),
    { name: "Ed25519" },
    false,
    ["sign"],
  );
  const publicKey = (await crypto.subtle.importKey(
    "raw",
    base64Decode(publicKeyRaw),
    { name: "Ed25519" },
    false,
    ["verify"],
  )) as CryptoKey;
  const probe = "org-hats signing-key pair probe";
  const probeSignature = await crypto.subtle.sign({ name: "Ed25519" }, privateKey, utf8(probe));
  if (!(await crypto.subtle.verify({ name: "Ed25519" }, publicKey, probeSignature, utf8(probe)))) {
    throw new Error("AUTHORITY_SIGNING_KEY and AUTHORITY_SIGNING_PUBLIC_KEY are not a key pair");
  }
  return {
    keyId,
    sign: async (payload) =>
      base64UrlEncode(new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, privateKey, utf8(payload)))),
    publicKey: async () => publicKeyRaw,
  };
};

/** Whether any signing variable is set — the set is all-or-none, so one
 * is enough to demand the rest. */
const hasSigningConfig = (env: Env): boolean =>
  env.AUTHORITY_SIGNING_KEY !== undefined ||
  env.AUTHORITY_SIGNING_PUBLIC_KEY !== undefined ||
  env.AUTHORITY_SIGNING_KEY_ID !== undefined;

let ephemeralSigner: Promise<CloudflareSigner> | undefined;

/** The runtime's signer: a configured, proven pair, or the per-isolate
 * development key when nothing is configured. */
export const signerFor = async (env: Env): Promise<CloudflareSigner> => {
  if (hasSigningConfig(env)) return signerFromEnv(env);
  ephemeralSigner ??= createEphemeralSigner();
  return ephemeralSigner;
};

/** The configured set plus the current signer, as one canonical set. */
export const verificationKeySet = async (
  env: Env,
  signer: CloudflareSigner,
): Promise<VerifyKeySet> => {
  const configured = (env.AUTHORITY_VERIFICATION_KEYS ?? "").trim();
  const set = configured.length === 0
    ? { format: "org-hats.verify-keys" as const, v: 1 as const, keys: [] }
    : parseVerifyKeySet(configured);
  const signing = {
    keyId: signer.keyId,
    algorithm: "Ed25519",
    publicKey: await signer.publicKey(),
  };
  return {
    format: set.format,
    v: set.v,
    keys: [...set.keys.filter((key) => key.keyId !== signer.keyId), signing],
  };
};

/** The verifier map: configured rotation keys plus the current signer. */
export const verificationKeys = async (
  env: Env,
  signer: CloudflareSigner,
): Promise<ReadonlyMap<string, VerifyKey>> => {
  const set = await verificationKeySet(env, signer);
  return verifyKeysOf(set);
};

export const serializedVerificationKeys = async (env: Env, signer: CloudflareSigner): Promise<string> =>
  serializeVerifyKeySet((await verificationKeySet(env, signer)).keys);

const now = (): number => Math.floor(Date.now() / 1000);

interface Envelope<T> {
  readonly ok: boolean;
  readonly value?: T;
  readonly failure?: Failure;
}

const failed = (failure: Failure): Failed => ({ failure });

interface Authorized {
  readonly organizationId: string;
  readonly actorId: string;
  readonly adminOfOperation: boolean;
  readonly adminOfOrganization: boolean;
  readonly claims?: AccessEnvelopeClaimsV1;
}

export interface CloudflareRuntimeOptions {
  readonly env: Env;
  readonly signer: CloudflareSigner;
  readonly keys: ReadonlyMap<string, VerifyKey>;
  /** The organization directory the runtime may consult for evidence
   * resolution. The conformance world supplies its fixtures; an operator
   * supplies the operations' known organizations. */
  readonly organizationIds: readonly string[];
  /** Refuse a fresh-mode command authorized by the legacy host-asserted
   * `fresh-evidence` kind, so a deployment can prove it is off the kind
   * before the next interface break removes it. Defaults to false; the
   * warning fires either way. */
  readonly refuseHostAssertedFreshEvidence?: boolean;
}

/** The portable `AuthorityRuntime` over the two coordinators. */
import {
  exchangeCodeForEvidence,
  parseSealedProviderConfig,
  type EvidenceFromProviderCodeInput,
  type EvidenceFromProviderCodeResult,
  type SealedProviderConfig,
} from "./exchange";

/** The exchange's outcome: verified evidence, and — when the subject is
 * already a principal this authority can mint for — a fresh-evidence receipt
 * minted at the site that did the verifying.
 *
 * The receipt is optional, and its absence is never an authorization answer.
 * The exchange's product is verified evidence: a first login arrives before
 * any principal link exists and spends that evidence on activation, so a
 * missing link must not fail the exchange. No receipt simply means no step-up
 * proof is on offer, and a fresh-mode command presented without one is
 * refused by the command, which is where the answer belongs. */
export type EvidenceFromProviderCodeOutcome =
  | {
      readonly ok: true;
      readonly evidence: PrincipalEvidence;
      readonly receipt?: SignedFreshReceipt;
    }
  | { readonly ok: false; readonly failure: Failure };

/** The provider-callback exchange as the Worker serves it: resolve the
 * sealed provider configuration from the organization directory — there is
 * no global registry — then exchange the code for verified evidence, and mint
 * a receipt for it. This runtime performed the discovery, the
 * authorization-code POST, the JWKS fetch, and the ID-token verification, so
 * it is the verifier here and minting is its privilege to exercise
 * (specs/authority.md A18). The portable seam is untouched; this is
 * runtime surface. */
export const evidenceFromProviderCode = async (
  env: Env,
  input: EvidenceFromProviderCodeInput,
): Promise<EvidenceFromProviderCodeOutcome> => {
  const organizationIds = (env.AUTHORITY_ORGANIZATION_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  for (const organizationId of organizationIds) {
    const stub = env.ORGANIZATION.get(env.ORGANIZATION.idFromName(organizationId));
    let result: {
      readonly ok: boolean;
      readonly value?: { readonly present: boolean; readonly config?: string };
    };
    try {
      const response = await stub.fetch("https://authority.internal/idp-config");
      result = (await response.json()) as typeof result;
    } catch (error) {
      // A directory member that cannot answer could be the one holding the
      // sealed configuration; do not claim no match.
      return {
        ok: false,
        failure: {
          kind: "unavailable",
          detail: error instanceof Error ? error.message : "the organization directory is unavailable",
        },
      };
    }
    if (!result.ok || result.value?.present !== true) continue;
    let config: SealedProviderConfig | undefined;
    try {
      config = parseSealedProviderConfig(result.value.config ?? "");
    } catch {
      continue; // a configuration this runtime cannot read is not a match
    }
    if (config.issuer !== input.issuer || config.clientId !== input.clientId) continue;
    const exchanged = await exchangeCodeForEvidence(input, config);
    if (!exchanged.ok) return exchanged;
    const receipt = await mintFreshReceipt(env, {
      operationId: input.operationId,
      evidence: exchanged.evidence,
    });
    return isFailed(receipt)
      ? { ok: true, evidence: exchanged.evidence }
      : { ok: true, evidence: exchanged.evidence, receipt };
  }
  return {
    ok: false,
    failure: { kind: "unauthenticated", detail: "no sealed provider configuration for this issuer" },
  };
};

/** The organization directory the runtime may consult for evidence
 * resolution: the configured list, trimmed, with empty entries dropped. */
export const organizationDirectory = (env: Env): readonly string[] =>
  (env.AUTHORITY_ORGANIZATION_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id.length > 0);

/** The one activation-secret digest rule: SHA-256 over UTF-8, lowercase hex,
 * stated as the shared primitive rather than restated — the receipt gate
 * hashes spend ids with the same rule, so one implementation answers for
 * every digest this package takes. */
export const activationSecretHash = (secret: string): Promise<string> => sha256Hex(secret);

/** The worker's runtime, built from its configuration: the signer, the
 * verification key set, and the organization directory. */
export const runtimeFor = async (env: Env): Promise<AuthorityRuntime> => {
  const signer = await signerFor(env);
  return createCloudflareRuntime({
    env,
    signer,
    keys: await verificationKeys(env, signer),
    organizationIds: organizationDirectory(env),
    refuseHostAssertedFreshEvidence: env.AUTHORITY_REFUSE_HOST_ASSERTED_FRESH_EVIDENCE === "1",
  });
};

/** One call to a coordinator stub. Module scope rather than a closure: the
 * receipt mint runs outside `createCloudflareRuntime` — it is not a runtime
 * method — and must translate an unreachable coordinator into the same
 * `unavailable` failure the runtime does. */
const call = async <T>(
  stub: DurableObjectStub,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<Envelope<T>> => {
  try {
    const response = await stub.fetch(`https://authority.internal${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    });
    return (await response.json()) as Envelope<T>;
  } catch (error) {
    // A coordinator that cannot answer is `unavailable`, not an exception
    // through the service binding. The portable seam returns failures.
    return {
      ok: false,
      failure: {
        kind: "unavailable",
        detail: error instanceof Error ? error.message : "the coordinator is unavailable",
      },
    };
  }
};

/** The principal link behind a piece of evidence, asked of every candidate
 * organization. Module scope and shared, not copied: the mint resolves the
 * same principal the session path resolves, so the ambiguity rule below is
 * one control with two callers. */
const resolveLink = async (
  env: Env,
  organizationIds: readonly string[],
  evidence: { readonly provider: string; readonly subject: string },
  preferredOrganizationId?: string,
): Promise<{ readonly actorId: string; readonly organizationId: string; readonly disabled: boolean } | Failed> => {
  const candidates = [...new Set([
    ...(preferredOrganizationId === undefined ? [] : [preferredOrganizationId]),
    ...organizationIds,
  ])];
  // The directory is not a registry: each organization holds its own
  // links, so the only global view is to ask every candidate. One
  // identity linked to two actors is a configuration fault, not a race
  // to win — return it as `unavailable` rather than silently resolving
  // whichever organization happened to be first.
  const matches: { actorId: string; organizationId: string; disabled: boolean }[] = [];
  for (const organizationId of candidates) {
    const result = await call<{ actorId: string; disabled: boolean }>(
      env.ORGANIZATION.get(env.ORGANIZATION.idFromName(organizationId)),
      "GET",
      `/resolve?provider=${encodeURIComponent(evidence.provider)}&subject=${encodeURIComponent(evidence.subject)}`,
    );
    if (result.ok && result.value !== undefined) {
      matches.push({ actorId: result.value.actorId, organizationId, disabled: result.value.disabled });
      continue;
    }
    if (result.failure?.kind !== "unauthenticated") return failed(result.failure ?? { kind: "unavailable" });
  }
  if (matches.length > 1) {
    return failed({
      kind: "unavailable",
      detail: "the principal link is ambiguous across organizations",
    });
  }
  const match = matches[0];
  if (match === undefined) {
    return failed({ kind: "unauthenticated", detail: "no principal link for this evidence" });
  }
  return match;
};

/** How long a minted receipt stands, in seconds. The portable engine's
 * default, restated because the two runtimes implement one interface: a
 * receipt authorizes one act, so its window is the step-up's rather than a
 * session's. */
export const FRESH_RECEIPT_LIFETIME_SECONDS = 300;

/** Mint a single-use fresh-evidence receipt for a principal **this runtime
 * has just verified**.
 *
 * Not a method on `AuthorityRuntime`, and it must not become one. A receipt
 * means the issuer verified this principal moments ago, which holds only
 * while the minter is the verifier; a mint a host could reach would sign
 * host-asserted evidence into an issuer signature — a receipt-minting
 * oracle, strictly worse than the `fresh-evidence` it replaces because the
 * output looks authoritative (specs/authority.md A18). So it is
 * exported from this module for its two callers — the WebAuthn assertion and
 * the provider exchange, the two sites that verify — and is never re-exported
 * from the package index or hung on the Worker's binding surface.
 *
 * It applies the admission check issuance applies, so a receipt is never
 * minted for an actor who could not be issued an envelope: a disabled actor
 * cannot step up. The operation is not checked for existence — a Durable
 * Object name always resolves — so the binding is attested as given and the
 * verifier is what holds it. */
export const mintFreshReceipt = async (
  env: Env,
  input: {
    readonly operationId: string;
    readonly evidence: PrincipalEvidence;
  },
): Promise<SignedFreshReceipt | Failed> => {
  const resolved = await resolveLink(env, organizationDirectory(env), input.evidence);
  if (isFailed(resolved)) return resolved;
  if (resolved.disabled) return failed({ kind: "not-admitted", detail: "actor disabled" });
  const signer = await signerFor(env);
  const iat = now();
  const claims: FreshReceiptClaimsV1 = {
    v: FRESH_RECEIPT_VERSION,
    interfaceVersion: AUTHORITY_INTERFACE_VERSION,
    operationId: input.operationId,
    principal: { organizationId: resolved.organizationId, actorId: resolved.actorId },
    jti: `fr-${crypto.randomUUID()}`,
    iat,
    exp: iat + FRESH_RECEIPT_LIFETIME_SECONDS,
    // The verifier's own facts, copied and never interpreted — the rule the
    // envelope claims follow. A step-up consumer reads these to tell
    // presence from verification.
    ...(input.evidence.amr === undefined ? {} : { amr: [...input.evidence.amr] }),
  };
  return {
    format: FRESH_RECEIPT_FORMAT,
    v: FRESH_RECEIPT_VERSION,
    keyId: signer.keyId,
    claims,
    signature: await signer.sign(canonicalJson(claims as never)),
  };
};

/** A migration signal, not an audit: a fresh-mode command still relying on
 * the host-asserted `fresh-evidence` kind says so in the log, so a
 * deployment can see residual use and prove it is off the kind before the
 * next interface break removes it. The authorized act still audits itself. */
const warnHostAssertedFreshEvidence = (commandKind: string): void => {
  console.warn(JSON.stringify({ event: "host-asserted-fresh-evidence", command: commandKind }));
};

export const createCloudflareRuntime = (options: CloudflareRuntimeOptions): AuthorityRuntime => {
  const { env, signer, keys, organizationIds, refuseHostAssertedFreshEvidence = false } = options;
  const organization = (organizationId: string): DurableObjectStub =>
    env.ORGANIZATION.get(env.ORGANIZATION.idFromName(organizationId));
  const operation = (operationId: string): DurableObjectStub =>
    env.OPERATION.get(env.OPERATION.idFromName(operationId));

  const newActivationSecret = (): string =>
    base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));

  const drain = async (operationId?: string, organizationId?: string): Promise<void> => {
    const jobs: Promise<unknown>[] = [];
    if (operationId !== undefined) jobs.push(call(operation(operationId), "POST", "/drain"));
    if (organizationId !== undefined) jobs.push(call(organization(organizationId), "POST", "/drain"));
    await Promise.allSettled(jobs);
  };

  const resolve = async (
    evidence: { readonly provider: string; readonly subject: string },
    preferredOrganizationId?: string,
  ): Promise<{ readonly actorId: string; readonly organizationId: string; readonly disabled: boolean } | Failed> =>
    resolveLink(env, organizationIds, evidence, preferredOrganizationId);

  const adminOfOrganization = async (organizationId: string, actorId: string): Promise<boolean> => {
    const result = await call<{ admin: boolean }>(
      organization(organizationId),
      "GET",
      `/admin?actorId=${encodeURIComponent(actorId)}`,
    );
    return result.ok === true && result.value?.admin === true;
  };

  const adminOfOperation = async (
    operationId: string,
    claims: AccessEnvelopeClaimsV1 | undefined,
  ): Promise<boolean> => {
    if (claims === undefined) return false;
    const config = await call<{
      adminRoles: readonly string[];
      configureActions: readonly string[];
    }>(operation(operationId), "GET", "/config");
    if (!config.ok || config.value === undefined) return false;
    return claims.hat.actions.some((action) => config.value?.configureActions.includes(action)) ||
      config.value.adminRoles.includes(claims.hat.role);
  };

  const verifyReceipt = async (
    receipt: unknown,
    operationId?: string,
  ): Promise<Authorized | Failed> => {
    // The receipt gate, mirroring `receiptGate` in the portable
    // organization coordinator — the two runtimes implement one normative
    // interface, so the order is the portable gate's: parse (which
    // snapshots the claims the signature covers), then the signature
    // under the key the receipt names from the rotation-aware set, then
    // expiry and future-dating, then the operation binding, then the
    // single use. Nothing is spent before it is proven, so a forged
    // receipt cannot burn a real id — and the binding precedes the spend,
    // so a receipt refused for another operation's command stays
    // spendable at its own.
    const parsed = parseFreshReceipt(receipt);
    if ("kind" in parsed) return failed(parsed);
    const { claims, keyId, signature } = parsed;
    const key = keys.get(keyId);
    if (key === undefined) {
      return failed({ kind: "invalid-signature", detail: `unknown key id ${keyId}` });
    }
    // A key predicate that throws has not verified anything — the same
    // rule the envelope verifier states as a value rather than an
    // exception.
    let signed: boolean;
    try {
      signed = await key.verify(canonicalJson(claims as never), signature);
    } catch {
      signed = false;
    }
    if (!signed) return failed({ kind: "invalid-signature" });
    const at = now();
    if (at >= claims.exp) return failed({ kind: "expired" });
    // A receipt dated in the future is not fresh evidence of anything;
    // the issuer's own clock set `iat`, so a forward `iat` means the
    // value did not come from this issuer's present.
    if (claims.iat > at) {
      return failed({ kind: "unauthenticated", detail: "the receipt is dated in the future" });
    }
    if (operationId !== undefined && claims.operationId !== operationId) {
      return failed({ kind: "wrong-binding", detail: "receipt belongs to another operation" });
    }
    // Single use, spent at the organization the signed claims name — the
    // owner of the principal the receipt resolves, and the one site every
    // presentation of this receipt reaches whatever command class carries
    // it, so one table answers for all of them. Durable where the
    // portable engine's set is coordinator-scoped: this is the deployment
    // that moves the consumer's pin.
    const digest = await sha256Hex(`${claims.operationId}/${claims.jti}`);
    const spent = await call<{ spent: true }>(
      organization(claims.principal.organizationId),
      "POST",
      "/spend-receipt",
      { digest, expiresAt: claims.exp },
    );
    if (!spent.ok || spent.value === undefined) return failed(spent.failure ?? { kind: "unavailable" });
    // The principal comes from the claims the signature covered, resolved
    // live at the organization: the live read is the disable gate, and a
    // receipt is never the revocation promise.
    const actor = await call<{
      readonly actorId: string;
      readonly displayName?: string;
      readonly disabled: boolean;
      readonly administrator: boolean;
    }>(
      organization(claims.principal.organizationId),
      "GET",
      `/actor?actorId=${encodeURIComponent(claims.principal.actorId)}`,
    );
    if (!actor.ok || actor.value === undefined) return failed(actor.failure ?? { kind: "unavailable" });
    if (actor.value.disabled) return failed({ kind: "not-admitted", detail: "actor disabled" });
    return {
      organizationId: claims.principal.organizationId,
      actorId: claims.principal.actorId,
      adminOfOperation: false,
      adminOfOrganization: actor.value.administrator,
    };
  };

  const authorize = async (command: AuthorityCommand): Promise<Authorized | Failed> => {
    const operationId = "operationId" in command ? command.operationId : undefined;
    if (command.authorization.kind === "access-envelope") {
      const result = await verify(
        command.authorization.envelope,
        keys,
        {
          now: now(),
          ...(operationId === undefined ? {} : { expectedOperationId: operationId }),
        },
      );
      if (isFailed(result)) return failed(result.failure);
      const claims = result.claims;
      return {
        organizationId: claims.actor.organizationId,
        actorId: claims.actor.actorId,
        adminOfOperation: await adminOfOperation(claims.operationId, claims),
        adminOfOrganization: await adminOfOrganization(claims.actor.organizationId, claims.actor.actorId),
        claims,
      };
    }
    if (command.authorization.kind === "fresh-receipt") {
      return verifyReceipt(command.authorization.receipt, operationId);
    }
    const policy = commandPolicy(command.kind);
    const preferred = policy !== undefined && !policy.operationBound && "organizationId" in command
      ? command.organizationId
      : undefined;
    const resolved = await resolve(command.authorization.evidence, preferred);
    if (isFailed(resolved)) return resolved;
    // The live organization read is the disable gate; the projection is not
    // the revocation promise. This matches the in-memory engine, which
    // refuses a disabled actor's fresh evidence before any handler runs.
    if (resolved.disabled) return failed({ kind: "not-admitted", detail: "actor disabled" });
    return {
      organizationId: resolved.organizationId,
      actorId: resolved.actorId,
      adminOfOperation: false,
      adminOfOrganization: await adminOfOrganization(resolved.organizationId, resolved.actorId),
    };
  };

  const sign = async (claims: AccessEnvelopeClaimsV1): Promise<SignedAccessEnvelope> => ({
    format: ACCESS_ENVELOPE_FORMAT,
    v: ACCESS_ENVELOPE_VERSION,
    keyId: signer.keyId,
    claims,
    signature: await signer.sign(canonicalJson(claims as never)),
  });

  const accessFromEvidence = async (input: AccessFromEvidenceInput): Promise<AccessIssue | Failed> => {
    if (input.interfaceVersion !== AUTHORITY_INTERFACE_VERSION) {
      return failed({ kind: "wrong-interface-version" });
    }
    await drain(input.operationId);
    const resolved = await resolve(input.evidence);
    if (isFailed(resolved)) return resolved;
    if (resolved.disabled) return failed({ kind: "not-admitted", detail: "actor disabled" });
    const issued = await call<{
      claims: AccessEnvelopeClaimsV1;
      refresh: AccessIssue["refresh"];
    }>(operation(input.operationId), "POST", "/issue", {
      organizationId: resolved.organizationId,
      actorId: resolved.actorId,
      ...(input.evidence.amr === undefined ? {} : { amr: [...input.evidence.amr] }),
      ...(input.evidence.authTime === undefined ? {} : { authTime: input.evidence.authTime }),
    });
    if (!issued.ok || issued.value === undefined) return failed(issued.failure ?? { kind: "unavailable" });
    return { envelope: await sign(issued.value.claims), refresh: issued.value.refresh };
  };

  const refresh = async (input: RefreshInput): Promise<AccessIssue | Failed> => {
    if (input.interfaceVersion !== AUTHORITY_INTERFACE_VERSION) {
      return failed({ kind: "wrong-interface-version" });
    }
    await drain(input.operationId);
    const issued = await call<{
      claims: AccessEnvelopeClaimsV1;
      refresh: AccessIssue["refresh"];
    }>(operation(input.operationId), "POST", "/refresh", { handle: input.handle });
    if (!issued.ok || issued.value === undefined) return failed(issued.failure ?? { kind: "unavailable" });
    return { envelope: await sign(issued.value.claims), refresh: issued.value.refresh };
  };

  const context = async (input: ContextRequest): Promise<AuthorityContext | Failed> => {
    if (input.interfaceVersion !== AUTHORITY_INTERFACE_VERSION) return failed({ kind: "wrong-interface-version" });
    const verified = await verify(input.envelope, keys, { now: now() });
    if (isFailed(verified)) return failed(verified.failure);
    const claims = verified.claims;
    const actor = await call<{ actorId: string; displayName?: string; disabled: boolean; administrator: boolean }>(
      organization(claims.actor.organizationId),
      "GET",
      `/actor?actorId=${encodeURIComponent(claims.actor.actorId)}`,
    );
    const org = await call<{ organizationId: string; longName: string | null }>(
      organization(claims.actor.organizationId),
      "GET",
      "/organization",
    );
    const op = await call<{
      operationId: string;
      operationLongName?: string;
      participation: "invited" | "accepted" | "active" | "revoked";
      wearableHats: readonly HatSummary[];
    }>(operation(claims.operationId), "POST", "/context", {
      organizationId: claims.actor.organizationId,
      actorId: claims.actor.actorId,
      role: claims.hat.role,
    });
    if (!op.ok || op.value === undefined) return failed(op.failure ?? { kind: "unavailable" });
    // The hat in force by the issuance ranking, not a role match: with two
    // grants of one role the first match is arbitrary. `HatSummary` carries
    // everything `firstByRank` reads (primary, role, target, grant id) with
    // unbranded ids, hence the structural cast.
    const ranked = firstByRank(op.value.wearableHats as unknown as readonly ActiveGrant[]);
    const selected = ranked === undefined
      ? undefined
      : op.value.wearableHats.find((hat) => hat.grantId === ranked.grantId);
    return {
      actor: {
        organizationId: claims.actor.organizationId,
        actorId: claims.actor.actorId,
        ...(actor.value?.displayName === undefined ? {} : { displayName: actor.value.displayName }),
      },
      // standing read live at the organization: presentation for hiding a
      // surface, never an authorization — commands check at the handler
      administrator: actor.value?.administrator === true,
      ...(org.value?.longName === null || org.value?.longName === undefined
        ? {}
        : { organizationLongName: org.value.longName }),
      operationId: claims.operationId,
      ...(op.value.operationLongName === undefined ? {} : { operationLongName: op.value.operationLongName }),
      participation: op.value.participation,
      wearableHats: op.value.wearableHats,
      ...(selected === undefined
        ? {}
        : {
            selectedHat: {
              role: claims.hat.role,
              actions: [...claims.hat.actions],
              target: selected.target,
              primary: selected.primary === true,
              grantId: selected.grantId,
              ...(selected.targetDisplayName === undefined
                ? {}
                : { targetDisplayName: selected.targetDisplayName }),
            },
          }),
      sites: claims.sites,
      ...(claims.amr === undefined ? {} : { amr: [...claims.amr] }),
      ...(claims.auth_time === undefined ? {} : { authTime: claims.auth_time }),
    };
  };

  // The organization roster read: the envelope proves the caller, standing
  // — live at the organization — decides who reads, and the two halves read
  // the two objects that own them (actors at the organization, teams at the
  // operation the envelope binds to). No fresh evidence: a read is not a
  // mutation.
  const roster = async (input: RosterRequest): Promise<RosterRead | Failed> => {
    if (input.interfaceVersion !== AUTHORITY_INTERFACE_VERSION) return failed({ kind: "wrong-interface-version" });
    const verified = await verify(input.envelope, keys, { now: now() });
    if (isFailed(verified)) return failed(verified.failure);
    const claims = verified.claims;
    const organizationId = claims.actor.organizationId;
    if (!(await adminOfOrganization(organizationId, claims.actor.actorId))) {
      return failed({ kind: "denied", detail: "the caller does not administer this organization" });
    }
    const directory = await call<{
      readonly actors: readonly { readonly actorId: string; displayName?: string; readonly disabled: boolean }[];
    }>(organization(organizationId), "GET", "/actor-directory");
    if (!directory.ok || directory.value === undefined) {
      return failed(directory.failure ?? { kind: "unavailable" });
    }
    const teams = await call<{
      readonly teams: readonly { readonly teamId: string; longName?: string; shortName?: string; readonly status: "pending" | "active" | "retired" }[];
    }>(operation(claims.operationId), "POST", "/teams-of", { organizationId });
    if (!teams.ok || teams.value === undefined) {
      // the same pass-through context() uses: an operation object that was
      // never bootstrapped answers unavailable
      return failed(teams.failure ?? { kind: "unavailable" });
    }
    return {
      organizationId,
      actors: directory.value.actors.map((actor) => ({
        actorId: actor.actorId,
        ...(actor.displayName === undefined ? {} : { displayName: actor.displayName }),
        disabled: actor.disabled,
      })),
      teams: teams.value.teams.map((team) => ({
        teamId: team.teamId,
        ...(team.longName === undefined ? {} : { longName: team.longName }),
        ...(team.shortName === undefined ? {} : { shortName: team.shortName }),
        status: team.status,
      })),
    };
  };

  const issueActivation = async (
    organizationId: string,
    targetActorId: string,
    byActorId: string,
  ): Promise<ActivationRequestResult | Failed> => {
    const secret = newActivationSecret();
    const result = await call<{ requestId: string; expiresAt: number }>(
      organization(organizationId),
      "POST",
      "/activation-request",
      { actorId: targetActorId, byActorId, secretHash: await activationSecretHash(secret) },
    );
    if (!result.ok || result.value === undefined) return failed(result.failure ?? { kind: "unavailable" });
    return { ...result.value, secret };
  };

  const activationRequest = async (
    input: ActivationRequestInput,
  ): Promise<ActivationRequestResult | Failed> => {
    if (input.interfaceVersion !== AUTHORITY_INTERFACE_VERSION) return failed({ kind: "wrong-interface-version" });
    const resolved = await resolve(input.evidence, input.organizationId);
    if (isFailed(resolved)) return resolved;
    if (resolved.disabled) return failed({ kind: "not-admitted", detail: "actor disabled" });
    if (resolved.organizationId !== input.organizationId) return failed({ kind: "wrong-binding" });
    if (!(await adminOfOrganization(resolved.organizationId, resolved.actorId))) {
      return failed({ kind: "denied", detail: "the caller does not administer this organization" });
    }
    return issueActivation(input.organizationId, input.actorId, resolved.actorId);
  };

  /** The receipt-taking request: the claims name the already-linked
   * administrator; the body names the pre-provisioned target. A new method
   * rather than an optional field, so an older runtime refuses loudly
   * instead of accepting host-asserted evidence. */
  const activationRequestWithReceipt = async (
    input: ActivationRequestWithReceiptInput,
  ): Promise<ActivationRequestResult | Failed> => {
    if (input.interfaceVersion !== AUTHORITY_INTERFACE_VERSION) return failed({ kind: "wrong-interface-version" });
    const authorized = await verifyReceipt(input.receipt);
    if (isFailed(authorized)) return authorized;
    if (authorized.organizationId !== input.organizationId) return failed({ kind: "wrong-binding" });
    if (!authorized.adminOfOrganization) {
      return failed({ kind: "denied", detail: "the caller does not administer this organization" });
    }
    return issueActivation(input.organizationId, input.actorId, authorized.actorId);
  };

  const activationInspect = async (
    input: ActivationInspectInput,
  ): Promise<ActivationInspection | Failed> => {
    if (input.interfaceVersion !== AUTHORITY_INTERFACE_VERSION) return failed({ kind: "wrong-interface-version" });
    const secretHash = await activationSecretHash(input.secret);
    let usable = false;
    for (const organizationId of organizationIds) {
      const result = await call<{ usable: true }>(organization(organizationId), "POST", "/activation-inspect", { secretHash });
      if (result.ok) {
        if (usable) return failed({ kind: "unavailable", detail: "the activation directory is ambiguous" });
        usable = true;
      } else if (result.failure?.kind !== "unauthenticated") {
        return failed(result.failure ?? { kind: "unavailable" });
      }
    }
    return usable ? { usable: true } : failed({ kind: "unauthenticated", detail: "activation is not usable" });
  };

  const activationAccept = async (
    input: ActivationAcceptInput,
  ): Promise<ActivationAcceptance | Failed> => {
    if (input.interfaceVersion !== AUTHORITY_INTERFACE_VERSION) return failed({ kind: "wrong-interface-version" });
    const secretHash = await activationSecretHash(input.secret);
    let targetOrganizationId: string | undefined;
    let replayActorId: string | undefined;
    for (const organizationId of organizationIds) {
      const result = await call<{ state: "active" } | { state: "replay"; actorId: string }>(
        organization(organizationId),
        "POST",
        "/activation-preflight",
        { secretHash, provider: input.evidence.provider, subject: input.evidence.subject },
      );
      if (result.ok) {
        if (targetOrganizationId !== undefined) return failed({ kind: "unavailable", detail: "the activation directory is ambiguous" });
        targetOrganizationId = organizationId;
        replayActorId = result.value?.state === "replay" ? result.value.actorId : undefined;
      } else if (result.failure?.kind !== "unauthenticated") {
        return failed(result.failure ?? { kind: "unavailable" });
      }
    }
    if (targetOrganizationId === undefined) return failed({ kind: "unauthenticated", detail: "activation is not usable" });
    if (replayActorId !== undefined) {
      const resolved = await resolve(input.evidence, targetOrganizationId);
      if (isFailed(resolved)) return resolved;
      if (resolved.organizationId !== targetOrganizationId || resolved.actorId !== replayActorId) {
        return failed({ kind: "unavailable", detail: "the principal link is ambiguous" });
      }
      return { applied: false, actor: { organizationId: targetOrganizationId, actorId: replayActorId } };
    }
    const guardName = await subjectGuardName(input.evidence.provider, input.evidence.subject);
    const guard = env.SUBJECT_GUARD.get(env.SUBJECT_GUARD.idFromName(guardName));
    const result = await call<{ applied: boolean; actorId: string }>(guard, "POST", "/activation-accept", {
      kind: "activation-accept",
      organizationId: targetOrganizationId,
      organizationIds,
      provider: input.evidence.provider,
      subject: input.evidence.subject,
      secretHash,
    });
    if (!result.ok || result.value === undefined) return failed(result.failure ?? { kind: "unavailable" });
    return { applied: result.value.applied, actor: { organizationId: targetOrganizationId, actorId: result.value.actorId } };
  };

  const command = async (input: AuthorityCommand): Promise<CommandResult> => {
    if (input.interfaceVersion !== AUTHORITY_INTERFACE_VERSION) {
      return { ok: false, failure: { kind: "wrong-interface-version" } };
    }
    const operationId = "operationId" in input ? input.operationId : undefined;
    const key = input.idempotencyKey;
    const route = async (stub: DurableObjectStub, path: string, body: Record<string, unknown>): Promise<CommandResult> => {
      const result = await call<{ applied: boolean; actorId?: string }>(stub, "POST", path, { ...body, idempotencyKey: key });
      if (!result.ok || result.value === undefined) return { ok: false, failure: result.failure ?? { kind: "unavailable" } };
      // `create-actor` is the one command that returns a generated fact; the
      // rest carry no id and must not grow a present-but-undefined field.
      const actorId = result.value.actorId;
      return {
        ok: true,
        receipt: { idempotencyKey: key, applied: result.value.applied, ...(actorId === undefined ? {} : { actorId }) },
      };
    };
    const deny = (failure: Failure): CommandResult => ({ ok: false, failure });

    // request-access asks as the evidence in the request; the shell
    // authorization is not the request. The in-memory engine reads the same
    // field and takes this path before resolving an administrator, so an
    // unrelated (or stale) authorization cannot make the request as
    // somebody else. No administrator is involved.
    if (input.kind === "request-access") {
      const resolved = await resolve(input.evidence);
      if (isFailed(resolved)) return deny(resolved.failure);
      await drain(input.operationId, resolved.organizationId);
      const result = await route(operation(input.operationId), "/request-access", {
        organizationId: resolved.organizationId,
        actorId: resolved.actorId,
        ...(input.note === undefined ? {} : { note: input.note }),
      });
      await drain(input.operationId, resolved.organizationId);
      return result;
    }

    const authorized = await authorize(input);
    if (isFailed(authorized)) return deny(authorized.failure);
    await drain(operationId, authorized.organizationId);

    const policy = commandPolicy(input.kind);
    if (policy === undefined) return deny({ kind: "invalid-command", detail: "unknown command kind" });
    const denyOperation = (): CommandResult =>
      deny({ kind: "denied", detail: "the caller does not administer this operation" });
    const denyOrganization = (): CommandResult =>
      deny({ kind: "denied", detail: "the caller does not administer this organization" });

    if (policy.mode === "fresh") {
      if (!isFreshAuthorization(input.authorization)) {
        return deny({ kind: "denied", detail: policy.freshDetail ?? "fresh evidence is required" });
      }
      if (input.authorization.kind === "fresh-evidence") {
        warnHostAssertedFreshEvidence(input.kind);
        if (refuseHostAssertedFreshEvidence) {
          return deny({
            kind: "denied",
            detail: "host-asserted fresh evidence is refused; present a fresh-evidence receipt",
          });
        }
      }
    }
    if (policy.sameOrganization && "organizationId" in input &&
      authorized.organizationId !== input.organizationId) {
      return deny({ kind: "wrong-binding" });
    }
    switch (policy.standing) {
      case "none":
        break;
      case "operation-admin":
        if (!authorized.adminOfOperation) return denyOperation();
        break;
      case "organization-admin":
        if (!authorized.adminOfOrganization) return denyOrganization();
        break;
      case "by-participation":
        if (input.kind !== "participation-revoke") {
          return deny({ kind: "invalid-command", detail: "wrong coordinator" });
        }
        if (input.by === "operation" ? !authorized.adminOfOperation : !authorized.adminOfOrganization) {
          return input.by === "operation" ? denyOperation() : denyOrganization();
        }
        break;
      case "operation-admin-or-owner":
        // The operation coordinator applies the owner arm for select-hat.
        break;
      case "operation-admin-or-org-owner":
        if (!authorized.adminOfOperation) {
          if (!isFreshAuthorization(input.authorization)) {
            return deny({ kind: "denied", detail: "owner retirement requires fresh evidence" });
          }
          if (input.authorization.kind === "fresh-evidence") {
            warnHostAssertedFreshEvidence(input.kind);
            if (refuseHostAssertedFreshEvidence) {
              return deny({
                kind: "denied",
                detail: "host-asserted fresh evidence is refused; present a fresh-evidence receipt",
              });
            }
          }
          if (!authorized.adminOfOrganization) return denyOrganization();
        }
        break;
      default:
        policy.standing satisfies never;
    }

    let result: CommandResult;
    switch (input.kind) {
      case "participation-invite":
        result = await route(operation(input.operationId), "/invite", {
          organizationId: input.organizationId,
          byActorId: authorized.actorId,
        });
        break;
      case "participation-accept":
        result = await route(organization(authorized.organizationId), "/accept", {
          operationId: input.operationId,
          actorId: authorized.actorId,
        });
        break;
      case "participation-revoke":
        if (input.by === "operation") {
          result = await route(operation(input.operationId), "/revoke-participation", {
            organizationId: input.organizationId,
            byActorId: authorized.actorId,
          });
        } else {
          result = await route(organization(input.organizationId), "/revoke", {
            operationId: input.operationId,
            actorId: authorized.actorId,
          });
        }
        break;
      case "admit":
        result = await route(operation(input.operationId), "/admit", {
          organizationId: input.organizationId,
          actorId: input.actorId,
          byActorId: authorized.actorId,
        });
        break;
      case "grant-hat":
        result = await route(operation(input.operationId), "/grant", {
          organizationId: input.organizationId,
          actorId: input.actorId,
          role: input.role,
          target: input.target,
          ...(input.primary === true ? { primary: true } : {}),
          byActorId: authorized.actorId,
        });
        break;
      case "revoke-grant":
        result = await route(operation(input.operationId), "/revoke-grant", {
          grantId: input.grantId,
          byActorId: authorized.actorId,
        });
        break;
      case "select-hat":
        result = await route(operation(input.operationId), "/select-hat", {
          grantId: input.grantId,
          actorId: authorized.actorId,
          byActorId: authorized.actorId,
        });
        break;
      case "request-team": {
        result = await route(operation(input.operationId), "/request-team", {
          teamId: input.teamId,
          siteId: input.siteId,
          organizationId: input.organizationId,
          ...(input.longName === undefined ? {} : { longName: input.longName }),
          ...(input.shortName === undefined ? {} : { shortName: input.shortName }),
          byActorId: authorized.actorId,
          byOrganizationId: authorized.organizationId,
          idempotencyKey: input.idempotencyKey,
        });
        break;
      }
      case "admit-team":
        result = await route(operation(input.operationId), "/admit-team", {
          teamId: input.teamId,
          byActorId: authorized.actorId,
          idempotencyKey: input.idempotencyKey,
        });
        break;
      case "update-team":
        result = await route(operation(input.operationId), "/update-team", {
          teamId: input.teamId,
          longName: input.longName,
          shortName: input.shortName,
          byActorId: authorized.actorId,
          byOrganizationId: authorized.organizationId,
          idempotencyKey: input.idempotencyKey,
        });
        break;
      case "retire-team": {
        const asOperationAdmin = authorized.adminOfOperation;
        result = await route(operation(input.operationId), "/retire-team", {
          teamId: input.teamId,
          byActorId: authorized.actorId,
          byOrganizationId: authorized.organizationId,
          asOperationAdmin,
          idempotencyKey: input.idempotencyKey,
        });
        break;
      }
      case "disable-actor":
        result = await route(organization(input.organizationId), "/disable", {
          actorId: input.actorId,
          byActorId: authorized.actorId,
        });
        break;
      case "unlink-principal":
      case "revoke-activation":
        result = await route(
          organization(input.organizationId),
          input.kind === "unlink-principal" ? "/unlink-principal" : "/revoke-activation",
          { actorId: input.actorId, byActorId: authorized.actorId },
        );
        break;
      case "create-actor":
      case "update-actor":
      case "appoint-administrator":
      case "retire-administrator": {
        const path = input.kind === "create-actor" ? "/create-actor"
          : input.kind === "update-actor" ? "/update-actor"
            : input.kind === "appoint-administrator" ? "/appoint-administrator"
              : "/retire-administrator";
        result = await route(organization(input.organizationId), path, {
          // Omitted on a minting `create-actor`, and omitted rather than
          // null: the coordinator's payload hash keys on the field's
          // presence, so a null would not replay against the minted create.
          ...(input.actorId === undefined ? {} : { actorId: input.actorId }),
          ...(input.kind === "create-actor" && input.displayName !== undefined ? { displayName: input.displayName } : {}),
          ...(input.kind === "update-actor" ? { displayName: input.displayName } : {}),
          byActorId: authorized.actorId,
          idempotencyKey: input.idempotencyKey,
        });
        break;
      }
      default: {
        // The exhaustiveness witness: this arm is `never` when every command
        // kind has a case, so adding one fails the build here instead of
        // silently routing to invalid-command. The failure — not a throw —
        // stays: the service binding can deliver a structurally different
        // command from a caller whose types disagree, and that caller gets
        // the closed taxonomy, never an exception.
        input satisfies never;
        return deny({ kind: "invalid-command", detail: "unknown command kind" });
      }
    }
    await drain(operationId, authorized.organizationId);
    return result;
  };

  return {
    accessFromEvidence, refresh, context, roster, command,
    activationRequest, activationRequestWithReceipt, activationInspect, activationAccept,
  };
};
