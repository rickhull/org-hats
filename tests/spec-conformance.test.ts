import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { EvidenceScope, SpecProof } from "./spec-conformance.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "org-hats-spec-conformance-"));
  for (const dir of ["bin", "docs", "specs", "tests", "packages/cloudflare/test"]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  for (const file of ["bin/spec-conformance", "tests/spec-index.ts", "tests/spec-conformance.ts"]) {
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
    const first = run(root, "--write");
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
