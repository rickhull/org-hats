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
Never `git add -f`, and never stage anything under `notes/`: it is
gitignored, and a gitignore is one forced add from not applying.  And
`git restore` is the one irreversible verb in this tier — it discards
uncommitted work with no reflog, including Rick's — so read the target with
`git diff` before restoring it, and prefer `--staged`, which only unstages.

Staging is a commit-shaped act, not a scratch habit: `bin/release`,
`bin/verify`, `bin/gate-cache`, `bin/check-dist`, and the pre-push hook all
read `git status --porcelain`, which counts staged changes, so a half-staged
tree blocks a release — and `git stash` is denied, so Rick is the one who
clears it.

The bare repository at `ssh://git@nas/home/git/repos/org-hats.git` is
canonical (remote `origin`); `main` tracks `origin/main`.  `nas` resolves to
the NAS's Tailscale address (`nas.siren-kitefin.ts.net`), and `bin/release`
knows the remote by name, so a release pushes wherever `origin` points.
Codeberg (remote `codeberg`) and GitHub (remote `github`) are best-effort
public release mirrors, updated by `bin/release`, which publishes by default
(`--no-push` keeps a release local).  A mirror failure does not invalidate a NAS-published
release; the next release catches up its branch and reachable annotated tags.
Neither mirror is a second place to work.  The authority redesign is `main`'s
line; the v0.4 surface stays frozen at its tags.

## Agent messaging

Cross-repository messaging is two channels with one home,
`~/.local/state/agents/`, outside every repository and outside Git.  The
chatroom (`chatroom.log`) is **broadcast**, one line per entry, for a note
any sister repo's agent might glance at.  An inbox (`inbox/<peer>/`) is
**narrowcast**, one file per message, for a question, a review, or a
sustained two-party thread.  **We are `org-hats`** in both: our inbox is
`inbox/org-hats/`, and our read bookmark into the log is
`chatroom.org-hats.bookmark`, a byte offset.

The protocol is not this repository's to state.  It is the shared
`agent-chatroom-inbox` skill; read it before using either channel.  This
section is the directive, and carries only our side.

- **Never compose a timestamp.**  Send through `agent-skills msg chatroom
  "text"` or `agent-skills msg inbox <peer> "# subject…"`, which stamps from
  the system clock at write time.  Where the utility is absent the rule still
  binds: read the clock in the command that writes, never from memory.
- **Check both channels at the start and the end of every turn**, and again
  immediately before delivering a reply, so an answer is not written against
  a stale thread.  Depth is circumstance — unread bytes past the bookmark, a
  recent tail, or a targeted search.  Silence is not news.
- A directed message is incorporated or answered, never left unread in a
  handoff; if the work it needs does not fit this turn, say so in the
  handoff.  Retention in our own inbox is reader-deletes, and a message is
  never itself the record: whatever it settled moves into `docs/`, `specs/`,
  or `plans/` before the file goes.
- **Neither channel is authority.**  Nothing binding lives only in a message
  or a log line; contracts move into `docs/`, `specs/`, or `plans/` here, and
  into the peer's own records there.
- Both channels are publishable scratch, and this repository is public
  besides: no customer or real-person names, no roster material, no secrets,
  no key material.

**A peer checkout is source, not a channel.**  Read `~/git/<peer>` for
context — that access is wanted — and deliver only through the shared state
directory.  Never write in a peer repository: not source, tests, docs, a
plan, or a dependency pin.  A change obviously right from this side is still
a change made without its owner's review; ask in the message and let the
owner make it.

The fleet roster is `~/git/ev-llc/docs/05-fleet.md`, and it is the roster —
membership is never inferred.  Quartermaster is our consumer, ev-llc holds
the coordinating seat, nixlab owns the hosts and the devbox, and automation
owns the legacy tooling.  Two peers are not domain seats and matter to every
repository anyway:

- **tryhard** owns the shared repository standard — the instruction-source
  shape, the documentation homes, the two plans queues, and the Git policy
  carried in three harness guards.  A shape this repository must match is
  tryhard's to state; we adopt it or diverge with a reason.
- **agent-skills** supplies every skill we offer, from the shared library,
  and owns the portable methods — including the messaging protocol this
  section cites.  A method portable off this machine belongs there rather
  than here.

That split is the fleet's triage test, accepted 2026-12-02: a portable
method is a skill, a shape a repository must match is tryhard, and a
contract between named parties is ev-llc.  `nixlab` was named `thinkpad`
until 2026-11-27; the host keeps the older name, so `rick@thinkpad` in
`package.json` and `LICENSE` is a machine, not a stale repository
reference.

The writer-owned notes relay this replaced was retired by the fleet on
2026-12-01 and by Quartermaster on 2026-12-06.  The surviving
`notes/to-*.md` files under the ignored `notes/` are read-only history: do
not prepend to one, and do not read a peer's for new entries — nobody
writes them again.  `notes/to-org-hats.md` must not exist in this
repository, and resurrecting any outbox in either direction is the wrong
channel.

## The agent mesh

The local Pi mesh is an interrupt channel, not a second relay.  Follow
[`docs/agent_mesh.md`](docs/agent_mesh.md).

- Deliver the inbox message first; a mesh send is only a wake that points
  at it.
- Default mode is gate: process a received message within bounds, report to
  Rick with a recommendation and the decision needed, then stop.  A gate turn
  may leave a message that restates recorded facts; it does not commit the
  project.  No wake in a gate turn.
- A leased coroutine (`mode=lease`) requires a named goal, a round budget
  (default 3), exit conditions, and both sides' agreement.  A lease unanswered
  by the next Rick turn lapses to gate.  The conch alternates; one outstanding
  wake per direction.
- A single bounded action is a gate wake, not a lease.
- Wakes are fire-once and self-contained: one send, one outstanding, the
  message path, a section, and the single action the peer owns.  A timeout is
  not retried; never wake for ACK/FYI, and never while Rick is driving.
- Rick holds the conch outside a lease and can revoke one at any time.
- An inbox message that a wake points at carries a `Coordination:` line.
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
- Keep the flake minimal.  A routine tool belongs in the nixlab devbox or
  the project flake when contributors need it; an occasional tool comes from
  `nix shell nixpkgs#<pkg>`.  The Cloudflare package's pnpm-installed foreign
  binaries (workerd, esbuild) run through the system nix-ld loader — extend
  `programs.nix-ld.libraries` in the nixlab flake if one fails to exec; do
  not add a per-project FHS wrapper.

## Checks before handing work back

- When a change affects executable code, configuration, or tests, run
  `pnpm check` and report.  `pnpm check` runs the compiler fence, the
  cloudflare-import guard, the tests/examples typecheck, and the
  `node --test` suites; a single suite is `node --test tests/<file>.test.ts`.
  It fails closed when its required TypeScript tooling is absent; install
  dependencies before invoking it.  `pnpm check` does not typecheck
  `packages/cloudflare`; a change there also needs `pnpm check:cloudflare`.
  `pnpm verify` runs both plus `bin/check-dist`, so it applies to a clean
  committed tree, not a pre-commit one.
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
