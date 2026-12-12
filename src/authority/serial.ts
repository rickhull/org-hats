// Minted actor ids: the serial format and the three pure rules every runtime
// applies to it.
//
// The format is a contract, not an adapter's boundary check. A host reads
// `a-1001` out of a receipt and stores it; two implementations that disagreed
// by one about the next number, or about whether `a-01001` is a serial, would
// hand the same organization two different rosters. So this is shared, unlike
// `identifierFailure`, which each adapter keeps its own copy of because it
// guards its own boundary and no caller sees the difference.
//
// The authority stays format-blind everywhere else: an explicit `actorId`
// is honoured whatever its shape, no decision reads the format, and nothing
// derives meaning from a number. This module is the one place the shape
// exists, and it exists only to mint.

/** The first serial a mint assigns. Serials start well above zero so a
 * minted id is never mistaken for a count, an index, or an unset field. */
export const ACTOR_SERIAL_FLOOR = 1001;

const SERIAL = /^a-([1-9][0-9]*)$/;

/** The number inside a minted-shape id, or `undefined` when the id is not
 * one. The pattern is strict on purpose: `a-01001` and `a-0` are not ids
 * this module mints, so they are not serials, and treating them as serials
 * would let an explicit id move the counter to a number the format cannot
 * express. */
export const actorSerialOf = (value: string): number | undefined => {
  const match = SERIAL.exec(value);
  if (match?.[1] === undefined) return undefined;
  const serial = Number(match[1]);
  return Number.isSafeInteger(serial) ? serial : undefined;
};

export const actorSerialId = (serial: number): string => `a-${serial}`;

/** The next serial after an explicitly supplied id: an explicit serial
 * advances the counter past itself, and anything else leaves it alone.
 *
 * This is the high-water rule, and it is what makes "never reused" a
 * property of the counter rather than of the actor list. A monotonic counter
 * retires every number below it, including one whose actor was disabled or
 * whose explicit create named it directly. */
export const advancedActorSerial = (counter: number, explicitId: string): number => {
  const serial = actorSerialOf(explicitId);
  if (serial === undefined) return counter;
  return Math.max(counter, serial + 1);
};

/** The counter a seeding path installs: at least the floor, at least one past
 * every serial already present, and never behind a counter that was
 * persisted. Bootstrap and restore both run this, which is what keeps a mint
 * off an id that arrived without passing through `create-actor`. */
export const derivedActorSerial = (
  persisted: number | undefined,
  presentIds: Iterable<string>,
): number => {
  let next = Math.max(ACTOR_SERIAL_FLOOR, persisted ?? ACTOR_SERIAL_FLOOR);
  for (const id of presentIds) {
    const serial = actorSerialOf(id);
    if (serial !== undefined && serial + 1 > next) next = serial + 1;
  }
  return next;
};

/** The id a mint assigns, and the counter to store after it.
 *
 * The skip loop is a backstop, not the mechanism: `derivedActorSerial` is
 * what keeps the counter clear of seeded ids, and once every seeding path
 * runs it no supported sequence reaches an occupied candidate. The loop
 * stays because a seeding path that forgets to derive is one edit away at
 * all times, and the failure it would cause — minting an id that already
 * names somebody — is the one failure this module exists to prevent. */
export const mintActorSerial = (
  counter: number,
  taken: (actorId: string) => boolean,
): { readonly actorId: string; readonly nextSerial: number } => {
  let serial = Math.max(counter, ACTOR_SERIAL_FLOOR);
  while (taken(actorSerialId(serial))) serial += 1;
  return { actorId: actorSerialId(serial), nextSerial: serial + 1 };
};
