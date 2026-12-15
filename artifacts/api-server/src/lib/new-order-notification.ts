export function newOrderNotificationData(order: {
  id: string;
  customerName: string;
  total: number;
  status: string;
}) {
  return {
    type: "new_order" as const,
    orderId: order.id,
    title: "New order received",
    description: `${order.customerName} placed a new order. Total: ₦${Number(order.total).toLocaleString("en-NG")}. Status: ${order.status}; payment pending.`,
    customerName: order.customerName,
    orderTotal: order.total,
    orderStatus: order.status,
  };
}
