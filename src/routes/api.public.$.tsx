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
//   POST   devices/rename          (Bearer) { id, name }
//   DELETE devices?id=             (Bearer; soft-remove owned device)
//   POST   devices/remove          (Bearer) { id }   (alias of DELETE devices)
//   POST   activate                (Bearer) { product_key, device_id | fingerprint + device_name... }
//   POST   activate/validate       { activation_token, fingerprint? }   (no session needed)
//   POST   cloud/upload            (Bearer, multipart: file + path)
//   GET    cloud/list              (Bearer) ?folder_path=
//   GET    cloud/download          (Bearer) ?path= | ?id=   -> signed URL JSON
//   DELETE cloud/file              (Bearer) ?path= | ?id=
//   POST   cloud/share             (Bearer) { id } -> { url, expires_at } (7-day signed URL)
//   GET    cloud/share             (Bearer) ?id=    (alias)
//   POST   support                 (Bearer) { subject, message, diagnostics? } -> { ok, id }
//   GET    support                 (Bearer) -> { tickets: [{ id, subject, status, created_at }] }
//   GET    notes                   (Bearer) -> { notes: [{ id, title, body, created_at, updated_at }] }
//   POST   notes                   (Bearer) { id?, title, body } -> { note: {...} } (create/update own)
//   DELETE notes?id=               (Bearer) -> { ok: true } (own only)
//   POST   mcai/chat               (Bearer) { prompt, context? } -> { reply, actions, model }
//   POST   syntropic/chat          (Bearer) { messages, system?, context?, tools? } -> Syntropic JSON
//   POST   cloud/settings-backup   (Bearer) { device_id | fingerprint, settings }
//   GET    cloud/settings-backup   (Bearer) ?device_id=
//   GET    release/latest          (public)
//   GET    news | releases         (public; published releases, newest first)
//   GET    keys                    (Bearer; masked keys + activation status)
//   POST   keys/claim              (Bearer; claim/recover personal key)
//   POST   keys/reveal             (Bearer) { key_id }
//   GET    app/latest              (public, McOS Home auto-update)
//   GET    wallpapers              (public, McOS Live catalog incl. season tag; CORS open)
//   GET    game/manifest           (public, Ribbon City AAA patch manifest JSON; CORS open)
//   GET    game/releases           (public, Ribbon City AAA patch history; CORS open)
//   GET    game/manifest.txt       (public, Ribbon City AAA key=value manifest)
//   POST   auth/passkey/login/start    { code_challenge, redirect_port, state? }
//                                      native in-app ceremony: { code_challenge, native: true, state? }
//                                      (no loopback redirect; finish returns code+state in
//                                      redirect_url with port 0 for the app to parse. Native
//                                      clientDataJSON origin is asserted by McOS Home as
//                                      https://getmcos.lovable.app; the server still verifies
//                                      the single-use challenge, rpIdHash (platform-bound to
//                                      getmcos.lovable.app), UP+UV, signature, sign count, PKCE.)
//   POST   auth/passkey/register/start (Bearer)
//   POST   auth/passkey/options        { ticket }
//   POST   auth/passkey/finish         { ticket, credential }
//   POST   auth/passkey/exchange       { code, code_verifier }
//   GET    auth/passkeys               (Bearer)
//   DELETE auth/passkey?id=            (Bearer; auth/passkeys alias too)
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
const SHARE_URL_TTL_SECONDS = 7 * 24 * 60 * 60;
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

// --- McOS Home 1.2.0: cloud share links, support, device management ---

async function handleCloudShare(
  request: Request,
  admin: Admin,
  auth: AuthenticatedUser,
  url: URL,
): Promise<Response> {
  rateLimit(request, "cloud-share", 60, 10 * 60 * 1000);
  let id = queryUuid(url, "id") ?? queryUuid(url, "file_id");
  let rawPath = url.searchParams.get("path") ?? undefined;
  if (request.method === "POST") {
    const body = await parseJsonBody(request, true);
    id = id ?? pickUuid(body, ["id", "file_id", "fileId"], "id");
    rawPath = rawPath ?? pickString(body, ["path"], { maxLength: 1024 });
  }
  if (!id && !rawPath) throw badRequest("A file id is required.");

  let query = admin.from("cloud_files").select(FILE_COLUMNS).eq("user_id", auth.userId);
  if (id) {
    query = query.eq("id", id);
  } else {
    const path = normalizeCloudPath(rawPath!);
    if (!path) throw badRequest("That file path is not valid.");
    query = query.eq("path", path);
  }
  const { data: file, error } = await query.maybeSingle();
  if (error) throw new ApiError(500, "internal_error", "That file could not be loaded.");
  if (!file) throw new ApiError(404, "file_not_found", "That file was not found.");

  const { data: signed, error: signError } = await admin.storage
    .from("cloud-files")
    .createSignedUrl(file.storage_path, SHARE_URL_TTL_SECONDS);
  if (signError || !signed?.signedUrl) {
    throw new ApiError(500, "internal_error", "A share link could not be created.");
  }
  return jsonResponse({
    ok: true,
    url: signed.signedUrl,
    share_url: signed.signedUrl,
    expires_at: new Date(Date.now() + SHARE_URL_TTL_SECONDS * 1000).toISOString(),
    file,
  });
}

async function handleSupportPost(
  request: Request,
  admin: Admin,
  auth: AuthenticatedUser,
): Promise<Response> {
  rateLimit(request, "support", 10, 10 * 60 * 1000);
  const body = await parseJsonBody(request);
  const subject = pickString(body, ["subject"], { required: true, maxLength: 200 })!;
  const message = pickString(body, ["message"], { required: true, maxLength: 4000 })!;
  const rawDiagnostics = body["diagnostics"];
  let diagnostics: string | undefined;
  if (typeof rawDiagnostics === "string" && rawDiagnostics.trim()) {
    diagnostics = rawDiagnostics.trim();
  } else if (rawDiagnostics && typeof rawDiagnostics === "object") {
    diagnostics = JSON.stringify(rawDiagnostics, null, 2);
  }
  if (diagnostics && diagnostics.length > 8000) {
    throw badRequest("diagnostics is too long.");
  }
  // support_messages has no subject/diagnostics columns: fold both into message.
  const fullMessage = [
    `Subject: ${subject}`,
    "",
    message,
    ...(diagnostics ? ["", "--- Diagnostics ---", diagnostics] : []),
  ].join("\n");
  const email = (auth.profile.email || auth.email).toLowerCase();
  const name = auth.profile.display_name?.trim() || email.split("@")[0] || "McOS user";
  const { data, error } = await admin
    .from("support_messages")
    .insert({ name, email, message: fullMessage } as never)
    .select("id,status,created_at")
    .single();
  if (error || !data) {
    throw new ApiError(500, "internal_error", "Your support message could not be saved.");
  }
  // Email Jack + mciscool; never let notification failure fail the request.
  const { notifySupportRequest, recordNotificationStatus } = await import(
    "@/lib/support-notify.server"
  );
  const notification = await notifySupportRequest({
    source: "McOS Home",
    name,
    email,
    subject,
    message,
    ...(diagnostics ? { diagnostics } : {}),
    id: data.id,
  });
  await recordNotificationStatus(admin as never, data.id, notification);
  return jsonResponse({
    ok: true,
    id: data.id,
    status: data.status,
    created_at: data.created_at,
    notification,
  });
}

async function handleSupportGet(
  request: Request,
  admin: Admin,
  auth: AuthenticatedUser,
): Promise<Response> {
  rateLimit(request, "support", 60, 10 * 60 * 1000);
  const email = (auth.profile.email || auth.email).toLowerCase();
  // Case-insensitive exact match (escape ilike wildcards in the address).
  const pattern = email.replace(/([\\%_])/g, "\\$1");
  const { data, error } = await admin
    .from("support_messages")
    .select("id,message,status,created_at")
    .ilike("email", pattern)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new ApiError(500, "internal_error", "Your support tickets could not be loaded.");
  const tickets = (data ?? []).map((row) => {
    const firstLine = row.message.split("\n", 1)[0]?.trim() ?? "";
    const subject = firstLine.toLowerCase().startsWith("subject:")
      ? firstLine.slice("subject:".length).trim() || null
      : null;
    return { id: row.id, subject, status: row.status, created_at: row.created_at };
  });
  return jsonResponse({ tickets });
}

