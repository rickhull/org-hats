// The shared v1 vocabulary — identifiers, interface versions, the failure
// taxonomy, and the access-envelope contract.
//
// Both portable modules import from here and neither imports the other:
// authority fills an envelope, access verifies one, and this file is the
// shape they agree on (docs/authority_redesign.md § Access). It is pure data
// and pure functions, compiled with `types: []` alongside the core fence.
//
// Nothing here is re-exported from the v0.4 root (src/index.ts); it becomes
// public through the `org-hats/authority` and `org-hats/access` subpaths,
// whose names this specification pass settles.
/** The only way to make a branded id: a named, deliberate conversion at the
 * boundary where an opaque caller-supplied string becomes a domain id. */
export const organizationId = (raw) => raw;
export const actorId = (raw) => raw;
export const operationId = (raw) => raw;
export const siteId = (raw) => raw;
export const teamId = (raw) => raw;
/** The boundary conversion for the numeric brand, same rule as the ids:
 * one named, deliberate conversion — wherever a wall-clock or
 * caller-supplied number becomes an instant. Hosts never call this;
 * public inputs take plain numbers and the runtime converts. */
export const epochSeconds = (raw) => raw;
// --- versions -----------------------------------------------------------------
/** The authority interface version. Every runtime call carries it, and a
 * mismatch is the `wrong-interface-version` failure, never a silent
 * reinterpretation. An envelope records it as provenance — which interface
 * issued the claims — but `verify` never gates reading on it: the envelope
 * outlives the call signatures that produced it, so a command-surface break
 * must not strand live sessions. The envelope's own version pair is what
 * gates. */
export const AUTHORITY_INTERFACE_VERSION = 5;
/** The envelope and claims format version. This, with the format marker and
 * the envelope's own `v`, is what `verify` gates reading on. It moves only
 * when the meaning of the claims changes, never for a command-surface
 * change. */
export const ACCESS_ENVELOPE_VERSION = 1;
export const ACCESS_ENVELOPE_FORMAT = "org-hats.access";
/** How deep a v1 claims payload may nest, leaf scalar included.
 *
 * Canonical bytes are an input to the signature check, so a verifier
 * canonicalizes claims it has not verified yet, and `canonicalJson` recurses.
 * Without a bound, a deeply nested payload is a stack overflow reachable with
 * nothing but a public key id and no valid signature.
 *
 * The number comes from the format, not from a runtime's stack: every
 * synthetic envelope nests to exactly 5 — the smallest and the largest, a 20x
 * spread in bytes — because depth is fixed by the closed claims shape while
 * breadth scales with an actor's reach. 8 keeps headroom so an additive
 * optional claim (E3) can nest without moving `ACCESS_ENVELOPE_VERSION`.
 * `tests/envelope-size.test.ts` pins the issued depth so a shape that grows
 * past the headroom fails there rather than at a verifier.
 *
 * Breadth is deliberately not bounded here: the authority legitimately issues
 * claims too large for a cookie, and the host refuses those at issuance
 * against its own budget. */
export const ACCESS_CLAIMS_MAX_DEPTH = 8;
/** The nesting depth of a value, leaf scalar included: `{ v: 1 }` is 2.
 *
 * The walk is iterative on an explicit stack. A recursive depth check would
 * overflow on exactly the input it exists to refuse, which is the defect
 * rather than the guard. */
export const accessClaimsDepth = (value) => {
    let deepest = 0;
    const pending = [{ node: value, depth: 1 }];
    while (pending.length > 0) {
        const next = pending.pop();
        if (next === undefined)
            break;
        const { node, depth } = next;
        if (depth > deepest)
            deepest = depth;
        if (typeof node !== "object" || node === null)
            continue;
        for (const child of Array.isArray(node) ? node : Object.values(node)) {
            pending.push({ node: child, depth: depth + 1 });
        }
    }
    return deepest;
};
/** Narrow a session result — `AccessIssue | Failed`, `Verified | Failed`,
 * `AuthorityContext | Failed` — to its failure arm. The session surface has
 * no `ok` discriminant; property presence is the discriminator, and this
 * names it once instead of every caller spelling the `in` check. Command
 * results keep their `ok` discriminant and do not use this. Narrowing a
 * typed union is all this does — it parses nothing. */
