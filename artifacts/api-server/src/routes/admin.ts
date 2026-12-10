import { Router, type IRouter } from "express";
import {
  AdminLoginBody,
  AdminLoginResponse,
  GetAdminSessionResponse,
  ListAdminOrdersResponse,
  ListAdminOrdersResponseItem,
  UpdateAdminOrderStatusBody,
} from "@workspace/api-zod";
import { desc, eq } from "drizzle-orm";
import { db, menuItemsTable, ordersTable } from "@workspace/db";
import { supabaseServiceRequest } from "../lib/supabase";
import { ADMIN_COOKIE, SESSION_TTL_SECONDS, createSessionToken, hasAdminSession, requireAdmin, sameSecret } from "../lib/admin-auth";

const router: IRouter = Router();
const adminStatuses = ["received", "preparing", "out_for_delivery", "delivered", "cancelled"] as const;

type AdminStatus = (typeof adminStatuses)[number];
type SupabaseOrderRow = {
  id: string | number;
  customer_name: string;
  phone: string;
  order_type: string;
  total: number | string;
  status: string;
  created_at?: string | null;
};
type SupabaseOrderItemRow = {
  order_id: string | number;
  item_name: string;
  quantity: number | string;
  customizations: unknown;
};


function normalizeStatus(status: string): AdminStatus | null {
  return adminStatuses.includes(status as AdminStatus) ? (status as AdminStatus) : null;
}

function toAdminStatus(status: string): AdminStatus {
  // Keep 'cancelled' intact so cancelled orders still pass ListAdminOrdersResponse parsing
  // instead of breaking the whole admin orders list.
  if (status === "cancelled") return "cancelled";
  if (status === "confirmed" || status === "ready" || status === "preparing") return "preparing";
  if (status === "out_for_delivery") return "out_for_delivery";
  if (status === "completed" || status === "delivered") return "delivered";
  return "received";
}

function normalizeCustomizations(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

async function readLocalAdminOrders() {
  const orders = await db.select().from(ordersTable).orderBy(desc(ordersTable.createdAt));
  return orders.map((order) => ({
    orderId: order.id,
    customerName: order.customerName,
    phone: order.phone,
    orderType: order.orderType,
    total: Number(order.total),
    status: toAdminStatus(order.status),
    createdAt: order.createdAt.toISOString(),
    items: order.lines.map((line) => ({
      itemName: line.name,
      quantity: Number(line.quantity),
      customizations: normalizeCustomizations(line.customizations),
    })),
  }));
}

async function readAdminOrders() {
  const [orders, items, localOrders] = await Promise.all([
    supabaseServiceRequest<SupabaseOrderRow[]>(
      "orders?select=id,customer_name,phone,order_type,total,status,created_at&order=created_at.desc",
    ),
    supabaseServiceRequest<SupabaseOrderItemRow[]>(
      "order_items?select=order_id,item_name,quantity,customizations",
    ),
    readLocalAdminOrders(),
  ]);

  const itemsByOrder = new Map<string, SupabaseOrderItemRow[]>();
  for (const item of items) {
    const key = String(item.order_id);
    const existing = itemsByOrder.get(key) ?? [];
    existing.push(item);
    itemsByOrder.set(key, existing);
  }

  const supabaseOrders = orders.map((order) => ({
    orderId: String(order.id),
    customerName: order.customer_name,
    phone: order.phone,
    orderType: order.order_type,
    total: Number(order.total),
    status: order.status,
    createdAt: order.created_at ?? null,
    items: (itemsByOrder.get(String(order.id)) ?? []).map((item) => ({
      itemName: item.item_name,
      quantity: Number(item.quantity),
      customizations: normalizeCustomizations(item.customizations),
    })),
  }));

  return [...supabaseOrders, ...localOrders].sort((a, b) => {
    const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
    const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;
    return bTime - aTime;
  });
}

router.post("/admin/login", async (req, res): Promise<void> => {
  const adminPassword = process.env.ADMIN_PASSWORD?.trim();
  if (!adminPassword) {
    res.status(503).json({ error: "Admin authentication is not configured" });
    return;
  }
  const parsed = AdminLoginBody.safeParse(req.body);
  if (!parsed.success || !sameSecret(parsed.data.password, adminPassword)) {
    res.status(401).json({ error: "Incorrect password" });
    return;
  }

  res.setHeader(
    "Set-Cookie",
    `${ADMIN_COOKIE}=${encodeURIComponent(createSessionToken())}; Max-Age=${SESSION_TTL_SECONDS}; Path=/api; HttpOnly; SameSite=Lax${process.env.NODE_ENV === "production" ? "; Secure" : ""}`,
  );
  res.json(AdminLoginResponse.parse({ authenticated: true }));
});

router.get("/admin/session", (req, res): void => {
  res.json(GetAdminSessionResponse.parse({ authenticated: hasAdminSession(req) }));
});

router.get("/admin/orders", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const orders = await readAdminOrders();
  res.json(ListAdminOrdersResponse.parse(orders));
});

