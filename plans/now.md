# Now — small actionable items

- [ ] Verify receipts in the Cloudflare runtime, which today refuses the
      kind by name. From
      [`fresh_evidence_receipt.md`](fresh_evidence_receipt.md); done when the
      portable refusal cases hold against that runtime too and the consumer's
      deployment can spend a receipt. Until then their pin does not move.
- [ ] Run `pnpm verify`, not `pnpm check`, before handing back any change to
      `src/` — only the former typechecks `packages/cloudflare`, and two
      commits were pushed with that package broken.

Nothing is blocked on Quartermaster. Their 2026-12-08 replies settled the
shape questions — both verifying sites mint, the org-scoped binding answer,
no interim — and they recorded both on their side and closed the thread:
nothing further from them until a `v5.0.0` carries both the receipt and
the Cloudflare verifier, when they take the pin and the host slice
together.

Deferred work and its revisit conditions are in [`later.md`](later.md).

Item shape: `- [ ] <action> — from <topic, if any>; done when <evidence>.`
Remove accepted items; move blocked items to later.
