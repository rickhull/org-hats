# Now — small actionable items

- [ ] Close P10's orphan-site validation gap — from
  [`docs/spec_conformance.md`](../docs/spec_conformance.md); done when
  `invariantProblems` validates every site's operation even if no team
  references the site, the current expected-failure witness becomes an
  ordinary passing test, and its passing/red proof advances the baseline.
  Preserve all existing refusals; run `pnpm build` for the source/dist change
  and `pnpm check` for the portable gate.

Item shape: `- [ ] <action> — from <topic, if any>; done when <evidence>.`
Remove accepted items; move blocked items to later.
