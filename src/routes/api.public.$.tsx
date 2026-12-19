import { createFileRoute } from "@tanstack/react-router";
import type { Json } from "@/integrations/supabase/types";

// Native McOS API, served under /api/public/* (see AGENTS.md).
//
//   POST   auth/signup             { email, password, display_name? }
//   POST   auth/login              { email, password }
//   POST   auth/refresh            { refresh_token }
//   POST   auth/logout             (Bearer session token)
//   GET    me                      (Bearer)
//   POST   devices/register        (Bearer) { fingerprint, device_name, model?, mcos_version? }
//   POST   devices/heartbeat       (Bearer) { device_id | fingerprint, mcos_version? }
//   GET    devices                 (Bearer)
//   POST   activate                (Bearer) { product_key, device_id | fingerprint + device_name... }
//   POST   activate/validate       { activation_token, fingerprint? }   (no session needed)
//   POST   cloud/upload            (Bearer, multipart: file + path)
//   GET    cloud/list              (Bearer) ?folder_path=
//   GET    cloud/download          (Bearer) ?path= | ?id=   -> signed URL JSON
//   DELETE cloud/file              (Bearer) ?path= | ?id=
//   POST   cloud/settings-backup   (Bearer) { device_id | fingerprint, settings }
//   GET    cloud/settings-backup   (Bearer) ?device_id=
//   GET    release/latest          (public)
//   GET    app/latest              (public, McOS Home auto-update)
//
// Field names accept snake_case and camelCase. Errors are always
// { error: { code, message } }. Auth is a Supabase session access token in
// the Authorization: Bearer header, verified with the service-role client.

type Admin = Awaited<ReturnType<typeof getAdmin>>;
type KeysModule = typeof import("@/lib/keys.server");
type Body = Record<string, unknown>;

const PROFILE_COLUMNS =
  "id,email,display_name,avatar_path,plan,storage_quota_bytes,disabled_at,created_at";
const DEVICE_COLUMNS =
  "id,user_id,device_name,model,mcos_version,fingerprint,last_seen_at,removed_at,created_at";
const FILE_COLUMNS = "id,path,name,folder_path,storage_path,size_bytes,mime_type,created_at,updated_at";
const SIGNED_URL_TTL_SECONDS = 60 * 60;
const MAX_JSON_BYTES = 2_000_000;
const MAX_SETTINGS_BYTES = 1_000_000;

class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function badRequest(message: string): ApiError {
  return new ApiError(400, "invalid_request", message);
}

