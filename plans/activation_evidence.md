# Activation evidence — request can take a receipt; accept keeps the exception

**Status:** corrected by Quartermaster (2026-12-09); decision owed. The
first reading — that a receipt cannot fit activation — is true of
**accept**, not **request**. `ActivationRequestInput` and
`ActivationAcceptInput` both still take host-asserted `PrincipalEvidence`.

## Request and accept are different

- **`activationRequest`**: the evidence names the **requester**, an
  already-linked organization administrator; the body names the **target**
  actor, which is pre-provisioned. The target has no link yet, but the
  receipt would name the administrator's `(organizationId, actorId)`, so the
  missing target link is irrelevant. A receipt can authorize the mint.
- **`activationAccept`**: the evidence names the **claimant**, who has no
  actor link yet; the secret names the target. A receipt cannot bind an
  actor that does not exist, so the exception stays here until a token bound
  to `(organizationId, subject)` exists.

## Recommended shape (split)

1. **Request takes a fresh receipt, as a new method.** A receipt-taking
   variant, not an optional field: an older runtime would silently ignore an
   optional field and keep accepting evidence, while a missing method fails
   loudly. The portable coordinator and the Cloudflare runtime implement it
   over the existing receipt gate (A18). This closes the consumer's
   claim-mint shim with no new token and no new principal kind.
2. **Accept keeps the stated exception** (`specs/authority.md` A16).
3. **If accept is later closed, use a verifier-minted token bound to
   `(organizationId, subject)`**, single-use and short-lived, again as a
   new method — not option 1. Returning verified evidence on the assertion
   result is convenience, not trust: the host can still present it as
   `fresh-evidence`, so the last host-asserted path remains.
4. **One shape for both** is possible with the token; the split is smaller
   and more exact, and the request half is additive.

## Decision owed

Rick: take the split (request receipt now, accept exception), or the single
token shape for both. The request half is an additive portable + runtime
release (no interface-version break); the accept half is the interface
decision. Quartermaster prefers the split.

## Done when

- Request accepts a verifier-minted receipt through a method an older
  runtime cannot silently ignore, proven red against host-asserted evidence;
  the host no longer reconstructs evidence for the claim mint.
- Accept either keeps the stated exception or gains the token, with its
  refusals proven red.
- Quartermaster records the adoption on its side.

## Coordination

Quartermaster is the first consumer (2026-12-09). Their claim-mint shim is
the request half; the split closes it without a new token. The shape crosses
a repository boundary, so it is ev-llc's seam under `FLEET-5`.
