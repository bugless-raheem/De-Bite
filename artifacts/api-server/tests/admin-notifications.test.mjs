import assert from "node:assert/strict";
import test from "node:test";
import { isValidIdempotencyKey } from "../src/lib/idempotency.ts";
import { newOrderNotificationData } from "../src/lib/new-order-notification.ts";
import { createSessionToken, requireAdmin } from "../src/lib/admin-auth.ts";

test("validates retry keys without accepting empty or oversized values", () => {
  assert.equal(isValidIdempotencyKey("4c1c3e6e-91de-4e8c-aef7"), true);
  assert.equal(isValidIdempotencyKey(""), false);
  assert.equal(isValidIdempotencyKey("short"), false);
  assert.equal(isValidIdempotencyKey("key with spaces"), false);
  assert.equal(isValidIdempotencyKey("x".repeat(129)), false);
});

test("new-order notifications include order details without payment or contact secrets", () => {
  const notification = newOrderNotificationData({
    id: "DB-ORDER1",
    customerName: "Ada",
    total: 7200,
    status: "received",
  });

  assert.equal(notification.type, "new_order");
  assert.equal(notification.orderId, "DB-ORDER1");
  assert.equal(notification.customerName, "Ada");
  assert.equal(notification.orderTotal, 7200);
  assert.equal(notification.orderStatus, "received");
  assert.match(notification.description, /payment pending/i);
  assert.doesNotMatch(JSON.stringify(notification), /phone|address|paid/i);
});

test("admin authorization denies unauthenticated requests and accepts a valid session", () => {
  process.env.SESSION_SECRET ??= "admin-notification-test-session-secret";
  let statusCode;
  let responseBody;
  const response = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      responseBody = body;
      return this;
    },
  };
  const unauthenticatedRequest = { headers: {} };

  assert.equal(requireAdmin(unauthenticatedRequest, response), false);
  assert.equal(statusCode, 401);
  assert.deepEqual(responseBody, { error: "Admin authentication required" });

  const authenticatedRequest = {
    headers: { cookie: `debite_admin_session=${encodeURIComponent(createSessionToken())}` },
  };
  assert.equal(requireAdmin(authenticatedRequest, response), true);
});
