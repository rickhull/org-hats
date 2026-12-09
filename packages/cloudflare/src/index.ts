import { WorkerEntrypoint } from "cloudflare:workers";
import {
  AUTHORITY_INTERFACE_VERSION,
  canonicalJson,
  isFailed,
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
  type RefreshInput,
  type RosterRead,
  type RosterRequest,
  type JsonValue,
} from "org-hats/authority";
import type { Env } from "./env";
// `mintFreshReceipt` is deliberately not imported here. The mint is a
// privilege of a verifier, and this file is the host-facing binding surface:
// a mint reachable from it would sign host-asserted evidence into an issuer
// signature (specs/authority.md A18).
import {
  evidenceFromProviderCode,
  organizationDirectory,
  runtimeFor,
  serializedVerificationKeys,
  signerFor,
  type EvidenceFromProviderCodeOutcome,
} from "./runtime";
import type { EvidenceFromProviderCodeInput } from "./exchange";
import {
  credentialFromAssertion,
  credentialFromRegistration,
  webauthnAssertionOptions,
  webauthnRegistrationOptions,
  webauthnRegistrationOptionsJson,
  type CredentialFromAssertionInput,
  type CredentialFromAssertionResult,
  type CredentialFromRegistrationInput,
  type CredentialFromRegistrationResult,
  type WebauthnAssertionOptionsInput,
  type WebauthnAssertionOptionsResult,
  type WebauthnRegistrationOptionsInput,
  type WebauthnRegistrationOptionsJsonResult,
  type WebauthnRegistrationOptionsResult,
} from "./webauthn";
import { base64UrlEncode, utf8, verify, type Failed } from "org-hats/access";
import { CONFORMANCE_PRINCIPALS, type ConformanceWorld } from "org-hats/conformance";
import { createCloudflareConformanceWorld } from "./conformance";
import { subjectGuardName } from "./subject-guard";
import { asRecord, asString } from "./http/parse";

export { Counter } from "./counter";
export { OrganizationAuthority } from "./organization";
export { OperationAuthority } from "./operation";
export { PrincipalSubjectGuard } from "./subject-guard";

const runtime = runtimeFor;

