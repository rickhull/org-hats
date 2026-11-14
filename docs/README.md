# Docs — what is

This directory documents the working system. A doc here that describes a
past state is a bug and is updated in the same commit as the change — the
migration note is the deliberate exception, because its subject is the
transition. Adopted requirements live in
[`specs/`](../specs/), independently of current conformance; proposals and
implementation work are in `plans/`; history is in
commit messages.

These docs describe the implemented contracts. Specs may state adopted
requirements whose implementation or evidence is still owed; their evidence
gaps are recorded separately by the [spec witness protocol](../specs/README.md).
Adoption alone does not change the shipped interface. Where a consumer's
target contract differs from these docs, the public `org-hats` docs remain
normative for the implemented seam.

## Normative

- [`authority_redesign.md`](authority_redesign.md) — the architecture:
  modules, state ownership, the identity boundary, verification strategy, and
  packaging.
- [`positioning.md`](positioning.md) — what the system is and is not, the
  comparison table, claims and non-claims, and the vocabulary to use.
- [`types.md`](types.md) — the type layer as built: brands, unions,
  compiler fences, and the boundaries where runtime validation takes over.
- [`envelope.md`](envelope.md) — the signed access-envelope format: claims,
  canonical encoding, signature transport, version and key compatibility.
- [`cloudflare.md`](cloudflare.md) — the Cloudflare reference runtime as
  built: its coordinators, the Worker surface and the provider-callback
  exchange, signing and key rotation, configuration, the deployment
  contract, ops routes, and the state lifecycle.
- [`consumer-session.md`](consumer-session.md) — the host's browser
  carriage: the two cookies, lifetimes and rotation, the 4 KB budget, login
  state, and the return path.
- [`consumer-login.md`](consumer-login.md) — the host half of the OIDC
  login: the flow, who holds what, state/nonce/PKCE, the evidence exchange,
  the closed failure set, and a refused first login.
- [`consumer-passkey.md`](consumer-passkey.md) — the host half of a
  passkey ceremony: enrollment through the activation claim, usernameless
  assertion login, the uniform failure set, recovery, the zone-purity and
  no-attestation preconditions, and what `amr` does not say.
- [`activation.md`](activation.md) — claiming a pre-provisioned actor,
  return-once secret rotation, global subject serialization, revocation, and
  principal recovery.
- [`roster.md`](roster.md) — actor creation and renaming, organization-owned
  administrator standing, the usable-successor rule, and the actor-id and
  display-name boundaries.
- [`teams.md`](teams.md) — team requests, operation admission, the
  pending/active/retired lifecycle, and retirement's grant and refresh
  effects.
- [`commands.md`](commands.md) — the authority command table: owner, scope,
  authorization mode, required standing, effects, and why a selected hat
  authorizes no authority command.
- [`threat_model.md`](threat_model.md) — assets, trust boundaries,
  threats with mitigations and residual risk, assumptions, and non-goals.
- [`key_compromise.md`](key_compromise.md) — the operator runbook for signing
  keys, verification trust, the ops token, sealed IdP configuration, and
  bearer credentials.
- [`assurance.md`](assurance.md) — what an operator assessed against SOC 2 or
  TISAX can evidence from this library, what stays theirs, and where the
  repository makes their evidence harder than it needs to be.
- [`binding-conformance.md`](binding-conformance.md) — the documented
  service-binding smoke subset, what it does not claim, and the one home
  for live-deployment facts.
- [`inventory.md`](inventory.md) — the story index: every conformance case
  bound to the document that tells it, enforced by `tests/docs.test.ts`.
- [`deploy_runbook.md`](deploy_runbook.md) — the host-neutral deploy,
  canary, acceptance, rollback, and witness for a `cloudflare-v*` tag.
- [`lexicon.md`](lexicon.md) — the normative vocabulary; it wins over loose
  usage elsewhere.
- [`migration-v1.md`](migration-v1.md) — the 0.4 → v1 crossing, including
  the 1.1 break.
- [`migration-v2.md`](migration-v2.md) — the 1.2 → 2.0 break: the
  `GrantTarget` command shape, interface version 2, and why envelope format
  1 keeps reading across it; plus the additive 2.1 surface.
