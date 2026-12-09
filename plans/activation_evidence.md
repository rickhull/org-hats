# Activation evidence — request takes a receipt; accept keeps the exception

**Status:** the request half landed and was released in `v5.1.0` +
`cloudflare-v0.25.0`. `activationRequestWithReceipt` takes a verifier-minted
fresh-evidence receipt naming the already-linked administrator, with the
pre-provisioned target in the body. `activationAccept` keeps host-asserted
evidence because the claimant has no link yet; that exception is deferred
with a trigger, and its residual risk is stated in the threat model.

## Why the split

- **Request**: the requester is an already-linked administrator; the receipt
  names `(organizationId, actorId)` and the body names the target. The
  target's missing link is irrelevant.
- **Accept**: the claimant has no actor link; a receipt cannot name it, so
  the return-once secret is the gate.

## What landed

- `activationRequestWithReceipt` on `AuthorityRuntime`, the portable
  organization coordinator, and the Cloudflare runtime, over the existing
  receipt gate (A18). A new method, not an optional field, so an older
  runtime fails loudly rather than accepting host-asserted evidence.
- Tests: a receipt authorizes the request and is spent once; a non-admin's
  receipt is `denied`; another organization's receipt is `wrong-binding`; the
  Cloudflare case accepts the minted secret end to end.
- `specs/authority.md` A16 states the request/receipt and accept/evidence
  split; A18 names acceptance as the exception.

## Remaining decision (accept)

Deferred with a trigger: revisit when the OIDC fallback is enabled for a
consumer, when a consumer needs federated first-login, or at the next
interface break that removes the evidence-taking accept. Passkey enrollment
is already verifier-bound through `credentialFromRegistration`, so the gap is
the federated accept only.

Preferred shape: **the verifier binds with the secret** — a combined
exchange-and-activate method in which the runtime verifies the ID token,
resolves the organization from the activation secret, and binds the subject
atomically. It mirrors `credentialFromRegistration`, needs no new signed
format or spend table, and sidesteps the token's organization-binding
wrinkle: the exchange may not know the organization until the secret resolves
it.

Fallback: a **verifier-minted token** bound to `(organizationId, subject)`,
single-use and short-lived, if a decoupled "verify now, accept later" flow or
a non-exchange verifier ever needs it. Not returning verified evidence on the
result: that is convenience, not trust, because the host can still present it
as `fresh-evidence`.

## Done when

- ~~The request half is released (a root additive tag and a runtime
  minor)~~ Released in `v5.1.0` + `cloudflare-v0.25.0`; Quartermaster
  adoption pending.
- Acceptance either keeps the stated exception or gains the trusted path —
  combined exchange-and-activate preferred, token fallback — with its
  refusals proven red; the host no longer reconstructs activation evidence.

## Coordination

Quartermaster is the first consumer (2026-12-09). The request half closes
their claim-mint shim. The accept shape crosses a repository boundary, so it
is ev-llc's seam under `FLEET-5`. The deferred accept's residual risk is
stated in [`../docs/threat_model.md`](../docs/threat_model.md).
