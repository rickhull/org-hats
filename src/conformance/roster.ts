// The roster conformance family.

import { CONFORMANCE_PRINCIPALS, DANA_OKAFOR, HARBOR_LOGISTICS, HOME_OP, IDP, INVITEE_ACTOR, INVITEE_ORG, MERIDIAN } from "./world.ts";
import { assert, command, deepEqual, equal, expectFailure, freshAuth, issue } from "./helpers.ts";
import { runtimeCase, type ConformanceCase } from "./case.ts";
import { AUTHORITY_INTERFACE_VERSION, actorId, isFailed, operationId, organizationId } from "../contract.ts";

export const ROSTER_CASES: readonly ConformanceCase[] = [
  runtimeCase("OH-ROSTER-01", "an administrator creates an actor once, without a link", async (world) => {
    const admin = CONFORMANCE_PRINCIPALS.inviteeAdmin;
    const body = {
      kind: "create-actor" as const,
      organizationId: INVITEE_ORG,
      actorId: "actor-conformance-created",
      displayName: "Created Person",
    };
    const created = await command(world, body, freshAuth(admin, HOME_OP), "roster-01-create");
    assert(created.ok && created.receipt.applied, "the first creation applies");
    equal(created.receipt.actorId, "actor-conformance-created", "the receipt names the explicit id too");
    const replay = await command(world, body, freshAuth(admin, HOME_OP), "roster-01-create");
    assert(replay.ok && !replay.receipt.applied, "a retry replays its claim");
    equal(replay.receipt.actorId, "actor-conformance-created", "the replay names the same actor");

    const duplicate = await command(
      world,
      { kind: "create-actor", organizationId: INVITEE_ORG, actorId: "actor-conformance-created" },
      freshAuth(admin, HOME_OP),
      "roster-01-duplicate",
    );
    expectFailure(duplicate, "invalid-command", "a duplicate id");

    // creation binds no evidence: a plausible subject still resolves to nobody
    const unlinked = await world.runtime.accessFromEvidence({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: HOME_OP,
      evidence: { provider: IDP, subject: "created-person" },
    });
    expectFailure(unlinked, "unauthenticated", "creating an actor is not activation");
  }),

  runtimeCase("OH-ROSTER-02", "a display name is presentation: set, visible, cleared", async (world) => {
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const set = await command(
      world,
      { kind: "update-actor", organizationId: HARBOR_LOGISTICS, actorId: DANA_OKAFOR, displayName: "Coordinator Renamed" },
      freshAuth(dana, MERIDIAN),
      "roster-02-set",
    );
    assert(set.ok, "the rename applies");

    const issued = await issue(world, dana, MERIDIAN);
    const shown = await world.runtime.context({ interfaceVersion: AUTHORITY_INTERFACE_VERSION, envelope: issued.envelope });
    if (isFailed(shown)) throw new Error(`context after rename: ${shown.failure.kind}`);
    equal(shown.actor.displayName, "Coordinator Renamed", "the context reads the current name");

    const cleared = await command(
      world,
      { kind: "update-actor", organizationId: HARBOR_LOGISTICS, actorId: DANA_OKAFOR, displayName: null },
      freshAuth(dana, MERIDIAN),
      "roster-02-clear",
    );
    assert(cleared.ok, "the clear applies");
    const hidden = await world.runtime.context({ interfaceVersion: AUTHORITY_INTERFACE_VERSION, envelope: issued.envelope });
    if (isFailed(hidden)) throw new Error(`context after clear: ${hidden.failure.kind}`);
    equal(hidden.actor.displayName, undefined, "the cleared name is absent");

    const empty = await command(
      world,
      { kind: "update-actor", organizationId: HARBOR_LOGISTICS, actorId: DANA_OKAFOR, displayName: "" },
      freshAuth(dana, MERIDIAN),
      "roster-02-empty",
    );
    expectFailure(empty, "invalid-command", "an empty display name");
  }),

  runtimeCase("OH-ROSTER-03", "an unclaimed successor does not permit retirement", async (world) => {
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const created = await command(
      world,
      { kind: "create-actor", organizationId: HARBOR_LOGISTICS, actorId: "actor-roster-successor" },
      freshAuth(dana, MERIDIAN),
      "roster-03-create",
    );
    assert(created.ok, "the successor is created");
    const appointed = await command(
      world,
      { kind: "appoint-administrator", organizationId: HARBOR_LOGISTICS, actorId: "actor-roster-successor" },
      freshAuth(dana, MERIDIAN),
      "roster-03-appoint",
    );
    assert(appointed.ok, "an unclaimed successor may be appointed");
    const refused = await command(
      world,
      { kind: "retire-administrator", organizationId: HARBOR_LOGISTICS, actorId: DANA_OKAFOR },
      freshAuth(dana, MERIDIAN),
      "roster-03-retire",
    );
    expectFailure(refused, "denied", "no other usable administrator remains");
  }),

  runtimeCase("OH-ROSTER-04", "a linked successor takes over and the retired caller loses standing", async (world) => {
    const lead = CONFORMANCE_PRINCIPALS.inviteeLead;
    const admin = CONFORMANCE_PRINCIPALS.inviteeAdmin;
    const retired = await command(
      world,
      { kind: "retire-administrator", organizationId: INVITEE_ORG, actorId: INVITEE_ACTOR },
      freshAuth(lead, HOME_OP),
      "roster-04-retire",
    );
    assert(retired.ok, "a linked successor permits the retirement");

    const denied = await command(
      world,
      { kind: "create-actor", organizationId: INVITEE_ORG, actorId: "actor-roster-after" },
      freshAuth(lead, HOME_OP),
      "roster-04-after",
    );
    expectFailure(denied, "denied", "the retired caller no longer administers");

    const successor = await command(
      world,
      { kind: "create-actor", organizationId: INVITEE_ORG, actorId: "actor-roster-after" },
      freshAuth(admin, HOME_OP),
      "roster-04-successor",
    );
    assert(successor.ok, "the remaining administrator takes over");
  }),

  runtimeCase("OH-ROSTER-05", "disable remains the departing administrator's offboarding act", async (world) => {
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const disabled = await command(
      world,
      { kind: "disable-actor", organizationId: HARBOR_LOGISTICS, actorId: DANA_OKAFOR },
      freshAuth(dana, MERIDIAN),
      "roster-05-disable",
    );
    assert(disabled.ok, "the last administrator may disable herself");
    const blocked = await world.runtime.accessFromEvidence({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      operationId: MERIDIAN,
      evidence: dana.evidence,
    });
    expectFailure(blocked, "not-admitted", "a disabled actor issues nothing");
  }),

  runtimeCase("OH-ROSTER-06", "the roster read lists the organization's actors, claimed or not", async (world) => {
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const created = await command(
      world,
      { kind: "create-actor", organizationId: HARBOR_LOGISTICS, actorId: "actor-roster-wide", displayName: "No Grant At All" },
      freshAuth(dana, MERIDIAN),
      "roster-06-create",
    );
    assert(created.ok, "the actor is created");
    const issued = await issue(world, dana, MERIDIAN);
    const read = await world.runtime.roster({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      envelope: issued.envelope,
    });
    if (isFailed(read)) throw new Error(`the administrator reads: ${read.failure.kind}`);
    equal(read.organizationId, HARBOR_LOGISTICS, "the read is scoped to the envelope's organization");
    deepEqual(
      read.actors.map((actor) => [actor.actorId, actor.displayName, actor.disabled]),
      [
        ["actor-3a91c4d8", "Sam Whitfield", false],
        ["actor-8d3b77c1", "Dana Okafor", false],
        ["actor-roster-wide", "No Grant At All", false],
      ],
      "the roster is organization-wide: the linked member, the administrator, and an actor with no grant and no participation",
    );
    deepEqual(
      read.teams.map((team) => [team.teamId, team.longName, team.status]),
      [["team-2e8c64b9", "Yard crew", "active"]],
      "the teams are the organization's own in the envelope's operation — not another organization's",
    );
  }),

  runtimeCase("OH-ROSTER-07", "the roster read is standing-gated, and the context states standing", async (world) => {
    const sam = CONFORMANCE_PRINCIPALS.sam;
    const samIssued = await issue(world, sam, MERIDIAN);
    const refused = await world.runtime.roster({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      envelope: samIssued.envelope,
    });
    expectFailure(refused, "denied", "a member without standing cannot read the roster");

    const samShown = await world.runtime.context({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      envelope: samIssued.envelope,
    });
    if (isFailed(samShown)) throw new Error(`context for the member: ${samShown.failure.kind}`);
    equal(samShown.administrator, false, "the member's context states no standing");

    const dana = CONFORMANCE_PRINCIPALS.dana;
    const danaShown = await world.runtime.context({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      envelope: (await issue(world, dana, MERIDIAN)).envelope,
    });
    if (isFailed(danaShown)) throw new Error(`context for the administrator: ${danaShown.failure.kind}`);
    equal(danaShown.administrator, true, "the administrator's context states standing");
  }),

  runtimeCase("OH-ROSTER-08", "a retired administrator's envelope reads standing live and is refused", async (world) => {
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const sam = CONFORMANCE_PRINCIPALS.sam;
    const danaIssued = await issue(world, dana, MERIDIAN);
    const appointed = await command(
      world,
      { kind: "appoint-administrator", organizationId: HARBOR_LOGISTICS, actorId: "actor-3a91c4d8" },
      freshAuth(dana, MERIDIAN),
      "roster-08-appoint",
    );
    assert(appointed.ok, "a linked member is appointed the usable successor");
    const retired = await command(
      world,
      { kind: "retire-administrator", organizationId: HARBOR_LOGISTICS, actorId: DANA_OKAFOR },
      freshAuth(sam, MERIDIAN),
      "roster-08-retire",
    );
    assert(retired.ok, "the successor retires the administrator");

    const after = await world.runtime.context({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      envelope: danaIssued.envelope,
    });
    if (isFailed(after)) throw new Error(`context after retirement: ${after.failure.kind}`);
    equal(after.administrator, false, "the same envelope reads standing live, not as issued");
    const refused = await world.runtime.roster({
      interfaceVersion: AUTHORITY_INTERFACE_VERSION,
      envelope: danaIssued.envelope,
    });
    expectFailure(refused, "denied", "the retired administrator cannot read the roster");
  }),

  runtimeCase("OH-ROSTER-09", "an omitted actor id is minted as an organization serial the receipt carries", async (world) => {
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const mint = { kind: "create-actor" as const, organizationId: HARBOR_LOGISTICS, displayName: "Minted One" };
    const first = await command(world, mint, freshAuth(dana, MERIDIAN), "roster-09-first");
    assert(first.ok && first.receipt.applied, "the first mint applies");
    equal(first.receipt.actorId, "a-1001", "the floor is 1001, with no leading zeros");

    const second = await command(
      world,
      { kind: "create-actor", organizationId: HARBOR_LOGISTICS, displayName: "Minted Two" },
      freshAuth(dana, MERIDIAN),
      "roster-09-second",
    );
    assert(second.ok && second.receipt.applied, "the second mint applies");
    equal(second.receipt.actorId, "a-1002", "the counter increments");

    // The id is a result, not an input, so it is not in the payload hash: the
    // same key with the same (id-absent) payload replays the minted id rather
    // than burning a second serial.
    const replay = await command(world, mint, freshAuth(dana, MERIDIAN), "roster-09-first");
    assert(replay.ok && !replay.receipt.applied, "the retry replays its claim");
    equal(replay.receipt.actorId, "a-1001", "the replay returns the id the first call minted");

    const third = await command(
      world,
      { kind: "create-actor", organizationId: HARBOR_LOGISTICS, displayName: "Minted Three" },
      freshAuth(dana, MERIDIAN),
      "roster-09-third",
    );
    assert(third.ok, "a mint after a replay applies");
    equal(third.receipt.actorId, "a-1003", "the replay consumed no serial");

    const issued = await issue(world, dana, MERIDIAN);
    const read = await world.runtime.roster({ interfaceVersion: AUTHORITY_INTERFACE_VERSION, envelope: issued.envelope });
    if (isFailed(read)) throw new Error(`the administrator reads: ${read.failure.kind}`);
    deepEqual(
      read.actors.filter((entry) => entry.actorId.startsWith("a-")).map((entry) => [entry.actorId, entry.displayName]),
      [["a-1001", "Minted One"], ["a-1002", "Minted Two"], ["a-1003", "Minted Three"]],
      "every minted actor is an ordinary roster entry",
    );
  }),

  runtimeCase("OH-ROSTER-10", "an explicit serial advances the counter; a non-serial id does not", async (world) => {
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const explicit = await command(
      world,
      { kind: "create-actor", organizationId: HARBOR_LOGISTICS, actorId: "a-1005" },
      freshAuth(dana, MERIDIAN),
      "roster-10-explicit",
    );
    assert(explicit.ok && explicit.receipt.applied, "an explicit serial is honoured exactly");
    equal(explicit.receipt.actorId, "a-1005", "the receipt echoes the explicit id");

    const afterSerial = await command(
      world,
      { kind: "create-actor", organizationId: HARBOR_LOGISTICS },
      freshAuth(dana, MERIDIAN),
      "roster-10-after-serial",
    );
    assert(afterSerial.ok, "the mint after an explicit serial applies");
    equal(afterSerial.receipt.actorId, "a-1006", "the explicit serial advanced the counter past itself");

    const plain = await command(
      world,
      { kind: "create-actor", organizationId: HARBOR_LOGISTICS, actorId: "actor-not-a-serial" },
      freshAuth(dana, MERIDIAN),
      "roster-10-plain",
    );
    assert(plain.ok, "a non-serial explicit id applies");

    const afterPlain = await command(
      world,
      { kind: "create-actor", organizationId: HARBOR_LOGISTICS },
      freshAuth(dana, MERIDIAN),
      "roster-10-after-plain",
    );
    assert(afterPlain.ok, "the mint after a non-serial id applies");
    equal(afterPlain.receipt.actorId, "a-1007", "a non-serial id touched no counter");
  }),

  runtimeCase("OH-ROSTER-11", "a seeded serial is never minted over", async (world) => {
    // The invitee organization carries `a-1001` from its fixture, so no
    // command advanced a counter past it. Seeding derives the counter, which
    // is what keeps the mint off an occupied id.
    const admin = CONFORMANCE_PRINCIPALS.inviteeAdmin;
    const minted = await command(
      world,
      { kind: "create-actor", organizationId: INVITEE_ORG, displayName: "After The Seed" },
      freshAuth(admin, HOME_OP),
      "roster-11-mint",
    );
    assert(minted.ok && minted.receipt.applied, "the mint applies");
    equal(minted.receipt.actorId, "a-1002", "the mint starts past the seeded serial, not on it");
  }),

  runtimeCase("OH-ROSTER-12", "a retired number stays retired", async (world) => {
    const dana = CONFORMANCE_PRINCIPALS.dana;
    const minted = await command(
      world,
      { kind: "create-actor", organizationId: HARBOR_LOGISTICS },
      freshAuth(dana, MERIDIAN),
      "roster-12-mint",
    );
    assert(minted.ok, "the first mint applies");
    equal(minted.receipt.actorId, "a-1001", "the first serial");

    const disabled = await command(
      world,
      { kind: "disable-actor", organizationId: HARBOR_LOGISTICS, actorId: "a-1001" },
      freshAuth(dana, MERIDIAN),
      "roster-12-disable",
    );
    assert(disabled.ok, "the minted actor is disabled");

    // Monotonicity is what retires the number, not a scan of the roster: a
    // disabled actor keeps its id, and the counter never walks back over it.
    const next = await command(
      world,
      { kind: "create-actor", organizationId: HARBOR_LOGISTICS },
      freshAuth(dana, MERIDIAN),
      "roster-12-next",
    );
    assert(next.ok, "the next mint applies");
    equal(next.receipt.actorId, "a-1002", "the offboarded actor's number is not reissued");
  }),
];