async function handleDeviceRename(
  request: Request,
  admin: Admin,
  auth: AuthenticatedUser,
): Promise<Response> {
  rateLimit(request, "devices", 60, 10 * 60 * 1000);
  const body = await parseJsonBody(request);
  const id = pickUuid(body, ["id", "device_id", "deviceId"], "id");
  if (!id) throw badRequest("A device id is required.");
  const name = pickString(body, ["name", "device_name", "deviceName"], {
    required: true,
    maxLength: 80,
    label: "name",
  })!;
  const { data, error } = await admin
    .from("devices")
    .update({ device_name: name })
    .eq("id", id)
    .eq("user_id", auth.userId)
    .is("removed_at", null)
    .select(DEVICE_COLUMNS)
    .maybeSingle();
  if (error) throw new ApiError(500, "internal_error", "That device could not be renamed.");
  if (!data) throw new ApiError(404, "device_not_found", "That device was not found.");
  return jsonResponse({ ok: true, device: data });
}

async function handleDeviceRemove(
  request: Request,
  admin: Admin,
  auth: AuthenticatedUser,
  url: URL,
): Promise<Response> {
  rateLimit(request, "devices", 60, 10 * 60 * 1000);
  let id = queryUuid(url, "id") ?? queryUuid(url, "device_id");
  if (!id && request.method === "POST") {
    const body = await parseJsonBody(request, true);
    id = pickUuid(body, ["id", "device_id", "deviceId"], "id");
  }
  if (!id) throw badRequest("A device id is required.");
  const { data, error } = await admin
    .from("devices")
    .update({ removed_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", auth.userId)
    .is("removed_at", null)
    .select(DEVICE_COLUMNS)
    .maybeSingle();
  if (error) throw new ApiError(500, "internal_error", "That device could not be removed.");
  if (!data) {
    // Idempotent for an already-removed owned device; 404 otherwise.
    const { data: existing, error: existingError } = await admin
      .from("devices")
      .select("id")
      .eq("id", id)
      .eq("user_id", auth.userId)
      .maybeSingle();
    if (existingError) throw new ApiError(500, "internal_error", "That device could not be removed.");
    if (!existing) throw new ApiError(404, "device_not_found", "That device was not found.");
    return jsonResponse({ ok: true, id, already_removed: true });
  }
  await admin
    .from("activation_tokens")
    .update({ revoked_at: new Date().toISOString() })
    .eq("device_id", id)
    .eq("user_id", auth.userId)
    .is("revoked_at", null);
  return jsonResponse({ ok: true, id, device: data });
}

// --- McOS Home 1.3.0: Notes ---
//
// One row per note in public.notes, owned by user_id. Every query is scoped
// to the signed-in user, so another account's note id behaves exactly like a
// missing one (404), including on update and delete. POST without an id
// creates; POST with an id updates that owned note, or creates it under that
// client-chosen id when it does not exist yet (offline-created notes syncing
// up). A client id already taken by someone else is a 404, never a leak.

const NOTE_COLUMNS = "id,title,body,created_at,updated_at";
const NOTE_TITLE_MAX = 160;
const NOTE_BODY_MAX = 20_000;
const NOTES_PER_USER_MAX = 1_000;

// notes is not in the generated Database types yet (same pattern as passkeys).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function notesDb(admin: Admin): any {
  return admin;
}

type NoteRow = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  updated_at: string;
};

function notePayload(row: NoteRow): NoteRow {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// Like pickString, but preserves the text as written (note bodies keep their
// leading/trailing whitespace and blank lines). Title is trimmed by caller.
function pickNoteText(body: Body, name: string, maxLength: number): string | undefined {
  const value = body[name];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw badRequest(`${name} must be text.`);
  if (value.length > maxLength) throw badRequest(`${name} is too long.`);
  return value;
}

async function handleNotesGet(
  request: Request,
  admin: Admin,
  auth: AuthenticatedUser,
): Promise<Response> {
  rateLimit(request, "notes-read", 120, 10 * 60 * 1000);
  const { data, error } = await notesDb(admin)
    .from("notes")
    .select(NOTE_COLUMNS)
    .eq("user_id", auth.userId)
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id")
    .limit(NOTES_PER_USER_MAX);
  if (error) throw new ApiError(500, "internal_error", "Your notes could not be loaded.");
  return jsonResponse(
    { notes: ((data ?? []) as NoteRow[]).map(notePayload) },
    200,
    { "X-McOS-Notes-API": "1" },
  );
}

async function handleNotesPost(
  request: Request,
  admin: Admin,
  auth: AuthenticatedUser,
): Promise<Response> {
  rateLimit(request, "notes-write", 60, 10 * 60 * 1000);
  const body = await parseJsonBody(request);
  const id = pickUuid(body, ["id"], "id");
  const rawTitle = pickNoteText(body, "title", NOTE_TITLE_MAX);
  const title = rawTitle?.trim();
  const noteBody = pickNoteText(body, "body", NOTE_BODY_MAX);

  if (id) {
    // Update own note only; fields left out keep their current values.
    const patch: Record<string, string> = {};
    if (title !== undefined) patch["title"] = title;
    if (noteBody !== undefined) patch["body"] = noteBody;
    if (Object.keys(patch).length === 0) {
      const { data, error } = await notesDb(admin)
        .from("notes")
        .select(NOTE_COLUMNS)
        .eq("id", id)
        .eq("user_id", auth.userId)
        .maybeSingle();
      if (error) throw new ApiError(500, "internal_error", "That note could not be saved.");
      if (data) {
        return jsonResponse({ note: notePayload(data as NoteRow) }, 200, {
          "X-McOS-Notes-API": "1",
        });
      }
    } else {
      const { data, error } = await notesDb(admin)
        .from("notes")
        .update(patch)
        .eq("id", id)
        .eq("user_id", auth.userId)
        .select(NOTE_COLUMNS)
        .maybeSingle();
      if (error) throw new ApiError(500, "internal_error", "That note could not be saved.");
      if (data) {
        return jsonResponse({ note: notePayload(data as NoteRow) }, 200, {
          "X-McOS-Notes-API": "1",
        });
      }
    }
    // Not an owned note: fall through to create under the client-chosen id.
    // If that id belongs to another account the insert hits the primary key
    // and is reported as note_not_found below.
  }

  const { count, error: countError } = await notesDb(admin)
    .from("notes")
    .select("id", { count: "exact", head: true })
    .eq("user_id", auth.userId);
  if (countError) throw new ApiError(500, "internal_error", "That note could not be saved.");
  if ((count ?? 0) >= NOTES_PER_USER_MAX) {
    throw new ApiError(400, "note_limit_reached", "You have reached the limit of 1,000 notes.");
  }

  const { data, error } = await notesDb(admin)
    .from("notes")
    .insert({
      ...(id ? { id } : {}),
      user_id: auth.userId,
      title: title ?? "",
      body: noteBody ?? "",
    })
    .select(NOTE_COLUMNS)
    .single();
  if (error || !data) {
    if (id && error?.code === "23505") {
      throw new ApiError(404, "note_not_found", "That note was not found.");
    }
    throw new ApiError(500, "internal_error", "That note could not be saved.");
  }
  return jsonResponse({ note: notePayload(data as NoteRow) }, 200, { "X-McOS-Notes-API": "1" });
}

async function handleNotesDelete(
  request: Request,
  admin: Admin,
  auth: AuthenticatedUser,
  url: URL,
): Promise<Response> {
  rateLimit(request, "notes-write", 60, 10 * 60 * 1000);
  const id = queryUuid(url, "id");
  if (!id) throw badRequest("A note id is required.");
  const { data, error } = await notesDb(admin)
    .from("notes")
    .delete()
    .eq("id", id)
    .eq("user_id", auth.userId)
    .select("id");
  if (error) throw new ApiError(500, "internal_error", "That note could not be deleted.");
  if (!data || data.length === 0) {
    throw new ApiError(404, "note_not_found", "That note was not found.");
  }
  return jsonResponse({ ok: true }, 200, { "X-McOS-Notes-API": "1" });
}

// Notes dispatch runs before the generic signed-in switch so every method on
// this path (including unsupported ones) requires auth first, and so notes
// responses carry the X-McOS-Notes-API marker header even on a 401.
async function handleNotes(request: Request, admin: Admin, url: URL): Promise<Response> {
  try {
    const auth = await requireAuth(request, admin);
    switch (request.method) {
      case "GET":
        return await handleNotesGet(request, admin, auth);
      case "POST":
        return await handleNotesPost(request, admin, auth);
      case "DELETE":
        return await handleNotesDelete(request, admin, auth, url);
      default:
        throw new ApiError(
          405,
          "method_not_allowed",
          "That method is not supported for this endpoint.",
        );
    }
  } catch (error) {
    if (error instanceof ApiError) {
      return jsonResponse(
        { error: { code: error.code, message: error.message } },
        error.status,
        { "X-McOS-Notes-API": "1" },
      );
    }
    throw error;
  }
}

// --- Passkeys (WebAuthn) ---
//
// Browser ceremony on https://getmcos.lovable.app/passkey (Windows Hello /
// platform authenticators); the McOS app drives it through short-lived
// tickets and a PKCE-bound one-time code delivered to a loopback redirect.
// Credentials/tickets live in service-role-only tables (RLS on, no public
// policies). Tickets and codes are stored only as SHA-256 hashes.
// Verification is manual WebCrypto: attestation "none" (requested) or
// packed self-attestation, ES256 (-7) and RS256 (-257) credential keys.

const PASSKEY_RP_ID = "getmcos.lovable.app";
const PASSKEY_ORIGIN = "https://getmcos.lovable.app";
const PASSKEY_TICKET_TTL_MS = 10 * 60 * 1000;
const PASSKEY_CODE_TTL_MS = 5 * 60 * 1000;

type PasskeyTicketRow = {
  id: string;
  kind: "login" | "register";
  user_id: string | null;
  challenge: string;
  code_challenge: string | null;
  redirect_port: number | null;
  state: string | null;
  code_hash: string | null;
  expires_at: string;
  consumed_at: string | null;
  created_at: string;
};

type PasskeyCredentialRow = {
  credential_id: string;
  user_id: string;
  public_key: Record<string, unknown>;
  alg: number;
  sign_count: number;
  transports: string | null;
  created_at: string;
  last_used_at: string | null;
};

// passkey_* tables are not in the generated Database types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function passkeyDb(admin: Admin): any {
  return admin;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 100_000) {
    throw badRequest("A passkey field is not valid base64url.");
  }
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw badRequest("A passkey field is not valid base64url.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function randomBase64Url(byteLength: number): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data as BufferSource));
}