router.patch("/admin/orders/:orderId/status", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;

  const orderId = Array.isArray(req.params.orderId) ? req.params.orderId[0] : req.params.orderId;
  const parsed = UpdateAdminOrderStatusBody.safeParse(req.body);
  if (!orderId || !parsed.success || !normalizeStatus(parsed.data.status)) {
    res.status(400).json({ error: "Invalid admin order status request" });
    return;
  }

  const updated = await supabaseServiceRequest<SupabaseOrderRow[]>(
    `orders?id=eq.${encodeURIComponent(orderId)}`,
    {
      method: "PATCH",
      prefer: "return=representation",
      body: JSON.stringify({ status: parsed.data.status }),
    },
  );
  if (!updated.length) {
    const localStatus = parsed.data.status === "delivered" ? "completed" : parsed.data.status;
    const [localOrder] = await db
      .update(ordersTable)
      .set({ status: localStatus })
      .where(eq(ordersTable.id, orderId))
      .returning();
    if (!localOrder) {
      res.status(404).json({ error: "Order not found" });
      return;
    }
  }

  const order = (await readAdminOrders()).find((candidate) => candidate.orderId === String(orderId));
  if (!order) {
    res.status(404).json({ error: "Order not found" });
    return;
  }

  res.json(ListAdminOrdersResponseItem.parse(order));
});

type AnalyticsOrder = {
  id: string | number;
  total: number | string;
  status: string;
  created_at?: string | null;
  payment_confirmed?: boolean | null;
  paymentConfirmed?: boolean | null;
};

type AnalyticsItem = {
  order_id?: string | number;
  item_name?: string;
  name?: string;
  quantity?: number | string;
  unit_price?: number | string;
  price?: number | string;
  image?: string | null;
};

function dateStartForPeriod(period: string, now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === "7d") start.setDate(start.getDate() - 6);
  else if (period === "30d") start.setDate(start.getDate() - 29);
  else if (period === "month") start.setDate(1);
  else if (period === "today") {}
  else return null;
  return start;
}

function isPaidSupabaseOrder(order: AnalyticsOrder) {
  if (typeof order.payment_confirmed === "boolean") return order.payment_confirmed;
  if (typeof order.paymentConfirmed === "boolean") return order.paymentConfirmed;
  return false;
}

