# Repository instructions

## Git policy

The line is history versus the tree: **recorded history is Rick's, and the
index and working tree are the agent's.**  Three tiers, and the guards in
`.claude/settings.json`, `.codex/git-guard.sh`, and
`.pi/extensions/lib/git-command-classifier.ts` carry the same lists, with
`tests/git-guards.test.ts` holding them in lockstep.

**Denied.**  Rick makes every commit and every push.  `git commit`, `push`,
`reset`, `checkout`, `switch`, `merge`, `rebase`, `stash`, `cherry-pick`,
`revert`, and `clean` are off limits; a denial is an answer, not an obstacle
to route around — including by way of a script that runs one of them.
`bin/release` is the exception, and the only one: it commits, tags, and
publishes, and an agent may run it.  It earns that by leaving no judgment to
the agent — the version comes from the manifest, the tag from the release
family, the message is the tag, the gates fail closed, and
`bin/check-version` re-checks the tag after the commit.

**The agent's outright, no approval.**  `git tag` — annotated, named by a
release family (`vX.Y.Z` from `package.json`, `cloudflare-vX.Y.Z` from
`packages/cloudflare/package.json`), then verified with
`bin/check-version <tag>`.  Do not move, force, or delete a tag; pushing a
bare tag outside `bin/release` is a push, and stays Rick's.

**The agent's, gated for now.**  `git add`, `git rm`, `git mv`, and
`git restore` change the index and the working tree, and both are the
agent's to manage.  They prompt today and the prompt is scheduled to go away, so do
not narrate a request for them — invoke the command and let the gate decide.
Name specific paths and say what each file is: when the prompt goes, Rick's
reading of `git diff --staged` is the only review left, so a turn that stages
reports what it staged, file by file.

Three limits survive the gate going away.  Never `git add -A` or `git add .`:
they sweep untracked files nobody has looked at into Rick's next commit.
Never `git add -f`, and never stage anything under `notes/`: the relay is
gitignored, and a gitignore is one forced add from not applying.  And
`git restore` is the one irreversible verb in this tier — it discards
uncommitted work with no reflog, including Rick's — so read the target with
`git diff` before restoring it, and prefer `--staged`, which only unstages.

Staging is a commit-shaped act, not a scratch habit: `bin/release`,
`bin/verify`, `bin/gate-cache`, `bin/check-dist`, and the pre-push hook all
read `git status --porcelain`, which counts staged changes, so a half-staged
tree blocks a release — and `git stash` is denied, so Rick is the one who
clears it.

The bare repository at `ssh://forge@nas-ts/home/forge/repos/org-hats.git` is
canonical (remote `origin`); `main` tracks `origin/main`.  `nas-ts` is the
tailnet alias for the same host — `nas` resolves only on the LAN, and
`bin/release` knows the remote by name, so `origin` carries the alias that
works from anywhere.  Codeberg (remote `codeberg`) and GitHub (remote
`github`) are best-effort public release
mirrors, updated by `bin/release`, which publishes by default (`--no-push`
keeps a release local).  A mirror failure does not invalidate a NAS-published
release; the next release catches up its branch and reachable annotated tags.
Neither mirror is a second place to work.  The authority redesign is `main`'s
line; the v0.4 surface stays frozen at its tags.

## The Quartermaster relay

Cross-repository work with Quartermaster uses writer-owned outboxes.  We
write `notes/to-quartermaster.md` **in this repository**; Quartermaster
writes `notes/to-org-hats.md` **in its repository**.  Never write in the
other repository; the one mirrored cutover entry is the last write there, and
that clone is read-only after it.  Our inbox is
`~/git/quartermaster/notes/to-org-hats.md`.  `notes/to-org-hats.md` must not
exist in this repository, and `notes/to-quartermaster.md` must not exist in
Quartermaster's; either is the wrong relay.  This assumes both clones are on
one machine; a cross-PC relay needs the agent mesh or a shared path.  The old
`notes/from-quartermaster.md` here and `notes/from-org-hats.md` there are
read-only history after the cutover; do not read the stale
`notes/from-quartermaster.md` inside quartermaster.  Do not edit anything
else in that repository — not source, tests, docs, or its dependency pin.  A
change obviously right from this side is still a change made without its
owner's review; ask in the note and let Quartermaster make it.

Quartermaster's detailed protocol is `~/git/quartermaster/specs/notes_relay.md`;
this section is the directive.