async function sha256HexOfText(text: string): Promise<string> {
  const digest = await sha256Bytes(new TextEncoder().encode(text));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

function uuidToBytes(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, "");
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function bytesToUuid(bytes: Uint8Array): string | null {
  if (bytes.length !== 16) return null;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

// Minimal CBOR decoder (definite lengths; maps, arrays, byte/text strings,
// ints, simple values). Enough for attestationObject + COSE keys.
type CborValue = number | string | boolean | null | Uint8Array | CborValue[] | Map<number | string, CborValue>;

function decodeCbor(bytes: Uint8Array, offset: number): { value: CborValue; next: number } {
  const fail = (): never => {
    throw badRequest("The passkey response could not be read.");
  };
  if (offset >= bytes.length) fail();
  const initial = bytes[offset] ?? 0;
  const major = initial >> 5;
  const info = initial & 0x1f;
  let pos = offset + 1;
  let arg = 0;
  if (info < 24) {
    arg = info;
  } else if (info === 24) {
    arg = bytes[pos] ?? fail();
    pos += 1;
  } else if (info === 25) {
    arg = ((bytes[pos] ?? fail()) << 8) | (bytes[pos + 1] ?? fail());
    pos += 2;
  } else if (info === 26) {
    arg =
      ((bytes[pos] ?? fail()) * 0x1000000 +
        ((bytes[pos + 1] ?? fail()) << 16) +
        ((bytes[pos + 2] ?? fail()) << 8) +
        (bytes[pos + 3] ?? fail())) >>>
      0;
    pos += 4;
  } else if (info === 27) {
    let big = 0n;
    for (let i = 0; i < 8; i += 1) big = (big << 8n) | BigInt(bytes[pos + i] ?? fail());
    pos += 8;
    if (big > BigInt(Number.MAX_SAFE_INTEGER)) fail();
    arg = Number(big);
  } else {
    fail();
  }
  switch (major) {
    case 0:
      return { value: arg, next: pos };
    case 1:
      return { value: -1 - arg, next: pos };
    case 2: {
      if (pos + arg > bytes.length) fail();
      return { value: bytes.slice(pos, pos + arg), next: pos + arg };
    }
    case 3: {
      if (pos + arg > bytes.length) fail();
      return { value: new TextDecoder().decode(bytes.subarray(pos, pos + arg)), next: pos + arg };
    }
    case 4: {
      const items: CborValue[] = [];
      for (let i = 0; i < arg; i += 1) {
        const decoded = decodeCbor(bytes, pos);
        items.push(decoded.value);
        pos = decoded.next;
      }
      return { value: items, next: pos };
    }
    case 5: {
      const map = new Map<number | string, CborValue>();
      for (let i = 0; i < arg; i += 1) {
        const key = decodeCbor(bytes, pos);
        if (typeof key.value !== "number" && typeof key.value !== "string") fail();
        const entry = decodeCbor(bytes, key.next);
        map.set(key.value as number | string, entry.value);
        pos = entry.next;
      }
      return { value: map, next: pos };
    }
    case 7: {
      if (info === 20) return { value: false, next: pos };
      if (info === 21) return { value: true, next: pos };
      if (info === 22 || info === 23) return { value: null, next: pos };
      return fail();
    }
    default:
      return fail();
  }
}

function parseClientData(
  clientDataJSON: Uint8Array,
  expectedType: "webauthn.create" | "webauthn.get",
  expectedChallenge: string,
): void {
  let parsed: { type?: unknown; challenge?: unknown; origin?: unknown; crossOrigin?: unknown };
  try {
    parsed = JSON.parse(new TextDecoder().decode(clientDataJSON)) as typeof parsed;
  } catch {
    throw badRequest("The passkey response could not be read.");
  }
  if (
    parsed.type !== expectedType ||
    typeof parsed.challenge !== "string" ||
    !timingSafeEqual(parsed.challenge, expectedChallenge) ||
    parsed.origin !== PASSKEY_ORIGIN ||
    parsed.crossOrigin === true
  ) {
    throw new ApiError(400, "passkey_verification_failed", "That passkey response did not verify.");
  }
}

type ParsedAuthData = {
  flags: number;
  signCount: number;
  credentialId?: Uint8Array;
  coseKey?: Map<number | string, CborValue>;
};

async function parseAuthData(authData: Uint8Array, expectAttested: boolean): Promise<ParsedAuthData> {
  if (authData.length < 37) throw badRequest("The passkey response could not be read.");
  const rpIdHash = authData.subarray(0, 32);
  const expectedHash = await sha256Bytes(new TextEncoder().encode(PASSKEY_RP_ID));
  const flags = authData[32] ?? 0;
  const signCount =
    ((authData[33] ?? 0) * 0x1000000 +
      ((authData[34] ?? 0) << 16) +
      ((authData[35] ?? 0) << 8) +
      (authData[36] ?? 0)) >>>
    0;
  if (!bytesEqual(rpIdHash, expectedHash) || !(flags & 0x01) || !(flags & 0x04)) {
    // rpIdHash must match; UP (0x01) and UV (0x04) are both required.
    throw new ApiError(400, "passkey_verification_failed", "That passkey response did not verify.");
  }
  const result: ParsedAuthData = { flags, signCount };
  if (flags & 0x40) {
    // Attested credential data: aaguid(16) + credIdLen(2) + credId + COSE key.
    if (authData.length < 55) throw badRequest("The passkey response could not be read.");
    const credIdLength = ((authData[53] ?? 0) << 8) | (authData[54] ?? 0);
    const credIdStart = 55;
    const credIdEnd = credIdStart + credIdLength;
    if (credIdLength === 0 || credIdEnd > authData.length) {
      throw badRequest("The passkey response could not be read.");
    }
    result.credentialId = authData.slice(credIdStart, credIdEnd);
    const decoded = decodeCbor(authData, credIdEnd);
    if (!(decoded.value instanceof Map)) throw badRequest("The passkey response could not be read.");
    result.coseKey = decoded.value;
  } else if (expectAttested) {
    throw new ApiError(400, "passkey_verification_failed", "That passkey response did not verify.");
  }
  return result;
}

function coseKeyToJwk(cose: Map<number | string, CborValue>): { alg: number; jwk: Record<string, unknown> } {
  const kty = cose.get(1);
  const alg = cose.get(3);
  if (kty === 2 && alg === -7) {
    // EC2 / ES256 / P-256
    const crv = cose.get(-1);
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (crv !== 1 || !(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) {
      throw badRequest("That passkey key type is not supported.");
    }
    return { alg: -7, jwk: { kty: "EC", crv: "P-256", x: bytesToBase64Url(x), y: bytesToBase64Url(y) } };
  }
  if (kty === 3 && alg === -257) {
    // RSA / RS256
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array) || n.length < 128) {
      throw badRequest("That passkey key type is not supported.");
    }
    return { alg: -257, jwk: { kty: "RSA", n: bytesToBase64Url(n), e: bytesToBase64Url(e) } };
  }
  throw badRequest("That passkey key type is not supported. Use Windows Hello or a platform passkey.");
}

function derEcdsaToRaw(der: Uint8Array): Uint8Array {
  // SEQUENCE { INTEGER r, INTEGER s } -> r||s padded to 32 bytes each.
  const fail = (): never => {
    throw new ApiError(400, "passkey_verification_failed", "That passkey signature did not verify.");
  };
  if (der.length < 8 || der[0] !== 0x30) fail();
  let pos = 2;
  if ((der[1] ?? 0) & 0x80) pos = 2 + ((der[1] ?? 0) & 0x7f);
  const readInt = (): Uint8Array => {
    if (der[pos] !== 0x02) fail();
    const length = der[pos + 1] ?? fail();
    const start = pos + 2;
    if (start + length > der.length) fail();
    let value = der.subarray(start, start + length);
    while (value.length > 32 && value[0] === 0) value = value.subarray(1);
    if (value.length > 32) fail();
    pos = start + length;
    const padded = new Uint8Array(32);
    padded.set(value, 32 - value.length);
    return padded;
  };
  const r = readInt();
  const s = readInt();
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

async function verifyPasskeySignature(
  alg: number,
  jwk: Record<string, unknown>,
  signature: Uint8Array,
  signedData: Uint8Array,
): Promise<boolean> {
  try {
    if (alg === -7) {
      const key = await crypto.subtle.importKey(
        "jwk",
        jwk as JsonWebKey,
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["verify"],
      );
      return await crypto.subtle.verify(
        { name: "ECDSA", hash: "SHA-256" },
        key,
        derEcdsaToRaw(signature) as BufferSource,
        signedData as BufferSource,
      );
    }
    if (alg === -257) {
      const key = await crypto.subtle.importKey(
        "jwk",
        jwk as JsonWebKey,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      return await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        key,
        signature as BufferSource,
        signedData as BufferSource,
      );
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    return false;
  }
  return false;
}

async function createPasskeyTicket(
  admin: Admin,
  fields: {
    kind: "login" | "register";
    userId?: string;
    codeChallenge?: string;
    redirectPort?: number;
    state?: string;
  },
): Promise<{ ticket: string; url: string }> {
  const ticket = randomBase64Url(32);
  const { error } = await passkeyDb(admin)
    .from("passkey_tickets")
    .insert({
      id: await sha256HexOfText(ticket),
      kind: fields.kind,
      user_id: fields.userId ?? null,
      challenge: randomBase64Url(32),
      code_challenge: fields.codeChallenge ?? null,
      redirect_port: fields.redirectPort ?? null,
      state: fields.state ?? null,
      expires_at: new Date(Date.now() + PASSKEY_TICKET_TTL_MS).toISOString(),
    });
  if (error) throw new ApiError(500, "internal_error", "Passkey sign-in could not be started.");
  return { ticket, url: `${PASSKEY_ORIGIN}/passkey?ticket=${encodeURIComponent(ticket)}` };
}

async function loadPasskeyTicket(admin: Admin, ticket: string): Promise<PasskeyTicketRow> {
  const { data, error } = await passkeyDb(admin)
    .from("passkey_tickets")
    .select("*")
    .eq("id", await sha256HexOfText(ticket))
    .maybeSingle();
  if (error) throw new ApiError(500, "internal_error", "Passkey sign-in could not be completed.");
  if (!data || data.consumed_at || new Date(data.expires_at).getTime() <= Date.now()) {
    throw new ApiError(400, "invalid_ticket", "That passkey link has expired. Start again from McOS Home.");
  }
  return data as PasskeyTicketRow;
}

async function handlePasskeyLoginStart(request: Request, admin: Admin): Promise<Response> {
  rateLimit(request, "passkey", 30, 10 * 60 * 1000);
  const body = await parseJsonBody(request);
  const codeChallenge = pickString(body, ["code_challenge", "codeChallenge"], {
    required: true,
    maxLength: 128,
    label: "code_challenge",
  })!;
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(codeChallenge)) throw badRequest("code_challenge is not valid.");
  const native = body["native"] === true;
  const rawPort = body["redirect_port"] ?? body["redirectPort"];
  if (!native && (typeof rawPort !== "number" || !Number.isInteger(rawPort) || rawPort < 1 || rawPort > 65535)) {
    throw badRequest("redirect_port is not valid.");
  }
  const state = pickString(body, ["state"], { maxLength: 512 });
  const created = await createPasskeyTicket(admin, {
    kind: "login",
    codeChallenge,
    ...(native ? {} : { redirectPort: rawPort as number }),
    ...(state ? { state } : {}),
  });
  return jsonResponse(created);
}

async function handlePasskeyRegisterStart(request: Request, admin: Admin): Promise<Response> {
  rateLimit(request, "passkey", 30, 10 * 60 * 1000);
  const auth = await requireAuth(request, admin);
  await parseJsonBody(request, true);
  const created = await createPasskeyTicket(admin, { kind: "register", userId: auth.userId });
  return jsonResponse(created);
}

async function handlePasskeyOptions(request: Request, admin: Admin): Promise<Response> {
  rateLimit(request, "passkey", 60, 10 * 60 * 1000);
  const body = await parseJsonBody(request);
  const ticket = pickString(body, ["ticket"], { required: true, maxLength: 256 })!;
  const row = await loadPasskeyTicket(admin, ticket);
  if (row.kind === "login") {
    return jsonResponse({
      kind: "login",
      options: {
        challenge: row.challenge,
        rpId: PASSKEY_RP_ID,
        allowCredentials: [],
        userVerification: "required",
        timeout: 120_000,
      },
    });
  }
  const { data: profile } = await admin
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", row.user_id ?? "")
    .maybeSingle();
  if (!profile || profile.disabled_at) {
    throw new ApiError(403, "account_disabled", "This account is disabled. Please contact Support.");
  }
  const { data: existing } = await passkeyDb(admin)
    .from("passkey_credentials")
    .select("credential_id,transports")
    .eq("user_id", row.user_id);
  return jsonResponse({
    kind: "register",
    options: {
      challenge: row.challenge,
      rp: { id: PASSKEY_RP_ID, name: "McOS" },
      user: {
        id: bytesToBase64Url(uuidToBytes(profile.id)),
        name: profile.email,
        displayName: profile.display_name || profile.email,
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 },
        { type: "public-key", alg: -257 },
      ],
      authenticatorSelection: {
        residentKey: "required",
        requireResidentKey: true,
        userVerification: "required",
      },
      attestation: "none",
      timeout: 120_000,
      excludeCredentials: ((existing ?? []) as { credential_id: string; transports: string | null }[]).map(
        (credential) => ({
          id: credential.credential_id,
          type: "public-key",
          ...(credential.transports ? { transports: credential.transports.split(",") } : {}),
        }),
      ),
    },
  });
}

function pickCredentialField(credential: Body, response: Body, name: string): string {
  const value = response[name] ?? credential[name];
  if (typeof value !== "string" || !value) throw badRequest(`credential response ${name} is required.`);
  return value;
}

async function claimPasskeyTicket(
  admin: Admin,
  row: PasskeyTicketRow,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const { data, error } = await passkeyDb(admin)
    .from("passkey_tickets")
    .update({ consumed_at: new Date().toISOString(), ...extra })
    .eq("id", row.id)
    .is("consumed_at", null)
    .select("id");
  if (error) throw new ApiError(500, "internal_error", "Passkey sign-in could not be completed.");
  if (!data || data.length === 0) {
    throw new ApiError(400, "invalid_ticket", "That passkey link has already been used. Start again from McOS Home.");
  }
}

async function handlePasskeyFinish(request: Request, admin: Admin): Promise<Response> {
  rateLimit(request, "passkey", 30, 10 * 60 * 1000);
  const body = await parseJsonBody(request);
  const ticket = pickString(body, ["ticket"], { required: true, maxLength: 256 })!;
  const credential = body["credential"];
  if (!credential || typeof credential !== "object" || Array.isArray(credential)) {
    throw badRequest("credential is required.");
  }
  const credentialBody = credential as Body;
  const response = credentialBody["response"];
  if (!response || typeof response !== "object" || Array.isArray(response)) {
    throw badRequest("credential response is required.");
  }
  const responseBody = response as Body;
  const credentialId = pickString(credentialBody, ["id"], { required: true, maxLength: 1024 })!;
  base64UrlToBytes(credentialId); // validate encoding
  const clientDataJSON = base64UrlToBytes(pickCredentialField(credentialBody, responseBody, "clientDataJSON"));
  const row = await loadPasskeyTicket(admin, ticket);

  if (row.kind === "register") {
    if (!row.user_id) throw new ApiError(400, "invalid_ticket", "That passkey link is not valid.");
    parseClientData(clientDataJSON, "webauthn.create", row.challenge);
    const attestationObject = base64UrlToBytes(
      pickCredentialField(credentialBody, responseBody, "attestationObject"),
    );
    const decoded = decodeCbor(attestationObject, 0);
    if (!(decoded.value instanceof Map)) throw badRequest("The passkey response could not be read.");
    const fmt = decoded.value.get("fmt");
    const authData = decoded.value.get("authData");
    const attStmt = decoded.value.get("attStmt");
    if (!(authData instanceof Uint8Array)) throw badRequest("The passkey response could not be read.");
    const parsed = await parseAuthData(authData, true);
    if (!parsed.credentialId || !parsed.coseKey) {
      throw new ApiError(400, "passkey_verification_failed", "That passkey response did not verify.");
    }
    if (bytesToBase64Url(parsed.credentialId) !== credentialId) {
      throw new ApiError(400, "passkey_verification_failed", "That passkey response did not verify.");
    }
    const { alg, jwk } = coseKeyToJwk(parsed.coseKey);
    if (fmt === "packed") {
      // Self-attestation only (no x5c): signature by the credential key over
      // authData || SHA256(clientDataJSON). We request attestation "none",
      // so certificate attestation should never arrive.
      if (!(attStmt instanceof Map) || attStmt.get("x5c") !== undefined) {
        throw new ApiError(400, "passkey_verification_failed", "That attestation type is not supported.");
      }
      const sig = attStmt.get("sig");
      if (!(sig instanceof Uint8Array)) {
        throw new ApiError(400, "passkey_verification_failed", "That passkey response did not verify.");
      }
      const clientDataHash = await sha256Bytes(clientDataJSON);
      const signed = new Uint8Array(authData.length + clientDataHash.length);
      signed.set(authData, 0);
      signed.set(clientDataHash, authData.length);
      if (!(await verifyPasskeySignature(alg, jwk, sig, signed))) {
        throw new ApiError(400, "passkey_verification_failed", "That passkey response did not verify.");
      }
    } else if (fmt !== "none") {
      throw new ApiError(400, "passkey_verification_failed", "That attestation type is not supported.");
    }
    const transportsRaw = credentialBody["transports"];
    const transports = Array.isArray(transportsRaw)
      ? transportsRaw.filter((value): value is string => typeof value === "string").slice(0, 8).join(",") || null
      : null;
    await claimPasskeyTicket(admin, row);
    const { error } = await passkeyDb(admin).from("passkey_credentials").insert({
      credential_id: credentialId,
      user_id: row.user_id,
      public_key: jwk,
      alg,
      sign_count: parsed.signCount,
      transports,
    });
    if (error) {
      if (/duplicate|unique/i.test(error.message ?? "")) {
        throw new ApiError(409, "passkey_exists", "That passkey is already added to an account.");
      }
      throw new ApiError(500, "internal_error", "That passkey could not be saved.");
    }
    return jsonResponse({ success: true });
  }

  // Login assertion.
  parseClientData(clientDataJSON, "webauthn.get", row.challenge);
  const authenticatorData = base64UrlToBytes(
    pickCredentialField(credentialBody, responseBody, "authenticatorData"),
  );
  const signature = base64UrlToBytes(pickCredentialField(credentialBody, responseBody, "signature"));
  const parsed = await parseAuthData(authenticatorData, false);
  const { data: stored, error: storedError } = await passkeyDb(admin)
    .from("passkey_credentials")
    .select("*")
    .eq("credential_id", credentialId)
    .maybeSingle();
  if (storedError) throw new ApiError(500, "internal_error", "Passkey sign-in could not be completed.");
  if (!stored) {
    throw new ApiError(401, "passkey_not_recognized", "That passkey is not added to a McOS account yet.");
  }
  const credentialRow = stored as PasskeyCredentialRow;
  const userHandleRaw = responseBody["userHandle"];
  if (typeof userHandleRaw === "string" && userHandleRaw) {
    const handleUuid = bytesToUuid(base64UrlToBytes(userHandleRaw));
    if (!handleUuid || handleUuid.toLowerCase() !== credentialRow.user_id.toLowerCase()) {
      throw new ApiError(400, "passkey_verification_failed", "That passkey response did not verify.");
    }
  }
  const clientDataHash = await sha256Bytes(clientDataJSON);
  const signed = new Uint8Array(authenticatorData.length + clientDataHash.length);
  signed.set(authenticatorData, 0);
  signed.set(clientDataHash, authenticatorData.length);
  if (!(await verifyPasskeySignature(credentialRow.alg, credentialRow.public_key, signature, signed))) {
    throw new ApiError(400, "passkey_verification_failed", "That passkey signature did not verify.");
  }
  const storedCount = Number(credentialRow.sign_count ?? 0);
  if (storedCount > 0 && parsed.signCount > 0 && parsed.signCount <= storedCount) {
    throw new ApiError(400, "passkey_verification_failed", "That passkey response did not verify.");
  }
  const code = randomBase64Url(32);
  await claimPasskeyTicket(admin, row, {
    user_id: credentialRow.user_id,
    code_hash: await sha256HexOfText(code),
    expires_at: new Date(Date.now() + PASSKEY_CODE_TTL_MS).toISOString(),
  });
  await passkeyDb(admin)
    .from("passkey_credentials")
    .update({ sign_count: parsed.signCount, last_used_at: new Date().toISOString() })
    .eq("credential_id", credentialId);
  const redirect = new URL(`http://127.0.0.1:${row.redirect_port ?? 0}/callback`);
  redirect.searchParams.set("code", code);
  if (row.state) redirect.searchParams.set("state", row.state);
  return jsonResponse({ redirect_url: redirect.toString() });
}

async function handlePasskeyExchange(request: Request, admin: Admin): Promise<Response> {
  rateLimit(request, "passkey", 30, 10 * 60 * 1000);
  const body = await parseJsonBody(request);
  const code = pickString(body, ["code"], { required: true, maxLength: 256 })!;
  const codeVerifier = pickString(body, ["code_verifier", "codeVerifier"], {
    required: true,
    maxLength: 256,
    label: "code_verifier",
  })!;
  const codeHash = await sha256HexOfText(code);
  const { data, error } = await passkeyDb(admin)
    .from("passkey_tickets")
    .select("*")
    .eq("code_hash", codeHash)
    .eq("kind", "login")
    .maybeSingle();
  if (error) throw new ApiError(500, "internal_error", "Passkey sign-in could not be completed.");
  const invalid = new ApiError(401, "invalid_code", "That sign-in code is not valid or has expired.");
  if (!data) throw invalid;
  const row = data as PasskeyTicketRow;
  if (!row.user_id || !row.code_challenge || new Date(row.expires_at).getTime() <= Date.now()) {
    throw invalid;
  }
  const computedChallenge = bytesToBase64Url(
    await sha256Bytes(new TextEncoder().encode(codeVerifier)),
  );
  if (!timingSafeEqual(computedChallenge, row.code_challenge)) throw invalid;
  // Single-use: atomically clear the code before issuing a session.
  const { data: claimed, error: claimError } = await passkeyDb(admin)
    .from("passkey_tickets")
    .update({ code_hash: null })
    .eq("id", row.id)
    .eq("code_hash", codeHash)
    .select("id");
  if (claimError) throw new ApiError(500, "internal_error", "Passkey sign-in could not be completed.");
  if (!claimed || claimed.length === 0) throw invalid;

  const { data: profile } = await admin
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", row.user_id)
    .maybeSingle();
  if (!profile) throw new ApiError(401, "unauthorized", "Your account profile could not be loaded.");
  if (profile.disabled_at) {
    throw new ApiError(403, "account_disabled", "This account is disabled. Please contact Support.");
  }
  // Mint a real Supabase session server-side: admin magic-link token hash,
  // exchanged immediately via verifyOtp. The link itself never leaves here.
  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: profile.email,
  });
  const tokenHash = linkData?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    throw new ApiError(500, "internal_error", "Passkey sign-in could not be completed.");
  }
  const supabase = await getAnonClient();
  const { data: verified, error: verifyError } = await supabase.auth.verifyOtp({
    token_hash: tokenHash,
    type: "magiclink",
  });
  if (verifyError || !verified.user || !verified.session) {
    throw new ApiError(500, "internal_error", "Passkey sign-in could not be completed.");
  }
  if (verified.user.id !== row.user_id) {
    throw new ApiError(500, "internal_error", "Passkey sign-in could not be completed.");
  }
  return jsonResponse({
    user: { id: verified.user.id, email: verified.user.email ?? profile.email },
    session: sessionPayload(verified.session),
    profile,
  });
}


