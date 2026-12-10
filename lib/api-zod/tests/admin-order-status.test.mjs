import assert from "node:assert/strict";
import test from "node:test";
import {
  ListAdminOrdersResponse,
  UpdateAdminOrderStatusBody,
  UpdateAdminOrderStatusResponse,
} from "../src/generated/api.ts";

const adminStatuses = [
  "received",
  "preparing",
  "out_for_delivery",
  "delivered",
  "completed",
  "cancelled",
];

const adminOrder = {
  orderId: "order-1234",
  customerName: "Customer",
  phone: "08000000000",
  orderType: "pickup",
  total: 2500,
  status: "received",
  createdAt: null,
  items: [],
};

test("admin order responses accept every supported status", () => {
  for (const status of adminStatuses) {
    const order = { ...adminOrder, status };
    assert.deepEqual(ListAdminOrdersResponse.parse([order]), [order]);
    assert.deepEqual(UpdateAdminOrderStatusResponse.parse(order), order);
  }
});

test("admin status updates accept completed without allowing cancellation", () => {
  for (const status of adminStatuses.filter((status) => status !== "cancelled")) {
    assert.deepEqual(UpdateAdminOrderStatusBody.parse({ status }), { status });
  }
  assert.throws(() => UpdateAdminOrderStatusBody.parse({ status: "cancelled" }));
});
