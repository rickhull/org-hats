# Fresh-evidence receipts — both producers mint, the Cloudflare verifier owed

**Landed 2026-12-08**: the receipt type and parser, the third authorization
kind, the portable verification gate, the positive case proven red before it
was green, and the refusal cases each proven by removing its own control.
**Both producers now mint**, and the `userVerified` demand landed with the
assertion mint.

Still owed, and in this order: the **Cloudflare receipt verifier** — until it
exists the consumer's deployment can mint a receipt it cannot spend, which is
why their pin does not move — then the 4 → 5 interface bump with its
version-refusal case, the receipt in the authority seam of
`docs/authority_redesign.md`, and a `v5.0.0` tag.

**The refusal evidence.** Each control was disabled, the suite run, and the
file restored byte-for-byte; every case failed with its control gone and
passes with it restored. No case was vacuous:

| Control removed | Case that failed |
| --- | --- |
| mint: disabled actor | a disabled actor cannot step up |
| single use (`spentReceipts.has`) | second presentation; and the minted receipt's replay |
| expiry (`now >= claims.exp`) | an elapsed receipt is refused |
| future-dated `iat` | a receipt dated in the future is refused |
| receipt signature | a receipt's principal cannot be swapped after signing |
| operation binding (`boundTo`) | one operation's receipt does not authorize another's command |
| receipt format marker | the two signed formats are not interchangeable |
| envelope format marker | the two signed formats are not interchangeable |

The producer mints add five more, proven the same way against the Cloudflare
suite (`pnpm check:cloudflare`, 190 cases). Each removal produced exactly one
failure, and the message named the control rather than a shared `denied`:

| Control removed | Case that failed |
| --- | --- |
| the assertion-site mint | a user-verified assertion mints a receipt |
| the exchange-site mint | a linked subject mints a receipt |
| the `userVerified` gate on minting | a presence-only assertion mints no receipt |
| the `uv` value in `amr` | `['webauthn']` where `['webauthn', 'uv']` was wanted |
| the mint's admission check | a disabled actor mints no receipt |

One control was deliberately **not** proven by removal, because there is
nothing to remove: the two runtimes sign byte-identical payloads by
construction. The portable mint signs `canonicalJson(asJson(claims))` and the
Cloudflare mint `canonicalJson(claims as never)`, and `asJson` is a pure cast
(`src/contract.ts:667`) — so the expressions are the same expression. A test
asserting the Cloudflare signature over the Cloudflare canonicalization would
only agree with itself; the real cross-runtime check is the Cloudflare
verifier accepting a portably-minted receipt, and it arrives with that slice.

A note on the proof harness, because it nearly produced a false result. The
first version scraped `node --test`'s human `spec` reporter, matched nothing
once ANSI colour appeared, and reported a genuine control as unproven. Two
lessons, in order of importance:

- **Parse a machine reporter, not a presentation one.**
  `node --test --test-reporter=tap` emits TAP 13, which is stable,
  documented, and colourless by construction — and is what Node selects for
  a non-TTY unless `FORCE_COLOR` overrides it, which it does in this
  environment. Stripping ANSI only buys survival until the next formatting
  change.
- **A verification harness must assert that it parsed something.** Matching
  zero cases and finding zero controls are indistinguishable in the output,
  and the first reads as a finding. The script now aborts when the baseline
  parses no cases at all. This is the same defect as a test asserting the
  string it just wrote: the tool agrees with the author instead of
  reporting the system.

The last two are the pair worth keeping: a receipt and an envelope are signed
with the same key, so the format marker is the only thing between them and
each other's verifier, and one case covers both directions.

What landed, precisely:

- `FRESH_RECEIPT_FORMAT`/`_VERSION`, `FreshReceiptClaimsV1`,
  `SignedFreshReceipt`, `ParsedFreshReceipt`, and `parseFreshReceipt` in
  `src/contract.ts`.
- The portable mint: `mintFreshReceipt` on the operation coordinator, beside
  envelope issuance, exposed as an **engine sibling** rather than an
  `AuthorityRuntime` method — a host receives only `runtime` and so cannot
  mint. It applies the admission checks issuance applies, so a disabled
  actor cannot step up, and copies the verifier's `amr` without
  interpreting it. Lifetime is `freshReceiptLifetimeSeconds`, default 300:
  a receipt authorizes one act, so its window is the step-up's rather than
  a session's.