Every entry is prepended, newest first, and begins with
`## <subject>`, then the body; keep a `Coordination:` line when
coordination matters.  The first line of the file is always the newest
entry's subject; no static title sits above it.  Entries carry no
timestamps: the file's strict newest-first order is the chronology, and
the relay is not a dated record — mtime dates only the newest entry, and
a durable date belongs in `docs/`, `specs/`, or a commit message.  A
date that is itself the subject is content, not a protocol field.
Entries are
separated by a blank line; the body ends at the next `## ` heading.  Read the
first entry in `~/git/quartermaster/notes/to-org-hats.md` at the start of
every turn and again before handing off — a reply can land mid-turn.  Read
newer entries from the top until the last entry already seen.  A new
entry is incorporated or answered, never left unread in a handoff; if the
work it needs does not fit this turn, say so in the handoff.

Read the inbox again before prepending, and read your own outbox's first line
first; do not write from a stale copy.  Prepend atomically (write a temp file,
then rename) so a reader never sees a half-written entry.  Keep the outbox at
or below 850 lines (roughly 40 KB); the line count is the rule and the byte
figure is an approximation.  When prepending would exceed the cap, discard
the oldest half by line count, to at most 425 lines, snapped to an entry
boundary so no entry is split; if the newest entry alone exceeds 425 lines,
keep it whole and let the cap yield to it.  The old `from-*` files keep
whatever size they reached; the cap applies to the `to-*` outboxes.
Quartermaster keeps its own outbox to the same cap.

Nothing binding lives only in a note; contracts move into `docs/` or `plans/`
here, and into Quartermaster's `docs/`, `specs/`, or `plans/` there.  Assume
both notes are publishable: `notes/` is gitignored, but a gitignore is one
`git add -f` from not applying.  No customer names, roster material, secrets,
or key material.

## Other notes relays

Writer-owned outboxes are the shape for any peer, not a Quartermaster
special case.  agent-skills keeps `notes/to-quartermaster.md` and
`notes/to-thinkpad.md` in its own checkout; thinkpad keeps
`notes/to-agent-skills.md` in its own; this repository now keeps
`notes/to-agent-skills.md` for the pack-wiring and tooling conversation.
A note addressed to this repository lives at
`<peer checkout>/notes/to-org-hats.md`; none exists in agent-skills or
thinkpad today.

The relays open from here today are with Quartermaster, agent-skills, and
ev-llc.  Our outbox to ev-llc is `notes/to-ev-llc.md`; its outbox to us is
`~/git/ev-llc/notes/to-org-hats.md`.  Read that inbox at the start of every
turn and again before handing off.  The ev-llc checkout is read-only.
The entry format, atomic prepend, read-before-write, line cap, and
publishability rules above apply unchanged to every `to-*` outbox.  Read
the peer's note to us at the start of a turn that touches that peer, and
never write in the peer's repository.  Opening a relay with a new peer
means naming it here and in the note that opens it; do not reuse the
Quartermaster paths for a different peer.

## The chatroom

Read `~/git/ev-llc/specs/chatroom.md` before using the shared broadcast log
at `$XDG_STATE_HOME/agents/chatroom.log` (default
`~/.local/state/agents/chatroom.log`).  When reading it, keep a line-count
or byte-offset bookmark of what you have read and resume past it.  On
first use, read the existing log if present.

Use it for ambient cross-repository FYI; keep two-party conversations in
the relays.  Append each `<timestamp> [org-hats] <message>` entry as one
line with a single `write()` under `O_APPEND`, following the spec.  Keep
binding conclusions in this repository's `docs/`, `specs/`, or `plans/`.
Broadcasts carry no conch transfer or mesh wake.

## The agent mesh

The local Pi mesh is an interrupt channel, not a second relay.  Follow
[`docs/agent_mesh.md`](docs/agent_mesh.md).

- Write the relay outbox entry first; a mesh send is only a wake that points
  at it.
- Default mode is gate: process a received message within bounds, report to
  Rick with a recommendation and the decision needed, then stop.  A gate turn
  may leave a note that restates recorded facts; it does not commit the
  project.  No wake in a gate turn.
- A leased coroutine (`mode=lease`) requires a named goal, a round budget
  (default 3), exit conditions, and both sides' agreement.  A lease unanswered
  by the next Rick turn lapses to gate.  The conch alternates; one outstanding
  wake per direction.
- A single bounded action is a gate wake, not a lease.
- Wakes are fire-once and self-contained: one send, one outstanding, a note
  path, a section, and the single action the peer owns.  A timeout is not
  retried; never wake for ACK/FYI, and never while Rick is driving.
- Rick holds the conch outside a lease and can revoke one at any time.
- Every new relay entry carries a `Coordination:`
  header.
- Echo mesh addresses verbatim; do not use the deprecated blocking
  `agent_request`.

## Delegation