// --- My Keys + News (McOS Home 1.1.4) ---
// Token-authenticated mirrors of the website's My Keys page
// (listMyKeys / claimProductKey / revealMyKey in platform.functions.ts),
// plus a public releases list for the News page. Keys are only ever
// returned masked (last_group) except claim/reveal to the signed-in owner.

async function handleKeysList(request: Request, admin: Admin): Promise<Response> {
  const auth = await requireAuth(request, admin);
  const [keysResult, activationsResult, devicesResult] = await Promise.all([
    admin
      .from("product_keys")
      .select("id,release_id,last_group,status,device_limit,created_at,revoked_at")
      .eq("user_id", auth.userId)
      .order("created_at", { ascending: false }),
    admin
      .from("activations")
      .select("id,key_id,device_id,created_at,revoked_at")
      .eq("user_id", auth.userId)
      .order("created_at", { ascending: false }),
    admin.from("devices").select("id,device_name,model").eq("user_id", auth.userId),
  ]);
  if (keysResult.error || activationsResult.error || devicesResult.error) {
    throw new ApiError(500, "internal_error", "Your product keys could not be loaded.");
  }
  const keys = keysResult.data ?? [];
  const releaseIds = [...new Set(keys.map((key) => key.release_id).filter(Boolean))] as string[];
  const versionByRelease = new Map<string, string>();
  if (releaseIds.length) {
    const { data: releases } = await admin.from("releases").select("id,version").in("id", releaseIds);
    for (const release of releases ?? []) versionByRelease.set(release.id, release.version);
  }
  const deviceById = new Map((devicesResult.data ?? []).map((device) => [device.id, device]));
  return jsonResponse({
    keys: keys.map((key) => {
      const acts = (activationsResult.data ?? []).filter((a) => a.key_id === key.id);
      const active = acts.filter((a) => !a.revoked_at);
      return {
        id: key.id,
        last_group: key.last_group,
        status: key.status,
        device_limit: key.device_limit,
        created_at: key.created_at,
        revoked_at: key.revoked_at,
        version: key.release_id ? (versionByRelease.get(key.release_id) ?? null) : null,
        active_activations: active.length,
        total_activations: acts.length,
        activated_devices: active
          .map((a) => deviceById.get(a.device_id)?.device_name ?? "Removed device")
          .join(", "),
        activations: acts.map((a) => ({
          id: a.id,
          device_id: a.device_id,
          device_name: deviceById.get(a.device_id)?.device_name ?? "Removed device",
          created_at: a.created_at,
          revoked_at: a.revoked_at,
        })),
      };
    }),
  });
}