- A third `CommandAuthorization` kind, `fresh-receipt`, carrying its receipt
  as `unknown` so the parser narrows it at the handler.
- `receiptGate` in the organization coordinator: parse, signature, expiry,
  a future-dated `iat` refusal, operation binding, then single use. Nothing
  is spent before it is proven, so a forged receipt cannot burn a real id.
- `isFreshAuthorization` in `src/authority/internal.ts`, shared by the four
  gates that ask whether fresh mode is satisfied — the organization
  preamble, both team writes, and owner retirement. The three
  operation-side gates named only `fresh-evidence` and would have refused a
  receipt *after* resolving its principal; that is why the test is shared
  rather than copied.
- `okOf` in `tests/helpers.ts` now reports the failure detail, because
  several gates share the `denied` kind and a bare kind made a red test an
  unreliable record of which control refused.

Two limits recorded rather than hidden:

- **The spent-id set is coordinator-scoped**, so it does not survive
  restore. A restored snapshot forgets which receipts were spent, bounding
  a replay to one use inside a receipt's own lifetime. The deployed runtime
  holds this in a table.
- ~~**No producer mints a receipt yet.**~~ Closed 2026-12-08: both producers
  mint. The remaining asymmetry is the other end — the Cloudflare runtime
  mints receipts and still refuses the kind by name, so in that deployment a
  receipt is minted and unspendable. Narrower than the old limit and visible
  by design, but it is why the consumer's pin holds.

Fresh-mode commands demand `authorization.kind === "fresh-evidence"`, and
that kind carries a `PrincipalEvidence` struct the host fills in
(`src/authority/types.ts:207`). Nothing proves it. `resolvePrincipal` looks
up the principal link for `(provider, subject)` and stops
(`src/authority/organization.ts:135`), and `authTime` is never compared
against the clock anywhere in the tree. **A host that can reach the
authority can authorize any fresh-mode command for any linked subject with
no ceremony at all** — the code exchange included, so this is not a gap in
one producer but the meaning of the kind.

The consequence Quartermaster hit first is narrower: `credentialFromAssertion`
verifies a WebAuthn assertion, builds exactly the evidence value the kind
wants — `provider: "webauthn"`, `subject: credentialId`, `amr: ["webauthn"]`
— and spends it internally on `accessFromEvidence`, returning only the issue
(`packages/cloudflare/src/webauthn.ts:580`). A passkey-authenticated
organization administrator therefore cannot complete a roster act, while a
provider session can. The asymmetry is a shipping-order accident; the
unproven kind underneath it is the defect.

**Adopted** by Rick on 2026-12-08, after the assessment delivered to
Quartermaster that day and their acknowledgement: a signed, short-lived,
single-use **fresh-evidence receipt**, minted by whichever producer verified
the principal, carried by a new authorization kind, and verified at the
command handler. Both producers mint one. Nothing is built yet.

## What the receipt is

- A value the **runtime** signs, never the host. The host forwards it and
  cannot forge it, which is the property the current kind lacks.
- **Single-use**: spent at the first command that presents it.
- **Bounded in age**, checked against the authority's own clock rather than
  a host-supplied `authTime`.
- Bound to the principal it was minted for, and to the operation.

## Design decisions, with their reasons

- **A third `CommandAuthorization` kind, and `AUTHORITY_INTERFACE_VERSION`
  moves 4 → 5** (`src/contract.ts:160`). The engine compares the declared
  version by exact equality (`src/authority/engine.ts:303`), so a new kind
  at version 4 would be accepted and then mishandled: `resolvePrincipal`
  falls through to the envelope branch and parses an undefined envelope, a
  misleading failure rather than "I do not speak this." The bump is what
  makes an older runtime refuse cleanly.
- **Rejected: an optional `receipt` field on the existing kind.** It is
  additive and needs no bump, and that is the problem — an older runtime
  ignores the field and keeps accepting host-asserted evidence silently.
  A control a peer can ignore without saying so is not a control.
