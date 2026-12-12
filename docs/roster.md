# Actor roster and organization administration

Organization authority owns its actors and its administrator standing. Four
organization commands complete that ownership: an administrator can add an
actor, set or clear its display name, and appoint or retire an administrator
without a deployment and without an operator.

A created actor is enabled and unlinked. Creating an actor is not activation:
no principal link, grant, participation, or administrator standing arrives
with it, and only activation acceptance or the explicit bootstrap/ops surface
binds evidence to it.

## Commands

| Command | Effect |
| --- | --- |
| `create-actor` | Adds an enabled, unlinked actor with an optional `displayName`. Omitting `actorId` mints the organization's next serial; an explicit id is honoured and is a bridge removed at interface 6. The receipt carries the id either way. |
| `update-actor` | Sets the actor's `displayName`; `null` clears it. The field is required, and an empty or over-long name is refused. |
| `appoint-administrator` | Adds the actor to the organization's administrator standing. The actor must exist and be enabled; it need not be claimed. |
| `retire-administrator` | Removes the actor's standing, subject to the usable-successor rule below. Retiring a non-administrator is an idempotent no-op. |

All four require `fresh-evidence` from an `adminOfOrganization`. An access
envelope belongs to an operation and is refused; a caller from another
organization is a `wrong-binding`. Every mutation commits its idempotency
claim, its fact, and its audit row together.

## Actor ids

Authority mints the id. Omit `actorId` on `create-actor` and the organization
coordinator assigns its next serial — `a-1001`, `a-1002`, and so on, starting
at 1001 with no leading zeros — and returns it on the receipt as
`receipt.actorId`. Ids are organization-scoped, so two organizations may each
have an `a-1001`, and `(organizationId, actorId)` remains the identity.

The counter is monotonic per organization and a number below it is retired.
Retirement does not depend on scanning the roster: a disabled actor keeps its
id, and the counter never walks back over it, so no serial is ever reissued.
An explicit `a-<n>` advances the counter to `max(counter, n + 1)`, which
retires a hand-chosen serial the same way. An explicit id in any other shape
touches no counter. Every seeding path — bootstrap, a fixture, a restored
snapshot — sets the counter past every serial already present, so a mint
cannot land on an actor that arrived without passing through this command.

Nothing reads the format. No decision, projection, or envelope interprets a
serial, and an explicit id is honoured whatever its shape; the format exists
in one module (`src/authority/serial.ts`), and it exists only to mint.

An explicit `actorId` is still accepted — an opaque string of at most 128
characters, a duplicate in one organization is `invalid-command`, and an empty
id is refused. **That path is an interface-5 bridge and is removed at
interface 6.** It exists so a consumer's own deploy can follow the authority
pin without a window in which actor creation is broken; no new caller should
adopt it.

An id is an address, not a secret, and not a place for personal data. A host
must not encode an email address, a display name, or any other roster fact
into it — the same rule that keeps evidence out of the roster applies to the
identifiers a host chooses. The mint is the strongest form of that rule: a
serial can carry nothing.

Minting was rejected for this surface once, and the reason was sound rather
than wrong. A command receipt carried no generated value and an idempotency
claim replayed only its payload hash, so a lost response would have stranded
an actor the host could not address — and the remedy named then was "result
replay in the claim table, which is a separate contract change". That change
has since been made: a claim now records the actor it addressed alongside the
payload hash, and the receipt carries it on apply and on replay alike. What
moved is the claim, not the judgment that a receipt carrying nothing cannot
mint.

## Display names

`displayName` is presentation only. It never enters a link, a grant, a
decision, or an authorization, and two actors may share one. `null` clears it;
an absent `displayName` is a different command payload, which is why
`update-actor` requires the field: a retry cannot change shape between absent
and null and be mistaken for a different payload.

A rename stays in organization authority. The operation roster projection
carries existence and enabled state only — deliberately no names — so a rename
is not a roster push.

## Administrator standing

Administrator standing lives in organization state. The configured `orgAdmins`
record seeds it at bootstrap; after that the record is not a live writer and
the organization appoints and retires its own administrators. Operation
administration is separate: `adminRoles` remains runtime configuration, and no
command here appoints an operation administrator.

Bootstrap seeds actors one at a time: it adds an actor the organization does
not know, and leaves a known actor's name and enabled state alone. Standing
is different in one way: the configured `orgAdmins` seeds only the bootstrap
that creates the organization. Every later bootstrap seeds none, even for an
actor it adds, so a re-bootstrap cannot revert a rename, re-enable a disabled
actor, restore a retired administrator, or appoint a new one. Appointing
after creation is `appoint-administrator`'s act.

An unclaimed actor may be appointed. Administrator standing can therefore
exist before its holder has linked a principal. Holding standing and being
able to exercise it are different facts; the usable-successor rule checks
both when an administrator retires.

