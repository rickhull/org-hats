// One comparison rule for the portable gate, report, and baseline writer.
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { specConformance } from "./spec-conformance.ts";
import { SPEC_TRANSITIONS } from "./spec-transitions.ts";
import type { EvidenceScope, SpecAssessment, SpecProof, EvidenceWitness } from "./spec-conformance.ts";
import type { SpecId } from "./spec-witnesses.ts";

const BASELINE = fileURLToPath(new URL("../docs/spec-conformance.lock", import.meta.url));

const object = (input: unknown): Record<string, unknown> => {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new Error("baseline: expected an object");
  return Object.fromEntries(Object.entries(input));
};
const string = (input: unknown): string => {
  if (typeof input !== "string" || input.trim().length === 0) throw new Error("baseline: expected a nonblank string");
  return input;
};
const array = <T>(input: unknown, parse: (item: unknown) => T): T[] => {
  if (!Array.isArray(input)) throw new Error("baseline: expected an array");
  return input.map(parse);
};
const scope = (input: unknown): EvidenceScope => {
  for (const candidate of ["portable", "runtime", "static", "browser", "review", "operator"] as const) {
    if (input === candidate) return candidate;
  }
  throw new Error("baseline: unknown evidence scope");
};
const specId = (input: unknown): SpecId => {
  const value = string(input);
  if (!/^[AEPW]\d+$/.test(value)) throw new Error("baseline: invalid spec ID");
  // The expression validates the template-literal family at the JSON boundary.
  return value as SpecId;
};
const parseWitness = (input: unknown): EvidenceWitness => {
  const row = object(input);
  if (typeof row.runnable !== "boolean") throw new Error("baseline: invalid witness runnable flag");
  const witness = { key: string(row.key), scope: scope(row.scope), runnable: row.runnable };
  if (row.expectedFailure === undefined) return witness;
  if (row.expectedFailure !== true) throw new Error("baseline: invalid expected-failure mode");
  return { ...witness, expectedFailure: true };
};
const parseProof = (input: unknown): SpecProof => {
  const row = object(input);
  const outcome = row.outcome;
  if (outcome !== undefined && outcome !== "expected-failure") throw new Error("baseline: invalid proof outcome");
  const proof: SpecProof = { witness: string(row.witness), command: string(row.command), why: string(row.why),
    ...(outcome === undefined ? {} : { outcome }),
  };
  if (row.red === undefined) return proof;
  const red = object(row.red);
  return { ...proof, red: { change: string(red.change), failure: string(red.failure), reference: string(red.reference) } };
};

export interface SpecTransition {
  readonly id: SpecId;
  readonly kind: "correction" | "replacement" | "revision" | "retirement";
  readonly from: string;
  readonly to: string | null;
  readonly why: string;
}

const parseTransition = (input: unknown): SpecTransition => {
  const row = object(input);
  if (row.kind !== "correction" && row.kind !== "replacement" && row.kind !== "revision" && row.kind !== "retirement") {
    throw new Error("transition: unknown kind");
  }
  const from = string(row.from);
  const to = row.to === null ? null : string(row.to);
  if (!/^[a-f0-9]{64}$/.test(from) || (to !== null && !/^[a-f0-9]{64}$/.test(to))) {
    throw new Error("transition: invalid assessment fingerprint");
  }
  if ((row.kind === "retirement") !== (to === null)) throw new Error("transition: only retirement has a null target");
  return { id: specId(row.id), kind: row.kind, from, to, why: string(row.why) };
};

export interface SpecBaseline {
  readonly clauses: readonly SpecAssessment[];
  readonly accepted: readonly SpecTransition[];
}

export const parseSpecBaseline = (input: unknown): SpecBaseline => {
  const data = object(input);
  if (data.version !== 1) throw new Error("baseline: unsupported version");
  const rows = array(data.clauses, (input): SpecAssessment => {
    const row = object(input);
    const state = row.state;
    if (state !== 0 && state !== 1 && state !== 2 && state !== 3 && state !== "unverified" && state !== "unjudged" && state !== "outside") {
      throw new Error("baseline: invalid conformance state");
    }
    return {
      id: specId(row.id), state, requires: array(row.requires, scope),
      witnesses: array(row.witnesses, parseWitness), proofs: array(row.proofs, parseProof),
      judgmentReason: row.judgmentReason === null ? null : string(row.judgmentReason), reason: string(row.reason),
    };
  });
  if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new Error("baseline: duplicate spec ID");
  return { clauses: rows, accepted: data.accepted === undefined ? [] : array(data.accepted, parseTransition) };
};