async function handleKeysClaim(request: Request, admin: Admin): Promise<Response> {
  rateLimit(request, "keys", 30, 10 * 60 * 1000);
  const auth = await requireAuth(request, admin);
  await parseJsonBody(request, true);
  const keys = await import("@/lib/keys.server");
  const { data: existing, error } = await admin
    .from("product_keys")
    .select("id,key_ciphertext,last_group,device_limit")
    .eq("user_id", auth.userId)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new ApiError(500, "internal_error", "Your product key could not be loaded.");
  if (existing) {
    try {
      const key = await keys.decryptProductKey(existing.key_ciphertext);
      return jsonResponse({
        key,
        key_id: existing.id,
        last_group: existing.last_group,
        device_limit: existing.device_limit,
        created: false,
      });
    } catch {
      // Placeholder ciphertext (seeded by migration): rotate in fresh material.
      const material = await keys.createProductKeyMaterial();
      const { error: updateError } = await admin
        .from("product_keys")
        .update({
          key_hash: material.keyHash,
          key_ciphertext: material.keyCiphertext,
          last_group: material.lastGroup,
        })
        .eq("id", existing.id)
        .eq("user_id", auth.userId);
      if (updateError) throw new ApiError(500, "internal_error", "Your product key could not be repaired.");
      return jsonResponse({
        key: material.key,
        key_id: existing.id,
        last_group: material.lastGroup,
        device_limit: existing.device_limit,
        created: true,
      });
    }
  }
  const material = await keys.createProductKeyMaterial();
  const { data: created, error: createError } = await admin
    .from("product_keys")
    .insert({
      user_id: auth.userId,
      release_id: null,
      key_hash: material.keyHash,
      key_ciphertext: material.keyCiphertext,
      last_group: material.lastGroup,
    })
    .select("id,device_limit")
    .single();
  if (createError || !created) throw new ApiError(500, "internal_error", "Your product key could not be created.");
  return jsonResponse({
    key: material.key,
    key_id: created.id,
    last_group: material.lastGroup,
    device_limit: created.device_limit,
    created: true,
  });
}

