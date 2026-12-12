import assert from "node:assert/strict";
import test from "node:test";
import {
  checkStorageBucketAccess,
  detectMenuImageContentType,
  getSupabaseProjectHostname,
  MAX_MENU_IMAGE_BYTES,
  resolveMenuBucketName,
  sanitizeStorageError,
  uploadMenuImage,
} from "../src/lib/menu-image-upload.ts";

const config = {
  supabaseUrl: "https://project.supabase.co",
  serviceRoleKey: "test-service-role-secret",
  bucket: "menu-items",
};

test("detects JPEG, PNG, WebP, and GIF from image signatures", () => {
  assert.equal(detectMenuImageContentType(Buffer.from([0xff, 0xd8, 0xff, 0x00])), "image/jpeg");
  assert.equal(
    detectMenuImageContentType(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    "image/png",
  );
  assert.equal(
    detectMenuImageContentType(Buffer.from("RIFF0000WEBP")),
    "image/webp",
  );
  assert.equal(detectMenuImageContentType(Buffer.from("GIF89a")), "image/gif");
  assert.equal(detectMenuImageContentType(Buffer.from("not an image")), null);
});

test("preserves the five MiB decoded upload limit", () => {
  assert.equal(MAX_MENU_IMAGE_BYTES, 5 * 1024 * 1024);
});

test("uses a configured bucket and falls back only when it is blank or unset", () => {
  assert.equal(resolveMenuBucketName(" custom-menu "), "custom-menu");
  assert.equal(resolveMenuBucketName(""), "menu-items");
  assert.equal(resolveMenuBucketName(undefined), "menu-items");
  assert.equal(getSupabaseProjectHostname("https://project.supabase.co/"), "project.supabase.co");
  assert.equal(getSupabaseProjectHostname(undefined), null);
  assert.equal(getSupabaseProjectHostname("not a URL"), null);
});

test("uploads bytes with service credentials and the declared image content type", async () => {
  const imageData = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  let requestUrl;
  let requestOptions;
  const result = await uploadMenuImage(
    config,
    "menu dish.png",
    "image/png",
    imageData,
    async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return new Response(null, { status: 200 });
    },
  );

  assert.equal(result.ok, true);
  assert.match(result.imageUrl, /^https:\/\/project\.supabase\.co\/storage\/v1\/object\/public\/menu-items\//);
  const uploadUrl = new URL(requestUrl);
  assert.equal(uploadUrl.origin, "https://project.supabase.co");
  assert.match(uploadUrl.pathname, /^\/storage\/v1\/object\/menu-items\/\d+-menu-dish\.png\.png$/);
  assert.equal(uploadUrl.search, "");
  assert.equal(requestOptions.method, "POST");
  assert.equal(requestOptions.headers["Content-Type"], "image/png");
  assert.equal(requestOptions.headers.apikey, config.serviceRoleKey);
  assert.equal(requestOptions.headers.Authorization, `Bearer ${config.serviceRoleKey}`);
  assert.deepEqual(requestOptions.body, imageData);
});

test("checks Storage buckets with service credentials and reports target membership only", async () => {
  let requestUrl;
  let requestOptions;
  const result = await checkStorageBucketAccess(config, async (url, options) => {
    requestUrl = url;
    requestOptions = options;
    return Response.json([
      { id: "menu-items-id", name: "menu-items" },
      { id: "other-id", name: "private-backups" },
    ]);
  });

  assert.deepEqual(result, {
    ok: true,
    category: "bucket_accessible",
    bucket: "menu-items",
    bucketPresent: true,
    projectHostname: "project.supabase.co",
    endpoint: "https://project.supabase.co/storage/v1/bucket",
  });
  assert.equal(requestUrl, "https://project.supabase.co/storage/v1/bucket");
  assert.equal(requestOptions.method, "GET");
  assert.equal(requestOptions.headers.apikey, config.serviceRoleKey);
  assert.equal(requestOptions.headers.Authorization, `Bearer ${config.serviceRoleKey}`);
  assert.doesNotMatch(JSON.stringify(result), /test-service-role-secret|private-backups/);
});

test("distinguishes a missing bucket from credentials and project configuration failures", async () => {
  const missingBucket = await checkStorageBucketAccess(config, async () =>
    Response.json([{ id: "other-id", name: "other-bucket" }]),
  );
  assert.equal(missingBucket.ok, true);
  assert.equal(missingBucket.category, "bucket_missing");
  assert.equal(missingBucket.bucketPresent, false);

  const rejectedCredentials = await checkStorageBucketAccess(config, async () =>
    new Response("do not expose this body", { status: 401 }),
  );
  assert.equal(rejectedCredentials.ok, false);
  assert.equal(rejectedCredentials.category, "incorrect_credentials");
  assert.equal(rejectedCredentials.upstreamStatus, 401);
  assert.doesNotMatch(JSON.stringify(rejectedCredentials), /test-service-role-secret|do not expose/);

  const forbiddenCredentials = await checkStorageBucketAccess(config, async () =>
    new Response(null, { status: 403 }),
  );
  assert.equal(forbiddenCredentials.ok, false);
  assert.equal(forbiddenCredentials.category, "credentials_forbidden");

  let called = false;
  const badProjectUrl = await checkStorageBucketAccess(
    { ...config, supabaseUrl: "https://project.supabase.co/storage/v1" },
    async () => {
      called = true;
      return Response.json([]);
    },
  );
  assert.equal(badProjectUrl.ok, false);
  assert.equal(badProjectUrl.category, "incorrect_project_configuration");
  assert.equal(called, false);

  const missingEndpoint = await checkStorageBucketAccess(config, async () =>
    new Response(null, { status: 404 }),
  );
  assert.equal(missingEndpoint.ok, false);
  assert.equal(missingEndpoint.category, "endpoint_not_found");
});

test("returns a configuration failure without attempting Storage access", async () => {
  let called = false;
  const result = await uploadMenuImage(null, "dish.png", "image/png", Buffer.from("data"), async () => {
    called = true;
    return new Response(null, { status: 200 });
  });

  assert.deepEqual(result, {
    ok: false,
    stage: "configuration",
    status: 503,
    message: "Supabase Storage is not configured",
  });
  assert.equal(called, false);
});

test("maps missing bucket responses to a configuration error and sanitizes diagnostics", async () => {
  const result = await uploadMenuImage(
    config,
    "dish.png",
    "image/png",
    Buffer.from("data"),
    async () => new Response(
      JSON.stringify({
        message: "Bucket not found; Authorization: Bearer test-service-role-secret",
      }),
      { status: 404 },
    ),
  );

  assert.equal(result.ok, false);
  assert.equal(result.stage, "storage_response");
  assert.equal(result.status, 503);
  assert.equal(result.upstreamStatus, 404);
  assert.match(result.message, /Bucket not found/);
  assert.doesNotMatch(result.message, /test-service-role-secret/);
});

test("maps Storage server errors to 502 and network failures to a safe error", async () => {
  const upstreamFailure = await uploadMenuImage(
    config,
    "dish.png",
    "image/png",
    Buffer.from("data"),
    async () => new Response("Storage unavailable", { status: 500 }),
  );
  assert.equal(upstreamFailure.ok, false);
  assert.equal(upstreamFailure.status, 502);
  assert.equal(upstreamFailure.upstreamStatus, 500);

  const networkFailure = await uploadMenuImage(
    config,
    "dish.png",
    "image/png",
    Buffer.from("data"),
    async () => {
      throw new Error("request failed");
    },
  );
  assert.equal(networkFailure.ok, false);
  assert.equal(networkFailure.stage, "storage_request");
  assert.equal(networkFailure.status, 502);
  assert.equal(networkFailure.message, "request failed");
});

test("redacts credentials from storage diagnostics", () => {
  const message = sanitizeStorageError(
    "Authorization: Bearer hidden-key apikey=hidden-key",
    ["hidden-key"],
  );
  assert.doesNotMatch(message, /hidden-key/);
  assert.doesNotMatch(message, /Bearer\s+\S+/);
});
