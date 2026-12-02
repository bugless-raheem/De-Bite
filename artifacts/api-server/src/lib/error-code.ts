export function getErrorCode(error: unknown): string | undefined {
  const visited = new Set<object>();
  let current = error;

  for (let depth = 0; depth < 5; depth += 1) {
    if (
      typeof current !== "object" ||
      current === null ||
      visited.has(current)
    ) {
      return undefined;
    }

    visited.add(current);

    if ("code" in current && typeof current.code === "string") {
      return current.code;
    }

    current = "cause" in current ? current.cause : undefined;
  }

  return undefined;
}

export function isDatabaseConnectionErrorCode(
  code: string | undefined,
): boolean {
  return (
    code === "ERR_INVALID_URL" ||
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "ENOTFOUND" ||
    code === "ETIMEDOUT" ||
    (code !== undefined && /^(08|28|3D)/.test(code))
  );
}
