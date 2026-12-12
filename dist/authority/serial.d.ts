/** The first serial a mint assigns. Serials start well above zero so a
 * minted id is never mistaken for a count, an index, or an unset field. */
export declare const ACTOR_SERIAL_FLOOR = 1001;
/** The number inside a minted-shape id, or `undefined` when the id is not
 * one. The pattern is strict on purpose: `a-01001` and `a-0` are not ids
 * this module mints, so they are not serials, and treating them as serials
 * would let an explicit id move the counter to a number the format cannot
 * express. */
export declare const actorSerialOf: (value: string) => number | undefined;
export declare const actorSerialId: (serial: number) => string;
/** The next serial after an explicitly supplied id: an explicit serial
 * advances the counter past itself, and anything else leaves it alone.
 *
 * This is the high-water rule, and it is what makes "never reused" a
 * property of the counter rather than of the actor list. A monotonic counter
 * retires every number below it, including one whose actor was disabled or
 * whose explicit create named it directly. */
export declare const advancedActorSerial: (counter: number, explicitId: string) => number;
/** The counter a seeding path installs: at least the floor, at least one past
 * every serial already present, and never behind a counter that was
 * persisted. Bootstrap and restore both run this, which is what keeps a mint
 * off an id that arrived without passing through `create-actor`. */
export declare const derivedActorSerial: (persisted: number | undefined, presentIds: Iterable<string>) => number;
/** The id a mint assigns, and the counter to store after it.
 *
 * The skip loop is a backstop, not the mechanism: `derivedActorSerial` is
 * what keeps the counter clear of seeded ids, and once every seeding path
 * runs it no supported sequence reaches an occupied candidate. The loop
 * stays because a seeding path that forgets to derive is one edit away at
 * all times, and the failure it would cause — minting an id that already
 * names somebody — is the one failure this module exists to prevent. */
export declare const mintActorSerial: (counter: number, taken: (actorId: string) => boolean) => {
    readonly actorId: string;
    readonly nextSerial: number;
};