export const isFailed = (result) => "failure" in result;
// --- fresh-evidence receipts ---------------------------------------------------
//
// A receipt is the runtime's own statement that it verified a principal just
// now. It exists because `fresh-evidence` carries a `PrincipalEvidence` the
// host fills in and nothing proves: authority resolves the principal link
// behind `(provider, subject)` and never checks that any ceremony occurred,
// so a host that can reach the authority can authorize any fresh-mode
// command for any linked subject. The receipt moves that claim from the
// host's assertion to the issuer's signature
// (plans/fresh_evidence_receipt.md).
//
// Its format marker is distinct from the envelope's and the claims carry no
// reach, so neither verifier can be fed the other's payload: an envelope
// grants access and a receipt authorizes one act, and a value that did both
// would be a session that never expires.
/** The receipt format and claims version, moving only when the meaning of
 * the claims changes. Separate from the envelope's pair on purpose: the two
 * payloads are signed with the same key and must stay mutually
 * unparseable. */
export const FRESH_RECEIPT_VERSION = 1;
export const FRESH_RECEIPT_FORMAT = "org-hats.fresh";
const isRecordLike = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isStringArray = (value) => Array.isArray(value) && value.every((entry) => typeof entry === "string");
/** The complete required shape of v1 claims, checked before the claims can
 * wear the type. A correctly signed envelope whose issuer supplied
 * `{v: 1, exp: 200}` is not an attack — the signature is real — but it was
 * never a readable claims object, and handing it to `verify` as one moved
 * the failure from this gate to an accessor that threw. Optional claims
 * (`amr`, `auth_time`) and unknown additive claims (E3) are exempt: only the
 * fields every v1 reader depends on are required. Types are checked, not
 * values: id spellings and roster membership stay the issuer's to mean. */
const accessClaimsShapeFailure = (claims) => {
    const record = claims;
    if (typeof record.interfaceVersion !== "number" || !Number.isInteger(record.interfaceVersion)) {
        return { kind: "unauthenticated", detail: "the claims carry no interface version" };
    }
    if (typeof record.operationId !== "string") {
        return { kind: "unauthenticated", detail: "the claims carry no operation id" };
    }
    const actor = record.actor;
    if (!isRecordLike(actor) ||
        typeof actor.organizationId !== "string" ||
        typeof actor.actorId !== "string") {
        return { kind: "unauthenticated", detail: "the claims carry no actor binding" };
    }
    const hat = record.hat;
    if (!isRecordLike(hat) ||
        typeof hat.role !== "string" ||
        !isStringArray(hat.actions) ||
        !isStringArray(hat.teamIds) ||
        !isStringArray(hat.siteIds)) {
        return { kind: "unauthenticated", detail: "the claims carry no worn hat" };
    }
    if (!isStringArray(record.memberTeamIds) ||
        !isStringArray(record.readableOrganizationIds) ||
        !isStringArray(record.readableTeamIds) ||
        !isStringArray(record.configurableSiteIds)) {
        return { kind: "unauthenticated", detail: "the claims carry incomplete reach facts" };
    }
    if (!Array.isArray(record.sites) ||
        !record.sites.every((site) => isRecordLike(site) &&
            typeof site.siteId === "string" &&
            isStringArray(site.aliases))) {
        return { kind: "unauthenticated", detail: "the claims carry no site bindings" };
    }
    if (typeof record.iat !== "number" || !Number.isFinite(record.iat)) {
        return { kind: "unauthenticated", detail: "the claims carry no finite issued-at" };
    }
    return undefined;
};
/** The envelope gate shared by the verifier and the runtime's command and
 * context authorization. The format marker, the envelope's own version, and
 * the claims' version must agree before a signature is trusted or claims are
 * read. The claims' `interfaceVersion` is provenance and is deliberately not
 * checked here.
 *
 * It returns the parsed envelope rather than a verdict about one, so the
 * obligation to gate before reading is discharged by the only expression that
 * yields a claim. A caller that reads `envelope.claims` directly is working
 * around the gate; it read claims one statement before the gate once, and
 * returning the value is what makes the mistake unnatural rather than merely
 * forbidden. E4 is the statement a reimplementation inherits; this is the
 * shape that holds for this one. */
