# Activation evidence — the last host-asserted path

**Status:** exception stated; shape decision owed. `ActivationRequestInput`
takes host-asserted `PrincipalEvidence` and no receipt
(`src/authority/types.ts`). A18 covers fresh-mode commands, not the
activation lifecycle. The exception now lives in `specs/authority.md` A16,
with A18 pointing to it. Quartermaster's passkey
claim mint reconstructs evidence from the assertion's credential id and the
receipt's signed `amr`/`iat`, so the host still asserts what the runtime
verified.

## Why a receipt does not fit as-is

A fresh-evidence receipt binds `(organizationId, actorId)`, and the mint
resolves an existing principal link with the same admission issuance applies.
Activation is what consumes evidence to create that link: the first login
succeeds before a link exists, and its evidence is what activation consumes —
the reason the exchange's first login mints nothing. A receipt-shaped
activation request would need an actor that does not exist yet.

## Options, with the trade

1. **Return the verified evidence on the assertion result.** Removes the
   host's reconstruction shim without changing the trust model beyond today's
   host-asserted activation. The host could still present that evidence as
   `fresh-evidence` to a command, which the deferred removal closes.
2. **A verifier-minted activation-evidence token** bound to
   `(organizationId, subject)` rather than an actor, single-use and
   short-lived, consumed by the activation lifecycle. The cleanest shape; an
   interface change and a consumer re-review.
3. **State the exception and leave it.** Activation evidence stays
   host-asserted but is gated by the return-once activation secret; document
   it in the owning spec as the one remaining host-asserted path.

## Immediate step

Done: `specs/authority.md` A16 states the exception — activation takes
host-asserted evidence because it binds the principal link a receipt would
name — and A18 points to it. The shape decision below remains.

## Decision owed

Rick and Quartermaster: option 1 or 2, and whether it rides an interface
bump. Option 1 is additive and could ship in a Cloudflare minor; option 2
changes the activation seam and needs the consumer re-review.

## Done when

- The exception is stated in the owning spec, or the chosen shape lands.
- If a shape lands: a positive case plus each refusal proven red, and the
  host no longer reconstructs evidence from the assertion and receipt.
- Quartermaster records the adoption on its side.

## Coordination

Quartermaster is the first consumer of the receipt (2026-12-09). Their
passkey claim mint carries the shim; the `userVerification` and activation
asks are the two that change their host code. The activation change crosses a
repository boundary, so it is ev-llc's seam to know under `FLEET-5`.
