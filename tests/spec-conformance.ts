// Evidence discovery and assessment for the repository's spec report.
// This is tooling, independent of the published runtime conformance inventory.
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readSpecs, taggedTitles, tierOf, TRAITS } from "./spec-index.ts";
import { SPEC_GAPS, SUPPLEMENTARY_WITNESSES } from "./spec-witnesses.ts";
import { SPEC_JUDGMENTS } from "./spec-judgments.ts";
import type { SpecId } from "./spec-witnesses.ts";

export type EvidenceScope = "portable" | "runtime" | "static" | "browser" | "review" | "operator";
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCOPES = new Set(["portable", "runtime", "static", "browser", "review", "operator"]);

export interface SpecProof {
  readonly witness: string;
  readonly command: string;
  /** Omitted for passing proof; an expected failure demonstrates an unmet clause. */
  readonly outcome?: "expected-failure";
  /** Why the recorded run covers the clause's full obligation at this scope. */
  readonly why: string;
  readonly red?: {
    readonly change: string;
    readonly failure: string;
    readonly reference: string;
  };
}

export interface SpecJudgment {
  readonly id: SpecId;
  readonly requires: readonly EvidenceScope[];
  readonly why: string;
  readonly proofs: readonly SpecProof[];
}

export interface EvidenceWitness {
  readonly key: string;
  readonly scope: EvidenceScope;
  readonly runnable: boolean;
  readonly expectedFailure?: true;
}

export interface SpecAssessment {
  readonly id: SpecId;
  readonly state: 0 | 1 | 2 | 3 | "unverified" | "unjudged" | "outside";
  readonly requires: readonly EvidenceScope[];
  readonly witnesses: readonly EvidenceWitness[];
  readonly proofs: readonly SpecProof[];
  readonly judgmentReason: string | null;
  readonly reason: string;
}

const classify = (
  judgment: SpecJudgment | undefined,
  witnesses: readonly EvidenceWitness[],
  gap: string | undefined,
): Pick<SpecAssessment, "state" | "reason"> => {
  if (gap !== undefined) return { state: 0, reason: gap };
  if (judgment === undefined) return { state: "unjudged", reason: "required evidence has not been assessed" };
  if (judgment.requires.some((scope) => scope === "review" || scope === "operator")) {
    return { state: "outside", reason: judgment.why };
  }
  const unmet = judgment.proofs.find((proof) => proof.outcome === "expected-failure");
  if (unmet !== undefined) return { state: 1, reason: `recorded expected failure: ${unmet.why}` };
  const passing = judgment.proofs.filter((proof) => proof.outcome !== "expected-failure").flatMap((proof) => {
    const witness = witnesses.find((entry) => entry.key === proof.witness && entry.runnable);
    return witness === undefined ? [] : [{ scope: witness.scope, red: proof.red !== undefined }];
  });
  if (passing.length === 0) {
    const intent = witnesses.some((entry) => !entry.runnable && entry.scope !== "review") ? "; named block is not executable" : "";
    return { state: "unverified", reason: `no recorded passing proof${intent}` };
  }
  const missing = judgment.requires.filter((scope) => !passing.some((entry) => entry.scope === scope));
  if (missing.length > 0) return { state: 2, reason: `missing proof at ${missing.join(",")}` };
  const noRed = judgment.requires.filter((scope) => !passing.some((entry) => entry.scope === scope && entry.red));
  if (noRed.length > 0) return { state: 2, reason: `missing red proof at ${noRed.join(",")}` };
  return { state: 3, reason: "recorded passing and red proof at every required scope" };
};