- **Minting is a privilege of a verifier, not a method on the host-facing
  interface.** A receipt means the issuer verified this principal just now,
  which holds only when the minter is the verifier. `PrincipalEvidence` is
  host-asserted, so an authority signing a receipt from it signs a claim it
  never checked — converting a host assertion into an issuer signature. A
  public mint on `AuthorityRuntime` would be a **receipt-minting oracle**:
  any host reaching it gets a signed receipt for any linked subject with no
  ceremony, and the result looks *more* authoritative than the
  `fresh-evidence` it replaced. Strictly worse than the status quo. So the
  mint sits beside `runtime` as an adapter-level sibling, where
  `drainOutbox` and `snapshotOf` already live, and inside
  `credentialFromAssertion` in the Cloudflare package — never on the
  interface a host calls.
- **Both producers mint receipts**, the provider exchange as well as the
  assertion, and both already satisfy the privilege rule because **both
  verifiers are already inside this runtime**. The assertion path verifies a
  signature over a challenge we minted, against a credential key in our own
  storage, with no network.
  [`packages/cloudflare/src/exchange.ts`](../packages/cloudflare/src/exchange.ts)
  performs discovery, the authorization-code POST, JWKS with rotation
  refetch and TTL clamping, and ID-token verification against a
  caller-supplied nonce, where the client secret is sealed — its own header
  records that discovery and JWKS live there and not in the host. So each
  mint lands at the site that did the verifying, and `fresh` means one
  thing.

  Recorded because this was briefly reopened on a false premise: on
  2026-12-08 this plan claimed runtime ID-token verification did not exist
  here and put a four-option question to Quartermaster on that basis. They
  corrected it from our own tree at `a2bc5f2`, having read `exchange.ts`
  when we had not. The cost asymmetry was imaginary, so the original
  decision stands unchanged rather than being re-decided. The lesson is the
  repository's own: check the tree before describing it.
- **`PrincipalEvidence.provider` is a plain string** carrying `webauthn` on
  one path and an IdP id on the other, through one struct into one
  authorization kind. The type cannot say which trust level a caller holds.
  That is how `fresh` came to name two things, and it is why the fix is a
  distinct kind rather than a field.
- **The operation binding is not a guard on an org-scoped command.** The
  roster commands this change exists for — `create-actor`, `update-actor`,
  `appoint-administrator`, `unlink-principal`, `revoke-activation` — are
  organization-coordinated and not operation-bound, so the engine passes no
  `boundTo` and a receipt minted at any operation is accepted. Deliberate,
  not an oversight: the receipt attests that the principal proved itself,
  administrator standing is held at the organization rather than per
  operation, and the envelope path already treats org-scoped acts this way.
  The binding constrains operation-bound commands, where `wrong-binding` is
  the refusal. Both halves carry a case. Raised by Quartermaster, whose
  question found the gap — the original suite only tested the bound half.
- **Domain separation from the envelope is explicit.** The `Signer` is a
  general `sign`/`verify` over a payload string
  (`src/authority/internal.ts:77`) and the receipt reuses the envelope key,
  so the receipt payload carries an unmistakable type tag. Envelope claims
  are signed as `canonicalJson(asJson(claims))`; neither verifier may accept
  the other's payload.
- **Single-use needs no new storage concept.** `RefreshRecord` already
  stores a `handleHash` with `revoked`/`superseded` flags
  (`src/authority/state.ts:73`). A receipt consume record is that shape,
  storing the digest and never the receipt.
- **The portable engine mints too**, not only `credentialFromAssertion`, or
  the in-memory adapter cannot exercise the path and conformance cannot
  cover it — the portable suites must run without workerd. It mints as an
  engine sibling rather than a runtime method, per the privilege rule above.
- **The Cloudflare runtime does not verify receipts yet**, and refuses the
  kind by name so the divergence is visible rather than reported as a
  missing principal link. The two runtimes code against one normative
  interface, so this is temporary and owed. Until it lands a receipt is
  unusable in the consumer's deployment, which is why their pin does not
  move yet. Found because `pnpm check` does not typecheck that package and
  only `pnpm verify` does; the first two receipt commits were pushed with
  its typecheck broken.
