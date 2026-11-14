// Exercise the real witness gate over isolated adopted contracts. The fixture
// needs no installed tooling, Cloudflare runtime, account, or network.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const runGate = (
  gaps: readonly { readonly id: string; readonly why: string }[],
  witnessed = false,
) => {
  const root = mkdtempSync(join(tmpdir(), "org-hats-spec-gaps-"));
  try {
    mkdirSync(join(root, "tests"));
    mkdirSync(join(root, "specs"));
    mkdirSync(join(root, "packages/cloudflare/test"), { recursive: true });
    cpSync(join(ROOT, "src"), join(root, "src"), { recursive: true });
    for (const file of ["specs.test.ts", "spec-index.ts", "spec-runtime.ts"]) {
      copyFileSync(join(ROOT, "tests", file), join(root, "tests", file));
    }
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    writeFileSync(join(root, "specs/target.md"), [
      "# An adopted target",
      "",
      "### A999 — The adopted behavior holds",
      "",
      "The system satisfies the full intended contract.",
      "",
      "*If it breaks:* the caller cannot rely on the contract.",
      "",
    ].join("\n"));
    writeFileSync(join(root, "tests/spec-witnesses.ts"), [
      "export const SUPPLEMENTARY_WITNESSES = [];",
      "export const INTEGRATION_ONLY = [];",
      `export const SPEC_GAPS = ${JSON.stringify(gaps)};`,
      "",
    ].join("\n"));
    if (witnessed) {
      writeFileSync(join(root, "tests/held.test.ts"), [
        "test(", JSON.stringify("[A999] the behavior holds"), ", () => {});\n",
      ].join(""));
    }
    const env: NodeJS.ProcessEnv = { ...process.env, SPEC_REPORT: "" };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, [
      "--test", "--test-name-pattern=every spec has", "tests/specs.test.ts",
    ], { cwd: root, encoding: "utf8", env });
    assert.ifError(result.error);
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test("an adopted clause with an explicit evidence gap passes and reports unmet conformance", () => {
  const gap = runGate([{ id: "A999", why: "The implementation and witness are still owed." }]);
  assert.equal(gap.status, 0, gap.output);
  assert.match(gap.output, /A999\s+0\s+UNMET: The implementation and witness are still owed\./);

  const unexplained = runGate([]);
  assert.notEqual(unexplained.status, 0, unexplained.output);
  assert.match(unexplained.output, /A999: no witness/);
});

test("an evidence gap requires a nonblank reason", () => {
  const result = runGate([{ id: "A999", why: " \n\t " }]);
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /A999: evidence gap needs a reason/);
});

test("an evidence gap names an adopted clause", () => {
  const result = runGate([
    { id: "A999", why: "The implementation and witness are still owed." },
    { id: "A998", why: "This clause does not exist." },
  ]);
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /A998: evidence gap names no spec/);
});

test("an evidence gap has one unambiguous record", () => {
  const result = runGate([
    { id: "A999", why: "The implementation and witness are still owed." },
    { id: "A999", why: "A competing explanation." },
  ]);
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /A999: duplicate evidence gap/);
});

test("a witnessed clause cannot retain an unobserved evidence gap", () => {
  const result = runGate([{ id: "A999", why: "The witness is still owed." }], true);
  assert.notEqual(result.status, 0, result.output);
  assert.match(result.output, /A999: evidence gap has a witness/);
});
