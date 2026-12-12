# Authority-minted actor ids

`create-actor` mints a per-organization serial when the caller omits
`actorId`, and the receipt carries the id back. Additive on interface 5;
requested by Quartermaster 2026-12-11 and accepted with the shape below.

## Why this reverses a recorded rejection

`docs/roster.md` recorded authority-minted ids as rejected for this surface,
and the reason it gave was sound: a command receipt carried no generated
value, and an idempotency claim replayed only its payload hash, so a lost
response would strand an actor the host could not address. It named the
remedy too — "result replay in the claim table, which is a separate contract
change". This topic is that change. The rejection is rewritten rather than
deleted: the constraint was real, and what moved is the claim, not the
judgment about receipts that carry nothing.

## Shape

1. **Input** — `actorId` becomes optional. Absent, mint; present, honour it
   exactly as before.
2. **Mint** — `a-<n>` from `nextActorSerial` in `OrgState`, floor 1001, no
   leading zeros. The candidate starts at the counter, skips any serial
   already present, and leaves the counter one past the number assigned.
3. **Collision** — an explicit `a-<n>` advances the counter to
   `max(counter, n + 1)`. A non-serial explicit id touches no counter.
   "Never reused" comes from monotonicity, not from scanning the actor list,
   so a disabled actor's number stays retired.
4. **Result** — `CommandReceipt` carries `actorId`, on apply and on replay,
   for an explicit id as well as a minted one. `Claim` carries it beside
   `payloadHash`/`receiptApplied`, and `checkClaim` returns it. The consumer
   mints the new actor's claim immediately after apply, so the id must come
   back from the same call.
5. **Replay** — unchanged semantics. Same key and same payload returns
   `applied: false` with the same `actorId`. A payload that adds or removes
   the id is still "idempotency key reused with a different payload".
6. **Seed and restore** — every seeding path sets the counter to
   `max(persisted counter, highest serial present + 1)`, so a bootstrap or a
   restored snapshot cannot mint into an occupied id.

The counter is coordinator state, not model state: `OrgState.nextActorSerial`
portably, a column on the organization coordinator's `organization` table in
the Cloudflare runtime, bumped inside the transaction that inserts the actor
and commits the claim. `Snapshot` never carried it and still does not, so the
mint is invisible to the decision path and to every verifier.

The optional field is a bridge, marked "interface-5 bridge; removed at 6" in
its type comment. Its removal is queued in [`later.md`](later.md).

## Done when

- `actorId` is optional on `create-actor`, `CommandReceipt.actorId` is
  returned by both runtimes, and the bridge comment names its removal.
- The conformance inventory carries the mint vectors, so one list proves both
  the in-memory engine and the Cloudflare coordinators.
- `docs/roster.md` states the mint and rewrites the rejection; `specs/authority.md`
  A8 names the claim's new result half; `docs/commands.md` still agrees with
  the descriptor.
- A root `v5.2.0` and `cloudflare-v0.26.0` pair is tagged and announced to
  Quartermaster, who then pins the pair and lands the host change in one act.

## Evidence, and one gap in it

Red before green, per the repository's bugfix order: the mint, the increment,
the explicit-id advance, the seeded-serial skip, and the replay returning the
same id all fail against the pre-change tree.

The duplicate-explicit-id refusal is **not** evidence. It already holds today
and passes for the wrong reason; it lands as coverage of a surface the bridge
keeps alive, not as proof of this change.

"Never mint onto an occupied id" is defended twice, and the two defences were
measured separately rather than assumed. Removing the derive in (6) alone
leaves the restore test green, because the skip loop in (2) catches the
collision; removing the skip loop alone leaves it green too, because the
derive never offers an occupied candidate. Removing both turns it red on a
primary-key violation the assertion now names. So the restore test pins the
invariant, not either mechanism, and neither line is dead code standing in
for a condition that cannot occur — each is sufficient, and that is the
reason to keep both.

The restore path is also the one seeding path the conformance inventory
cannot reach, which is why that test lives in the Cloudflare package rather
than the shared list.

## Deferred to interface 6

Mint-only: the optional field, the host's explicit-id path, and the
duplicate-refusal vector all go. Quartermaster will ask for it at the
crossing; it is not by itself a reason to cross.
