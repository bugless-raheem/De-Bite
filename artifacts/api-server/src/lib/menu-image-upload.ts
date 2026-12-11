export const MAX_MENU_IMAGE_BYTES = 5 * 1024 * 1024;

export type MenuImageContentType =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "image/gif";

export type MenuImageUploadConfig = {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucket: string;
};

export type MenuImageUploadResult =
  | { ok: true; imageUrl: string }
  | {
      ok: false;
      stage: "configuration" | "storage_request" | "storage_response";
      status: number;
      message: string;
      upstreamStatus?: number;
    };

export function detectMenuImageContentType(data: Buffer): MenuImageContentType | null {
  if (
    data.length >= 8 &&
    data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  ) {
    return "image/png";
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    data.length >= 6 &&
    (data.subarray(0, 6).toString("ascii") === "GIF87a" ||
      data.subarray(0, 6).toString("ascii") === "GIF89a")
  ) {
    return "image/gif";
  }
  if (
    data.length >= 12 &&
    data.subarray(0, 4).toString("ascii") === "RIFF" &&
    data.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

export function sanitizeStorageError(message: string, secrets: string[] = []): string {
  let sanitized = message;
  for (const secret of secrets) {
    if (secret) sanitized = sanitized.split(secret).join("[redacted]");
  }
  return sanitized
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/(apikey|authorization|service[_ -]?role[_ -]?key)\s*[:=]\s*["']?[^,\s"']+/gi, "$1=[redacted]")
    .replace(/eyJ[a-zA-Z0-9._-]{20,}/g, "[redacted]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 240);
}

function responseMessage(body: string, secrets: string[]): string {
  let message = body;
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      const candidate = record.message ?? record.error ?? record.msg;
      if (typeof candidate === "string") message = candidate;
    }
  } catch {
    // Supabase may return plain text for proxy and gateway errors.
  }
  return sanitizeStorageError(message || "Storage rejected the upload", secrets);
}

function storageFailureStatus(upstreamStatus: number): number {
  if (upstreamStatus === 413) return 413;
  if (upstreamStatus === 400 || upstreamStatus === 415) return 400;
  if ([401, 403, 404, 429].includes(upstreamStatus)) return 503;
  return 502;
}

function storageFailureMessage(upstreamStatus: number): string {
  if (upstreamStatus === 413) return "Image exceeds the Storage upload limit";
  if (upstreamStatus === 400 || upstreamStatus === 415) return "Storage rejected the image";
  if (upstreamStatus === 401 || upstreamStatus === 403) {
    return "Storage credentials or permissions are not configured correctly";
  }
  if (upstreamStatus === 404) return "The configured Storage bucket was not found";
  if (upstreamStatus === 429) return "Image storage is temporarily rate limited";
  return "Image storage is temporarily unavailable";
}

export async function uploadMenuImage(
  config: MenuImageUploadConfig | null,
  fileName: string,
  contentType: MenuImageContentType,
  imageData: Buffer,
  fetchImpl: typeof fetch = fetch,
): Promise<MenuImageUploadResult> {
  if (!config) {
    return {
      ok: false,
      stage: "configuration",
      status: 503,
      message: "Supabase Storage is not configured",
    };
  }

  const extension = contentType === "image/jpeg" ? "jpg" : contentType.split("/")[1];
  const safeName = fileName
    .replace(/[^a-z0-9._-]/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  const path = `${Date.now()}-${safeName || "menu-image"}.${extension}`;
  const objectUrl = `${config.supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/${encodeURIComponent(config.bucket)}/${encodeURIComponent(path)}`;
  const secrets = [config.serviceRoleKey, config.supabaseUrl];

  let response: Response;
  try {
    response = await fetchImpl(objectUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.serviceRoleKey}`,
        apikey: config.serviceRoleKey,
        "Content-Type": contentType,
        "x-upsert": "false",
      },
      body: imageData,
    });
  } catch (error) {
    const detail = sanitizeStorageError(
      error instanceof Error ? error.message : "Storage request failed",
      secrets,
    );
    return {
      ok: false,
      stage: "storage_request",
      status: 502,
      message: detail || "Storage request failed",
    };
  }

  if (!response.ok) {
    let body = "";
    try {
      body = await response.text();
    } catch {
      body = "Could not read Storage error response";
    }
    return {
      ok: false,
      stage: "storage_response",
      status: storageFailureStatus(response.status),
      upstreamStatus: response.status,
      message: responseMessage(body, secrets),
    };
  }

  return {
    ok: true,
    imageUrl: `${config.supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/${encodeURIComponent(config.bucket)}/${encodeURIComponent(path)}`,
  };
}
