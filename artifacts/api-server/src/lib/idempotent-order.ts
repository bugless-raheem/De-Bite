import { assertOrderRequestMatches } from "./idempotency";

export interface IdempotentOrderWriter<TOrder, TOrderValues, TNotification> {
  findByIdempotencyKey(key: string): Promise<TOrder | undefined>;
  insertOrder(values: TOrderValues): Promise<TOrder | undefined>;
  insertNotification(order: TOrder): Promise<TNotification | undefined>;
  publishNotification(notification: TNotification): Promise<void>;
}

export async function persistIdempotentOrder<TOrder, TOrderValues, TNotification>(
  writer: IdempotentOrderWriter<TOrder, TOrderValues, TNotification>,
  request: {
    key: string;
    fingerprint: string;
    orderValues: TOrderValues;
    fingerprintOrder: (order: TOrder) => Parameters<typeof assertOrderRequestMatches>[0];
  },
): Promise<{ order: TOrder; isNew: boolean }> {
  const existingOrder = await writer.findByIdempotencyKey(request.key);
  if (existingOrder) {
    assertOrderRequestMatches(request.fingerprintOrder(existingOrder), request.fingerprint);
    return { order: existingOrder, isNew: false };
  }

  const order = await writer.insertOrder(request.orderValues);
  if (!order) {
    const racedOrder = await writer.findByIdempotencyKey(request.key);
    if (!racedOrder) {
      throw new Error("Order insert conflicted without an idempotency match");
    }
    assertOrderRequestMatches(request.fingerprintOrder(racedOrder), request.fingerprint);
    return { order: racedOrder, isNew: false };
  }

  const notification = await writer.insertNotification(order);
  if (!notification) {
    throw new Error("New order did not create its admin notification");
  }
  await writer.publishNotification(notification);
  return { order, isNew: true };
}
