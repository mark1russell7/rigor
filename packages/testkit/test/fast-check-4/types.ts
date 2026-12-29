// The types that a user of fast-check 4 sees. Only tsconfig.fast-check-4.json reads this file, with the types of version 4.
// The code of a user of version 4 must compile with no change, so each entry on fast-check has its old types here.

import * as fc from "fast-check";
import { uniformDouble } from "../../src/arbitrary.ts";
import { checkRelations, permutationInvariant, relationProperty, relationPropertyAsync, type RelationCase } from "../../src/metamorphic.ts";
import { runModel, step } from "../../src/model.ts";

/** This type is `true` when the two types are the same. A `void` and a `Promise<void>` are not the same. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

type Numbers = readonly number[];
const lists: fc.Arbitrary<Numbers> = fc.array(uniformDouble({ min: 0, max: 1 }));
const order = permutationInvariant<number, number>();
const size = (values: Numbers): number => values.length;

export const relationsGiveNothing: Same<ReturnType<typeof checkRelations<Numbers, number>>, void> = true;
export const modelGivesNothing: Same<ReturnType<typeof runModel<null, null>>, void> = true;
export const syncProperty: fc.IPropertyWithHooks<[RelationCase<Numbers, Numbers>]> = relationProperty(size, order, lists);
export const asyncProperty: fc.IAsyncPropertyWithHooks<[RelationCase<Numbers, Numbers>]> = relationPropertyAsync(size, order, lists);

/** The parameters of version 4 stay valid for `runModel`. */
export const run = (): void =>
  runModel({ create: () => ({ sut: null, model: null }), steps: fc.constant(step("none", () => {})), check: () => {}, parameters: { verbose: 1, interruptAfterTimeLimit: 100 } });