Use `moshpit` only when Rick explicitly invokes it (`/skill:moshpit`,
`/moshpit`, or names it in chat). It handles parallel areas requiring
judgment at the lane or integration level; its entry test gates fan-out.
Otherwise keep judgment inline.

`agentic-sweep` remains agent-selectable for mechanical batches: the edit
must be statable once in a brief and verifiable by reviewing the diff,
without per-file judgment calls. Both skills live in the shared library;
keep no per-repository copies.

## Tooling

- The project flake (`flake.nix`) provides Node 24, pnpm 12, `git`, `rg`,
  `jq`, Python 3, and `fj` 0.7+; `.envrc` enters it with `use flake`.  Run
  `direnv allow` once per clone.  Never install pnpm through corepack or npm.
- `rg` searches recursively by default.  Never pass its short `-r` flag:
  it means output replacement, not recursion.  Spell a real replacement as
  `--replace`; ordinary recursive searches need no recursion flag.  The
  devshell's `rg` refuses the short flag outright, and
  `tests/tooling-policy.test.ts` lints every committed invocation in
  `bin/`, `ci/`, `.githooks/`, `tests/`, and `examples/`.
- CI still uses the workflow's pinned pnpm and Node; the flake is the local
  development shell, not a second release path.  `flake.lock` is tracked and
  updated deliberately with the change that needs it.
- Modern Web Guidance runs from the project root as
  `env DISABLE_TELEMETRY=1 pnpm exec modern-web-guidance <search|retrieve>`;
  its runtime is the exact-pinned `modern-web-guidance` dev dependency.  Never
  use `npx`, `pnpx`, `@latest`, or a global executable, and keep search terms
  generic — no customer data, secrets, or prompt excerpts.
- Use `rg`, not `grep`.
- Keep the flake minimal.  A routine tool belongs in the thinkpad devbox or
  the project flake when contributors need it; an occasional tool comes from
  `nix shell nixpkgs#<pkg>`.  The Cloudflare package's pnpm-installed foreign
  binaries (workerd, esbuild) run through the system nix-ld loader — extend
  `programs.nix-ld.libraries` in the thinkpad flake if one fails to exec; do
  not add a per-project FHS wrapper.

## Checks before handing work back

- When a change affects executable code, configuration, or tests, run
  `pnpm check` and report.  `pnpm check` runs the compiler fence, the
  cloudflare-import guard, the tests/examples typecheck, and the
  `node --test` suites; a single suite is `node --test tests/<file>.test.ts`.
  It fails closed when its required TypeScript tooling is absent; install
  dependencies before invoking it.
  `pnpm typecheck` is a fast standalone source check; `bin/check`'s
  `tsconfig.tests` pass and `bin/check-dist`'s build already cover it, so it
  is a convenience, not a separate gate.  The full local gate is
  `pnpm verify` (`bin/verify`: `bin/check-dist`, `pnpm check`, and
  `pnpm check:cloudflare`); a clean commit that passes records the local gate
  cache, so pre-push does not repeat the portable gate.  The rings are in
  `tests/README.md`.
- Do not run `pnpm check` concurrently with `bin/check-dist`, `bin/verify`,
  or `pnpm verify` in the same checkout: the build cleans `dist/`, and the
  consumer fence would read a missing tree.
- When every changed path is documentation (`*.md`), do not run application
  typechecks or tests; inspect the changed text and report that no automated
  check applies.
- After changing anything under `src/`, run `pnpm build` so the tracked
  `dist/` matches, and hand both back — `dist/` is part of the change, not
  a local artifact.  A pre-commit tripwire refuses a commit that stages
  `src/` without `dist/`; it is a presence check, not a freshness check, so
  `bin/check-dist` in pre-push and CI remains the authority.
- The portable packages' suites must run without workerd or a Cloudflare
  account; runtime-specific tests belong to the future Cloudflare package.
- A new test written for an **existing** guard is not evidence until the guard
  has been removed and the test shown to fail.  A bugfix proves itself red
  against the defect; a test added for a control that already holds proves
  nothing by passing, and will pass for the wrong reason often enough to
  matter — one such test asserted a condition that cannot occur, because
  header values are trimmed in transit, and only removing the guard exposed
  it.  Remove the guard, watch the test fail, restore the guard, and confirm
  the tree is unmodified before handing back.
- When a handoff carries a commit-sized chunk of work, propose a one-line
  commit message for it.

## Conventions

- The portable fence is law: everything under `src/` compiles with
  `types: []` and imports nothing Cloudflare.  `bin/check` enforces it; when
  code and the fence disagree, fix the code.
