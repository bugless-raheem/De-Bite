import { Router, type IRouter } from "express";
import { and, asc, count, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { adminNotificationsTable, db } from "@workspace/db";
import { hasAdminSession, requireAdmin } from "../lib/admin-auth";
import { AdminNotificationCursor } from "../lib/admin-notification-cursor";
import { subscribeToAdminNotifications, type AdminNotificationEvent } from "../lib/admin-notification-stream";
import { getErrorCode } from "../lib/error-code";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const NOTIFICATION_CHANNEL = "debite_admin_notifications";
const PAGE_SIZE = 20;

function formatNotification(notification: typeof adminNotificationsTable.$inferSelect) {
  return {
    ...notification,
    createdAt: notification.createdAt.toISOString(),
    readAt: notification.readAt?.toISOString() ?? null,
  };
}

router.get("/admin/notifications", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const rawBeforeId = req.query.beforeId;
  const beforeId = typeof rawBeforeId === "string" ? Number(rawBeforeId) : undefined;
  if (
    beforeId !== undefined &&
    (!Number.isSafeInteger(beforeId) || beforeId <= 0)
  ) {
    res.status(400).json({ error: "Invalid notification cursor" });
    return;
  }

  const filters = beforeId === undefined
    ? undefined
    : lt(adminNotificationsTable.id, beforeId);
  const rows = await db
    .select()
    .from(adminNotificationsTable)
    .where(filters)
    .orderBy(desc(adminNotificationsTable.id))
    .limit(PAGE_SIZE + 1);
  const unread = await db
    .select({ value: count() })
    .from(adminNotificationsTable)
    .where(isNull(adminNotificationsTable.readAt));
  const hasMore = rows.length > PAGE_SIZE;
  const notifications = rows.slice(0, PAGE_SIZE);

  res.json({
    notifications: notifications.map(formatNotification),
    unreadCount: unread[0]?.value ?? 0,
    hasMore,
    nextBeforeId: hasMore ? notifications[notifications.length - 1]?.id ?? null : null,
  });
});

router.patch("/admin/notifications/:id/read", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    res.status(400).json({ error: "Invalid notification ID" });
    return;
  }

  const result = await db.transaction(async (transaction) => {
    const [existing] = await transaction
      .select()
      .from(adminNotificationsTable)
      .where(eq(adminNotificationsTable.id, id))
      .limit(1);
    if (!existing) return null;
    if (existing.readAt) return existing;

    const [updated] = await transaction
      .update(adminNotificationsTable)
      .set({ readAt: new Date() })
      .where(and(
        eq(adminNotificationsTable.id, id),
        isNull(adminNotificationsTable.readAt),
      ))
      .returning();
    if (updated) {
      await transaction.execute(sql`
        select pg_notify(${NOTIFICATION_CHANNEL}, ${JSON.stringify({ kind: "changed" })})
      `);
      return updated;
    }

    const [latest] = await transaction
      .select()
      .from(adminNotificationsTable)
      .where(eq(adminNotificationsTable.id, id))
      .limit(1);
    return latest ?? null;
  });

  if (!result) {
    res.status(404).json({ error: "Notification not found" });
    return;
  }
  res.json(formatNotification(result));
});

router.post("/admin/notifications/read-all", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const updated = await db.transaction(async (transaction) => {
    const notifications = await transaction
      .update(adminNotificationsTable)
      .set({ readAt: new Date() })
      .where(isNull(adminNotificationsTable.readAt))
      .returning({ id: adminNotificationsTable.id });
    if (notifications.length) {
      await transaction.execute(sql`
        select pg_notify(${NOTIFICATION_CHANNEL}, ${JSON.stringify({ kind: "changed" })})
      `);
    }
    return notifications;
  });
  res.json({ updated: updated.length });
});