- **The receipt is optional at both sites, and its absence is never an
  authorization answer.** Decided 2026-12-08 while landing the producers,
  because both sites have a legitimate success that mints nothing and
  neither may fail for it.

  The assertion's is the `userVerified` demand: the options ask for
  verification as `"preferred"`, so a presence-only authenticator must still
  log in — demanding verification at the mint site would turn a step-up
  feature into a lockout. The exchange's is the first login: it succeeds
  before any principal link exists, and its evidence is what activation
  consumes, so an unresolvable principal must not fail the exchange.

  So one rule covers both: **a receipt is present when this runtime verified
  the principal and could mint for it; otherwise it is absent, and nothing is
  denied by the absence.** Fail-closed is preserved because no receipt means
  no fresh-mode authorization — the refusal comes from the command, which is
  where the answer belongs. The rejected alternative was failing the call on
  a mint failure, which would make a transient coordinator error deny a login
  on the only path Quartermaster has.
- **The `amr` value for user verification is `uv`.** Decided 2026-12-08;
  `docs/consumer-passkey.md` had deferred it to the first consumer with a
  step-up requirement, and Quartermaster accepted the demand.

  It is deliberately not an RFC 8176 registered value, as `webauthn` beside
  it is not. The registry has no term for "the device verified the person,
  and did not say how", and the near candidates each assert more than the
  flag established: `user` is a presence test, which an assertion already
  demonstrates, and `mfa` claims a factor count this surface never counted.
  `amr` travels as opaque strings copied and never interpreted, so the
  honest value names the flag that was set and stops there. It rides the
  envelope as well as the receipt, so a session also records how its login
  went — which is a fact about the past, not a freshness claim.
- **The Cloudflare mint shares the directory resolver rather than copying
  it.** `call` and the principal-link resolution moved from closures inside
  `createCloudflareRuntime` to module scope as `resolveLink`, because the
  mint runs outside the runtime — it is not a runtime method — and the
  cross-organization ambiguity rule (`unavailable`, never a guess) must be
  one control with two callers. A copied resolver is the shape the shared
  `isFreshAuthorization` fix already corrected once on the portable side.
- **The mint does not check that the operation exists.** The portable mint
  does, from `ops`; a Durable Object name always resolves, so there is no
  equivalent cheap read. The binding is attested as given and the verifier is
  what holds it — which is consistent with where the binding is checked
  anyway, and is one more thing the Cloudflare verifier slice owes.
- **The fresh path demands `userVerified` and says so in `amr`.** Landed
  2026-12-08. The assertion checked `userPresent` and never `userVerified`,
  and `amr` stayed `["webauthn"]` either way — deliberate, awaiting a
  consumer with a step-up requirement; Quartermaster is that consumer and
  accepted the demand as part of the shape. A step-up that proves presence
  only is not a step-up.

  The demand lands at the **mint**, not at the login: the options still
  request `userVerification: "preferred"`, so a presence-only assertion
  issues a session and mints nothing. Demanding verification at the login
  would make a step-up feature a lockout for authenticators that cannot do
  it, and the options are the host's lever for requiring it — the docs now
  say so rather than deferring the value.
- **The subject is not stable.** The webauthn subject is the credential id,
  so an identity reset re-enrols under a new subject and a new link (W6).
  Quartermaster's recycle flow does this routinely between exercises. The
  receipt binds the principal it resolved, not a subject assumed durable.
- **Rejected: handing back the verified evidence** (the unblock shape).
  It needs no portable change and ships in a cloudflare minor, but changes
  nothing about the trust model — it removes the host's need to fabricate
  the value without removing its ability to. Not shipped as an interim
  either: Quartermaster recorded this as post-demo work with no urgency for
  a tagged release, and an interim would cost them two adoptions.
- **Rejected: the assertion inline in a command.** WebAuthn wire formats
  live in the Cloudflare package because `src/` compiles with `types: []`
  and imports nothing Cloudflare. A Cloudflare-side wrapper doing ceremony
  then receipt then command in one call is available on top of this shape
  and is a convenience, not the seam.

## Order of work

