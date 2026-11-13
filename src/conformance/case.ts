// The case shape shared by every inventory family.

import type { ConformanceWorld } from "./world.ts";

/** A model case reads fixtures and asserts pure model behavior; the runner
 * must not build a coordinator world for it. */
export interface ModelConformanceCase {
  readonly id: string;
  readonly title: string;
  readonly needsWorld: false;
  readonly run: () => Promise<void>;
}

/** A runtime case exercises the public surface, so it gets a fresh world. */
export interface RuntimeConformanceCase {
  readonly id: string;
  readonly title: string;
  readonly needsWorld?: true;
  readonly run: (world: ConformanceWorld) => Promise<void>;
}

export type ConformanceCase = ModelConformanceCase | RuntimeConformanceCase;

export const modelCase = (id: string, title: string, run: () => void): ModelConformanceCase => ({
  id,
  title,
  needsWorld: false,
  run: async () => {
    run();
  },
});

export const runtimeCase = (
  id: string,
  title: string,
  run: (world: ConformanceWorld) => Promise<void>,
): RuntimeConformanceCase => ({ id, title, needsWorld: true, run });