function jsonResponse(payload: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function errorResponse(error: ApiError): Response {
  return jsonResponse({ error: { code: error.code, message: error.message } }, error.status);
}

// --- Simple in-memory fixed-window rate limiting (per instance) ---

const rateLimitWindows = new Map<string, { count: number; resetAt: number }>();

function rateLimit(request: Request, bucket: string, limit: number, windowMs: number): void {
  const forwardedFor = request.headers.get("x-forwarded-for");
  const ip =
    request.headers.get("cf-connecting-ip") ||
    forwardedFor?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown";
  const key = `${bucket}:${ip}`;
  const now = Date.now();

  if (rateLimitWindows.size > 10_000) {
    for (const [entryKey, entry] of rateLimitWindows) {
      if (entry.resetAt <= now) rateLimitWindows.delete(entryKey);
    }
  }

  const entry = rateLimitWindows.get(key);
  if (!entry || entry.resetAt <= now) {
    rateLimitWindows.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  entry.count += 1;
  if (entry.count > limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
    throw new ApiError(
      429,
      "rate_limited",
      `Too many requests. Try again in ${retryAfterSeconds} seconds.`,
    );
  }
}

// --- Request parsing helpers ---

async function parseJsonBody(request: Request, optional = false): Promise<Body> {
  const text = await request.text();
  if (!text.trim()) {
    if (optional) return {};
    throw badRequest("A JSON request body is required.");
  }
  if (text.length > MAX_JSON_BYTES) {
    throw new ApiError(413, "payload_too_large", "That request is too large.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw badRequest("The request body must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw badRequest("The request body must be a JSON object.");
  }
  return parsed as Body;
}

function pickString(
  body: Body,
  names: string[],
  options: { required?: boolean; maxLength?: number; label?: string } = {},
): string | undefined {
  for (const name of names) {
    const value = body[name];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string") throw badRequest(`${options.label ?? names[0]} must be text.`);
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (options.maxLength && trimmed.length > options.maxLength) {
      throw badRequest(`${options.label ?? names[0]} is too long.`);
    }
    return trimmed;
  }
  if (options.required) throw badRequest(`${options.label ?? names[0]} is required.`);
  return undefined;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pickUuid(body: Body, names: string[], label: string): string | undefined {
  const value = pickString(body, names, { label });
  if (value && !UUID_PATTERN.test(value)) throw badRequest(`${label} is not valid.`);
  return value;
}

function queryUuid(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name)?.trim();
  if (!value) return undefined;
  if (!UUID_PATTERN.test(value)) throw badRequest(`${name} is not valid.`);
  return value;
}

// --- Supabase clients / auth ---

async function getAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

async function getAnonClient() {
  const url = process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"];
  const publishableKey =
    process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !publishableKey) {
    throw new ApiError(500, "server_misconfigured", "The McOS account service is not configured.");
  }
  const { createClient } = await import("@supabase/supabase-js");
  return createClient(url, publishableKey, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

type AuthenticatedUser = {
  userId: string;
  email: string;
  token: string;
  profile: {
    id: string;
    email: string;
    display_name: string;
    avatar_path: string | null;
    plan: string;
    storage_quota_bytes: number;
    disabled_at: string | null;
    created_at: string;
  };
};

async function requireAuth(request: Request, admin: Admin): Promise<AuthenticatedUser> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
  if (!token) {
    throw new ApiError(401, "unauthorized", "Sign in to your McOS account to continue.");
  }
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    throw new ApiError(401, "unauthorized", "Your session has expired. Sign in again.");
  }
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", data.user.id)
    .maybeSingle();
  if (profileError || !profile) {
    throw new ApiError(401, "unauthorized", "Your account profile could not be loaded.");
  }
  if (profile.disabled_at) {
    throw new ApiError(403, "account_disabled", "This account is disabled. Please contact Support.");
  }
  return { userId: data.user.id, email: data.user.email ?? profile.email, token, profile };
}

function sessionPayload(session: {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in: number;
  token_type: string;
} | null) {
  if (!session) return null;
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at ?? null,
    expires_in: session.expires_in,
    token_type: session.token_type,
  };
}

async function storageUsage(admin: Admin, userId: string): Promise<number> {
  const { data, error } = await admin.rpc("get_storage_usage", { _user_id: userId });
  if (error) throw new ApiError(500, "internal_error", "Storage usage could not be calculated.");
  return Number(data ?? 0);
}

// --- Devices ---

type DeviceRow = {
  id: string;
  user_id: string;
  device_name: string;
  model: string;
  mcos_version: string;
  fingerprint: string;
  last_seen_at: string;
  removed_at: string | null;
  created_at: string;
};

async function registerDevice(admin: Admin, userId: string, body: Body): Promise<DeviceRow> {
  const fingerprint = pickString(body, ["fingerprint", "device_fingerprint"], {
    required: true,
    maxLength: 512,
    label: "fingerprint",
  })!;
  const { data, error } = await admin
    .from("devices")
    .upsert(
      {
        user_id: userId,
        fingerprint,
        device_name:
          pickString(body, ["device_name", "deviceName", "name"], { maxLength: 80 }) ?? "McOS PC",
        model: pickString(body, ["model"], { maxLength: 120 }) ?? "Unknown PC",
        mcos_version:
          pickString(body, ["mcos_version", "mcosVersion", "version"], { maxLength: 40 }) ??
          "Unknown",
        last_seen_at: new Date().toISOString(),
        removed_at: null,
      },
      { onConflict: "user_id,fingerprint" },
    )
    .select(DEVICE_COLUMNS)
    .single();
  if (error || !data) throw new ApiError(500, "internal_error", "That device could not be registered.");
  return data as DeviceRow;
}

/**
 * Resolve the device an action refers to, by device_id or fingerprint.
 * With `create`, an unknown fingerprint registers the device first (used by
 * activation and settings backup so setup can do it in one call).
 */
async function resolveDevice(
  admin: Admin,
  userId: string,
  body: Body,
  options: { create?: boolean } = {},
): Promise<DeviceRow> {
  const deviceId = pickUuid(body, ["device_id", "deviceId"], "device_id");
  if (deviceId) {
    const { data, error } = await admin
      .from("devices")
      .select(DEVICE_COLUMNS)
      .eq("id", deviceId)
      .eq("user_id", userId)
      .is("removed_at", null)
      .maybeSingle();
    if (error) throw new ApiError(500, "internal_error", "That device could not be loaded.");
    if (!data) throw new ApiError(404, "device_not_found", "That device was not found.");
    return data as DeviceRow;
  }
  const fingerprint = pickString(body, ["fingerprint", "device_fingerprint"], { maxLength: 512 });
  if (!fingerprint) throw badRequest("device_id or fingerprint is required.");
  if (options.create) return registerDevice(admin, userId, body);
  const { data, error } = await admin
    .from("devices")
    .select(DEVICE_COLUMNS)
    .eq("user_id", userId)
    .eq("fingerprint", fingerprint)
    .is("removed_at", null)
    .maybeSingle();
  if (error) throw new ApiError(500, "internal_error", "That device could not be loaded.");
  if (!data) throw new ApiError(404, "device_not_found", "That device is not registered yet.");
  return data as DeviceRow;
}

// --- Cloud paths ---

/** Normalize a cloud path, rejecting traversal. Returns null when invalid. */
function normalizeCloudPath(raw: string): string | null {
  const segments = raw.replace(/\\/g, "/").split("/");
  const clean: string[] = [];
  for (const segment of segments) {
    const part = segment.trim();
    if (!part || part === ".") continue;
    if (part === ".." || part.length > 255 || /[\u0000-\u001f]/.test(part)) return null;
    clean.push(part);
  }
  if (!clean.length) return null;
  const path = clean.join("/");
  return path.length <= 1024 ? path : null;
}

function splitCloudPath(path: string): { name: string; folderPath: string } {
  const index = path.lastIndexOf("/");
  return index === -1
    ? { name: path, folderPath: "" }
    : { name: path.slice(index + 1), folderPath: path.slice(0, index) };
}

// --- Endpoint handlers ---

async function handleSignup(request: Request): Promise<Response> {
  rateLimit(request, "auth", 20, 10 * 60 * 1000);
  const body = await parseJsonBody(request);
  const email = pickString(body, ["email"], { required: true, maxLength: 255 })!.toLowerCase();
  const password = pickString(body, ["password"], { required: true, maxLength: 200 })!;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest("Enter a valid email address.");
  if (password.length < 6) throw badRequest("Use a password of at least 6 characters.");
  const displayName = pickString(body, ["display_name", "displayName", "name"], { maxLength: 60 });

  const supabase = await getAnonClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    ...(displayName ? { options: { data: { display_name: displayName } } } : {}),
  });
  if (error) {
    if (/already|exists|registered/i.test(error.message)) {
      throw new ApiError(409, "email_in_use", "An account with that email already exists. Sign in instead.");
    }
    throw badRequest(error.message);
  }
  return jsonResponse(
    {
      user: data.user ? { id: data.user.id, email: data.user.email ?? email } : null,
      session: sessionPayload(data.session),
      needs_email_confirmation: !data.session,
    },
    201,
  );
}

