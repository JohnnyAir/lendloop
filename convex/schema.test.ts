import type { Infer } from 'convex/values';
import { describe, expectTypeOf, test } from 'vitest';
import type { payloadValidator } from './automation.ts';
import type { Delivery } from './model/delivery.ts';
import type { NotificationPayload } from './model/notifications.ts';
import type { Availability, RemovalReason, RequestEvent, RequestState } from './model/requests.ts';
import type { Role } from './model/users.ts';
import type { Category, Condition } from './model/validators.ts';
import type {
  categoryValidator,
  conditionValidator,
  deliveryValidator,
  listingValidator,
  literals,
  requestEventValidator,
  requestStateValidator,
  roleValidator,
} from './schema.ts';

describe('schema validators', () => {
  test('given the model types, should store exactly the same shapes', () => {
    expectTypeOf<Infer<typeof categoryValidator>>().toEqualTypeOf<Category>();
    expectTypeOf<Infer<typeof roleValidator>>().toEqualTypeOf<Role>();
    expectTypeOf<Infer<typeof conditionValidator>>().toEqualTypeOf<Condition>();
    expectTypeOf<Infer<ReturnType<typeof literals<Availability>>>>().toEqualTypeOf<Availability>();
    expectTypeOf<
      Extract<Infer<typeof listingValidator>, { status: 'removed' }>['reason']
    >().toEqualTypeOf<RemovalReason>();
    // Each must be assignable to the other; `readonly` on the model type does not matter.
    expectTypeOf<Infer<typeof requestStateValidator>>().toExtend<RequestState>();
    expectTypeOf<RequestState>().toExtend<Infer<typeof requestStateValidator>>();
    expectTypeOf<Infer<typeof requestEventValidator>>().toExtend<RequestEvent>();
    expectTypeOf<RequestEvent>().toExtend<Infer<typeof requestEventValidator>>();
    expectTypeOf<Infer<typeof deliveryValidator>>().toExtend<Delivery>();
    expectTypeOf<Delivery>().toExtend<Infer<typeof deliveryValidator>>();
    expectTypeOf<Infer<typeof payloadValidator>>().toExtend<NotificationPayload>();
    expectTypeOf<NotificationPayload>().toExtend<Infer<typeof payloadValidator>>();
  });
});