export const parseAccessEnvelope = (envelope) => {
    // The parameter is `unknown` because the envelope is untrusted input: a host
    // decodes it from a cookie or a request body, and the declared type is erased
    // before it arrives. This gate is the only thing between that input and a
    // field read, so it owns the structural checks too — a non-object envelope or
    // an absent claims payload is a closed failure here, never an exception out
    // of a caller that promised a failure as a value.
    // Structure first, and it is `unauthenticated`, not a version disagreement:
    // a non-object envelope declares no version, so the caller presented no
    // usable authority. Only something recognizable as an envelope can disagree
    // with us about a version. The distinction is what a host shows a person
    // whose bearer cookie was truncated — clear it and sign in again, not a 500.
    if (typeof envelope !== "object" || envelope === null || Array.isArray(envelope)) {
        return { kind: "unauthenticated", detail: "not a readable access envelope" };
    }
    const candidate = envelope;
    if (candidate.format !== ACCESS_ENVELOPE_FORMAT) {
        return { kind: "wrong-interface-version", detail: "not a recognized access envelope" };
    }
    if (candidate.v !== ACCESS_ENVELOPE_VERSION) {
        return { kind: "wrong-interface-version", detail: "unrecognized envelope version" };
    }
    const claims = candidate.claims;
    if (typeof claims !== "object" || claims === null || Array.isArray(claims)) {
        return { kind: "unauthenticated", detail: "the envelope carries no claims" };
    }
    if (claims.v !== ACCESS_ENVELOPE_VERSION) {
        return { kind: "wrong-interface-version", detail: "envelope and claims disagree on the version" };
    }
    // Depth last, and before any caller canonicalizes: the version pair is two
    // comparisons, while this walks the payload. Over the bound the claims are
    // unreadable rather than a version we disagree about, so the answer is the
    // same `unauthenticated` as an envelope that was never an object.
    if (accessClaimsDepth(claims) > ACCESS_CLAIMS_MAX_DEPTH) {
        return { kind: "unauthenticated", detail: "the claims nest deeper than the format allows" };
    }
    // The carriage fields last, and for the same reason as the claims: an absent
    // `keyId` or `signature` used to fail closed only by accident downstream —
    // an unknown key id, or a decode that threw inside the Ed25519 key and was
    // caught there. Parsing them here makes the refusal the gate's own and names
    // it honestly: an envelope missing its signature is unreadable, not
    // mis-signed.
    const carriage = envelope;
    if (typeof carriage.keyId !== "string" || carriage.keyId.length === 0) {
        return { kind: "unauthenticated", detail: "the envelope names no key id" };
    }
    if (typeof carriage.signature !== "string" || carriage.signature.length === 0) {
        return { kind: "unauthenticated", detail: "the envelope carries no signature" };
    }
    // Comparing a clock with an absent or nonnumeric expiry can never bound
    // access. Parse its shape here; authentic, elapsed integer expiries remain
    // the verifier's `expired` decision after the signature check.
    const exp = claims.exp;
    if (typeof exp !== "number" || !Number.isInteger(exp)) {
        return { kind: "unauthenticated", detail: "the claims carry no finite whole-number expiry" };
    }
    const shape = accessClaimsShapeFailure(claims);
    if (shape !== undefined)
        return shape;
    return {
        keyId: carriage.keyId,
        signature: carriage.signature,
        claims: claims,
    };
};
/** Parse an untrusted receipt. The parameter is `unknown` because a receipt
 * arrives from a host request body: a declared type is erased before it gets
 * here and would read as a guarantee it does not provide.
 *
 * The format marker is checked before anything else, which is what keeps a
 * receipt and an envelope from being fed to each other's verifier. Both are
 * signed with the same key, so marker confusion is the one failure a valid
 * signature would not catch. */
