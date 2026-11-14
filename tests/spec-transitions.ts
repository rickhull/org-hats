import type { SpecTransition } from "./spec-ratchet.ts";

// Reviewed changes to an existing assessment. Copy the report's exact from/to
// fingerprints and explain the decision. The generated baseline retains
// accepted records, so an old declaration cannot authorize another change.
export const SPEC_TRANSITIONS: readonly SpecTransition[] = [];
