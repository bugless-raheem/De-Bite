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

export type StorageBucketCheckConfig = {
  supabaseUrl?: string;
  serviceRoleKey?: string;
  bucket: string;
};

export type StorageBucketCheckResult =
  | {
      ok: true;
      category: "bucket_accessible" | "bucket_missing";
      bucket: string;
      bucketPresent: boolean;
      projectHostname: string;
      endpoint: string;
    }
  | {
      ok: false;
      category:
        | "missing_configuration"
        | "incorrect_project_configuration"
        | "incorrect_credentials"
        | "credentials_forbidden"
        | "endpoint_not_found"
        | "storage_unavailable"
        | "invalid_response"
        | "storage_api_error";
      bucket: string | null;
      projectHostname: string | null;
      endpoint?: string;
      upstreamStatus?: number;
    };

export function resolveMenuBucketName(configuredBucket: string | undefined): string {
  return configuredBucket?.trim() || "menu-items";
}

export function getSupabaseProjectHostname(supabaseUrl: string | undefined): string | null {
  if (!supabaseUrl) return null;
  try {
    return new URL(supabaseUrl).hostname;
  } catch {
    return null;
  }
}

export async function checkStorageBucketAccess(
  config: StorageBucketCheckConfig | null,
  fetchImpl: typeof fetch = fetch,
): Promise<StorageBucketCheckResult> {
  if (!config || !config.supabaseUrl || !config.serviceRoleKey) {
    return {
      ok: false,
      category: "missing_configuration",
      bucket: config?.bucket ?? null,
      projectHostname: getSupabaseProjectHostname(config?.supabaseUrl),
    };
  }

  let projectUrl: URL;
  try {
    projectUrl = new URL(config.supabaseUrl);
  } catch {
    return {
      ok: false,
      category: "incorrect_project_configuration",
      bucket: config.bucket,
      projectHostname: null,
    };
  }

  if (
    !["https:", "http:"].includes(projectUrl.protocol) ||
    projectUrl.pathname !== "/" ||
    projectUrl.search ||
    projectUrl.hash
  ) {
    return {
      ok: false,
      category: "incorrect_project_configuration",
      bucket: config.bucket,
      projectHostname: projectUrl.hostname || null,
    };
  }

  const endpoint = `${projectUrl.origin}/storage/v1/bucket`;
  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${config.serviceRoleKey}`,
        apikey: config.serviceRoleKey,
        Accept: "application/json",
      },
    });
  } catch {
    return {
      ok: false,
      category: "storage_unavailable",
      bucket: config.bucket,
      projectHostname: projectUrl.hostname,
      endpoint,
    };
  }

  if (!response.ok) {
    const category =
      response.status === 401
        ? "incorrect_credentials"
        : response.status === 403
          ? "credentials_forbidden"
          : response.status === 404
            ? "endpoint_not_found"
            : "storage_api_error";
    return {
      ok: false,
      category,
      bucket: config.bucket,
      projectHostname: projectUrl.hostname,
      endpoint,
      upstreamStatus: response.status,
    };
  }

  let buckets: unknown;
  try {
    buckets = await response.json();
  } catch {
    return {
      ok: false,
      category: "invalid_response",
      bucket: config.bucket,
      projectHostname: projectUrl.hostname,
      endpoint,
      upstreamStatus: response.status,
    };
  }

  if (!Array.isArray(buckets)) {
    return {
      ok: false,
      category: "invalid_response",
      bucket: config.bucket,
      projectHostname: projectUrl.hostname,
      endpoint,
      upstreamStatus: response.status,
    };
  }

  const bucketPresent = buckets.some(
    (bucket) =>
      typeof bucket === "object" &&
      bucket !== null &&
      "name" in bucket &&
      bucket.name === config.bucket,
  );
  return {
    ok: true,
    category: bucketPresent ? "bucket_accessible" : "bucket_missing",
    bucket: config.bucket,
    bucketPresent,
    projectHostname: projectUrl.hostname,
    endpoint,
  };
}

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
