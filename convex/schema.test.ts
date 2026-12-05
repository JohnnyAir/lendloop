import type { Infer } from 'convex/values';
import { describe, expectTypeOf, test } from 'vitest';
import type { RequestState } from './model/requests.ts';
import type { Category, Condition } from './model/validators.ts';
import type { categoryValidator, conditionValidator, requestStateValidator } from './schema.ts';

describe('schema validators', () => {
  test('given the model types, should store exactly the same shapes', () => {
    expectTypeOf<Infer<typeof categoryValidator>>().toEqualTypeOf<Category>();
    expectTypeOf<Infer<typeof conditionValidator>>().toEqualTypeOf<Condition>();
    // Each must be assignable to the other; `readonly` on the model type does not matter.
    expectTypeOf<Infer<typeof requestStateValidator>>().toExtend<RequestState>();
    expectTypeOf<RequestState>().toExtend<Infer<typeof requestStateValidator>>();
  });
});