async function handleLogin(request: Request, admin: Admin): Promise<Response> {
  rateLimit(request, "auth", 20, 10 * 60 * 1000);
  const body = await parseJsonBody(request);
  const email = pickString(body, ["email"], { required: true, maxLength: 255 })!.toLowerCase();
  const password = pickString(body, ["password"], { required: true, maxLength: 200 })!;

  const supabase = await getAnonClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user || !data.session) {
    if (error && /confirm/i.test(error.message)) {
      throw new ApiError(403, "email_not_confirmed", "Confirm your email address, then sign in.");
    }
    throw new ApiError(401, "invalid_credentials", "That email and password do not match.");
  }
  const { data: profile } = await admin
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", data.user.id)
    .maybeSingle();
  if (profile?.disabled_at) {
    throw new ApiError(403, "account_disabled", "This account is disabled. Please contact Support.");
  }
  return jsonResponse({
    user: { id: data.user.id, email: data.user.email ?? email },
    session: sessionPayload(data.session),
    profile: profile ?? null,
  });
}


async function handleRefresh(request: Request): Promise<Response> {
  rateLimit(request, "auth", 30, 10 * 60 * 1000);
  const body = await parseJsonBody(request);
  const refreshToken = pickString(body, ["refresh_token", "refreshToken"], {
    required: true,
    maxLength: 4096,
    label: "refresh_token",
  })!;
  const supabase = await getAnonClient();
  const { data, error } = await supabase.auth.refreshSession({
    refresh_token: refreshToken,
  });
  if (error || !data.session) {
    throw new ApiError(401, "session_expired", "Your session has expired. Sign in again.");
  }
  return jsonResponse({
    user: data.user ? { id: data.user.id, email: data.user.email ?? null } : null,
    session: sessionPayload(data.session),
  });
}

