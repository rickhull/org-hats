# Now — small actionable items

- [ ] Cut `cloudflare-v0.24.0` carrying the assertion `userVerification`
      option, the host-asserted-`fresh-evidence` warning plus opt-in
      refusal, and the activation exception in `specs/authority.md` A16/A18.
      From Quartermaster 2026-12-09; done when
      `bin/release --package cloudflare minor` tags it, `bin/check-version`
      passes, the tag is on NAS and both mirrors, and Quartermaster has the
      release note.

Deferred work and its revisit conditions are in [`later.md`](later.md).
Topic detail is inventoried in [`README.md`](README.md).

Item shape: `- [ ] <action> — from <topic, if any>; done when <evidence>.`
Remove accepted items; move blocked items to later.