router.get("/admin/notifications/stream", async (req, res): Promise<void> => {
  if (!requireAdmin(req, res)) return;
  const rawLastEventId = req.get("Last-Event-ID");
  const lastEventId = rawLastEventId === undefined
    ? undefined
    : /^\d+$/.test(rawLastEventId) && Number.isSafeInteger(Number(rawLastEventId))
      ? Number(rawLastEventId)
      : null;
  if (lastEventId === null) {
    res.status(400).json({ error: "Invalid notification cursor" });
    return;
  }

  let replaying = true;
  const pendingEvents: AdminNotificationEvent[] = [];
  const cursor = new AdminNotificationCursor(lastEventId ?? undefined);
  let reconciliationRequested = false;
  let closed = false;
  let heartbeat: NodeJS.Timeout | undefined;
  let unsubscribe: (() => void) | undefined;

  const sendEvent = (event: AdminNotificationEvent) => {
    if (closed || res.destroyed) return;
    if (event.kind === "created") {
      if (!cursor.shouldSend(event.notification.id)) return;
      res.write(`id: ${event.notification.id}\n`);
    } else if (event.kind === "reconcile") {
      return;
    }
    res.write(`event: notification\ndata: ${JSON.stringify(event)}\n\n`);
  };
  const cleanup = () => {
    closed = true;
    if (heartbeat) clearInterval(heartbeat);
    unsubscribe?.();
  };
  const flushPendingEvents = () => {
    while (pendingEvents.length) {
      const event = pendingEvents.shift();
      if (event) sendEvent(event);
    }
  };
  const replayMissedNotifications = async () => {
    const missedNotifications = await db
      .select()
      .from(adminNotificationsTable)
      .where(gt(adminNotificationsTable.id, cursor.replayAfterId))
      .orderBy(asc(adminNotificationsTable.id));
    for (const notification of missedNotifications) {
      sendEvent({ kind: "created", notification });
    }
  };
  const reconcile = async () => {
    if (closed) return;
    if (replaying) {
      reconciliationRequested = true;
      return;
    }
    replaying = true;
    try {
      do {
        reconciliationRequested = false;
        await replayMissedNotifications();
        flushPendingEvents();
      } while (reconciliationRequested && !closed);
    } catch (error) {
      logger.warn(
        { errorCode: getErrorCode(error) },
        "Could not reconcile missed admin notifications",
      );
      cleanup();
      if (!res.writableEnded) res.end();
    } finally {
      replaying = false;
    }
  };
  const receiveEvent = (event: AdminNotificationEvent) => {
    if (event.kind === "reconcile") {
      if (replaying) {
        reconciliationRequested = true;
      } else {
        void reconcile();
      }
      return;
    }
    if (replaying) {
      pendingEvents.push(event);
      return;
    }
    sendEvent(event);
  };
  res.on("close", () => {
    cleanup();
  });

  try {
    unsubscribe = await subscribeToAdminNotifications(receiveEvent);
    if (closed) {
      unsubscribe();
      return;
    }
    res.status(200).set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    res.write("retry: 3000\n\n");

    if (lastEventId === undefined) {
      const [latestNotification] = await db
        .select({ id: adminNotificationsTable.id })
        .from(adminNotificationsTable)
        .orderBy(desc(adminNotificationsTable.id))
        .limit(1);
      cursor.setBaseline(latestNotification?.id ?? 0);
    } else {
      await replayMissedNotifications();
    }

    flushPendingEvents();
    while (reconciliationRequested && !closed) {
      reconciliationRequested = false;
      await replayMissedNotifications();
      flushPendingEvents();
    }
    replaying = false;

    heartbeat = setInterval(() => {
      if (!hasAdminSession(req)) {
        cleanup();
        if (!res.writableEnded) res.end();
        return;
      }
      if (!closed && !res.destroyed) res.write(": keepalive\n\n");
    }, 25_000);
    heartbeat.unref();
  } catch (error) {
    cleanup();
    if (res.headersSent) {
      logger.warn(
        { errorCode: getErrorCode(error) },
        "Could not initialize the admin notification stream",
      );
      if (!res.writableEnded) res.end();
      return;
    }
    throw error;
  }
});

export default router;