async function handleActivate(request: Request, admin: Admin, keys: KeysModule): Promise<Response> {
  rateLimit(request, "activate", 30, 10 * 60 * 1000);
  const auth = await requireAuth(request, admin);
  const body = await parseJsonBody(request);

  const rawKey = pickString(body, ["product_key", "productKey", "key"], {
    required: true,
    maxLength: 100,
    label: "product_key",
  })!;
  const normalizedKey = keys.normalizeProductKey(rawKey);
  if (!normalizedKey) {
    throw new ApiError(400, "invalid_product_key", "That product key is not valid.");
  }

  const { data: productKey, error: keyError } = await admin
    .from("product_keys")
    .select("id,user_id,last_group,status,device_limit")
    .eq("key_hash", await keys.hashProductKey(normalizedKey))
    .maybeSingle();
  if (keyError) throw new ApiError(500, "internal_error", "Activation could not be completed.");
  if (!productKey) throw new ApiError(404, "key_not_found", "That product key was not found.");
  if (productKey.user_id !== auth.userId) {
    throw new ApiError(403, "key_not_owned", "That product key belongs to another account.");
  }
  if (productKey.status !== "active") {
    throw new ApiError(403, "key_revoked", "That product key has been revoked.");
  }

  const device = await resolveDevice(admin, auth.userId, body, { create: true });

  const { data: activeActivations, error: activationsError } = await admin
    .from("activations")
    .select("id,device_id")
    .eq("key_id", productKey.id)
    .is("revoked_at", null);
  if (activationsError) throw new ApiError(500, "internal_error", "Activation could not be completed.");
  const alreadyActive = (activeActivations ?? []).some(
    (activation) => activation.device_id === device.id,
  );
  if (!alreadyActive && (activeActivations ?? []).length >= productKey.device_limit) {
    throw new ApiError(
      409,
      "device_limit_reached",
      `That key already activates ${productKey.device_limit} devices. Deactivate one first.`,
    );
  }

  const { data: activation, error: activationError } = await admin
    .from("activations")
    .upsert(
      { user_id: auth.userId, key_id: productKey.id, device_id: device.id, revoked_at: null },
      { onConflict: "key_id,device_id" },
    )
    .select("id,created_at")
    .single();
  if (activationError || !activation) {
    throw new ApiError(500, "internal_error", "Activation could not be completed.");
  }

  const now = new Date();
  await admin
    .from("activation_tokens")
    .update({ revoked_at: now.toISOString() })
    .eq("device_id", device.id)
    .eq("key_id", productKey.id)
    .is("revoked_at", null);

  const token = keys.generateActivationToken();
  const expiresAt = new Date(now.getTime() + keys.ACTIVATION_TOKEN_TTL_MS);
  const { error: tokenError } = await admin.from("activation_tokens").insert({
    user_id: auth.userId,
    key_id: productKey.id,
    device_id: device.id,
    token_hash: await keys.hashActivationToken(token),
    expires_at: expiresAt.toISOString(),
  });
  if (tokenError) throw new ApiError(500, "internal_error", "Activation could not be completed.");

  await admin
    .from("devices")
    .update({ last_seen_at: now.toISOString() })
    .eq("id", device.id)
    .eq("user_id", auth.userId);

  return jsonResponse({
    activated: true,
    activation_id: activation.id,
    activation_token: token,
    expires_at: expiresAt.toISOString(),
    features: [...keys.FEATURES],
    device,
    key: {
      id: productKey.id,
      last_group: productKey.last_group,
      device_limit: productKey.device_limit,
      active_devices: alreadyActive
        ? (activeActivations ?? []).length
        : (activeActivations ?? []).length + 1,
    },
  });
}