- [`migration-v3.md`](migration-v3.md) — the 2.x → 3.0 break: interface
  version 3, the `action-not-carried` reason, and `teamReach()`; envelope
  format 1 keeps reading; plus the 3.7.1 patch hardening and its host
  acceptance checks.
- [`migration-v4.md`](migration-v4.md) — the 3.x → 4.0 break: interface
  version 4 and `displayName` → `longName` on organization, operation, site,
  and team, with a team gaining `shortName` and an actor keeping
  `displayName`; operation schema 7 adds the team short-name column,
  earlier exports remain restorable, envelope format 1 keeps reading,
  and the consumer release deploys before the authority.
- [`release_review_v3.7.1.md`](release_review_v3.7.1.md) — the bounded
  standards/spec review and source-level consumer acceptance for the
  access-integrity patch pair.
- [`publishing.md`](publishing.md) — canonical forge, public mirrors, CI, the
  release ritual, and why deployment is the consuming host's act.
- [`forgejo_actions.md`](forgejo_actions.md) — the manual-dispatch
  Codeberg-hosted Forgejo Actions witness: the runner environment and its real
  tool inventory, the CI tool contract, the pinned ripgrep install and the
  fences' totality flags, and the incident that fixed the fence.

## Audience guides

- [`personas/README.md`](personas/README.md) — the practitioner, the
  academic, the onlooker, and the nonprofit director: what to show each, and
  what not to claim.
- [`personas/practitioner.md`](personas/practitioner.md) — the Active
  Directory/LDAP practitioner's map: what transfers, what does not, and why
  ids beat DNs.
- [`personas/academic.md`](personas/academic.md) — the access-control
  literature mapping: scoped RBAC0, PDP/PEP/PIP, ABAC/ReBAC/capability
  non-claims, and the path to a citable model.
- [`personas/onlooker.md`](personas/onlooker.md) — the one-pager for someone
  deciding whether this is worth a meeting.
- [`personas/nonprofit.md`](personas/nonprofit.md) — the plain-language
  version, for an organization's leadership with no engineering staff.

## Tutorial

- [`../examples/playground/README.md`](../examples/playground/README.md) —
  the local browser teaching prototype: operation-local hats, independent
  reach layers, binding and revocation, plus a separate actor-to-access
  lesson over the real engine and verifier. Synthetic evidence replaces a
  provider login; the prototype adds no production interface.
- [`walkthrough.md`](walkthrough.md) — the layperson's first read: the
  same story as the tutorial in plain English, every term glossed, each
  section closed by three of the four personas from `personas/README.md`.
- [`tutorial.md`](tutorial.md) — a longer, concrete walkthrough through the
  synthetic example worlds: one actor in two operations, the decisions each
  hat produces, commands and denial, refresh rotation, a lost disable message,
  and the Airlift's crossed grant.

## Implementation notes

- [`spec_conformance.md`](spec_conformance.md) — adopted contracts versus
  assessed evidence: required scopes, proof provenance, the report, and its
  generated baseline.
- [`type_safety.md`](type_safety.md) — compiler guarantees, the confirmed
  parsing and ownership gaps, their evidence, and the boundary between
  implementation defects and type-design opportunities.
- [`golang.md`](golang.md) — the Go posture: interesting, not needed yet; a
  wire contract and byte-exact vectors come before any module.
- [`performance.md`](performance.md) — the opt-in benchmark harness, the
  2026-10-31 baseline, and the hot-path review.
- [`lexicon_use_concerns.md`](lexicon_use_concerns.md) — the open
  lexicon-use register: public names, built-in example titles, and negative
  historical uses that are not cheap fixes.

## Background

Phase-1 toeholds. Each carries only the opening that still holds in v1; the
body returns by re-specification against the architecture and the code, never
by copying the v0.4 tree.

- [`organization_model.md`](organization_model.md) — the structural model in
  one piece.
- [`rbac.md`](rbac.md) — this model's position among RBAC references.
- [`literature_review.md`](literature_review.md) — the reading method and the
  reference inventory.

## Agent operations

- [`agent_mesh.md`](agent_mesh.md) — notes, wakes, gate/coroutine, and the
  conch for the local agent mesh; the directive is in `AGENTS.md`.

## Root

- [`../SECURITY.md`](../SECURITY.md) — vulnerability reporting and
  coordinated disclosure.

The v0.4 line lives at its tags; it is not documentation of this line.
