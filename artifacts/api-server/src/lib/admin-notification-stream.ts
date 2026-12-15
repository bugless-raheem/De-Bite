import { eq } from "drizzle-orm";
import {
  adminNotificationsTable,
  db,
  pool,
  type AdminNotification,
} from "@workspace/db";
import { getErrorCode } from "./error-code";
import { logger } from "./logger";

const CHANNEL = "debite_admin_notifications";
async function connectPoolClient() {
  return pool.connect();
}
type PoolClient = Awaited<ReturnType<typeof connectPoolClient>>;

export type AdminNotificationEvent =
  | { kind: "created"; notification: AdminNotification }
  | { kind: "changed" }
  | { kind: "reconcile" };

type NotificationSubscriber = (event: AdminNotificationEvent) => void;

const subscribers = new Set<NotificationSubscriber>();
let listenerClient: PoolClient | undefined;
let connecting: Promise<void> | undefined;
let reconnectTimer: NodeJS.Timeout | undefined;
let listenerNeedsSync = false;

function broadcast(event: AdminNotificationEvent) {
  for (const subscriber of subscribers) subscriber(event);
}

function scheduleReconnect() {
  if (!subscribers.size || reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined;
    void ensureListener();
  }, 5_000);
  reconnectTimer.unref();
}

async function handlePayload(payload: string | null | undefined) {
  if (!payload) return;

  let event: unknown;
  try {
    event = JSON.parse(payload);
  } catch {
    logger.warn("Ignoring malformed admin notification event");
    return;
  }

  if (
    typeof event !== "object" ||
    event === null ||
    !("kind" in event)
  ) {
    logger.warn("Ignoring malformed admin notification event");
    return;
  }

  if (event.kind === "changed") {
    broadcast({ kind: "changed" });
    return;
  }
  if (
    event.kind !== "created" ||
    !("notificationId" in event) ||
    typeof event.notificationId !== "number" ||
    !Number.isSafeInteger(event.notificationId)
  ) {
    logger.warn("Ignoring malformed admin notification event");
    return;
  }

  try {
    const [notification] = await db
      .select()
      .from(adminNotificationsTable)
      .where(eq(adminNotificationsTable.id, event.notificationId))
      .limit(1);
    if (notification) broadcast({ kind: "created", notification });
  } catch (error) {
    logger.warn(
      { errorCode: getErrorCode(error) },
      "Could not load a new admin notification",
    );
    broadcast({ kind: "reconcile" });
  }
}

async function ensureListener(): Promise<void> {
  if (listenerClient || connecting) {
    await connecting;
    return;
  }

  connecting = (async () => {
    let client: PoolClient | undefined;
    try {
      client = await pool.connect();
      const activeClient = client;
      let payloadQueue = Promise.resolve();
      activeClient.on("notification", (message) => {
        if (message.channel !== CHANNEL) return;
        payloadQueue = payloadQueue
          .then(() => handlePayload(message.payload))
          .catch((error) => {
            logger.warn(
              { errorCode: getErrorCode(error) },
              "Could not process an admin notification event",
            );
          });
      });
      activeClient.on("error", (error) => {
        if (listenerClient !== activeClient) return;
        listenerClient = undefined;
        listenerNeedsSync = true;
        activeClient.release(true);
        logger.warn(
          { errorCode: getErrorCode(error) },
          "Admin notification listener disconnected",
        );
        scheduleReconnect();
      });
      await activeClient.query(`LISTEN ${CHANNEL}`);
      listenerClient = activeClient;
      if (listenerNeedsSync) {
        listenerNeedsSync = false;
        broadcast({ kind: "reconcile" });
      }
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
      }
    } catch (error) {
      client?.release(true);
      listenerNeedsSync = true;
      logger.warn(
        { errorCode: getErrorCode(error) },
        "Could not connect the admin notification listener",
      );
      scheduleReconnect();
    }
  })();

  try {
    await connecting;
  } finally {
    connecting = undefined;
  }
}

export async function subscribeToAdminNotifications(
  subscriber: NotificationSubscriber,
): Promise<() => void> {
  subscribers.add(subscriber);
  await ensureListener();
  return () => {
    subscribers.delete(subscriber);
  };
}
