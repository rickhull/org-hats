import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const runWitness = (assertion: string, setup = "") => {
  const root = mkdtempSync(join(tmpdir(), "org-hats-expected-failure-"));
  try {
    const helper = join(ROOT, "tests/expected-failure.ts");
    copyFileSync(helper, join(root, "expected-failure.ts"));
    writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
    writeFileSync(join(root, "witness.test.ts"), [
      'import assert from "node:assert/strict";',
      'import { expectedFailure } from "./expected-failure.ts";',
      'expectedFailure("the desired behavior holds", async () => {',
      setup,
      `return async () => { ${assertion} };`,
      '});',
    ].join("\n"));
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(process.execPath, ["--test", "witness.test.ts"], { cwd: root, env, encoding: "utf8" });
    assert.ifError(result.error);
    return { status: result.status, output: `${result.stdout}${result.stderr}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};

test("an expected-failure witness executes its assertion and rejects an unexpected pass", () => {
  const unmet = runWitness('await Promise.resolve(); assert.equal("actual", "required");');
  assert.equal(unmet.status, 0, unmet.output);
  assert.match(unmet.output, /pass 1/);
  assert.match(unmet.output, /skipped 0/);
  assert.match(unmet.output, /todo 0/);
  assert.match(unmet.output, /the desired behavior holds \(expected failure\)/);

  const met = runWitness('assert.equal("required", "required");');
  assert.notEqual(met.status, 0, met.output);
  assert.match(met.output, /unexpectedly passed.*promote/);
});

test("setup errors and unexpected runtime errors cannot establish an expected failure", () => {
  for (const failure of [
    { setup: 'assert.fail("fixture setup assertion failed");', assertion: 'assert.fail("designated assertion");', message: /fixture setup assertion failed/ },
    { setup: 'throw new TypeError("fixture setup crashed");', assertion: 'assert.fail("designated assertion");', message: /fixture setup crashed/ },
    { setup: "", assertion: 'throw new TypeError("assertion code crashed");', message: /assertion code crashed/ },
  ]) {
    const result = runWitness(failure.assertion, failure.setup);
    assert.notEqual(result.status, 0, result.output);
    assert.match(result.output, failure.message);
  }
});
