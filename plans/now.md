# Now — small actionable items

- [ ] Write the receipt refusal cases, each proven by removing its own
      control — second presentation, expired, future-dated `iat`, wrong
      principal, wrong operation, and kind confusion in both directions.
      From [`fresh_evidence_receipt.md`](fresh_evidence_receipt.md); done
      when each case is shown to fail with its check deleted and pass with it
      restored, and the tree is confirmed unmodified afterwards. The positive
      path is green, so these are no longer vacuous.
- [ ] Mint receipts from both producers — `credentialFromAssertion` and the
      provider code exchange — with `userVerified` demanded on the assertion
      path and surfaced in `amr`. From
      [`fresh_evidence_receipt.md`](fresh_evidence_receipt.md); done when no
      fresh-mode command accepts an unproven `PrincipalEvidence` and
      `docs/consumer-passkey.md` stops deferring the `amr` value.

Deferred work and its revisit conditions are in [`later.md`](later.md).

Item shape: `- [ ] <action> — from <topic, if any>; done when <evidence>.`
Remove accepted items; move blocked items to later.