async function handleValidateActivation(
  request: Request,
  admin: Admin,
  keys: KeysModule,
): Promise<Response> {
  rateLimit(request, "activate", 30, 10 * 60 * 1000);
  const body = await parseJsonBody(request, true);
  let token = pickString(body, ["activation_token", "activationToken", "token"], {
    maxLength: 512,
    label: "activation_token",
  });
  if (!token) {
    const header = request.headers.get("authorization") ?? "";
    const bearer = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
    if (bearer.startsWith("mcos_at_")) token = bearer;
  }
  const invalid = (message: string) =>
    jsonResponse({ valid: false, error: { code: "invalid_activation", message } }, 401);
  if (!token) return invalid("An activation token is required.");

  const { data: tokenRow, error } = await admin
    .from("activation_tokens")
    .select("id,user_id,key_id,device_id,expires_at,revoked_at")
    .eq("token_hash", await keys.hashActivationToken(token))
    .maybeSingle();
  if (error) throw new ApiError(500, "internal_error", "Activation could not be checked.");
  if (!tokenRow || tokenRow.revoked_at) return invalid("That activation is no longer valid.");
  if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
    return invalid("That activation has expired. Activate McOS again.");
  }

  const [keyResult, deviceResult, activationResult, profileResult] = await Promise.all([
    admin
      .from("product_keys")
      .select("id,last_group,status,device_limit")
      .eq("id", tokenRow.key_id)
      .maybeSingle(),
    admin.from("devices").select(DEVICE_COLUMNS).eq("id", tokenRow.device_id).maybeSingle(),
    admin
      .from("activations")
      .select("id,revoked_at")
      .eq("key_id", tokenRow.key_id)
      .eq("device_id", tokenRow.device_id)
      .maybeSingle(),
    admin.from("profiles").select("disabled_at").eq("id", tokenRow.user_id).maybeSingle(),
  ]);
  if (!keyResult.data || keyResult.data.status !== "active") {
    return invalid("That product key is no longer active.");
  }
  if (!deviceResult.data || deviceResult.data.removed_at) {
    return invalid("That device has been removed from the account.");
  }
  if (!activationResult.data || activationResult.data.revoked_at) {
    return invalid("That device has been deactivated.");
  }
  if (!profileResult.data || profileResult.data.disabled_at) {
    return invalid("That account is disabled.");
  }
  const fingerprint = pickString(body, ["fingerprint", "device_fingerprint"], { maxLength: 512 });
  if (fingerprint && fingerprint !== deviceResult.data.fingerprint) {
    return invalid("That activation belongs to a different device.");
  }

  return jsonResponse({
    valid: true,
    features: [...keys.FEATURES],
    expires_at: tokenRow.expires_at,
    user_id: tokenRow.user_id,
    device: deviceResult.data,
    key: {
      id: keyResult.data.id,
      last_group: keyResult.data.last_group,
      device_limit: keyResult.data.device_limit,
    },
  });
}

