import { createHash } from "node:crypto";

export function isValidIdempotencyKey(value: string): boolean {
  return /^[A-Za-z0-9._:-]{8,128}$/.test(value);
}

export function validateIdempotencyKey(value: string | undefined):
  | { ok: true; key: string }
  | { ok: false; error: string } {
  if (!value) {
    return { ok: false, error: "Idempotency-Key header is required" };
  }
  if (!isValidIdempotencyKey(value)) {
    return { ok: false, error: "Invalid Idempotency-Key header" };
  }
  return { ok: true, key: value };
}

export type OrderRequestFingerprintInput = {
  customerName: string;
  phone: string;
  orderType: string;
  address?: string | null;
  lines: Array<{
    itemId: string;
    quantity: number;
    customizations: Record<string, string>;
  }>;
};

export function orderRequestFingerprint(input: OrderRequestFingerprintInput): string {
  const canonicalRequest = {
    customerName: input.customerName,
    phone: input.phone,
    orderType: input.orderType,
    address: input.address ?? null,
    lines: input.lines.map((line) => ({
      itemId: line.itemId,
      quantity: line.quantity,
      customizations: Object.fromEntries(
        Object.entries(line.customizations).sort(([left], [right]) =>
          left < right ? -1 : left > right ? 1 : 0,
        ),
      ),
    })),
  };
  return createHash("sha256").update(JSON.stringify(canonicalRequest)).digest("hex");
}

export class IdempotencyKeyReuseError extends Error {
  constructor() {
    super("Idempotency-Key has already been used for a different order");
    this.name = "IdempotencyKeyReuseError";
  }
}

export function assertOrderRequestMatches(
  existingOrder: OrderRequestFingerprintInput,
  requestFingerprint: string,
): void {
  if (orderRequestFingerprint(existingOrder) !== requestFingerprint) {
    throw new IdempotencyKeyReuseError();
  }
}