### The usable successor

Retirement is refused unless another administrator remains **enabled and
principal-linked**. An enabled but unclaimed administrator counts at rest, but
does not satisfy this transition precondition, because nobody can act with
that standing yet. The check runs in the same transaction as the removal, so a
concurrent claim or disable cannot slip between the test and the write.

A sole administrator therefore appoints and claims a successor before retiring.
A retired administrator's fresh evidence no longer authorizes organization
roster or standing changes, including a retry of the retirement. Another
administrator can replay the same idempotency key and receives
`applied: false` without a second application. Retiring administrator
standing does not remove the actor's operation grants.

`disable-actor` is deliberately not guarded. It is the offboarding act: an
organization may disable its last administrator, and a departing administrator
may disable herself, keeping only the bounded access envelope already issued.
Retirement removes standing; disable ends a person. They are different acts.

## The roster read

A valid access envelope lets an organization **administrator** read the
organization's roster — a read, not a mutation, so no fresh evidence; the
step-up contract reserves fresh evidence for the acts that change the
roster. The gate is standing itself, checked live at the organization:
the envelope proves the caller, standing decides who reads, and a member
without standing is `denied` — a different kind from a broken session,
which the closed taxonomy already separates (`invalid-signature`,
`expired`, `unauthenticated` all fail before the gate runs), so a host can
tell a surface offered to the wrong actor from a session problem. The
roster is not member-visible; a member
directory, if one is ever wanted, is a separate narrower read with its own
decision, not this one widening.

Two scopes, deliberately different:

- **actors** are organization-wide and unfiltered by the envelope's
  operation — an actor with no participation in the operation the
  administrator happens to be signed in at is still on the roster, and is
  exactly who the administrator may need to place. Each entry carries the
  actor id, the display name when one is set, and the enabled state.
- **teams** are the teams the organization fields **in the envelope's
  operation**, each with its display-label pair — `longName` and `shortName`,
  either absent when unset — and its lifecycle status (pending, active,
  retired). Teams are operation data ([teams.md](teams.md)), so the operation
  the envelope binds to bounds this half.

Both halves are live reads, the same shape `context()` uses. Standing is
also a fact on `AuthorityContext` — presentation, so a host can hide its
administration surface — read live at the organization, never an envelope
claim: a signed bearer standing fact would freeze a live organization fact
into an operation projection and invite offline standing checks. The two
freshnesses are a property, not an accident: standing read through
`context()` — and the roster's gate — is as fresh as the call, while every
hat-derived reach in the envelope is as fresh as the lease. A consumer
that mixes them should hide on the first and authorize on neither. Commands
keep checking standing at the handler; the context field and the gate
agree because both read the same fact, and they authorize nothing. A
retired administrator's still-live envelope therefore reads `administrator:
false` and is refused the roster, and a disabled actor's envelope reads
until expiry — the bounded envelope is the authority `disable` deliberately
leaves in place.

A membership join, if a consumer ever asks for one, is **direct team grants
only**, intersected with this read's own actor list: the grant's target is
the team, the holder is in the organization, and no actor outside the read
can appear. Wearable reach is deliberately not the join's semantics — reach
answers who may act there, a site grant crosses organizations in a shared
operation, and it would report actors this read is scoped never to return.

Operation-administrator standing is deliberately absent from the context:
it is hat-derived (the worn hat carries a configure action or its role is
declared in `adminRoles`) and the envelope already projects it as
configuration reach. The one residue — an `adminRoles` role that carries no
configure action is envelope-invisible — is a deployment rule, not a seam
fact: every declared admin role carries a configure action.

## Failures

No new failure kind is added.

| Condition | Failure |
| --- | --- |
| Unknown organization | `wrong-binding` |
| Caller is not an administrator, or used an envelope | `denied` |
| Unknown actor | `invalid-command` |
| Empty or over-long actor id or display name | `invalid-command` |
| Duplicate actor id in the organization | `invalid-command` |
| Appointing a disabled actor | `not-admitted` |
| Retirement with no usable successor | `denied`, detail `no other usable administrator remains` |
| Reused idempotency key with a different payload | `invalid-command` |

## Audit and state

The audit facts are `actor <id> created`, `actor <id> display name updated`,
`actor <id> appointed administrator`, and
`actor <id> retired as administrator`. A no-op does not write a fact, though
it still commits its claim.

Administrator standing and actor display names travel with the organization's
export and restore, next to actors, principal links, and activation requests.
A Cloudflare release that changes this schema keeps the existing upgrade path;
the conformance world seeds standing through the same bootstrap payload it
already uses.

## Not in this slice

Team request, admission, update, and retirement are implemented separately;
their placement and revocation rules are in [teams.md](teams.md). Site
placement is approved through operation admission. Re-enabling a disabled
actor remains outside this surface, so offboarding stays terminal.