async function handleKeysReveal(request: Request, admin: Admin): Promise<Response> {
  rateLimit(request, "keys", 30, 10 * 60 * 1000);
  const auth = await requireAuth(request, admin);
  const body = await parseJsonBody(request);
  const keyId = pickUuid(body, ["key_id", "keyId", "id"], "key_id");
  if (!keyId) throw badRequest("key_id is required.");
  const keys = await import("@/lib/keys.server");
  const { data: key, error } = await admin
    .from("product_keys")
    .select("id,key_ciphertext,last_group,status")
    .eq("id", keyId)
    .eq("user_id", auth.userId)
    .maybeSingle();
  if (error) throw new ApiError(500, "internal_error", "That product key could not be loaded.");
  if (!key) throw new ApiError(404, "key_not_found", "That product key was not found.");
  let plaintext: string;
  try {
    plaintext = await keys.decryptProductKey(key.key_ciphertext);
  } catch {
    throw new ApiError(500, "internal_error", "That product key could not be revealed. Try Claim my key to repair it.");
  }
  return jsonResponse({ id: key.id, key: plaintext, last_group: key.last_group, status: key.status });
}

async function handleNews(admin: Admin): Promise<Response> {
  const { data, error } = await admin
    .from("releases")
    .select("id,version,notes,released_at,iso_url,iso_sha256,iso_size_bytes,usb_url")
    .eq("is_published", true)
    .order("released_at", { ascending: false })
    .order("id")
    .limit(50);
  if (error) throw new ApiError(500, "internal_error", "McOS news could not be loaded.");
  const releases = (data ?? []).map((release) => ({ ...release, download_url: release.iso_url }));
  return jsonResponse({ releases, latest: releases[0] ?? null });
}

// --- McOS Live: Wallpapers catalog ---
//
// Published rows from public.wallpapers, newest first. Public and CORS-open
// so the McOS Live app (and anything else) can read the catalog without an
// account. Managed from the admin Wallpapers tab. If the table is missing or
// the query fails, an empty catalog is returned instead of an error so the
// app can fall back to its bundled wallpapers.

const WALLPAPER_COLUMNS = "id,name,type,url,thumb_url,season,created_at";
// Pre-0009 databases have no season column yet; retry without it (season
// then reports null) instead of returning an empty catalog.
const WALLPAPER_COLUMNS_LEGACY = "id,name,type,url,thumb_url,created_at";
const WALLPAPERS_MAX = 200;
const WALLPAPER_CORS_HEADERS = { "Access-Control-Allow-Origin": "*" };

// wallpapers is not in the generated Database types yet (same pattern as notes).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function wallpapersDb(admin: Admin): any {
  return admin;
}

type WallpaperRow = {
  id: string;
  name: string;
  type: string;
  url: string;
  thumb_url: string | null;
  season?: string | null;
  created_at: string;
};

async function handleWallpapers(request: Request, admin: Admin): Promise<Response> {
  rateLimit(request, "wallpapers-read", 120, 10 * 60 * 1000);
  const fetchWallpapers = (columns: string) =>
    wallpapersDb(admin)
      .from("wallpapers")
      .select(columns)
      .eq("is_published", true)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(WALLPAPERS_MAX);
  let { data, error } = await fetchWallpapers(WALLPAPER_COLUMNS);
  if (error) {
    console.error("[api/public] wallpapers season query failed, retrying legacy", error);
    ({ data, error } = await fetchWallpapers(WALLPAPER_COLUMNS_LEGACY));
  }
  if (error) {
    console.error("[api/public] wallpapers query failed", error);
    return jsonResponse({ wallpapers: [] }, 200, WALLPAPER_CORS_HEADERS);
  }
  const wallpapers = ((data ?? []) as WallpaperRow[]).map((row) => ({
    id: row.id,
    name: row.name,
    type: row.type,
    url: row.url,
    thumb_url: row.thumb_url,
    season: row.season ?? null,
    created_at: row.created_at,
  }));
  return jsonResponse({ wallpapers }, 200, WALLPAPER_CORS_HEADERS);
}

