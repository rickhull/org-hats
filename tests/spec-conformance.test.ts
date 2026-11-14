import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EvidenceScope, SpecProof } from "./spec-conformance.ts";
import { parseSpecBaseline } from "./spec-ratchet.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "org-hats-spec-conformance-"));
  for (const dir of ["bin", "docs", "specs", "tests", "packages/cloudflare/test"]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  for (const file of ["bin/spec-conformance", "bin/spec-suite", "tests/spec-index.ts", "tests/spec-conformance.ts", "tests/spec-ratchet.ts", "tests/spec-transitions.ts", "tests/expected-failure.ts"]) {
    copyFileSync(join(ROOT, file), join(root, file));
  }
  writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
  writeFileSync(join(root, "specs/target.md"), "### A999 — An adopted contract\n");
  writeFileSync(join(root, "tests/behavior.test.ts"), [
    "test(", JSON.stringify("[A999] observes the behavior"), ", () => {});\n",
  ].join(""));
  writeFileSync(join(root, "tests/spec-witnesses.ts"), [
    "export const SUPPLEMENTARY_WITNESSES = [];",
    "export const SPEC_GAPS = [];",
    "export const INTEGRATION_ONLY = [];",
  ].join("\n"));
  writeFileSync(join(root, "tests/spec-judgments.ts"), [
    "export const SPEC_JUDGMENTS = ",
    JSON.stringify([{ id: "A999", requires: ["runtime"], why: "The commit must survive a coordinator restart.", proofs: [] }]),
    ";\n",
  ].join(""));
  return root;
};

const run = (root: string, ...args: string[]) => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ["bin/spec-conformance", ...args], { cwd: root, env, encoding: "utf8" });
  assert.ifError(result.error);
  return { status: result.status, output: result.stdout, error: result.stderr };
};

// Seed an isolated repository before testing the production writer. The
// production checkout already tracks its baseline and must fail if it is lost.
const seedBaseline = (root: string) => {
  const path = join(root, "docs/spec-conformance.lock");
  assert.equal(existsSync(path), false, "fixture baseline is seeded only once");
  const snapshot = run(root, "--json");
  assert.equal(snapshot.status, 0, snapshot.error);
  writeFileSync(path, snapshot.output);
  const written = run(root, "--write");
  assert.equal(written.status, 0, written.error);
  return written;
};

const runRatchetGate = (root: string, pattern = "spec evidence does not regress") => {
  cpSync(join(ROOT, "src"), join(root, "src"), { recursive: true });
  for (const file of ["specs.test.ts", "spec-runtime.ts"]) {
    copyFileSync(join(ROOT, "tests", file), join(root, "tests", file));
  }
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, [
    "--test", `--test-name-pattern=${pattern}`, "tests/specs.test.ts",
  ], { cwd: root, env, encoding: "utf8" });
  assert.ifError(result.error);
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

const runWitnessSuite = (root: string) => {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, ["--test", "tests/behavior.test.ts"], { cwd: root, env, encoding: "utf8" });
  assert.ifError(result.error);
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

const proof: SpecProof = {
  witness: "test:tests/behavior.test.ts:[A999] observes the behavior",
  command: "node --test tests/behavior.test.ts",
  why: "The assertion observes the adopted behavior at the portable boundary.",
};

const judge = (root: string, requires: readonly EvidenceScope[], proofs: readonly SpecProof[]): void => {
  writeFileSync(join(root, "tests/spec-judgments.ts"), `export const SPEC_JUDGMENTS = ${JSON.stringify([
    { id: "A999", requires, why: "The requirement names this boundary.", proofs },
  ])};\n`);
};