router.get("/admin/analytics", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const period = String(req.query.period ?? "all");
  const start = dateStartForPeriod(period);

  const [localOrders, supabaseOrders, supabaseItems, menuItems] = await Promise.all([
    db.select().from(ordersTable).orderBy(desc(ordersTable.createdAt)),
    supabaseServiceRequest<AnalyticsOrder[]>("orders?select=*"),
    supabaseServiceRequest<AnalyticsItem[]>("order_items?select=*"),
    db.select().from(menuItemsTable),
  ]);

  const allOrders: Array<{ id: string; total: number; status: string; createdAt: Date; paid: boolean }> = [
    ...localOrders.map((order) => ({
      id: order.id,
      total: Number(order.total),
      status: order.status,
      createdAt: order.createdAt,
      paid: order.paymentConfirmed,
    })),
    ...supabaseOrders.map((order) => ({
      id: String(order.id),
      total: Number(order.total),
      status: order.status,
      createdAt: new Date(order.created_at ?? 0),
      paid: isPaidSupabaseOrder(order),
    })),
  ];

  const filtered = allOrders.filter((order) => !start || (order.createdAt >= start && !Number.isNaN(order.createdAt.getTime())));
  const cancelled = filtered.filter((order) => order.status === "cancelled").length;
  const completed = filtered.filter((order) => ["completed", "delivered"].includes(order.status)).length;
  const pending = filtered.filter((order) => ["received", "confirmed", "pending"].includes(order.status)).length;
  const processing = filtered.filter((order) => ["preparing", "ready", "out_for_delivery"].includes(order.status)).length;
  const paid = filtered.filter((order) => order.paid && order.status !== "cancelled");
  const unpaid = filtered.filter((order) => !order.paid && order.status !== "cancelled").length;
  const revenue = paid.reduce((sum, order) => sum + order.total, 0);

  const trend = new Map<string, { revenue: number; orders: number }>();
  for (const order of paid) {
    const key = order.createdAt.toISOString().slice(0, 10);
    const entry = trend.get(key) ?? { revenue: 0, orders: 0 };
    entry.revenue += order.total;
    entry.orders += 1;
    trend.set(key, entry);
  }
  const trends = Array.from(trend.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, values]) => ({ date, ...values }));

  const menuPrice = new Map(menuItems.map((item) => [item.name.toLowerCase(), Number(item.price)]));
  const menuImage = new Map(menuItems.map((item) => [item.name.toLowerCase(), item.image]));
  const best = new Map<string, { name: string; quantity: number; revenue: number }>();

  for (const order of localOrders) {
    if (!order.paymentConfirmed || order.status === "cancelled") continue;
    if (start && (order.createdAt < start || Number.isNaN(order.createdAt.getTime()))) continue;
    for (const line of order.lines) {
      const name = line.name;
      const quantity = Number(line.quantity);
      const entry = best.get(name) ?? { name, quantity: 0, revenue: 0 };
      entry.quantity += quantity;
      entry.revenue += Number(line.unitPrice) * quantity;
      best.set(name, entry);
    }
  }

  const paidSupabaseIds = new Set(
    supabaseOrders.filter((order) => isPaidSupabaseOrder(order) && order.status !== "cancelled").map((order) => String(order.id)),
  );
  for (const item of supabaseItems) {
    const orderId = item.order_id == null ? "" : String(item.order_id);
    if (!paidSupabaseIds.has(orderId)) continue;
    const name = item.item_name ?? item.name;
    if (!name) continue;
    const quantity = Number(item.quantity ?? 0);
    if (!Number.isFinite(quantity) || quantity <= 0) continue;
    const explicitPrice = item.unit_price ?? item.price;
    const revenuePerItem = explicitPrice == null ? (menuPrice.get(name.toLowerCase()) ?? 0) : Number(explicitPrice);
    const entry = best.get(name) ?? { name, quantity: 0, revenue: 0 };
    entry.quantity += quantity;
    entry.revenue += revenuePerItem * quantity;
    best.set(name, entry);
  }

  const bestSelling = Array.from(best.values())
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 10)
    .map((item) => ({
      ...item,
      image: menuImage.get(item.name.toLowerCase()) ?? null,
    }));

  res.json({
    period,
    revenue,
    totalOrders: filtered.length,
    averageOrderValue: paid.length ? revenue / paid.length : 0,
    completedOrders: completed,
    pendingOrders: pending,
    unpaidOrders: unpaid,
    paidOrders: paid.length,
    processingOrders: processing,
    cancelledOrders: cancelled,
    trends,
    bestSelling,
  });
});

export default router;