Tests first, but **not the refusal cases first** — that ordering, as this
plan first stated it, was wrong twice over.

It cannot compile. `bin/check` typechecks the suites, so a test naming a
third `CommandAuthorization` kind fails to build against the two-variant
union. A build failure is not a red test; it is a red tree.

And the refusals would pass for the wrong reason. Until the kind is
implemented it falls through `resolvePrincipal` to the envelope branch and
fails closed, so *every* receipt is refused — "refused on second
presentation" passes while nothing has been built. That is exactly the trap
`AGENTS.md` names: a test written for a control that already holds proves
nothing by passing.

So the red proof is the **positive** case, and the refusals become evidence
only after it is green:

1. ~~**Declare the seam.**~~ Done. No version bump yet — the bump belongs
   with the slice that has something to refuse a version-4 caller over.
2. ~~**Write the positive case and prove it red.**~~ Done. It failed
   `denied: fresh receipts are not verified by this runtime` against the
   declared-but-unverified seam, then passed against `receiptGate`.
3. ~~**Implement until it is green.**~~ Done for the portable verifier.
4. ~~**Then the refusal cases, each proven by removing its own control.**~~
   Done; the evidence table is above.
5. ~~**Both producers mint.**~~ Done 2026-12-08: the assertion site with
   the `userVerified` demand and `uv` in `amr`, the exchange site beside
   the ID-token verification it already performed, each control proven by
   removal against the Cloudflare suite.

What remains, in this order: the **Cloudflare receipt verifier** — the
portable gate's checks port across, but single-use there means durable
storage in a Durable Object, so the slice carries a schema bump,
export/restore handling, and restore-matrix coverage — then the 4 → 5
interface bump with its version-refusal case, the receipt in the authority
seam of `docs/authority_redesign.md`, and a `v5.0.0` tag. Nothing tags
before the verifier exists: a receipt the consumer's deployment cannot
spend is not a release.

One case from Quartermaster's fourth question remains, because nothing to
test exists yet:

- A command declaring interface version 4 is refused as
  `wrong-interface-version` — with the bump, not before.

The other landed with the producers: a presence-only assertion mints no
receipt, proven by removing the `userVerified` gate on minting.

## Done when

- ~~Both producers mint receipts;~~ landed 2026-12-08. No fresh-mode
  command accepts an unproven `PrincipalEvidence` — still open: the
  `fresh-evidence` kind resolves host-asserted evidence today
  (`isFreshAuthorization` accepts either kind), and refusing it is an
  interface change that goes through the re-review below, not something
  the mints settled.
- `AUTHORITY_INTERFACE_VERSION` is 5, `bin/check` and `pnpm verify` pass,
  and `dist/` is rebuilt and handed back with `src/`.
- The conformance cases above are in the suite, each shown red before its
  implementation. The portable and producer cases are; the
  version-refusal case arrives with the bump.
- `docs/authority_redesign.md` carries the receipt in the authority seam,
  and `specs/passkeys.md` and `specs/authority.md` carry its invariants with
  ids. `specs/passkeys.md` W10 landed 2026-12-08; the authority seam and
  the authority-side invariant are the verifier and bump slices' to write.
- ~~`docs/consumer-passkey.md` § What the runtime does not say no longer
  defers the `amr` value, because it has landed.~~ Closed 2026-12-08.
- Quartermaster has re-reviewed the interface change — the v4.0.0 surface is
  frozen at its tags and a non-additive change is re-reviewed with the
  consumer, not merely announced — and a `v5.0.0` tag exists for them to pin.

## Coordination

Quartermaster is the requesting consumer and adopts by pin
(`specs/login.md` there records the accepted version; their
`plans/enroll_button.md` holds the step-up stop and `plans/go_live.md` the
goal that surfaced it). They verified this repository at `a2bc5f2` before
recording our assessment. Their 2026-12-08 replies settled the shape
questions from their side — both verifying sites mint, the org-scoped
binding answer, no interim — and they recorded both on their side that
evening, closing the thread until `v5.0.0`: they take the pin and the host
slice together when the verifier lands. The interface change crosses a
repository boundary, so it is ev-llc's seam to know about under `FLEET-5`.
