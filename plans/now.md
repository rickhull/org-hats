# Now — small actionable items

- [ ] Mint receipts on the assertion path — the engine's sibling mint, then
      `credentialFromAssertion`, demanding `userVerified` and surfacing it in
      `amr`. From [`fresh_evidence_receipt.md`](fresh_evidence_receipt.md);
      done when a verified assertion yields a receipt a fresh-mode command
      accepts, an assertion without `userVerified` mints nothing, and
      `docs/consumer-passkey.md` stops deferring the `amr` value. Correct
      under either answer to the provider-path question, so it does not wait.
- [ ] Verify receipts in the Cloudflare runtime, which today refuses the
      kind by name. From
      [`fresh_evidence_receipt.md`](fresh_evidence_receipt.md); done when the
      portable refusal cases hold against that runtime too and the consumer's
      deployment can spend a receipt. Until then their pin does not move.
- [ ] Run `pnpm verify`, not `pnpm check`, before handing back any change to
      `src/` — only the former typechecks `packages/cloudflare`, and two
      commits were pushed with that package broken.

Blocked on Quartermaster (asked 2026-12-08): whether the provider code
exchange mints at all, which decides if the runtime takes on ID-token
verification. The assertion work above is unaffected.

Deferred work and its revisit conditions are in [`later.md`](later.md).

Item shape: `- [ ] <action> — from <topic, if any>; done when <evidence>.`
Remove accepted items; move blocked items to later.