// --- Ribbon City AAA: game patch line (separate from McOS /linux) ---
const GAME_COLUMNS = "id,game,version,channel,notes,mcapp_url,exe_url,deb_url,sha256,size_bytes,mandatory,released_at,created_at";
const GAME_CORS = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=60" };
const GAME_SEED = {
  id: "seed", game: "ribbon-city", version: "0.1.0", channel: "stable",
  notes: "Ribbon City AAA 0.1.0 - new UI, unskippable intro, Defiance menu, real patch updates. Old UI 0.0.9 updates to new UI.",
  mcapp_url: "https://drive.usercontent.google.com/download?id=1ahJqjAIb11sZDfmTALK0l09yF3VujmTv&export=download&confirm=t",
  exe_url: "https://drive.usercontent.google.com/download?id=1sWRkVLem9NLpXKHlXLU2IGQEA3CiQGYE&export=download&confirm=t",
  deb_url: "https://drive.usercontent.google.com/download?id=1mhTfqBnZNrKixElI1AgycshYkQV8CSXt&export=download&confirm=t",
  sha256: "6caeea039f7c3facdbcc8af87c640412e80915ef2f15d02945747da91b5411ec", size_bytes: 683014,
  mandatory: false, released_at: "2026-12-28T00:00:00.000Z", created_at: "2026-12-28T00:00:00.000Z",
};
const GAME_DOWNLOADS_DETAIL: Record<string, { sha256: string; size_bytes: number }> = {
  mcapp: { sha256: "6caeea039f7c3facdbcc8af87c640412e80915ef2f15d02945747da91b5411ec", size_bytes: 683014 },
  exe: { sha256: "7b11892f5d3f2fb89b5942316600dcd82ebea278533c49de6de90b828a558a19", size_bytes: 97116798 },
  deb: { sha256: "a77c6b007134daff3d1e4df697a7ef2180fd7bf8ec40a8e362cbdbb112462c42", size_bytes: 90973220 },
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function gameDb(admin: Admin): any { return admin; }
type GameRow = typeof GAME_SEED;
function gameShape(row: GameRow) {
  return {
    game: row.game, name: "Ribbon City AAA", version: row.version, channel: row.channel,
    notes: row.notes, released_at: row.released_at, mandatory: row.mandatory,
    downloads: { mcapp: row.mcapp_url, exe: row.exe_url, deb: row.deb_url },
    downloads_detail: row.version === "0.1.0" ? GAME_DOWNLOADS_DETAIL : null,
    sha256: row.sha256, size_bytes: row.size_bytes,
    manifest_url: "https://getmcos.lovable.app/api/public/game/manifest",
    page_url: "https://getmcos.lovable.app/game",
  };
}
async function fetchGameReleases(request: Request, admin: Admin): Promise<GameRow[]> {
  rateLimit(request, "game-read", 240, 10 * 60 * 1000);
  const url = new URL(request.url);
  const game = (url.searchParams.get("game") || "ribbon-city").slice(0, 80);
  const channel = url.searchParams.get("channel") === "preview" ? "preview" : "stable";
  const { data, error } = await gameDb(admin).from("game_releases").select(GAME_COLUMNS)
    .eq("game", game).eq("channel", channel).eq("is_published", true)
    .order("released_at", { ascending: false }).order("id").limit(50);
  if (error || !data || data.length === 0) {
    // Table may not be migrated yet: serve the seed so the line is real
    // from first deploy; admin-published rows take over once present.
    if (error) console.error("[api/public] game_releases query failed, serving seed", error);
    return channel === "stable" && game === "ribbon-city" ? [GAME_SEED] : [];
  }
  return data as GameRow[];
}
async function handleGameManifest(request: Request, admin: Admin): Promise<Response> {
  const rows = await fetchGameReleases(request, admin);
  if (!rows[0]) return jsonResponse({ error: { code: "no_release", message: "No game release is published yet." } }, 404, GAME_CORS);
  return jsonResponse(gameShape(rows[0]), 200, GAME_CORS);
}
async function handleGameReleases(request: Request, admin: Admin): Promise<Response> {
  const rows = await fetchGameReleases(request, admin);
  return jsonResponse({ game: "ribbon-city", releases: rows.map(gameShape), latest: rows[0] ? gameShape(rows[0]) : null }, 200, GAME_CORS);
}
async function handleGameManifestTxt(request: Request, admin: Admin): Promise<Response> {
  const rows = await fetchGameReleases(request, admin);
  const r = rows[0];
  if (!r) return new Response("error=no_release\n", { status: 404, headers: { "Content-Type": "text/plain", ...GAME_CORS } });
  const lines = [
    `game=${r.game}`, `version=${r.version}`, `channel=${r.channel}`,
    `notes=${(r.notes || "").replace(/[\r\n]+/g, " ")}`,
    `mcapp=${r.mcapp_url ?? ""}`, `exe=${r.exe_url ?? ""}`, `deb=${r.deb_url ?? ""}`,
    `sha256=${r.sha256 ?? ""}`, `size_bytes=${r.size_bytes ?? ""}`,
    `mandatory=${r.mandatory ? "1" : "0"}`, `released_at=${r.released_at}`,
  ];
  return new Response(lines.join("\n") + "\n", { headers: { "Content-Type": "text/plain; charset=utf-8", ...GAME_CORS } });
}

async function handlePasskeysList(request: Request, admin: Admin): Promise<Response> {
  rateLimit(request, "passkey", 60, 10 * 60 * 1000);
  const auth = await requireAuth(request, admin);
  const { data, error } = await passkeyDb(admin)
    .from("passkey_credentials")
    .select("credential_id,created_at,last_used_at")
    .eq("user_id", auth.userId)
    .order("created_at", { ascending: true });
  if (error) throw new ApiError(500, "internal_error", "Your passkeys could not be loaded.");
  return jsonResponse({
    passkeys: ((data ?? []) as { credential_id: string; created_at: string; last_used_at: string | null }[]).map(
      (credential) => ({
        id: credential.credential_id,
        created_at: credential.created_at,
        last_used_at: credential.last_used_at,
      }),
    ),
  });
}

async function handlePasskeyDelete(request: Request, admin: Admin, url: URL): Promise<Response> {
  rateLimit(request, "passkey", 60, 10 * 60 * 1000);
  const auth = await requireAuth(request, admin);
  const id = url.searchParams.get("id")?.trim();
  if (!id || id.length > 1024) throw badRequest("A passkey id is required.");
  const { data, error } = await passkeyDb(admin)
    .from("passkey_credentials")
    .delete()
    .eq("credential_id", id)
    .eq("user_id", auth.userId)
    .select("credential_id");
  if (error) throw new ApiError(500, "internal_error", "That passkey could not be removed.");
  if (!data || data.length === 0) throw new ApiError(404, "passkey_not_found", "That passkey was not found.");
  return jsonResponse({ success: true });
}

const MCAI_ACTIONS = [
  "open_app",
  "create_file",
  "move_mouse",
  "click_mouse",
  "type_text",
  "set_volume",
  "snap_window",
  "open_settings",
  "screenshot",
] as const;

export async function handleMcaiChat(request: Request) {
  const body = await request.json().catch(() => ({}));
  const prompt = String(body?.prompt ?? "").slice(0, 2000).trim();
  const context = String(body?.context ?? "").slice(0, 500);
  if (!prompt) {
    return Response.json(
      { error: { code: "invalid_request", message: "prompt is required" } },
      { status: 400 },
    );
  }
  const key = process.env["GROQ_API_KEY"];
  if (!key) {
    return Response.json(
      { error: { code: "mcai_not_configured", message: "Live McAI is not configured yet." } },
      { status: 503 },
    );
  }
  const model = process.env["MCAI_GROQ_MODEL"] || "qwen/qwen3.8-27b";
  const system = [
    "You are McAI Copilot inside McOS, a friendly OS for old PCs and older users.",
    'Reply briefly and plainly. Return ONLY JSON: {"reply": string, "actions": []}.',
    "Actions are proposals; McOS asks the user before running any of them.",
    "Allowed action types: " + MCAI_ACTIONS.join(", ") + ".",
    "open_app: {type, app}. create_file: {type, path (basename .txt/.md), content}.",
    "move_mouse/click_mouse: {type, x, y} with x,y 0-1000. type_text: {type, text}.",
    "set_volume: {type, volume 0-100}. snap_window: {type, layout: left|right|full|top-left|top-right|bottom-left|bottom-right|left-third|center-third|right-third}.",
    "open_settings/screenshot: {type}. Never propose shell, delete, install, power, or paths outside Documents.",
    "Context: " + context,
  ].join("\n");
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: prompt },
      ],
      temperature: 0.6,
      max_completion_tokens: 700,
      reasoning_effort: "none",
      response_format: { type: "json_object" },
    }),
  });
  if (!res.ok) {
    return Response.json(
      { error: { code: "mcai_upstream", message: "Live McAI could not answer right now." } },
      { status: 502 },
    );
  }
  const data: any = await res.json();
  let parsed: any = {};
  try {
    parsed = JSON.parse(data?.choices?.[0]?.message?.content ?? "{}");
  } catch {
    // Fall through to the friendly fallback below.
  }
  const reply = String(parsed?.reply ?? "Sorry, I could not answer that.").slice(0, 1200);
  const actions = Array.isArray(parsed?.actions)
    ? parsed.actions.filter((a: any) => MCAI_ACTIONS.includes(a?.type)).slice(0, 6)
    : [];
  return Response.json({ reply, actions, model });
}