const opsAuthorized = (request: Request, env: Env): boolean => {
  const token = env.OPS_TOKEN;
  if (token === undefined || token.length === 0) return false;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${token}`;
  // The comparison is timing-safe; an unequal length cannot match and the
  // length itself is not secret.
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(expected);
  if (a.byteLength !== b.byteLength) return false;
  return crypto.subtle.timingSafeEqual(a, b);
};

/** Demo and harness routes serve only when the deployment opts in with
 * `DEMO_ROUTES: "1"`. The reference production config does not set it, so
 * a routed Worker — and any caller through the service binding — gets 404s
 * rather than an unauthenticated coordinator reset or envelope mint. */
export const demoRoutesEnabled = (env: Env): boolean => env.DEMO_ROUTES === "1";

const DEMO_OPERATION = "op-9f2e6ad4";
const DEMO_ORG = "org-4c1f9a2e";
const DEMO_WEST = "site-b8d620fa";
const DEMO_HARBOR_TEAM = "team-2e8c64b9";
const DEMO_OTHER_TEAM = "team-c7d9e2a1";

let demoWorldPromise: Promise<ConformanceWorld> | undefined;
const demoWorld = (env: Env): Promise<ConformanceWorld> => {
  demoWorldPromise ??= createCloudflareConformanceWorld(env);
  return demoWorldPromise;
};

const demoPage = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>org-hats demo</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 52rem; margin: 3rem auto; padding: 0 1rem; color: #17202a; }
  h1 { font-weight: 600; } code, pre { background: #f4f6f8; } pre { padding: 1rem; overflow: auto; }
  button { font: inherit; padding: .45rem .8rem; margin: 0 .5rem .5rem 0; }
  .note { color: #566573; }
</style></head>
<body>
<h1>org-hats demo</h1>
<p class="note">Dev evidence only. No identity provider, no external service. The envelope is
signed by the authority runtime and verified by <code>org-hats/access</code>.</p>
<button onclick="bootstrap()">Bootstrap demo world</button>
<button onclick="login()">Sign in as Dana Okafor</button>
<button onclick="check()">Check access</button>
<pre id="out">Ready.</pre>
<script>
let envelope;
const show = (value) => { document.getElementById("out").textContent = JSON.stringify(value, null, 2); };
const api = async (path, body) => {
  const response = await fetch(path, body === undefined ? {} : {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  return response.json();
};
async function bootstrap() { show(await api("/demo/bootstrap")); }
async function login() { const result = await api("/demo/login", {}); envelope = result.envelope; show(result); }
async function check() { show(await api("/demo/access", { envelope })); }
</script>
</body></html>`;


/** The service-binding surface. A consumer holding this binding holds the
 * same session, command, and activation methods the in-memory engine
 * implements, plus the runtime-only provider-callback exchange. */
export class AuthorityRuntimeEntrypoint extends WorkerEntrypoint<Env> implements AuthorityRuntime {
  activationRequest(input: ActivationRequestInput): Promise<ActivationRequestResult | Failed> {
    return runtime(this.env).then((value) => value.activationRequest(input));
  }
  activationRequestWithReceipt(input: ActivationRequestWithReceiptInput): Promise<ActivationRequestResult | Failed> {
    return runtime(this.env).then((value) => value.activationRequestWithReceipt(input));
  }
  activationInspect(input: ActivationInspectInput): Promise<ActivationInspection | Failed> {
    return runtime(this.env).then((value) => value.activationInspect(input));
  }
  activationAccept(input: ActivationAcceptInput): Promise<ActivationAcceptance | Failed> {
    return runtime(this.env).then((value) => value.activationAccept(input));
  }
  accessFromEvidence(input: AccessFromEvidenceInput): Promise<AccessIssue | Failed> {
    return runtime(this.env).then((value) => value.accessFromEvidence(input));
  }
  /** The provider-callback exchange: typed, verified evidence for the code
   * the caller's callback holds, or a closed failure. Issuance stays
   * `accessFromEvidence`. */
  evidenceFromProviderCode(input: EvidenceFromProviderCodeInput): Promise<EvidenceFromProviderCodeOutcome> {
    return evidenceFromProviderCode(this.env, input);
  }
  /** Mint the passkey ceremony options against an activation request. The
   * challenge rotates on every call; unusable secrets answer uniformly. */
  webauthnRegistrationOptions(input: WebauthnRegistrationOptionsInput): Promise<WebauthnRegistrationOptionsResult> {
    return webauthnRegistrationOptions(this.env, input);
  }
  /** Mint the same options for `parseCreationOptionsFromJSON`: `challenge`
   * and `user.id` are already base64url, so the host converts nothing. */
  webauthnRegistrationOptionsJson(input: WebauthnRegistrationOptionsInput): Promise<WebauthnRegistrationOptionsJsonResult> {
    return webauthnRegistrationOptionsJson(this.env, input);
  }
  /** Verify a passkey registration ceremony and enroll through the claim:
   * link, credential, and consume commit atomically in the organization
   * coordinator, under the strict any-link guard. */
  credentialFromRegistration(input: CredentialFromRegistrationInput): Promise<CredentialFromRegistrationResult> {
    return credentialFromRegistration(this.env, input);
  }
  /** Mint a single-use assertion challenge in the operation coordinator,
   * bound to that operation, the host's origin, and its relying-party id. */
  webauthnAssertionOptions(input: WebauthnAssertionOptionsInput): Promise<WebauthnAssertionOptionsResult> {
    return webauthnAssertionOptions(this.env, input);
  }
  /** Verify a passkey assertion against the stored key, resolve the owning
   * organization from the credential id, consume the operation's challenge,
   * advance the counter, and issue through the session path a federated
   * login reaches. */
  credentialFromAssertion(input: CredentialFromAssertionInput): Promise<CredentialFromAssertionResult> {
    return credentialFromAssertion(this.env, input);
  }
  refresh(input: RefreshInput): Promise<AccessIssue | Failed> {
    return runtime(this.env).then((value) => value.refresh(input));
  }
  context(input: ContextRequest): Promise<AuthorityContext | Failed> {
    return runtime(this.env).then((value) => value.context(input));
  }
  roster(input: RosterRequest): Promise<RosterRead | Failed> {
    return runtime(this.env).then((value) => value.roster(input));
  }
  command(input: AuthorityCommand): Promise<CommandResult> {
    return runtime(this.env).then((value) => value.command(input));
  }
}

const coordinator = (env: Env, name: string | null, id: string): DurableObjectStub | undefined => {
  if (name === "organization") return env.ORGANIZATION.get(env.ORGANIZATION.idFromName(id));
  if (name === "operation") return env.OPERATION.get(env.OPERATION.idFromName(id));
  return undefined;
};

/** The audit-trail identity an ops caller may claim, forwarded inward on
 * `x-ops-operator`.
 *
 * It is an attribution aid and not proof. The ops token is all-or-nothing, so
 * anyone holding it can send any value here; what this buys is a trail that
 * names a person when the operator's tooling supplies one, instead of the bare
 * literal `operator` for every privileged act. Treat it exactly as far as the
 * operator's own control over who holds the token.
 *
 * The value is written verbatim into an audit row, which is read by people and
 * exported to assessors, so it is bounded and restricted to a conservative
 * charset: an unbounded header would be both a state-growth and a
 * log-injection problem. A malformed value is refused rather than dropped —
 * silently losing attribution is worse than a loud refusal, because the
 * operator would believe it had been recorded. */
const OPS_OPERATOR = /^[A-Za-z0-9._:@-]{1,64}$/;

const opsOperator = (request: Request): string | undefined => {
  const given = request.headers.get("x-ops-operator");
  if (given === null || given.length === 0) return undefined;
  if (!OPS_OPERATOR.test(given)) {
    throw new Error("x-ops-operator must be 1-64 characters of A-Z a-z 0-9 . _ : @ -");
  }
  return given;
};

const relay = async (
  stub: DurableObjectStub,
  path: string,
  body?: unknown,
  operator?: string,
): Promise<Response> => {
  const response = await stub.fetch(`https://authority.internal${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(operator === undefined ? {} : { "x-ops-operator": operator }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return new Response(response.body, {
    status: response.status,
    headers: { "content-type": "application/json" },
  });
};

const organizationStub = (env: Env, organizationId: string): DurableObjectStub =>
  env.ORGANIZATION.get(env.ORGANIZATION.idFromName(organizationId));

const activationSecret = (): string => base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));

const activationSecretHash = async (secret: string): Promise<string> => {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(secret)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
};

export interface PrincipalLinkInput {
  readonly organizationId: string;
  readonly provider: string;
  readonly subject: string;
  readonly actorId: string;
}

/** Bind a principal link through the directory. One identity is never two
 * actors: if another directory organization already resolves the subject, the
 * bind is refused; if an organization cannot answer, it fails closed. */
export const bindPrincipalLink = async (
  env: Env,
  input: PrincipalLinkInput,
): Promise<{ readonly status: number; readonly body: unknown }> => {
  if (
    input.organizationId.length === 0 ||
    input.provider.length === 0 ||
    input.subject.length === 0 ||
    input.actorId.length === 0
  ) {
    return {
      status: 400,
      body: {
        ok: false,
        failure: { kind: "invalid-command", detail: "organizationId, provider, subject, and actorId are required" },
      },
    };
  }
  const guardName = await subjectGuardName(input.provider, input.subject);
  const guard = env.SUBJECT_GUARD.get(env.SUBJECT_GUARD.idFromName(guardName));
  const response = await guard.fetch("https://authority.internal/bind", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      kind: "bind",
      ...input,
      organizationIds: [...new Set([input.organizationId, ...organizationDirectory(env)])],
    }),
  });
  return { status: response.status, body: await response.json() };
};

/** A minimal fetch surface for the harness and the typed ops routes. */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/ops/verification-keys") {
      const signer = await signerFor(env);
      return Response.json({
        signingKeyId: signer.keyId,
        keySet: await serializedVerificationKeys(env, signer),
      });
    }

    if (url.pathname.startsWith("/ops/")) {
      if (!opsAuthorized(request, env)) {
        return Response.json({ ok: false, failure: { kind: "unauthenticated" } }, { status: 401 });
      }
      try {
        // Inside the try, so a malformed identity is the surface's own 400.
        const operator = opsOperator(request);
        if (request.method === "POST" && url.pathname === "/ops/organization/bootstrap") {
          const body = await request.json() as {
            organizationId?: string;
            principalLinks?: readonly { provider?: string; subject?: string; actorId?: string }[];
          };
          if (typeof body.organizationId !== "string") throw new Error("organizationId is required");
          const links = body.principalLinks ?? [];
          const bootstrapped = await relay(
            env.ORGANIZATION.get(env.ORGANIZATION.idFromName(body.organizationId)),
            "/bootstrap",
            { ...body, principalLinks: [] },
          );
          if (!bootstrapped.ok) return bootstrapped;
          for (const link of links) {
            if (typeof link.provider !== "string" || typeof link.subject !== "string" || typeof link.actorId !== "string") {
              throw new Error("each principal link requires provider, subject, and actorId");
            }
            const bound = await bindPrincipalLink(env, {
              organizationId: body.organizationId,
              provider: link.provider,
              subject: link.subject,
              actorId: link.actorId,
            });
            if (bound.status >= 400) return Response.json(bound.body, { status: bound.status });
          }
          return bootstrapped;
        }
        if (request.method === "GET" && url.pathname === "/ops/organization/principal-links") {
          const organizationId = url.searchParams.get("organizationId");
          if (organizationId === null || organizationId.length === 0) {
            throw new Error("organizationId is required");
          }
          return relay(organizationStub(env, organizationId), "/principal-links");
        }
        if (request.method === "POST" && url.pathname === "/ops/organization/principal-link") {
          const body = await request.json() as Partial<PrincipalLinkInput>;
          if (
            typeof body.organizationId !== "string" ||
            typeof body.provider !== "string" ||
            typeof body.subject !== "string" ||
            typeof body.actorId !== "string"
          ) {
            throw new Error("organizationId, provider, subject, and actorId are required");
          }
          const result = await bindPrincipalLink(env, {
            organizationId: body.organizationId,
            provider: body.provider,
            subject: body.subject,
            actorId: body.actorId,
          });
          return Response.json(result.body, { status: result.status });
        }
        if (request.method === "POST" && url.pathname === "/ops/organization/activation-request") {
          const body = await request.json() as { organizationId?: string; actorId?: string };
          if (typeof body.organizationId !== "string" || typeof body.actorId !== "string") {
            throw new Error("organizationId and actorId are required");
          }
          const secret = activationSecret();
          const response = await organizationStub(env, body.organizationId).fetch("https://authority.internal/activation-request", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(operator === undefined ? {} : { "x-ops-operator": operator }),
            },
            body: JSON.stringify({
              actorId: body.actorId,
              byActorId: "operator",
              operator: true,
              secretHash: await activationSecretHash(secret),
            }),
          });
          const result = await response.json() as { ok: boolean; value?: Record<string, unknown>; failure?: unknown };
          return Response.json(result.ok ? { ...result, value: { ...result.value, secret } } : result, { status: response.status });
        }
        if (
          request.method === "POST" &&
          (url.pathname === "/ops/organization/revoke-activation" || url.pathname === "/ops/organization/unlink-principal")
        ) {
          const body = await request.json() as { organizationId?: string; actorId?: string; idempotencyKey?: string };
          if (
            typeof body.organizationId !== "string" || typeof body.actorId !== "string" ||
            typeof body.idempotencyKey !== "string"
          ) throw new Error("organizationId, actorId, and idempotencyKey are required");
          return relay(
            organizationStub(env, body.organizationId),
            url.pathname.endsWith("unlink-principal") ? "/unlink-principal" : "/revoke-activation",
            { actorId: body.actorId, byActorId: "operator", operator: true, idempotencyKey: body.idempotencyKey },
            operator,
          );
        }
        if (request.method === "POST" && (url.pathname === "/ops/operation/bootstrap" || url.pathname === "/ops/operation/bootstrap-preview")) {
          const body = asRecord(await request.json());
          const operationId = asString(body["operationId"], "operationId");
          return relay(env.OPERATION.get(env.OPERATION.idFromName(operationId)),
            url.pathname.endsWith("/bootstrap-preview") ? "/bootstrap-preview" : "/bootstrap", body);
        }
        if (request.method === "POST" && url.pathname === "/ops/operation/routing-facts") {          const body = await request.json() as { operationId?: string };
          if (typeof body.operationId !== "string") throw new Error("operationId is required");
          return relay(env.OPERATION.get(env.OPERATION.idFromName(body.operationId)), "/routing-facts", body);
        }
        if (request.method === "POST" && url.pathname === "/ops/operation/delete") {
          const body = await request.json() as { operationId?: string };
          if (typeof body.operationId !== "string") throw new Error("operationId is required");
          return relay(env.OPERATION.get(env.OPERATION.idFromName(body.operationId)), "/delete", body);
        }
        if (request.method === "POST" && url.pathname === "/ops/organization/forget-operation") {
          const body = await request.json() as { organizationId?: string; operationId?: string };
          if (typeof body.organizationId !== "string") throw new Error("organizationId is required");
          if (typeof body.operationId !== "string") throw new Error("operationId is required");
          return relay(organizationStub(env, body.organizationId), "/forget-operation", { operationId: body.operationId });
        }
        // The audit trail on its own. `/ops/export` also carries these rows,
        // but it carries `sealed_idp_config` with them, so producing an audit
        // trail for an assessor meant disclosing the provider client secret
        // alongside it. `auditRows()` selects `seq, at, actor, fact` and
        // nothing else, so this route is secret-free by construction.
        if (request.method === "GET" && url.pathname === "/ops/audit") {
          const stub = coordinator(env, url.searchParams.get("coordinator"), url.searchParams.get("id") ?? "");
          if (stub === undefined) throw new Error("coordinator must be organization or operation, with an id");
          return relay(stub, "/audit");
        }
        if (request.method === "GET" && url.pathname === "/ops/schema-status") {
          const stub = coordinator(env, url.searchParams.get("coordinator"), url.searchParams.get("id") ?? "");
          if (stub === undefined) throw new Error("coordinator must be organization or operation, with an id");
          return relay(stub, "/status");
        }
        if (request.method === "GET" && url.pathname === "/ops/export") {
          const coordinatorName = url.searchParams.get("coordinator");
          const coordinatorId = url.searchParams.get("id") ?? "";
          const stub = coordinator(env, coordinatorName, coordinatorId);
          if (stub === undefined) throw new Error("coordinator must be organization or operation, with an id");
          const response = await relay(stub, "/export");
          const body = await response.json() as { ok: boolean; value?: unknown; failure?: unknown };
          if (!body.ok) return Response.json(body, { status: response.status });
          // an absent coordinator names itself, so one coordinator's absence
          // cannot be mistaken for another's
          const snapshot = body.value as Record<string, unknown>;
          const named = snapshot.absent === true
            ? {
                ...snapshot,
                ...(coordinatorName === "operation" ? { operationId: coordinatorId }
                  : coordinatorName === "organization" ? { organizationId: coordinatorId }
                  : {}),
              }
            : snapshot;
          return new Response(canonicalJson(named as JsonValue), {
            headers: { "content-type": "application/json; charset=utf-8" },
          });
        }
        if (request.method === "POST" && url.pathname === "/ops/restore") {
          const body = await request.json() as { coordinator?: string; id?: string; snapshot?: unknown };
          const stub = coordinator(env, body.coordinator ?? null, body.id ?? "");
          if (stub === undefined) throw new Error("coordinator must be organization or operation, with an id");
          return relay(stub, "/restore", body.snapshot, operator);
        }
        return Response.json({ ok: false, failure: { kind: "wrong-binding", detail: "unknown ops route" } }, { status: 404 });
      } catch (error) {
        return Response.json(
          { ok: false, failure: { kind: "invalid-command", detail: error instanceof Error ? error.message : "invalid ops request" } },
          { status: 400 },
        );
      }
    }

    if (
      !demoRoutesEnabled(env) &&
      (url.pathname === "/" || url.pathname.startsWith("/demo/") || url.pathname === "/increment")
    ) {
      return new Response("not found\n", { status: 404 });
    }

    if (request.method === "GET" && url.pathname === "/") {
      return new Response(demoPage, { headers: { "content-type": "text/html; charset=utf-8" } });
    }

    if (request.method === "GET" && url.pathname === "/demo/bootstrap") {
      await demoWorld(env);
      return Response.json({
        ok: true,
        operationId: DEMO_OPERATION,
        organizationId: DEMO_ORG,
        actorId: CONFORMANCE_PRINCIPALS.dana.actorId,
      });
    }

    if (request.method === "POST" && url.pathname === "/demo/login") {
      const world = await demoWorld(env);
      // fixed dev evidence: Dana authenticated with a password just now
      const issued = await world.runtime.accessFromEvidence({
        interfaceVersion: AUTHORITY_INTERFACE_VERSION,
        operationId: DEMO_OPERATION,
        evidence: {
          ...CONFORMANCE_PRINCIPALS.dana.evidence,
          amr: ["pwd"],
          authTime: Math.floor(Date.now() / 1000),
        },
      });
      if (isFailed(issued)) return Response.json({ ok: false, failure: issued.failure }, { status: 401 });
      return Response.json({ ok: true, envelope: issued.envelope, refresh: issued.refresh });
    }

    if (request.method === "POST" && url.pathname === "/demo/access") {
      const body = await request.json() as { envelope?: unknown };
      if (body.envelope === undefined) return Response.json({ ok: false, failure: { kind: "invalid-command" } }, { status: 400 });
      const world = await demoWorld(env);
      const result = await verify(body.envelope as never, world.keys, {
        now: Math.floor(Date.now() / 1000),
        expectedOperationId: DEMO_OPERATION,
        expectedSiteId: DEMO_WEST,
      });
      if (isFailed(result)) return Response.json({ ok: false, failure: result.failure }, { status: 401 });
      const access = result.access;
      return Response.json({
        ok: true,
        actor: result.claims.actor,
        operationId: access.operationId,
        sites: access.sites,
        selectedHat: result.claims.hat,
        amr: result.claims.amr ?? null,
        authTime: result.claims.auth_time ?? null,
        readableOrganizationIds: access.readableOrganizationIds(),
        readableTeamIds: access.readableTeamIds(),
        mayConfigureWest: access.mayConfigure(DEMO_WEST),
        expiresAt: access.expiresAt(),
        checks: [
          { action: "review", target: { kind: "team", teamId: DEMO_HARBOR_TEAM }, allowed: access.mayAct("review", { kind: "team", teamId: DEMO_HARBOR_TEAM }) },
          { action: "configure", target: { kind: "team", teamId: DEMO_HARBOR_TEAM }, allowed: access.mayAct("configure", { kind: "team", teamId: DEMO_HARBOR_TEAM }) },
          { action: "review", target: { kind: "team", teamId: DEMO_OTHER_TEAM }, allowed: access.mayAct("review", { kind: "team", teamId: DEMO_OTHER_TEAM }) },
          { action: "review", target: { kind: "operation" }, allowed: access.mayAct("review", { kind: "operation" }) },
        ],
      });
    }

    if (url.pathname !== "/increment") {
      return new Response("not found\n", { status: 404 });
    }
    const id = env.COUNTER.idFromName("harness");
    const stub = env.COUNTER.get(id) as DurableObjectStub & {
      increment(): Promise<number>;
    };
    return Response.json({ count: await stub.increment() });
  },
};