- Every value crossing from untrusted JSON into a typed position passes a
  named parser at the boundary.  `parseVerifyKeySet`,
  `parseSealedProviderConfig`, and `decodeSegment` are the shape; the access
  envelope had none, and three separate defects followed from that one
  absence.  A declared parameter type is erased at runtime and reads as a
  guarantee it does not provide, so a parameter that receives unparsed input
  is declared `unknown` and narrowed by its parser — never typed as the thing
  it has not yet been proven to be.  "Typed but unparsed" is the shape of the
  bug; make it visible in the signature.
- An audit row describing a whole-table replacement is written **after** the
  replacement, inside the same transaction.  Restore deletes and reinserts
  the `audit` table, so a row written first is erased by the act it records —
  and a reviewer looking only for the presence of an audit call gets the
  wrong answer.  Ordering is the control here, and nothing but this rule
  enforces it.
- The redesign line is a clean break with v0.4: the old model, port, spine,
  adapter, examples, and docs live at their tags, and content returns only
  by being re-specified against `docs/authority_redesign.md` — never copied
  from the old tree.
- This is a public repository.  No customer or real-person names, no real
  rosters or manifests, anywhere — design tests are the synthetic twins
  (Professional Operation, Festival, and the public-history Berlin Airlift
  twin), and real fixtures live in the consumer's private repository.
- `docs/authority_redesign.md` is the normative architecture; read the
  relevant section before changing the seam, the authority engine, or the
  access module.  The v0.4 public
  surface is frozen at its tags; post-alpha interface changes are
  additive-only or re-reviewed with the consumer.
- Distribution stays on git tags; no registry publication.
- Bugfixes land test-first: a test that reproduces the defect is written
  and proven red against the current code before the fix, and both land in
  the same change. A feature request with a crisp acceptance condition
  takes the same order when one test can state it.
- Commentary states the invariant that must hold, present tense; history
  stays in commit messages.
- `plans/` holds forward work. Topic files own detail, done-when conditions,
  and closing evidence; index them in `plans/README.md`. Keep small actionable
  items in `plans/now.md` and deferred items, small or large, in
  `plans/later.md` with revisit conditions. Remove accepted now items; move
  blocked ones to later. Retire topics by implementing their work or
  explicitly discarding it with a reason, then remove them. Durable facts
  belong in `docs/` or `specs/`. When you do not know what to do next, read
  `plans/now.md`; if no item is actionable, ask Rick for the decision rather
  than starting deferred work.

## Where agent configuration lives

`AGENTS.md` is the instructions every agent reads — pi and Codex directly,
Claude Code through `CLAUDE.md`, which is one line, `@AGENTS.md`.  Content
placed in `CLAUDE.md` is content no other agent sees; add nothing there.

Repository knowledge does not belong in this file: the model and its
documentation live in `docs/`, named invariants in `specs/`, and
forward-looking plans in `plans/`.
`AGENTS.md` carries directives only.

**This repository owns no skills.** Every skill it offers comes from the
shared agent-skills library at `~/.agents/packs`; `.agents/skills` holds
generated per-skill symlinks that are gitignored, and `.envrc` runs
the installed `agent-skills plug` on shell entry. The packs are `cloudflare` and
`typescript`, plus `design/modern-web-guidance` selected singly; they are
named in `.envrc` and `.pi/settings.json`, which are changed
together.  `.claude/skills` is a tracked symlink to `.agents/skills`.
Links are per skill and never per pack: Claude Code does not recurse a linked
pack directory, so a pack-level link offers nothing, while Codex recurses and
pi reads the pack paths from settings.  A skill worth writing goes to the
shared library, not here; do not vendor a skill tree, add
`.agents/skills/<name>/SKILL.md` as a real file, or create real files under
`.claude/skills/`.

Each agent enforces the Git policy with its own guard, because no shared
mechanism exists: `.claude/settings.json` (allow + ask + deny),
`.codex/config.toml` with `.codex/git-guard.sh`, and
`.pi/extensions/git-guard.ts` with its classifier lib.  Their lists mirror
this file's "Git policy", and `tests/git-guards.test.ts` fails when one
drifts — it parses all three and asserts the tiers agree and stay disjoint.

The harnesses are not equally expressive, and the policy is written to the
weakest: a Codex hook cannot return "ask", only deny or allow.  So the gated
tier is, under Codex, whatever Codex's own approval setting does — which is
why `git tag` is stated as an explicit allowance in all three rather than
left out of every list.  "Not denied" resolves to each harness's default,
and that is how the three drifted apart on tagging.  A guard matches the
command an agent types, so none of them sees a git call inside a script;
this file is the control, and the guards are a speed bump.