// --- Syntropic proxy for the Arro Browser McAI sidebar ---
//
// Thin proxy to Syntropic (Jack's AI). The key comes ONLY from the
// SYNTROPIC_API_KEY server secret: never hardcoded, returned, or logged.
// Auth + rate limit mirror mcai/chat (requireAuth in the dispatcher,
// 30/min bucket). Model is forced server-side; chat contents are not stored.
export async function handleSyntropicChat(request: Request) {
  const body = await request.json().catch(() => null);
  const messages = Array.isArray(body?.messages) ? body.messages : null;
  if (
    !messages ||
    messages.length < 1 ||
    messages.length > 50 ||
    messages.some((m: any) => !m || typeof m.content !== "string" || m.content.length > 20000)
  ) {
    return Response.json(
      {
        error: {
          code: "invalid_request",
          message: "messages must be 1-50 items with string content (max 20000 chars each)",
        },
      },
      { status: 400 },
    );
  }
  if (body?.context !== undefined && (typeof body.context !== "string" || body.context.length > 6000)) {
    return Response.json(
      { error: { code: "invalid_request", message: "context must be a string (max 6000 chars)" } },
      { status: 400 },
    );
  }
  if (body?.tools !== undefined && (!Array.isArray(body.tools) || body.tools.length > 12)) {
    return Response.json(
      { error: { code: "invalid_request", message: "tools must be an array (max 12)" } },
      { status: 400 },
    );
  }
  if (body?.system !== undefined && typeof body.system !== "string") {
    return Response.json(
      { error: { code: "invalid_request", message: "system must be a string" } },
      { status: 400 },
    );
  }
  const key = process.env["SYNTROPIC_API_KEY"];
  if (!key) {
    return Response.json(
      { error: { code: "syntropic_not_configured", message: "SYNTROPIC_API_KEY not configured" } },
      { status: 503 },
    );
  }
  const payload: Record<string, unknown> = {
    // 4.5: client may pick 5-6 (default) or 5-5 (fallback); nothing else.
    model: body?.model === "syntropic-one-5-5" ? "syntropic-one-5-5" : "syntropic-one-5-6",
    messages: messages.map((m: any) => ({
      role: ["user", "assistant", "tool"].includes(m.role) ? m.role : "user",
      content: m.content,
      ...(m.role === "tool" && typeof m.name === "string" ? { name: m.name.slice(0, 64) } : {}),
    })),
  };
  if (typeof body.system === "string" && body.system) payload.system = body.system.slice(0, 4000);
  if (typeof body.context === "string" && body.context) payload.context = body.context;
  if (Array.isArray(body.tools) && body.tools.length) payload.tools = body.tools;
  let res: Response;
  try {
    res = await fetch("https://syntropic.base44.app/api/public-routes/v1/chat", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    return Response.json(
      { error: { code: "syntropic_upstream", message: "Syntropic could not be reached." } },
      { status: 502 },
    );
  }
  const text = await res.text();
  return new Response(text, {
    status: res.status,
    headers: { "Content-Type": "application/json" },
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
  "devices/rename",
  "devices/remove",
  "activate",
  "activate/validate",
  "cloud/upload",
  "cloud/list",
  "cloud/download",
  "cloud/file",
  "cloud/share",
  "support",
  "notes",
  "mcai/chat",
  "syntropic/chat",
  "cloud/settings-backup",
  "release/latest",
  "app/latest",
  "auth/passkey/login/start",
  "auth/passkey/register/start",
  "auth/passkey/options",
  "auth/passkey/finish",
  "auth/passkey/exchange",
  "auth/passkeys",
  "auth/passkey",
  "keys",
  "keys/claim",
  "keys/reveal",
  "news",
  "releases",
  "wallpapers",
  "game/manifest",
  "game/releases",
  "game/manifest.txt",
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
          version: "1.3.0",
          setup_url:
            "https://drive.usercontent.google.com/download?id=1Q437mRjft-xnFrJNNpbXT75Nvn7V19Ng&export=download&confirm=t",
          sha256: "845e3d9895ecc40071636c51ef1d3e941a303705389e94ccbbd1cd5c122ab8d0",
          size: 1814490,
          notes: "Notes that sync with getmcos, Photos, ISO Library, dashboard widgets, accent picker, and backup reminders.",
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
      case "GET news":
      case "GET releases": {
        const admin = await getAdmin();
        return await handleNews(admin);
      }
      case "GET wallpapers": {
        const admin = await getAdmin();
        return await handleWallpapers(request, admin);
      }
      case "GET game/manifest": {
        const admin = await getAdmin();
        return await handleGameManifest(request, admin);
      }
      case "GET game/releases": {
        const admin = await getAdmin();
        return await handleGameReleases(request, admin);
      }
      case "GET game/manifest.txt": {
        const admin = await getAdmin();
        return await handleGameManifestTxt(request, admin);
      }
      case "OPTIONS game/manifest":
      case "OPTIONS game/releases":
      case "OPTIONS game/manifest.txt":
      case "OPTIONS wallpapers":
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, OPTIONS",
            "Access-Control-Allow-Headers": "Content-Type",
          },
        });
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
      case "POST auth/passkey/login/start":
        return await handlePasskeyLoginStart(request, admin);
      case "POST auth/passkey/register/start":
        return await handlePasskeyRegisterStart(request, admin);
      case "POST auth/passkey/options":
        return await handlePasskeyOptions(request, admin);
      case "POST auth/passkey/finish":
        return await handlePasskeyFinish(request, admin);
      case "POST auth/passkey/exchange":
        return await handlePasskeyExchange(request, admin);
      case "GET auth/passkeys":
        return await handlePasskeysList(request, admin);
      case "DELETE auth/passkey":
      case "DELETE auth/passkeys":
        return await handlePasskeyDelete(request, admin, url);
      case "GET keys":
        return await handleKeysList(request, admin);
      case "POST keys/claim":
        return await handleKeysClaim(request, admin);
      case "POST keys/reveal":
        return await handleKeysReveal(request, admin);
      case "POST cloud/settings-backup":
        return await handleSettingsBackupPost(request, admin);
      case "GET cloud/settings-backup":
        return await handleSettingsBackupGet(request, admin, url);
      case "GET notes":
      case "POST notes":
      case "DELETE notes":
        return await handleNotes(request, admin, url);
    }

    // Any other method on notes still requires auth (then 405s in handleNotes).
    if (path === "notes") {
      return await handleNotes(request, admin, url);
    }

    // Everything below requires a signed-in account.
    const auth = await requireAuth(request, admin);
    switch (route) {
      case "POST mcai/chat":
        rateLimit(request, "mcai", 30, 60_000);
        return await handleMcaiChat(request);
      case "POST syntropic/chat":
        rateLimit(request, "syntropic", 30, 60_000);
        return await handleSyntropicChat(request);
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
      case "POST devices/rename":
        return await handleDeviceRename(request, admin, auth);
      case "DELETE devices":
      case "POST devices/remove":
        return await handleDeviceRemove(request, admin, auth, url);
      case "POST cloud/share":
      case "GET cloud/share":
        return await handleCloudShare(request, admin, auth, url);
      case "POST support":
        return await handleSupportPost(request, admin, auth);
      case "GET support":
        return await handleSupportGet(request, admin, auth);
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
