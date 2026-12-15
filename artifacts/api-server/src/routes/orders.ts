import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { adminNotificationsTable, db, menuItemsTable, ordersTable } from "@workspace/db";
import {
  CancelOrderBody,
  CancelOrderResponse,
  CreateOrderBody,
  CreateOrderResponse,
  ListOrdersResponse,
  TrackOrderBody,
  TrackOrderResponse,
  UpdateOrderPaymentBody,
  UpdateOrderPaymentParams,
  UpdateOrderPaymentResponse,
  UpdateOrderStatusBody,
  UpdateOrderStatusParams,
  UpdateOrderStatusResponse,
} from "@workspace/api-zod";
import { supabaseServiceRequest } from "../lib/supabase";
import { requireAdmin } from "../lib/admin-auth";
import {
  assertOrderRequestMatches,
  IdempotencyKeyReuseError,
  orderRequestFingerprint,
  validateIdempotencyKey,
} from "../lib/idempotency";
import { persistIdempotentOrder } from "../lib/idempotent-order";
import { newOrderNotificationData } from "../lib/new-order-notification";

const router: IRouter = Router();

type SupabaseTrackOrderRow = {
  id: string | number;
  customer_name: string;
  phone: string;
  order_type: string;
  total: number | string;
  status: string;
  created_at?: string | null;
};

type SupabaseTrackOrderItemRow = {
  item_name: string;
  quantity: number | string;
  customizations: unknown;
};

function formatOrder(order: typeof ordersTable.$inferSelect) {
  return {
    id: order.id,
    createdAt: order.createdAt.toISOString(),
    customerName: order.customerName,
    phone: order.phone,
    orderType: order.orderType,
    address: order.address,
    lines: order.lines,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    total: order.total,
    paymentConfirmed: order.paymentConfirmed,
    status: order.status,
  };
}