export interface EvidenceChange {
  readonly id: SpecId;
  readonly verdict: "REGRESSED" | "ADVANCED" | "UPDATED" | "UNREVIEWED" | "NEW" | "CORRECTED" | "REPLACED" | "REVISED" | "RETIRED";
  readonly reason: string;
  readonly from: string | null;
  readonly to: string | null;
}

export const assessmentFingerprint = (row: SpecAssessment | undefined): string | null => {
  if (row === undefined) return null;
  const value = {
    id: row.id, state: row.state, requires: [...row.requires].sort(),
    witnesses: [...row.witnesses].sort((a, b) => a.key.localeCompare(b.key))
      .map((witness) => [witness.key, witness.scope, witness.runnable, ...(witness.expectedFailure ? [true] : [])]),
    proofs: [...row.proofs].sort((a, b) => a.witness.localeCompare(b.witness))
      .map((proof) => [proof.witness, proof.command, proof.why,
        proof.red === undefined ? null : [proof.red.change, proof.red.failure, proof.red.reference],
        ...(proof.outcome === undefined ? [] : [proof.outcome])]),
    judgmentReason: row.judgmentReason, reason: row.reason,
  };
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
};

export const evidenceChangeText = (change: EvidenceChange): string =>
  `${change.verdict} ${change.id}: ${change.reason} (from=${change.from ?? "new"} to=${change.to ?? "retired"})`;

export const evidenceChangeFails = (change: EvidenceChange): boolean =>
  change.verdict === "REGRESSED" || change.verdict === "UNREVIEWED";

const sameRequirements = (was: SpecAssessment, now: SpecAssessment | undefined): boolean =>
  JSON.stringify([...was.requires].sort()) === JSON.stringify([...(now?.requires ?? [])].sort());

const coverage = (row: SpecAssessment | undefined): Set<string> => {
  const found = new Set<string>();
  for (const witness of row?.witnesses ?? []) {
    found.add(`${witness.runnable ? "executable" : "review"}:${witness.scope}`);
    if (witness.runnable && !witness.expectedFailure) found.add(`ordinary-assertion:${witness.scope}`);
    const proof = row?.proofs.find((entry) => entry.witness === witness.key);
    if (proof !== undefined && proof.outcome !== "expected-failure") {
      found.add(`passing:${witness.scope}`);
      if (proof.red !== undefined) found.add(`red:${witness.scope}`);
    }
  }
  return found;
};

export interface EvidenceComparison {
  readonly changes: readonly EvidenceChange[];
  readonly accepted: readonly SpecTransition[];
}

