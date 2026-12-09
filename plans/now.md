# Now — small actionable items

- [ ] Let a step-up ask for `userVerification: "required"` on
      `webauthnAssertionOptions` (host-wire and JSON), defaulting to
      `"preferred"`, threaded into `authenticatorSelection`; update
      `specs/passkeys.md` W10 to say the default stays `"preferred"` and a
      step-up may demand `"required"`. From Quartermaster 2026-12-09; done
      when a `"required"` ceremony mints only on a user-verified assertion,
      a presence-only one mints nothing, and the default behavior is
      unchanged — each shown by test.
- [ ] Warn when a fresh-mode command presents host-asserted
      `fresh-evidence`, and add an opt-in refusal switch (default off) as
      the bridge to the v6 removal. From Quartermaster 2026-12-09; done when
      default behavior is unchanged, the opt-in refuses with a named
      detail, and a test proves both. The removal stays in
      [`later.md`](later.md).
- [ ] Make a root release warn when it touches `packages/cloudflare`
      without a `cloudflare-v*` release: in `bin/release`, compare
      `packages/cloudflare` against the newest reachable `cloudflare-v*`
      tag and print `runtime tag owed`. From Quartermaster 2026-12-09; done
      when a release that changes the package warns, a root-only change
      stays quiet, and `tests/release-tools.test.ts` covers both.

Deferred work and its revisit conditions are in [`later.md`](later.md).
Topic detail is inventoried in [`README.md`](README.md).

Item shape: `- [ ] <action> — from <topic, if any>; done when <evidence>.`
Remove accepted items; move blocked items to later.