async function handleCloudUpload(request: Request, admin: Admin, keys: KeysModule): Promise<Response> {
  rateLimit(request, "upload", 60, 10 * 60 * 1000);
  const auth = await requireAuth(request, admin);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw badRequest("Uploads must be multipart form data with a file and a path.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw badRequest("A file is required.");

  const rawPath = form.get("path");
  const rawFolder = form.get("folder_path") ?? form.get("folderPath");
  const rawName = form.get("name");
  let destination: string;
  if (typeof rawPath === "string" && rawPath.trim()) {
    destination = rawPath.trim().endsWith("/") ? `${rawPath.trim()}${file.name}` : rawPath.trim();
  } else {
    const folder = typeof rawFolder === "string" ? rawFolder.trim() : "";
    const name = typeof rawName === "string" && rawName.trim() ? rawName.trim() : file.name;
    destination = folder ? `${folder.replace(/\/+$/, "")}/${name}` : name;
  }
  const path = normalizeCloudPath(destination);
  if (!path) throw badRequest("That file path is not valid.");
  const { name, folderPath } = splitCloudPath(path);

  const [{ data: existing, error: existingError }, usedBytes] = await Promise.all([
    admin
      .from("cloud_files")
      .select("id,size_bytes,storage_path")
      .eq("user_id", auth.userId)
      .eq("path", path)
      .maybeSingle(),
    storageUsage(admin, auth.userId),
  ]);
  if (existingError) throw new ApiError(500, "internal_error", "That upload could not be completed.");
  const projectedUsage = usedBytes - Number(existing?.size_bytes ?? 0) + file.size;
  if (projectedUsage > auth.profile.storage_quota_bytes) {
    throw new ApiError(
      413,
      "quota_exceeded",
      "That file does not fit in your McOS Cloud storage.",
    );
  }

  const safeName = name.replace(/[^A-Za-z0-9._-]+/g, "_") || "file";
  const pathHash = (await keys.sha256Hex(path)).slice(0, 16);
  const storagePath = existing?.storage_path ?? `${auth.userId}/${pathHash}/${safeName}`;
  const mimeType =
    file.type ||
    (typeof form.get("mime_type") === "string" ? (form.get("mime_type") as string) : "") ||
    "application/octet-stream";

  const { error: uploadError } = await admin.storage
    .from("cloud-files")
    .upload(storagePath, file, { upsert: true, contentType: mimeType });
  if (uploadError) throw new ApiError(500, "internal_error", "That upload could not be completed.");

  const { data: saved, error: saveError } = await admin
    .from("cloud_files")
    .upsert(
      {
        user_id: auth.userId,
        path,
        name,
        folder_path: folderPath,
        storage_path: storagePath,
        size_bytes: file.size,
        mime_type: mimeType,
      },
      { onConflict: "user_id,path" },
    )
    .select(FILE_COLUMNS)
    .single();
  if (saveError || !saved) {
    throw new ApiError(500, "internal_error", "That upload could not be completed.");
  }

  if (folderPath) {
    const segments = folderPath.split("/");
    const folders = segments.map((segment, index) => ({
      user_id: auth.userId,
      path: segments.slice(0, index + 1).join("/"),
      name: segment,
      parent_path: segments.slice(0, index).join("/"),
    }));
    await admin
      .from("cloud_folders")
      .upsert(folders, { onConflict: "user_id,path", ignoreDuplicates: true });
  }

  return jsonResponse(
    {
      file: saved,
      storage: { used_bytes: projectedUsage, quota_bytes: auth.profile.storage_quota_bytes },
    },
    existing ? 200 : 201,
  );
}

async function findCloudFile(request: Request, admin: Admin, userId: string, url: URL) {
  let id = queryUuid(url, "id");
  let rawPath = url.searchParams.get("path") ?? undefined;
  if (!id && !rawPath && request.method === "DELETE") {
    const body = await parseJsonBody(request, true);
    id = pickUuid(body, ["id", "file_id", "fileId"], "id");
    rawPath = pickString(body, ["path"], { maxLength: 1024 });
  }
  if (!id && !rawPath) throw badRequest("A file path or id is required.");

  let query = admin.from("cloud_files").select(FILE_COLUMNS).eq("user_id", userId);
  if (id) {
    query = query.eq("id", id);
  } else {
    const path = normalizeCloudPath(rawPath!);
    if (!path) throw badRequest("That file path is not valid.");
    query = query.eq("path", path);
  }
  const { data, error } = await query.maybeSingle();
  if (error) throw new ApiError(500, "internal_error", "That file could not be loaded.");
  if (!data) throw new ApiError(404, "file_not_found", "That file was not found.");
  return data;
}

async function handleSettingsBackupPost(request: Request, admin: Admin): Promise<Response> {
  const auth = await requireAuth(request, admin);
  const body = await parseJsonBody(request);
  const blob = body["settings"] ?? body["blob"] ?? body["data"] ?? body["backup"];
  if (!blob || typeof blob !== "object" || Array.isArray(blob)) {
    throw badRequest("A settings object is required.");
  }
  if (JSON.stringify(blob).length > MAX_SETTINGS_BYTES) {
    throw new ApiError(413, "payload_too_large", "That settings backup is too large.");
  }
  const device = await resolveDevice(admin, auth.userId, body, { create: true });
  const { data, error } = await admin
    .from("settings_backups")
    .upsert(
      { user_id: auth.userId, device_id: device.id, blob: blob as Exclude<Json, null> },
      { onConflict: "user_id,device_id" },
    )
    .select("id,device_id,blob,created_at,updated_at")
    .single();
  if (error || !data) {
    throw new ApiError(500, "internal_error", "That settings backup could not be saved.");
  }
  return jsonResponse({
    backup: { ...data, device_name: device.device_name, model: device.model },
  });
}

async function handleSettingsBackupGet(request: Request, admin: Admin, url: URL): Promise<Response> {
  const auth = await requireAuth(request, admin);
  const deviceId = queryUuid(url, "device_id") ?? queryUuid(url, "deviceId");
  const fingerprint = url.searchParams.get("fingerprint")?.trim() || undefined;

  if (deviceId || fingerprint) {
    const device = await resolveDevice(
      admin,
      auth.userId,
      deviceId ? { device_id: deviceId } : { fingerprint },
    );
    const { data, error } = await admin
      .from("settings_backups")
      .select("id,device_id,blob,created_at,updated_at")
      .eq("user_id", auth.userId)
      .eq("device_id", device.id)
      .maybeSingle();
    if (error) throw new ApiError(500, "internal_error", "That settings backup could not be loaded.");
    if (!data) throw new ApiError(404, "backup_not_found", "No settings backup exists for that device.");
    return jsonResponse({
      backup: { ...data, device_name: device.device_name, model: device.model },
    });
  }

  const [backupsResult, devicesResult] = await Promise.all([
    admin
      .from("settings_backups")
      .select("id,device_id,blob,created_at,updated_at")
      .eq("user_id", auth.userId)
      .order("updated_at", { ascending: false }),
    admin.from("devices").select("id,device_name,model").eq("user_id", auth.userId),
  ]);
  if (backupsResult.error || devicesResult.error) {
    throw new ApiError(500, "internal_error", "Your settings backups could not be loaded.");
  }
  const deviceById = new Map((devicesResult.data ?? []).map((device) => [device.id, device]));
  return jsonResponse({
    backups: (backupsResult.data ?? []).map((backup) => ({
      ...backup,
      device_name: deviceById.get(backup.device_id)?.device_name ?? "Removed device",
      model: deviceById.get(backup.device_id)?.model ?? "",
    })),
  });
}

const KNOWN_PATHS = new Set([
  "auth/signup",
  "auth/login",
  "auth/logout",
  "me",
  "devices/register",
  "devices/heartbeat",
  "devices",
  "activate",
  "activate/validate",
  "cloud/upload",
  "cloud/list",
  "cloud/download",
  "cloud/file",
  "cloud/settings-backup",
  "release/latest",
  "app/latest",
]);

async function handleApiRequest(request: Request): Promise<Response> {
  try {
    rateLimit(request, "general", 300, 60 * 1000);
    const url = new URL(request.url);
    const path = decodeURIComponent(url.pathname)
      .replace(/^\/api\/public\/?/, "")
      .replace(/\/+$/, "");
    const route = `${request.method} ${path}`;

    // Public / session-creating endpoints first.
    switch (route) {
      case "POST auth/signup":
        return await handleSignup(request);
      case "GET app/latest": {
        // McOS Home auto-update + USB Maker -> McOS Home transition.
        // Flat, stable shape: { version, setup_url, sha256, size, notes, app }
        return jsonResponse({
          app: "McOS Home",
          version: "1.1.0",
          setup_url:
            "https://drive.usercontent.google.com/download?id=1hifmc_jQXI5aLtFSFlqT9h8q-WuU0bFR&export=download&confirm=t",
          sha256: "5cb003011c979458ea083f2736c09aeb17df7e2db35547f3d4d62d2a480ab0a4",
          size: 1509704,
          notes: "Centered rail, responsive UI, toasts that dismiss, dark/light mode, better Settings, auto updates.",
        });
      }
      case "GET release/latest": {
        const admin = await getAdmin();
        const { data: release, error } = await admin
          .from("releases")
          .select("id,version,notes,released_at,iso_url,iso_sha256,iso_size_bytes,usb_url")
          .eq("is_published", true)
          .order("released_at", { ascending: false })
          .order("id")
          .limit(1)
          .maybeSingle();
        if (error) throw new ApiError(500, "internal_error", "The latest release could not be loaded.");
        if (!release) throw new ApiError(404, "no_release", "No McOS release is published yet.");
        return jsonResponse({ release: { ...release, download_url: release.iso_url } });
      }
    }

    const admin = await getAdmin();

    switch (route) {
      case "POST auth/login":
        return await handleLogin(request, admin);
      case "POST auth/refresh":
        return await handleRefresh(request);
      case "POST activate/validate":
        return await handleValidateActivation(request, admin, await import("@/lib/keys.server"));
      case "POST activate":
        return await handleActivate(request, admin, await import("@/lib/keys.server"));
      case "POST cloud/upload":
        return await handleCloudUpload(request, admin, await import("@/lib/keys.server"));
      case "POST cloud/settings-backup":
        return await handleSettingsBackupPost(request, admin);
      case "GET cloud/settings-backup":
        return await handleSettingsBackupGet(request, admin, url);
    }

    // Everything below requires a signed-in account.
    const auth = await requireAuth(request, admin);
    switch (route) {
      case "POST auth/logout": {
        const { error } = await admin.auth.admin.signOut(auth.token);
        if (error) throw new ApiError(500, "internal_error", "Sign-out could not be completed.");
        return jsonResponse({ success: true });
      }
      case "GET me": {
        const usedBytes = await storageUsage(admin, auth.userId);
        return jsonResponse({
          user: { id: auth.userId, email: auth.email },
          profile: auth.profile,
          storage: { used_bytes: usedBytes, quota_bytes: auth.profile.storage_quota_bytes },
        });
      }
      case "POST devices/register": {
        const device = await registerDevice(admin, auth.userId, await parseJsonBody(request));
        return jsonResponse({ device });
      }
      case "POST devices/heartbeat": {
        const body = await parseJsonBody(request, true);
        const device = await resolveDevice(admin, auth.userId, body);
        const mcosVersion = pickString(body, ["mcos_version", "mcosVersion", "version"], {
          maxLength: 40,
        });
        const { data, error } = await admin
          .from("devices")
          .update({
            last_seen_at: new Date().toISOString(),
            ...(mcosVersion ? { mcos_version: mcosVersion } : {}),
          })
          .eq("id", device.id)
          .eq("user_id", auth.userId)
          .select(DEVICE_COLUMNS)
          .single();
        if (error || !data) {
          throw new ApiError(500, "internal_error", "That heartbeat could not be recorded.");
        }
        return jsonResponse({ device: data });
      }
      case "GET devices": {
        const { data, error } = await admin
          .from("devices")
          .select(DEVICE_COLUMNS)
          .eq("user_id", auth.userId)
          .is("removed_at", null)
          .order("last_seen_at", { ascending: false });
        if (error) throw new ApiError(500, "internal_error", "Your devices could not be loaded.");
        return jsonResponse({ devices: data ?? [] });
      }
      case "GET cloud/list": {
        const rawFolder =
          url.searchParams.get("folder_path") ??
          url.searchParams.get("folderPath") ??
          url.searchParams.get("path");
        const folderPath = rawFolder?.trim() ? normalizeCloudPath(rawFolder) : "";
        if (rawFolder?.trim() && folderPath === null) throw badRequest("That folder path is not valid.");
        let filesQuery = admin
          .from("cloud_files")
          .select(FILE_COLUMNS)
          .eq("user_id", auth.userId)
          .order("folder_path")
          .order("name");
        let foldersQuery = admin
          .from("cloud_folders")
          .select("id,path,name,parent_path,created_at")
          .eq("user_id", auth.userId)
          .order("parent_path")
          .order("name");
        if (rawFolder !== null && rawFolder !== undefined) {
          filesQuery = filesQuery.eq("folder_path", folderPath ?? "");
          foldersQuery = foldersQuery.eq("parent_path", folderPath ?? "");
        }
        const [filesResult, foldersResult] = await Promise.all([filesQuery, foldersQuery]);
        if (filesResult.error || foldersResult.error) {
          throw new ApiError(500, "internal_error", "Your cloud files could not be loaded.");
        }
        return jsonResponse({ files: filesResult.data ?? [], folders: foldersResult.data ?? [] });
      }
      case "GET cloud/download": {
        const file = await findCloudFile(request, admin, auth.userId, url);
        const { data: signed, error } = await admin.storage
          .from("cloud-files")
          .createSignedUrl(file.storage_path, SIGNED_URL_TTL_SECONDS, { download: file.name });
        if (error || !signed?.signedUrl) {
          throw new ApiError(500, "internal_error", "A download link could not be created.");
        }
        return jsonResponse({
          file,
          download_url: signed.signedUrl,
          url: signed.signedUrl,
          expires_at: new Date(Date.now() + SIGNED_URL_TTL_SECONDS * 1000).toISOString(),
        });
      }
      case "DELETE cloud/file": {
        const file = await findCloudFile(request, admin, auth.userId, url);
        const { error: storageError } = await admin.storage
          .from("cloud-files")
          .remove([file.storage_path]);
        if (storageError) throw new ApiError(500, "internal_error", "That file could not be deleted.");
        const { error } = await admin
          .from("cloud_files")
          .delete()
          .eq("id", file.id)
          .eq("user_id", auth.userId);
        if (error) throw new ApiError(500, "internal_error", "That file could not be deleted.");
        return jsonResponse({ success: true, deleted: { id: file.id, path: file.path } });
      }
      default:
        break;
    }

    if (KNOWN_PATHS.has(path)) {
      throw new ApiError(405, "method_not_allowed", "That method is not supported for this endpoint.");
    }
    throw new ApiError(404, "not_found", "That endpoint does not exist.");
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error);
    console.error("[api/public] Unhandled error", error);
    return errorResponse(new ApiError(500, "internal_error", "Something went wrong. Please try again."));
  }
}

export const Route = createFileRoute("/api/public/$")({
  server: {
    handlers: {
      ANY: ({ request }) => handleApiRequest(request),
    },
  },
});