export const specConformance = (): readonly SpecAssessment[] => {
  const { entries, blocks, problems } = readSpecs();
  if (problems.length > 0) throw new Error(problems.join("\n"));
  const byId = new Map<SpecId, EvidenceWitness[]>();
  const add = (id: SpecId, witness: EvidenceWitness): void => {
    if (!entries.has(id)) problems.push(`${id}: witness names no spec`);
    const list = byId.get(id) ?? [];
    if (list.some((entry) => entry.key === witness.key)) problems.push(`${id}: ambiguous witness key ${witness.key}`);
    list.push(witness);
    byId.set(id, list);
  };
  for (const { file, title, tags, expectedFailure } of taggedTitles()) {
    const tier = tierOf(file);
    const scope = tier.startsWith("I") ? "runtime" : tier === "X" ? "static" : "portable";
    if (expectedFailure && file.startsWith("packages/cloudflare/")) problems.push(`${file}: expectedFailure requires the portable Node runner`);
    for (const id of tags) add(id, { key: `test:${file}:${title}`, scope, runnable: true,
      ...(expectedFailure ? { expectedFailure } : {}),
    });
  }
  for (const block of blocks) {
    const portable = block.traits.includes("portable");
    const integration = block.traits.includes("integration") || block.traits.includes("concurrency");
    if (portable === integration || block.traits.some((trait) => !TRAITS.has(trait))) {
      problems.push(`${block.id}: invalid block traits`);
    }
    add(block.id, { key: `block:${block.file}:${block.id}`, scope: portable ? "portable" : "runtime", runnable: portable });
  }
  for (const witness of SUPPLEMENTARY_WITNESSES) {
    if (witness.kind === "conformance") {
      add(witness.id, { key: `conformance:${witness.caseId}`, scope: "portable", runnable: true });
    } else if (witness.kind === "static") {
      if (!existsSync(join(ROOT, witness.path))) problems.push(`${witness.id}: static witness path is missing`);
      add(witness.id, { key: `static:${witness.path}`, scope: "static", runnable: true });
    } else {
      if (!existsSync(join(ROOT, witness.document))) problems.push(`${witness.id}: review witness document is missing`);
      add(witness.id, { key: `review:${witness.document}`, scope: "review", runnable: false });
    }
  }
  const judgments = new Map<SpecId, SpecJudgment>();
  for (const judgment of SPEC_JUDGMENTS) {
    if (judgments.has(judgment.id)) problems.push(`${judgment.id}: duplicate judgment`);
    if (!entries.has(judgment.id)) problems.push(`${judgment.id}: judgment names no spec`);
    if (judgment.why.trim().length === 0) problems.push(`${judgment.id}: judgment needs a reason`);
    if (judgment.requires.length === 0 || judgment.requires.some((scope) => !SCOPES.has(scope))) {
      problems.push(`${judgment.id}: requires must name known evidence scopes`);
    }
    const seen = new Set<string>();
    for (const proof of judgment.proofs) {
      if (proof.outcome !== undefined && proof.outcome !== "expected-failure") problems.push(`${judgment.id}: invalid proof outcome`);
      if (seen.has(proof.witness)) problems.push(`${judgment.id}: duplicate proof`);
      seen.add(proof.witness);
      const witness = byId.get(judgment.id)?.find((entry) => entry.key === proof.witness);
      if (witness === undefined) problems.push(`${judgment.id}: proof names no witness: ${proof.witness}`);
      else if (!witness.runnable) problems.push(`${judgment.id}: proof witness is not executable`);
      else {
        if ((proof.outcome === "expected-failure") !== (witness.expectedFailure === true)) {
          problems.push(`${judgment.id}: proof outcome does not match the witness's expected-failure mode`);
        }
        if (proof.outcome === "expected-failure" && !judgment.requires.includes(witness.scope)) {
          problems.push(`${judgment.id}: expected failure is outside the required evidence scopes`);
        }
      }
      if (proof.command.trim().length === 0 || proof.why.trim().length === 0) {
        problems.push(`${judgment.id}: proof needs a command and scope justification`);
      }
      if (proof.red !== undefined) {
        if (Object.values(proof.red).some((value) => value.trim().length === 0)) {
          problems.push(`${judgment.id}: red proof needs change, failure, and reference`);
        }
        const reference = join(ROOT, proof.red.reference);
        if (!/^(docs|specs)\/.+\.md$/.test(proof.red.reference)
          || proof.red.reference.split("/").includes("..")
          || !existsSync(reference) || !statSync(reference).isFile()) {
          problems.push(`${judgment.id}: red proof reference must name a durable Markdown file`);
        }
      }
    }
    judgments.set(judgment.id, judgment);
  }
  const gaps = new Map(SPEC_GAPS.map((gap) => [gap.id, gap.why]));
  for (const gap of SPEC_GAPS) {
    if (!entries.has(gap.id) || gap.why.trim().length === 0 || byId.has(gap.id)) {
      problems.push(`${gap.id}: invalid evidence gap`);
    }
  }
  if (gaps.size !== SPEC_GAPS.length) problems.push("duplicate evidence gap");
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return [...entries.keys()].sort().map((id) => {
    const judgment = judgments.get(id);
    const witnesses = (byId.get(id) ?? []).sort((a, b) => a.key.localeCompare(b.key));
    return {
      id,
      ...classify(judgment, witnesses, gaps.get(id)),
      requires: judgment?.requires ?? [],
      witnesses,
      proofs: judgment?.proofs ?? [],
      judgmentReason: judgment?.why ?? null,
    };
  });
};