const declareChange = (root: string, kind: string, report: { output: string; error: string }): void => {
  const match = /(?:REGRESSED|UNREVIEWED) ([AEPW]\d+):[^\n]*\(from=([a-f0-9]{64}) to=([a-f0-9]{64}|retired)\)/.exec(`${report.output}${report.error}`);
  assert.ok(match, "the report exposes the exact before/after assessments for review");
  const [, id, from, target] = match;
  assert.ok(id && from && target);
  writeFileSync(join(root, "tests/spec-transitions.ts"), `export const SPEC_TRANSITIONS = ${JSON.stringify([
    { id, kind, from, to: target === "retired" ? null : target, why: "Reviewed: the recorded evidence classification or contract is deliberately changed." },
  ])};\n`);
};

test("the conformance report does not promote a discovered test tag to passing proof", () => {
  const root = fixture();
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.error);
    assert.match(result.output, /A999\s+unverified/);
    assert.match(result.output, /requires runtime/);
    assert.match(result.output, /available portable/);
    assert.match(result.output, /no recorded passing proof/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("recorded passing evidence below the demanded scope is insufficient", () => {
  const root = fixture();
  try {
    judge(root, ["runtime"], [proof]);
    const result = run(root);
    assert.equal(result.status, 0, result.error);
    assert.match(result.output, /A999\s+2/);
    assert.match(result.output, /missing proof at runtime/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("full conformance requires red proof for every demanded scope", () => {
  const root = fixture();
  try {
    judge(root, ["portable"], [proof]);
    const withoutRed = run(root);
    assert.equal(withoutRed.status, 0, withoutRed.error);
    assert.match(withoutRed.output, /A999\s+2/);
    assert.match(withoutRed.output, /missing red proof at portable/);

    writeFileSync(join(root, "docs/red-proof.md"), "Removing the refusal made the named test fail; restoring it passed.\n");
    judge(root, ["portable"], [{ ...proof, red: {
      change: "Remove the refusal at the boundary.",
      failure: "The named test accepts the forbidden request and fails its refusal assertion.",
      reference: "docs/red-proof.md",
    } }]);
    const withRed = run(root);
    assert.equal(withRed.status, 0, withRed.error);
    assert.match(withRed.output, /A999\s+3/);

    judge(root, ["portable", "static"], [{ ...proof, red: {
      change: "Remove the refusal at the boundary.",
      failure: "The named test fails its refusal assertion.",
      reference: "docs/red-proof.md",
    } }]);
    const alsoStatic = run(root);
    assert.equal(alsoStatic.status, 0, alsoStatic.error);
    assert.match(alsoStatic.output, /A999\s+2/);
    assert.match(alsoStatic.output, /missing proof at static/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("review evidence remains outside automated conformance stages", () => {
  const root = fixture();
  try {
    judge(root, ["portable", "review"], []);
    const result = run(root);
    assert.equal(result.status, 0, result.error);
    assert.match(result.output, /A999\s+outside/);
    assert.match(result.output, /review/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unexecuted integration block cannot be attested as passing proof", () => {
  const root = fixture();
  try {
    writeFileSync(join(root, "tests/behavior.test.ts"), "");
    writeFileSync(join(root, "specs/target.md"), [
      "### A999 — An adopted contract", "", "```js spec=A999 traits=integration", "throw new Error('not run');", "```", "",
    ].join("\n"));
    const intent = run(root);
    assert.equal(intent.status, 0, intent.error);
    assert.match(intent.output, /A999\s+unverified/);
    assert.match(intent.output, /not executable/);

    judge(root, ["runtime"], [{ ...proof, witness: "block:specs/target.md:A999" }]);
    const claimed = run(root);
    assert.notEqual(claimed.status, 0, claimed.output);
    assert.match(claimed.error, /not executable/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("proof records cannot outlive their named witnesses", () => {
  const root = fixture();
  try {
    judge(root, ["portable"], [{ ...proof, witness: "test:tests/missing.test.ts:a removed test" }]);
    const result = run(root);
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.error, /proof names no witness/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("judgments and proof provenance require meaningful records", () => {
  const root = fixture();
  try {
    for (const proofs of [
      [{ ...proof, command: " " }],
      [{ ...proof, red: { change: "", failure: "failed", reference: "docs/red-proof.md" } }],
      [{ ...proof, red: { change: "removed guard", failure: "failed", reference: "docs/missing.md" } }],
      [{ ...proof, red: { change: "removed guard", failure: "failed", reference: "docs" } }],
    ]) {
      judge(root, ["portable"], proofs);
      const result = run(root);
      assert.notEqual(result.status, 0, result.output);
      assert.match(result.error, /proof/);
    }
    judge(root, [], []);
    const empty = run(root);
    assert.notEqual(empty.status, 0, empty.output);
    assert.match(empty.error, /requires/);
    judge(root, ["portable"], []);
    writeFileSync(join(root, "tests/spec-judgments.ts"), [
      "export const SPEC_JUDGMENTS = ",
      JSON.stringify([
        { id: "A999", requires: ["portable"], why: "Required scope", proofs: [] },
        { id: "A999", requires: ["runtime"], why: "Competing scope", proofs: [] },
      ]), ";\n",
    ].join(""));
    const duplicate = run(root);
    assert.notEqual(duplicate.status, 0, duplicate.output);
    assert.match(duplicate.error, /duplicate judgment/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the baseline writer is deterministic and refuses to overwrite changed evidence", () => {
  const root = fixture();
  try {
    const json = run(root, "--json");
    assert.equal(json.status, 0, json.error);
    assert.match(json.output, /"state": "unverified"/);
    const first = seedBaseline(root);
    assert.equal(first.status, 0, first.error);
    const path = join(root, "docs/spec-conformance.lock");
    assert.ok(existsSync(path), "the explicit writer creates the baseline");
    const baseline = readFileSync(path, "utf8");
    const again = run(root, "--write");
    assert.equal(again.status, 0, again.error);
    assert.equal(readFileSync(path, "utf8"), baseline);

    judge(root, ["portable"], [proof]);
    const changed = run(root, "--write");
    assert.notEqual(changed.status, 0, changed.output);
    assert.match(changed.error, /baseline differs/);
    assert.equal(readFileSync(path, "utf8"), baseline, "changed evidence cannot be silently accepted");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the report preserves explicit stage-zero gaps and does not require judgment before spec adoption", () => {
  const root = fixture();
  try {
    writeFileSync(join(root, "tests/behavior.test.ts"), "");
    writeFileSync(join(root, "tests/spec-witnesses.ts"), [
      "export const SUPPLEMENTARY_WITNESSES = [];",
      `export const SPEC_GAPS = ${JSON.stringify([{ id: "A999", why: "The contract is adopted; implementation is owed." }])};`,
    ].join("\n"));
    writeFileSync(join(root, "tests/spec-judgments.ts"), "export const SPEC_JUDGMENTS = [];\n");
    const gap = run(root);
    assert.equal(gap.status, 0, gap.error);
    assert.match(gap.output, /A999\s+0/);
    assert.match(gap.output, /implementation is owed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the repository's evidence report validates its authored judgments", () => {
  const result = run(ROOT);
  assert.equal(result.status, 0, result.error);
  assert.match(result.output, /clauses —/);
});

test("removing P8's red proof fails the report, portable gate, and baseline writer", () => {
  const root = fixture();
  try {
    writeFileSync(join(root, "specs/target.md"), "### P8 — The suites and examples typecheck\n");
    writeFileSync(join(root, "tests/behavior.test.ts"), "");
    writeFileSync(join(root, "tsconfig.tests.json"), "{}\n");
    writeFileSync(join(root, "docs/red-proof.md"), "Ill-typed test and example probes independently fail the compiler fence.\n");
    writeFileSync(join(root, "tests/spec-witnesses.ts"), [
      `export const SUPPLEMENTARY_WITNESSES = ${JSON.stringify([
        { kind: "static", id: "P8", path: "tsconfig.tests.json", command: "pnpm check", why: "The compiler fence runs." },
      ])};`,
      "export const SPEC_GAPS = [];",
      "export const INTEGRATION_ONLY = [];",
    ].join("\n"));
    const p8Proof = {
      witness: "static:tsconfig.tests.json", command: "pnpm check", why: "Both tests and examples compile.",
      red: { change: "Add an ill-typed test and then an example.", failure: "Each fails with TS2322.", reference: "docs/red-proof.md" },
    };
    const writeP8 = (proofs: readonly SpecProof[]): void => {
      writeFileSync(join(root, "tests/spec-judgments.ts"), `export const SPEC_JUDGMENTS = ${JSON.stringify([
        { id: "P8", requires: ["static"], why: "The compiler fence holds the requirement.", proofs },
      ])};\n`);
    };
    writeP8([p8Proof]);
    const initial = seedBaseline(root);
    assert.equal(initial.status, 0, initial.error);
    const path = join(root, "docs/spec-conformance.lock");
    const baseline = readFileSync(path, "utf8");
    const { red, ...withoutRed } = p8Proof;
    writeP8([withoutRed]);

    const report = run(root);
    assert.notEqual(report.status, 0, report.output);
    assert.match(`${report.output}${report.error}`, /REGRESSED P8.*red proof/);
    const gate = runRatchetGate(root);
    assert.notEqual(gate.status, 0, gate.output);
    assert.match(gate.output, /REGRESSED P8/);
    const writer = run(root, "--write");
    assert.notEqual(writer.status, 0, writer.output);
    assert.match(`${writer.output}${writer.error}`, /REGRESSED P8/);
    assert.equal(readFileSync(path, "utf8"), baseline);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("new passing proof advances the baseline without lowering required scope", () => {
  const root = fixture();
  try {
    seedBaseline(root);
    judge(root, ["runtime"], [proof]);
    const report = run(root);
    assert.equal(report.status, 0, report.error);
    assert.match(`${report.output}${report.error}`, /ADVANCED A999/);
    const writer = run(root, "--write");
    assert.equal(writer.status, 0, writer.error);
    assert.match(`${writer.output}${writer.error}`, /ADVANCED A999/);
    const gate = runRatchetGate(root);
    assert.equal(gate.status, 0, gate.output);
    judge(root, ["runtime"], []);
    const lost = run(root);
    assert.notEqual(lost.status, 0, lost.output);
    assert.match(`${lost.output}${lost.error}`, /REGRESSED A999.*passing proof/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a clause outside the stage order cannot silently lose an executable witness", () => {
  const root = fixture();
  try {
    judge(root, ["portable", "review"], []);
    writeFileSync(join(root, "docs/review.md"), "The architectural portion remains a review obligation.\n");
    writeFileSync(join(root, "tests/spec-witnesses.ts"), [
      `export const SUPPLEMENTARY_WITNESSES = ${JSON.stringify([
        { kind: "review", id: "A999", document: "docs/review.md", why: "The architecture needs review." },
      ])};`,
      "export const SPEC_GAPS = [];",
      "export const INTEGRATION_ONLY = [];",
    ].join("\n"));
    seedBaseline(root);
    writeFileSync(join(root, "tests/behavior.test.ts"), "");
    const legacy = runRatchetGate(root, "every spec has");
    assert.equal(legacy.status, 0, legacy.output);
    const report = run(root);
    assert.notEqual(report.status, 0, report.output);
    assert.match(`${report.output}${report.error}`, /REGRESSED A999.*executable witness/);
    assert.match(report.output, /A999\s+outside/);
    const writer = run(root, "--write");
    assert.notEqual(writer.status, 0, writer.output);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("replacing a runtime witness with portable evidence fails even when the stage stays unchanged", () => {
  const root = fixture();
  try {
    const runtime = "packages/cloudflare/test/behavior.test.ts";
    writeFileSync(join(root, runtime), readFileSync(join(root, "tests/behavior.test.ts")));
    writeFileSync(join(root, "tests/behavior.test.ts"), "");
    judge(root, ["runtime", "static"], [{ ...proof, witness: proof.witness.replace("tests/behavior.test.ts", runtime) }]);
    seedBaseline(root);
    writeFileSync(join(root, "tests/behavior.test.ts"), readFileSync(join(root, runtime)));
    writeFileSync(join(root, runtime), "");
    judge(root, ["runtime", "static"], [proof]);
    const report = run(root);
    assert.notEqual(report.status, 0, report.output);
    assert.match(`${report.output}${report.error}`, /REGRESSED A999.*runtime/);
    assert.match(report.output, /A999\s+2/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an explicit classification correction differs from an advance and cannot be reused for later proof loss", () => {
  const root = fixture();
  try {
    writeFileSync(join(root, "docs/red-proof.md"), "Removing the refusal makes the named test fail.\n");
    const full = { ...proof, red: { change: "Remove the refusal.", failure: "The assertion fails.", reference: "docs/red-proof.md" } };
    judge(root, ["portable"], [full]);
    seedBaseline(root);
    judge(root, ["runtime"], [full]);
    const unreviewed = run(root);
    assert.notEqual(unreviewed.status, 0, unreviewed.output);
    assert.match(`${unreviewed.output}${unreviewed.error}`, /UNREVIEWED A999/);
    declareChange(root, "correction", unreviewed);
    const corrected = run(root);
    assert.equal(corrected.status, 0, corrected.error);
    assert.match(`${corrected.output}${corrected.error}`, /CORRECTED A999/);
    assert.doesNotMatch(`${corrected.output}${corrected.error}`, /ADVANCED A999/);
    assert.equal(run(root, "--write").status, 0);
    assert.equal(runRatchetGate(root).status, 0);

    judge(root, ["runtime"], [proof]);
    const laterLoss = run(root);
    assert.notEqual(laterLoss.status, 0, laterLoss.output);
    assert.match(`${laterLoss.output}${laterLoss.error}`, /REGRESSED A999.*red proof/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a retired clause needs an explicit record and its ID cannot be reused", () => {
  const root = fixture();
  try {
    seedBaseline(root);
    writeFileSync(join(root, "specs/target.md"), "");
    writeFileSync(join(root, "tests/behavior.test.ts"), "");
    writeFileSync(join(root, "tests/spec-judgments.ts"), "export const SPEC_JUDGMENTS = [];\n");
    const gone = run(root);
    assert.notEqual(gone.status, 0, gone.output);
    declareChange(root, "retirement", gone);
    const retired = run(root, "--write");
    assert.equal(retired.status, 0, retired.error);
    assert.match(`${retired.output}${retired.error}`, /RETIRED A999/);

    writeFileSync(join(root, "tests/spec-transitions.ts"), "export const SPEC_TRANSITIONS = [];\n");
    writeFileSync(join(root, "specs/target.md"), "### A999 — A new requirement stealing an old ID\n");
    const reused = run(root);
    assert.notEqual(reused.status, 0, reused.output);
    assert.match(`${reused.output}${reused.error}`, /retired ID A999/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an equivalent witness replacement is explicit and preserves evidence scope", () => {
  const root = fixture();
  try {
    seedBaseline(root);
    writeFileSync(join(root, "tests/behavior.test.ts"), [
      "test(", JSON.stringify("[A999] observes the same behavior with a clearer assertion"), ", () => {});\n",
    ].join(""));
    const removed = run(root);
    assert.notEqual(removed.status, 0, removed.output);
    declareChange(root, "replacement", removed);
    const replacement = run(root, "--write");
    assert.equal(replacement.status, 0, replacement.error);
    assert.match(`${replacement.output}${replacement.error}`, /REPLACED A999/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a replacement or correction declaration cannot excuse a lost runtime witness", () => {
  const root = fixture();
  try {
    const runtime = "packages/cloudflare/test/behavior.test.ts";
    writeFileSync(join(root, runtime), readFileSync(join(root, "tests/behavior.test.ts")));
    seedBaseline(root);
    writeFileSync(join(root, runtime), "");
    for (const kind of ["replacement", "correction"]) {
      writeFileSync(join(root, "tests/spec-transitions.ts"), "export const SPEC_TRANSITIONS = [];\n");
      const removed = run(root);
      declareChange(root, kind, removed);
      const report = run(root);
      assert.notEqual(report.status, 0, report.output);
      assert.match(`${report.output}${report.error}`, /REGRESSED A999.*runtime/);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a deliberate contract revision is distinct from a correction and is bound to the reviewed result", () => {
  const root = fixture();
  try {
    seedBaseline(root);
    writeFileSync(join(root, "specs/target.md"), "### A999 — An adopted contract\n\nThe requirement is deliberately limited to portable semantics.\n");
    judge(root, ["portable"], [proof]);
    const changed = run(root);
    declareChange(root, "revision", changed);
    const revised = run(root);
    assert.equal(revised.status, 0, revised.error);
    assert.match(`${revised.output}${revised.error}`, /REVISED A999/);
    assert.doesNotMatch(`${revised.output}${revised.error}`, /CORRECTED A999/);

    judge(root, ["static"], [proof]);
    const unreviewed = run(root, "--write");
    assert.notEqual(unreviewed.status, 0, unreviewed.output);
    assert.match(unreviewed.error, /transition does not match/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a missing baseline fails the gate and cannot be regenerated over an unknown past", () => {
  const root = fixture();
  try {
    const writer = run(root, "--write");
    assert.notEqual(writer.status, 0, writer.output);
    assert.match(writer.error, /baseline is missing/);
    const gate = runRatchetGate(root);
    assert.notEqual(gate.status, 0, gate.output);
    assert.match(gate.output, /baseline is missing/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("proof property order does not change an evidence assessment", () => {
  const root = fixture();
  try {
    judge(root, ["portable"], [proof]);
    seedBaseline(root);
    judge(root, ["portable"], [{ why: proof.why, command: proof.command, witness: proof.witness }]);
    const report = run(root);
    assert.equal(report.status, 0, report.error);
    assert.doesNotMatch(report.error, /UPDATED|ADVANCED|REGRESSED/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("new unmet requirements remain legal alongside the evidence ratchet", () => {
  const root = fixture();
  try {
    seedBaseline(root);
    writeFileSync(join(root, "specs/target.md"), "### A999 — An adopted contract\n\n### A1000 — An adopted unmet target\n");
    writeFileSync(join(root, "tests/spec-witnesses.ts"), [
      "export const SUPPLEMENTARY_WITNESSES = [];",
      "export const INTEGRATION_ONLY = [];",
      `export const SPEC_GAPS = ${JSON.stringify([{ id: "A1000", why: "The full target is adopted; implementation and evidence are owed." }])};`,
    ].join("\n"));
    const report = run(root, "--write");
    assert.equal(report.status, 0, report.error);
    assert.match(report.output, /A1000\s+0/);
    assert.match(report.error, /NEW A1000/);
    const witnessGate = runRatchetGate(root, "every spec has");
    assert.equal(witnessGate.status, 0, witnessGate.output);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("malformed baselines fail closed and the writer preserves their contents", () => {
  const root = fixture();
  try {
    seedBaseline(root);
    const path = join(root, "docs/spec-conformance.lock");
    const valid = parseSpecBaseline(JSON.parse(readFileSync(path, "utf8")));
    const first = valid.clauses[0];
    assert.ok(first);
    const cases = [
      { value: { version: 99, clauses: [] }, complaint: /baseline: unsupported version/ },
      { value: { version: 1, clauses: [{ ...first, proofs: {} }] }, complaint: /baseline: expected an array/ },
      { value: { version: 1, clauses: [first, first] }, complaint: /baseline: duplicate spec ID/ },
    ];
    for (const { value, complaint } of cases) {
      const malformed = JSON.stringify(value);
      writeFileSync(path, malformed);
      const result = run(root, "--write");
      assert.notEqual(result.status, 0, result.output);
      assert.match(result.error, complaint);
      assert.equal(readFileSync(path, "utf8"), malformed);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("stage 1 requires a witnessed expected failure, selects its suite, and forces promotion on success", () => {
  const root = fixture();
  try {
    const title = "[A999] observes the behavior";
    const writeWitness = (kind: "expectedFailure" | "test", actual: string): void => {
      writeFileSync(join(root, "tests/behavior.test.ts"), [
        'import assert from "node:assert/strict";',
        'import test from "node:test";',
        'import { expectedFailure } from "./expected-failure.ts";',
        kind, "(", JSON.stringify(title), ", () => ",
        kind === "expectedFailure" ? "() => " : "",
        `assert.equal(${JSON.stringify(actual)}, "required"));\n`,
      ].join(""));
    };
    writeWitness("expectedFailure", "actual");
    judge(root, ["portable"], []);
    const unverified = run(root);
    assert.equal(unverified.status, 0, unverified.error);
    assert.match(unverified.output, /A999\s+unverified/);
    const failedAssertion = runWitnessSuite(root);
    assert.equal(failedAssertion.status, 0, failedAssertion.output);

    judge(root, ["portable"], [{ ...proof, outcome: "expected-failure" }]);
    const observed = run(root);
    assert.equal(observed.status, 0, observed.error);
    assert.match(observed.output, /A999\s+1/);
    assert.match(observed.output, /expected failure/);
    seedBaseline(root);
    judge(root, ["portable"], []);
    const forgotten = run(root, "--write");
    assert.notEqual(forgotten.status, 0, forgotten.output);
    assert.match(`${forgotten.output}${forgotten.error}`, /REGRESSED A999.*expected-failure proof/);
    judge(root, ["portable"], [{ ...proof, outcome: "expected-failure" }]);
    const selected = spawnSync(process.execPath, ["bin/spec-suite", "smoke"], { cwd: root, encoding: "utf8" });
    assert.equal(selected.status, 0, selected.stderr);
    assert.match(selected.stdout, /tests\/behavior\.test\.ts/);

    writeWitness("expectedFailure", "required");
    const unexpected = runWitnessSuite(root);
    assert.notEqual(unexpected.status, 0, unexpected.output);
    assert.match(unexpected.output, /unexpectedly passed.*promote/);

    writeWitness("test", "required");
    judge(root, ["portable"], [proof]);
    const promoted = run(root, "--write");
    assert.equal(promoted.status, 0, promoted.error);
    assert.match(promoted.output, /A999\s+2/);
    assert.match(promoted.error, /ADVANCED A999/);

    writeWitness("expectedFailure", "actual");
    judge(root, ["portable"], [{ ...proof, outcome: "expected-failure" }]);
    const weakened = run(root, "--write");
    assert.notEqual(weakened.status, 0, weakened.output);
    assert.match(`${weakened.output}${weakened.error}`, /REGRESSED A999/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("expected-failure proof must match the runner mode and a required scope", () => {
  const root = fixture();
  try {
    const title = "[A999] observes the behavior";
    const source = ["expectedFailure(", JSON.stringify(title), ", () => () => {});\n"].join("");
    writeFileSync(join(root, "tests/behavior.test.ts"), source);
    judge(root, ["portable"], [proof]);
    const passingClaim = run(root);
    assert.notEqual(passingClaim.status, 0, passingClaim.output);
    assert.match(passingClaim.error, /proof outcome does not match/);

    judge(root, ["runtime"], [{ ...proof, outcome: "expected-failure" }]);
    const wrongScope = run(root);
    assert.notEqual(wrongScope.status, 0, wrongScope.output);
    assert.match(wrongScope.error, /outside the required evidence scopes/);

    writeFileSync(join(root, "tests/behavior.test.ts"), ["test(", JSON.stringify(title), ", () => {});\n"].join(""));
    judge(root, ["portable"], [{ ...proof, outcome: "expected-failure" }]);
    const ordinary = run(root);
    assert.notEqual(ordinary.status, 0, ordinary.output);
    assert.match(ordinary.error, /proof outcome does not match/);

    writeFileSync(join(root, "tests/spec-judgments.ts"), `export const SPEC_JUDGMENTS = ${JSON.stringify([
      { id: "A999", requires: ["portable"], why: "Portable behavior", proofs: [{ ...proof, outcome: "typo" }] },
    ])};\n`);
    const invalid = run(root);
    assert.notEqual(invalid.status, 0, invalid.output);
    assert.match(invalid.error, /invalid proof outcome/);

    writeFileSync(join(root, "tests/behavior.test.ts"), "");
    writeFileSync(join(root, "packages/cloudflare/test/expected.test.ts"), source);
    judge(root, ["runtime"], [{ ...proof,
      witness: "test:packages/cloudflare/test/expected.test.ts:[A999] observes the behavior", outcome: "expected-failure",
    }]);
    const wrongRunner = run(root);
    assert.notEqual(wrongRunner.status, 0, wrongRunner.output);
    assert.match(wrongRunner.error, /expectedFailure requires the portable Node runner/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a new counterexample cannot silently lower an already passing conformance stage", () => {
  const root = fixture();
  try {
    writeFileSync(join(root, "docs/red-proof.md"), "The original assertion was proven red.\n");
    const passing = { ...proof, red: { change: "Remove the refusal.", failure: "The assertion fails.", reference: "docs/red-proof.md" } };
    judge(root, ["portable"], [passing]);
    seedBaseline(root);
    const title = "[A999] the additional case satisfies the requirement";
    writeFileSync(join(root, "tests/counterexample.test.ts"), [
      "expectedFailure(", JSON.stringify(title), ", () => () => {});\n",
    ].join(""));
    judge(root, ["portable"], [passing, {
      ...proof, witness: `test:tests/counterexample.test.ts:${title}`, outcome: "expected-failure",
      why: "A newly observed case disproves the previous whole-clause assessment.",
    }]);
    const report = run(root);
    assert.notEqual(report.status, 0, report.output);
    assert.match(`${report.output}${report.error}`, /REGRESSED A999.*stage 3.*1/);
    declareChange(root, "correction", report);
    const reviewed = run(root, "--write");
    assert.equal(reviewed.status, 0, reviewed.error);
    assert.match(reviewed.error, /CORRECTED A999/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("wrapping an unverified ordinary witness as an expected failure cannot lower the assertion bar", () => {
  const root = fixture();
  try {
    const title = "[A999] observes the behavior";
    writeFileSync(join(root, "tests/behavior.test.ts"), [
      'import test from "node:test";', 'import assert from "node:assert/strict";',
      "test(", JSON.stringify(title), ', () => assert.equal("required", "required"));\n',
    ].join(""));
    judge(root, ["portable"], []);
    seedBaseline(root);
    writeFileSync(join(root, "tests/behavior.test.ts"), [
      'import { expectedFailure } from "./expected-failure.ts";', 'import assert from "node:assert/strict";',
      "expectedFailure(", JSON.stringify(title), ', () => () => assert.equal("actual", "required"));\n',
    ].join(""));
    judge(root, ["portable"], [{ ...proof, outcome: "expected-failure" }]);
    const executed = runWitnessSuite(root);
    assert.equal(executed.status, 0, executed.output);
    const wrapped = run(root);
    assert.notEqual(wrapped.status, 0, wrapped.output);
    assert.match(`${wrapped.output}${wrapped.error}`, /REGRESSED A999/);
    declareChange(root, "replacement", wrapped);
    const replacement = run(root, "--write");
    assert.notEqual(replacement.status, 0, replacement.output);
    assert.match(`${replacement.output}${replacement.error}`, /ordinary-assertion:portable/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