function normalizeCustomizations(value: unknown): Record<string, string> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, String(entry)]),
    );
  }
  if (typeof value === "string") {
    try {
      return normalizeCustomizations(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return {};
}

function normalizeTrackStatus(status: string) {
  if (status === "delivered") return "completed";
  if (["received", "confirmed", "preparing", "ready", "out_for_delivery", "completed", "cancelled"].includes(status)) {
    return status;
  }
  return "received";
}

const CANCELLABLE_STATUSES = new Set(["received", "confirmed"]);

async function findSupabaseOrderForCancel(orderId: string, phone: string) {
  const [order] = await supabaseServiceRequest<SupabaseTrackOrderRow[]>(
    `orders?select=id,customer_name,phone,order_type,total,status,created_at&id=eq.${encodeURIComponent(orderId)}&phone=eq.${encodeURIComponent(phone)}`,
  );
  return order ?? null;
}

async function findSupabaseOrder(orderId: string, phone: string) {
  const encodedOrderId = encodeURIComponent(orderId);
  const encodedPhone = encodeURIComponent(phone);
  const orders = await supabaseServiceRequest<SupabaseTrackOrderRow[]>(
    `orders?select=id,customer_name,phone,order_type,total,status,created_at&id=eq.${encodedOrderId}&phone=eq.${encodedPhone}`,
  );
  const [order] = orders;
  if (!order) return null;

  const items = await supabaseServiceRequest<SupabaseTrackOrderItemRow[]>(
    `order_items?select=item_name,quantity,customizations&order_id=eq.${encodedOrderId}`,
  );
  const total = Number(order.total);
  return {
    id: String(order.id),
    createdAt: order.created_at ?? new Date().toISOString(),
    customerName: order.customer_name,
    phone: order.phone,
    orderType: order.order_type,
    address: null,
    lines: items.map((item, index) => ({
      itemId: `${order.id}-${index}`,
      name: item.item_name,
      quantity: Number(item.quantity),
      unitPrice: 0,
      customizations: normalizeCustomizations(item.customizations),
    })),
    subtotal: total,
    deliveryFee: 0,
    total,
    paymentConfirmed: false,
    status: normalizeTrackStatus(order.status),
  };
}

router.get("/orders", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const orders = await db
    .select()
    .from(ordersTable)
    .orderBy(desc(ordersTable.createdAt))
    .limit(100);
  res.json(ListOrdersResponse.parse(orders.map(formatOrder)));
});

router.post("/orders", async (req, res): Promise<void> => {
  const keyResult = validateIdempotencyKey(req.get("Idempotency-Key"));
  if (!keyResult.ok) {
    res.status(400).json({ error: keyResult.error });
    return;
  }

  const parsed = CreateOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const idempotencyKey = keyResult.key;
  const requestFingerprint = orderRequestFingerprint(parsed.data);
  const [existingOrder] = await db
    .select()
    .from(ordersTable)
    .where(eq(ordersTable.idempotencyKey, idempotencyKey))
    .limit(1);
  if (existingOrder) {
    try {
      assertOrderRequestMatches(existingOrder, requestFingerprint);
    } catch (error) {
      if (!(error instanceof IdempotencyKeyReuseError)) throw error;
      res.status(409).json({ error: error.message });
      return;
    }
    res.status(200).json(CreateOrderResponse.parse(formatOrder(existingOrder)));
    return;
  }
  const itemIds = Array.from(new Set(parsed.data.lines.map((line) => line.itemId)));
  const menuItems = await db
    .select()
    .from(menuItemsTable)
    .where(inArray(menuItemsTable.id, itemIds));
  const menuById = new Map(menuItems.map((item) => [item.id, item]));

  let serverLines: Array<{
    itemId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    customizations: Record<string, string>;
  }>;
  try {
    serverLines = parsed.data.lines.map((line) => {
      const menuItem = menuById.get(line.itemId);
    if (!menuItem) {
      throw Object.assign(new Error(`Menu item is no longer available: ${line.itemId}`), { status: 409 });
    }
    if (!menuItem.available) {
      throw Object.assign(new Error(`Menu item is currently unavailable: ${menuItem.name}`), { status: 409 });
    }

    let unitPrice = Number(menuItem.price);
    for (const option of menuItem.options) {
      const selected = line.customizations[option.label];
      if (selected !== undefined) {
        if (!option.values.includes(selected)) {
          throw Object.assign(new Error(`Invalid option for ${menuItem.name}: ${option.label}`), { status: 400 });
        }
        unitPrice += Number(option.prices[selected] ?? 0);
      }
    }

      return {
        itemId: menuItem.id,
        name: menuItem.name,
        quantity: line.quantity,
        unitPrice,
        customizations: line.customizations,
      };
    });
  } catch (error) {
    const status = typeof error === "object" && error !== null && "status" in error
      ? Number(error.status)
      : 400;
    res.status(status === 409 ? 409 : 400).json({
      error: error instanceof Error ? error.message : "Invalid menu item",
    });
    return;
  }

  const subtotal = serverLines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const deliveryFee = parsed.data.orderType === "pickup" || subtotal >= 15000 ? 0 : 1000;
  const total = subtotal + deliveryFee;

  const id = `DB-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  let created: { order: typeof ordersTable.$inferSelect; isNew: boolean };
  try {
    created = await db.transaction(async (transaction) => {
      const orderValues = {
        id,
        idempotencyKey,
        customerName: parsed.data.customerName,
        phone: parsed.data.phone,
        orderType: parsed.data.orderType,
        address: parsed.data.address ?? null,
        lines: serverLines,
        subtotal,
        deliveryFee,
        total,
        paymentConfirmed: false,
        status: "received",
      };

      return persistIdempotentOrder(
        {
          findByIdempotencyKey: async (key) => {
            const [order] = await transaction
              .select()
              .from(ordersTable)
              .where(eq(ordersTable.idempotencyKey, key))
              .limit(1);
            return order;
          },
          insertOrder: async (values) => {
            const [order] = await transaction
              .insert(ordersTable)
              .values(values)
              .onConflictDoNothing({ target: ordersTable.idempotencyKey })
              .returning();
            return order;
          },
          insertNotification: async (order) => {
            // Hold the lock through commit so notification IDs follow commit order.
            await transaction.execute(sql`select pg_advisory_xact_lock(1145391689, 1413822036)`);
            const [notification] = await transaction
              .insert(adminNotificationsTable)
              .values(newOrderNotificationData(order))
              .onConflictDoNothing({
                target: [adminNotificationsTable.orderId, adminNotificationsTable.type],
              })
              .returning();
            return notification;
          },
          publishNotification: async (notification) => {
            await transaction.execute(sql`
              select pg_notify(
                'debite_admin_notifications',
                ${JSON.stringify({ kind: "created", notificationId: notification.id })}
              )
            `);
          },
        },
        {
          key: idempotencyKey,
          fingerprint: requestFingerprint,
          orderValues,
          fingerprintOrder: (order) => order,
        },
      );
    });
  } catch (error) {
    if (!(error instanceof IdempotencyKeyReuseError)) throw error;
    res.status(409).json({ error: error.message });
    return;
  }

  const formatted = formatOrder(created.order);
  if (created.isNew) {
    req.log.info({ orderId: created.order.id, total: created.order.total }, "New order created");
  } else {
    req.log.info({ orderId: created.order.id }, "Returned existing order for a retried request");
  }
  res.status(created.isNew ? 201 : 200).json(CreateOrderResponse.parse(formatted));
});

router.post("/orders/track", async (req, res): Promise<void> => {
  const parsed = TrackOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [order] = await db
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.id, parsed.data.orderId), eq(ordersTable.phone, parsed.data.phone)));

  if (order) {
    res.json(TrackOrderResponse.parse(formatOrder(order)));
    return;
  }

  const supabaseOrder = await findSupabaseOrder(parsed.data.orderId, parsed.data.phone);
  if (!supabaseOrder) {
    res.status(404).json({ error: "We could not find an order with those details" });
    return;
  }

  res.json(TrackOrderResponse.parse(supabaseOrder));
});

router.post("/orders/cancel", async (req, res): Promise<void> => {
  const parsed = CancelOrderBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const { orderId, phone } = parsed.data;
  const cancellation = { status: "cancelled" as const };

  const [localOrder] = await db
    .select()
    .from(ordersTable)
    .where(and(eq(ordersTable.id, orderId), eq(ordersTable.phone, phone)));

  if (localOrder) {
    if (!CANCELLABLE_STATUSES.has(localOrder.status)) {
      res.status(409).json({ error: "This order can no longer be cancelled because preparation has started" });
      return;
    }
    const [updated] = await db
      .update(ordersTable)
      .set(cancellation)
      .where(and(eq(ordersTable.id, orderId), eq(ordersTable.phone, phone), inArray(ordersTable.status, [...CANCELLABLE_STATUSES])))
      .returning();
    if (!updated) {
      res.status(409).json({ error: "This order can no longer be cancelled because preparation has started" });
      return;
    }
    req.log.info({ orderId: updated.id, status: updated.status }, "Order cancelled");
    res.json(CancelOrderResponse.parse(formatOrder(updated)));
    return;
  }

  // Order is not in the local database; try Supabase (same source tracking falls back to).
  const supabaseOrder = await findSupabaseOrderForCancel(orderId, phone);
  if (!supabaseOrder) {
    res.status(404).json({ error: "We could not find an order with those details" });
    return;
  }
  if (!CANCELLABLE_STATUSES.has(supabaseOrder.status)) {
    res.status(409).json({ error: "This order can no longer be cancelled because preparation has started" });
    return;
  }

  const updatedRows = await supabaseServiceRequest<SupabaseTrackOrderRow[]>(
    `orders?id=eq.${encodeURIComponent(orderId)}&phone=eq.${encodeURIComponent(phone)}&status=in.(received,confirmed)`,
    {
      method: "PATCH",
      prefer: "return=representation",
      body: JSON.stringify(cancellation),
    },
  );
  if (!updatedRows.length) {
    res.status(409).json({ error: "This order can no longer be cancelled because preparation has started" });
    return;
  }

  const [updated] = updatedRows;
  req.log.info({ orderId: String(updated.id), status: updated.status }, "Supabase order cancelled");
  res.json(
    CancelOrderResponse.parse({
      id: String(updated.id),
      createdAt: updated.created_at ?? new Date().toISOString(),
      customerName: updated.customer_name,
      phone: updated.phone,
      orderType: updated.order_type === "pickup" ? "pickup" : "delivery",
      address: null,
      lines: [],
      subtotal: Number(updated.total),
      deliveryFee: 0,
      total: Number(updated.total),
      paymentConfirmed: false,
      status: "cancelled",
    }),
  );
});

router.patch("/orders/:id/payment", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const params = UpdateOrderPaymentParams.safeParse(req.params);
  const body = UpdateOrderPaymentBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid payment update request" });
    return;
  }

  const [updated] = await db
    .update(ordersTable)
    .set({
      paymentConfirmed: body.data.paymentConfirmed,
      status: body.data.paymentConfirmed ? "confirmed" : "received",
    })
    .where(eq(ordersTable.id, params.data.id))
    .returning();
  if (!updated) {
    const supabaseUpdated = await supabaseServiceRequest<SupabaseTrackOrderRow[]>(
      `orders?id=eq.${encodeURIComponent(params.data.id)}`,
      {
        method: "PATCH",
        prefer: "return=representation",
        body: JSON.stringify({
          payment_confirmed: body.data.paymentConfirmed,
          status: body.data.paymentConfirmed ? "confirmed" : "received",
        }),
      },
    );
    if (!supabaseUpdated.length) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const [order] = supabaseUpdated;
    req.log.info({ orderId: String(order.id), paymentConfirmed: body.data.paymentConfirmed }, "Supabase order payment updated");
    res.json(UpdateOrderPaymentResponse.parse({
      id: String(order.id),
      createdAt: order.created_at ?? new Date().toISOString(),
      customerName: order.customer_name,
      phone: order.phone,
      orderType: order.order_type === "pickup" ? "pickup" : "delivery",
      address: null,
      lines: [],
      subtotal: Number(order.total),
      deliveryFee: 0,
      total: Number(order.total),
      paymentConfirmed: body.data.paymentConfirmed,
      status: body.data.paymentConfirmed ? "confirmed" : "received",
    }));
    return;
  }

  req.log.info({ orderId: updated.id, paymentConfirmed: updated.paymentConfirmed }, "Order payment updated");
  res.json(UpdateOrderPaymentResponse.parse(formatOrder(updated)));
});

router.patch("/orders/:id/status", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const params = UpdateOrderStatusParams.safeParse(req.params);
  const body = UpdateOrderStatusBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({ error: "Invalid order status request" });
    return;
  }

  const [updated] = await db
    .update(ordersTable)
    .set({ status: body.data.status })
    .where(eq(ordersTable.id, params.data.id))
    .returning();
  if (!updated) {
    const supabaseUpdated = await supabaseServiceRequest<SupabaseTrackOrderRow[]>(
      `orders?id=eq.${encodeURIComponent(params.data.id)}`,
      {
        method: "PATCH",
        prefer: "return=representation",
        body: JSON.stringify({ status: body.data.status }),
      },
    );
    if (!supabaseUpdated.length) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
    const [order] = supabaseUpdated;
    req.log.info({ orderId: String(order.id), status: order.status }, "Supabase order status updated");
    res.json(UpdateOrderStatusResponse.parse({
      id: String(order.id),
      createdAt: order.created_at ?? new Date().toISOString(),
      customerName: order.customer_name,
      phone: order.phone,
      orderType: order.order_type === "pickup" ? "pickup" : "delivery",
      address: null,
      lines: [],
      subtotal: Number(order.total),
      deliveryFee: 0,
      total: Number(order.total),
      paymentConfirmed: false,
      status: normalizeTrackStatus(order.status),
    }));
    return;
  }

  req.log.info({ orderId: updated.id, status: updated.status }, "Order status updated");
  res.json(UpdateOrderStatusResponse.parse(formatOrder(updated)));
});

export default router;