export const specEvidenceChanges = (rows: readonly SpecAssessment[], requireBaseline = true): EvidenceComparison => {
  if (!existsSync(BASELINE)) {
    if (requireBaseline) throw new Error("spec conformance baseline is missing; restore the tracked snapshot before checking or writing");
    return { changes: [], accepted: [] };
  }
  const snapshot = parseSpecBaseline(JSON.parse(readFileSync(BASELINE, "utf8")));
  const baseline = snapshot.clauses;
  const current = new Map(rows.map((row) => [row.id, row]));
  const previous = new Map(baseline.map((row) => [row.id, row]));
  const accepted = [...snapshot.accepted];
  const acceptedRecords = new Set(accepted.map((record) => JSON.stringify(record)));
  const active = new Map<SpecId, SpecTransition>();
  for (const input of SPEC_TRANSITIONS) {
    const record = parseTransition(input);
    if (acceptedRecords.has(JSON.stringify(record))) continue;
    if (active.has(record.id)) throw new Error(`${record.id}: duplicate transition`);
    if (record.from !== assessmentFingerprint(previous.get(record.id)) || record.to !== assessmentFingerprint(current.get(record.id))) {
      throw new Error(`${record.id}: transition does not match the baseline and current assessment`);
    }
    if (record.from === record.to) throw new Error(`${record.id}: transition changes no assessment`);
    active.set(record.id, record);
  }
  for (const record of accepted) {
    if (record.kind === "retirement" && current.has(record.id)) throw new Error(`retired ID ${record.id} cannot be reused`);
  }
  const changes: EvidenceChange[] = [];
  for (const was of baseline) {
    const now = current.get(was.id);
    const reasons: string[] = [];
    const witnessLosses: string[] = [];
    const add = (verdict: EvidenceChange["verdict"], reason: string): void => {
      changes.push({ id: was.id, verdict, reason, from: assessmentFingerprint(was), to: assessmentFingerprint(now) });
    };
    for (const witness of was.witnesses) {
      if (!now?.witnesses.some((entry) => entry.key === witness.key && entry.scope === witness.scope && entry.runnable === witness.runnable
        && !(witness.expectedFailure !== true && entry.expectedFailure === true))) {
        witnessLosses.push(`lost ${witness.runnable ? "executable" : "review"} witness at ${witness.scope}: ${witness.key}`);
      }
    }
    reasons.push(...witnessLosses);
    for (const proof of was.proofs) {
      const present = now?.proofs.find((entry) => entry.witness === proof.witness);
      if (proof.outcome !== "expected-failure" && proof.red !== undefined && present?.red === undefined) {
        reasons.push(`lost red proof for ${proof.witness}`);
      } else if (present === undefined) {
        reasons.push(`lost ${proof.outcome === "expected-failure" ? "expected-failure" : "passing"} proof for ${proof.witness}`);
      }
    }
    if (now === undefined) reasons.push("adopted clause disappeared without retirement");
    if (sameRequirements(was, now) && typeof was.state === "number" && typeof now?.state === "number" && now.state < was.state) {
      reasons.push(`conformance stage ${was.state} fell to ${now.state}`);
    }
    const record = active.get(was.id);
    if (record !== undefined) {
      const presentCoverage = coverage(now);
      const lostCoverage = [...coverage(was)].filter((scope) => !presentCoverage.has(scope));
      if (record.kind === "correction" && witnessLosses.length > 0) {
        add("REGRESSED", `correction cannot cover removed witnesses: ${witnessLosses.join("; ")}`);
      } else if (record.kind === "replacement" && (!sameRequirements(was, now) || lostCoverage.length > 0)) {
        add("REGRESSED", `replacement must preserve requirements and evidence coverage: ${lostCoverage.join(", ") || "required scopes changed"}`);
      } else {
        const verdict = record.kind === "correction" ? "CORRECTED" : record.kind === "replacement" ? "REPLACED"
          : record.kind === "revision" ? "REVISED" : "RETIRED";
        add(verdict, record.why);
        accepted.push(record);
      }
      continue;
    }
    if (reasons.length > 0) {
      add("REGRESSED", reasons.join("; "));
    } else if (!sameRequirements(was, now) && was.requires.length > 0) {
      add("UNREVIEWED", "baseline differs: required evidence changed without an explicit correction or contract revision");
    } else if (assessmentFingerprint(was) !== assessmentFingerprint(now)) {
      const gained = now !== undefined && (now.proofs.length > was.proofs.length || now.witnesses.length > was.witnesses.length
        || now.proofs.some((proof) => (proof.red !== undefined && !was.proofs.some((old) => old.witness === proof.witness && old.red !== undefined))
          || (proof.outcome !== "expected-failure" && was.proofs.some((old) => old.witness === proof.witness && old.outcome === "expected-failure"))));
      add(gained ? "ADVANCED" : "UPDATED", gained ? "evidence gained" : "assessment metadata updated");
    }
  }
  const oldIds = new Set(baseline.map((row) => row.id));
  for (const now of rows) {
    if (!oldIds.has(now.id)) changes.push({ id: now.id, verdict: "NEW", reason: "new adopted clause", from: null, to: assessmentFingerprint(now) });
  }
  return { changes, accepted };
};

export const assertSpecEvidence = (): void => {
  const { changes } = specEvidenceChanges(specConformance());
  for (const change of changes) console.log(evidenceChangeText(change));
  if (changes.some(evidenceChangeFails)) throw new Error(changes.map(evidenceChangeText).join("\n"));
};