export const parseFreshReceipt = (receipt) => {
    if (typeof receipt !== "object" || receipt === null || Array.isArray(receipt)) {
        return { kind: "unauthenticated", detail: "not a readable fresh receipt" };
    }
    const candidate = receipt;
    if (candidate.format !== FRESH_RECEIPT_FORMAT) {
        return { kind: "wrong-interface-version", detail: "not a recognized fresh receipt" };
    }
    if (candidate.v !== FRESH_RECEIPT_VERSION) {
        return { kind: "wrong-interface-version", detail: "unrecognized fresh receipt version" };
    }
    const claims = candidate.claims;
    if (typeof claims !== "object" || claims === null || Array.isArray(claims)) {
        return { kind: "unauthenticated", detail: "the receipt carries no claims" };
    }
    if (claims.v !== FRESH_RECEIPT_VERSION) {
        return { kind: "wrong-interface-version", detail: "receipt and claims disagree on the version" };
    }
    const carriage = receipt;
    if (typeof carriage.keyId !== "string" || carriage.keyId.length === 0) {
        return { kind: "unauthenticated", detail: "the receipt names no key id" };
    }
    if (typeof carriage.signature !== "string" || carriage.signature.length === 0) {
        return { kind: "unauthenticated", detail: "the receipt carries no signature" };
    }
    const shape = claims;
    if (typeof shape.operationId !== "string" || shape.operationId.length === 0) {
        return { kind: "unauthenticated", detail: "the receipt names no operation" };
    }
    // A receipt with no single-use id can never be spent, so an absent `jti`
    // is an unreadable receipt rather than a replayable one.
    if (typeof shape.jti !== "string" || shape.jti.length === 0) {
        return { kind: "unauthenticated", detail: "the receipt carries no single-use id" };
    }
    for (const [field, value] of [["iat", shape.iat], ["exp", shape.exp]]) {
        if (typeof value !== "number" || !Number.isInteger(value)) {
            return { kind: "unauthenticated", detail: `the receipt carries no finite whole-number ${field}` };
        }
    }
    const principal = shape.principal;
    if (typeof principal !== "object" || principal === null || Array.isArray(principal)) {
        return { kind: "unauthenticated", detail: "the receipt names no principal" };
    }
    const named = principal;
    if (typeof named.organizationId !== "string" || named.organizationId.length === 0) {
        return { kind: "unauthenticated", detail: "the receipt's principal names no organization" };
    }
    if (typeof named.actorId !== "string" || named.actorId.length === 0) {
        return { kind: "unauthenticated", detail: "the receipt's principal names no actor" };
    }
    if (shape.amr !== undefined) {
        if (!Array.isArray(shape.amr) || shape.amr.some((value) => typeof value !== "string")) {
            return { kind: "unauthenticated", detail: "the receipt's amr is not a list of strings" };
        }
    }
    // The claims are returned as a copy the caller cannot race. The gate
    // awaits the signature check with the claims in hand, and an in-process
    // caller that rewrote them mid-await would swap the principal the
    // signature covered. The envelope path snapshots for the same reason
    // (src/access/verify.ts); here the parser is the boundary, so every gate
    // — present and future — inherits the defense rather than restating it.
    // Structural rather than JSON round-trip: a hostile extra field a
    // JSON.stringify would throw on must not turn a closed refusal into an
    // exception.
    return {
        keyId: carriage.keyId,
        signature: carriage.signature,
        claims: claimsCopy(claims),
    };
};
const claimsCopy = (value) => {
    if (Array.isArray(value))
        return value.map((child) => claimsCopy(child));
    if (typeof value === "object" && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([name, child]) => [name, claimsCopy(child)]));
    }
    return value;
};
/** The one named conversion at the signing seam: structured claims become
 * the JSON model canonical serialization addresses. TypeScript cannot see
 * an interface as an index-signature record, so the cast is deliberate and
 * lives here rather than inline at every sign and verify. */
export const asJson = (value) => value;
const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
export const canonicalJson = (value) => {
    if (isRecord(value)) {
        const keys = Object.keys(value).sort();
        const body = keys
            .map((key) => {
            // the key comes from the object itself, so the lookup cannot miss
            const inner = value[key] ?? null;
            return `${JSON.stringify(key)}:${canonicalJson(inner)}`;
        })
            .join(",");
        return `{${body}}`;
    }
    if (Array.isArray(value))
        return `[${value.map(canonicalJson).join(",")}]`;
    return JSON.stringify(value);
};
// --- byte codecs ------------------------------------------------------------------
//
// The signed bytes must be exact, so UTF-8 and base64 are owned, not
// borrowed from a platform: both issuer and verifier encode through these,
// and a host never reimplements them.
export const utf8 = (text) => {
    const bytes = [];
    for (const char of text) {
        const cp = char.codePointAt(0) ?? 0;
        if (cp < 0x80)
            bytes.push(cp);
        else if (cp < 0x800)
            bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
        else if (cp < 0x10000)
            bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
        else
            bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    }
    return Uint8Array.from(bytes);
};
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export const base64Encode = (bytes) => {
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
        const b0 = bytes[i] ?? 0;
        const b1 = i + 1 < bytes.length ? (bytes[i + 1] ?? 0) : 0;
        const b2 = i + 2 < bytes.length ? (bytes[i + 2] ?? 0) : 0;
        out += BASE64[b0 >> 2];
        out += BASE64[((b0 & 3) << 4) | (b1 >> 4)];
        out += i + 1 < bytes.length ? BASE64[((b1 & 15) << 2) | (b2 >> 6)] : "=";
        out += i + 2 < bytes.length ? BASE64[b2 & 63] : "=";
    }
    return out;
};
export const base64Decode = (text) => {
    const clean = text.replace(/=+$/, "");
    const bytes = [];
    let buffer = 0;
    let bits = 0;
    for (const char of clean) {
        const value = BASE64.indexOf(char);
        if (value < 0)
            throw new Error("invalid base64");
        buffer = (buffer << 6) | value;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            bytes.push((buffer >> bits) & 255);
        }
    }
    return Uint8Array.from(bytes);
};
/** Unpadded base64url (RFC 4648 §5), the signature and handle encoding —
 * safe in cookies and URLs without escaping. Public keys stay standard
 * base64 because they are configuration, not transport. */
export const base64UrlEncode = (bytes) => base64Encode(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const base64UrlDecode = (text) => base64Decode(text.replace(/-/g, "+").replace(/_/g, "/"));
