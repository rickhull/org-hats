// Node's test runner executes the witness; only its designated assertion may
// fail. Setup errors and unexpected runtime exceptions remain ordinary failures.
import test from "node:test";
import { AssertionError } from "node:assert";

type Assertion = () => void | Promise<void>;

export const expectedFailure = (
  title: string,
  arrange: () => Assertion | Promise<Assertion>,
): void => {
  test(`${title} (expected failure)`, async () => {
    const assertion = await arrange();
    try {
      await assertion();
    } catch (error) {
      if (error instanceof AssertionError) return;
      throw error;
    }
    throw new Error(`Expected-failure witness unexpectedly passed: ${title}; promote its evidence and use an ordinary test`);
  });
};
