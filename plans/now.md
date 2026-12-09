# Now — small actionable items

- [ ] Bump `AUTHORITY_INTERFACE_VERSION` 4 → 5 with its version-refusal
      case, write the receipt into the authority seam of
      `docs/authority_redesign.md`, and tag `v5.0.0` for the consumer's
      pin. From
      [`fresh_evidence_receipt.md`](fresh_evidence_receipt.md); done when a
      version-4 command is refused `wrong-interface-version` proven red
      before the bump, the seam doc carries the receipt, the gates pass,
      and the tag is verified with `bin/check-version`.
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
