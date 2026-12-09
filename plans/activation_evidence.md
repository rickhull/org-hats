# Activation evidence — request takes a receipt; accept keeps the exception

**Status:** the request half landed and was released in `v5.1.0` +
`cloudflare-v0.25.0`; the accept decision remains.
`activationRequestWithReceipt` takes a verifier-minted fresh-evidence receipt
naming the already-linked administrator, with the pre-provisioned target in
the body. `activationAccept` keeps host-asserted evidence because the
claimant has no link yet.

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

If acceptance is closed, use a verifier-minted token bound to
`(organizationId, subject)`, single-use and short-lived, as a new method —
not returning verified evidence on the assertion result. Returning evidence
is convenience, not trust: the host can still present it as `fresh-evidence`,
so the last host-asserted path remains.

## Done when

- ~~The request half is released (a root additive tag and a runtime
  minor)~~ Released in `v5.1.0` + `cloudflare-v0.25.0`; Quartermaster
  adoption pending.
- Acceptance either keeps the stated exception or gains the token, with its
  refusals proven red; the host no longer reconstructs activation evidence
  for the request.

## Coordination

Quartermaster is the first consumer (2026-12-09). The request half closes
their claim-mint shim. The accept shape crosses a repository boundary, so it
is ev-llc's seam under `FLEET-5`.
