# Now — small actionable items

- [ ] Mint receipts at the two Cloudflare verifying sites —
      `credentialFromAssertion`, demanding `userVerified` and surfacing it in
      `amr`, and `evidenceFromProviderCode` in
      `packages/cloudflare/src/exchange.ts`, which already verifies the ID
      token. The portable mint landed 2026-12-08. From
      [`fresh_evidence_receipt.md`](fresh_evidence_receipt.md); done when each
      site yields a receipt a fresh-mode command accepts, an assertion
      without `userVerified` mints nothing, and `docs/consumer-passkey.md`
      stops deferring the `amr` value.
- [ ] Verify receipts in the Cloudflare runtime, which today refuses the
      kind by name. From
      [`fresh_evidence_receipt.md`](fresh_evidence_receipt.md); done when the
      portable refusal cases hold against that runtime too and the consumer's
      deployment can spend a receipt. Until then their pin does not move.
- [ ] Run `pnpm verify`, not `pnpm check`, before handing back any change to
      `src/` — only the former typechecks `packages/cloudflare`, and two
      commits were pushed with that package broken.

Nothing is blocked on Quartermaster. Their 2026-12-08 reply settled the
provider-path question by correcting the premise behind it, confirmed the
exchange-site mint disturbs nothing on their side, restated that no interim
shape is needed, and held their pin until a `v5.0.0` carries both the
receipt and the Cloudflare verifier.

Deferred work and its revisit conditions are in [`later.md`](later.md).

Item shape: `- [ ] <action> — from <topic, if any>; done when <evidence>.`
Remove accepted items; move blocked items to later.
