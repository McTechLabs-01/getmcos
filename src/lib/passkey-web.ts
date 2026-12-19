import { supabase } from "@/integrations/supabase/client";

// Browser WebAuthn for getmcos itself, reusing the same passkey server
// endpoints/tables as McOS Home (rpId getmcos.lovable.app), so a passkey
// registered in Home or on the website works in both places.

export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && "PublicKeyCredential" in window && Boolean(navigator.credentials);
}

function b64urlToBytes(value: string): ArrayBuffer {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function bytesToB64url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function postJson(path: string, payload: unknown, accessToken?: string): Promise<Record<string, unknown>> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const error = data["error"] as { message?: string } | undefined;
    throw new Error(error?.message || "Something went wrong. Please try again.");
  }
  return data;
}

function friendly(cause: unknown): Error {
  if (cause instanceof DOMException && cause.name === "NotAllowedError")
    return new Error("The passkey prompt was cancelled or timed out. Try again and approve Windows Hello.");
  if (cause instanceof DOMException && cause.name === "InvalidStateError")
    return new Error("That passkey is already added on this device.");
  return cause instanceof Error ? cause : new Error("Passkey sign-in failed. Please try again.");
}

async function runCeremony(ticket: string): Promise<Record<string, unknown>> {
  const { kind, options } = (await postJson("/api/public/auth/passkey/options", { ticket })) as unknown as {
    kind: "login" | "register";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    options: any;
  };
  let credential: PublicKeyCredential | null;
  if (kind === "register") {
    credential = (await navigator.credentials.create({
      publicKey: {
        ...options,
        challenge: b64urlToBytes(options.challenge),
        user: { ...options.user, id: b64urlToBytes(options.user.id) },
        excludeCredentials: (options.excludeCredentials ?? []).map((e: { id: string }) => ({ ...e, id: b64urlToBytes(e.id) })),
      },
    })) as PublicKeyCredential | null;
  } else {
    credential = (await navigator.credentials.get({
      publicKey: {
        ...options,
        challenge: b64urlToBytes(options.challenge),
        allowCredentials: (options.allowCredentials ?? []).map((e: { id: string }) => ({ ...e, id: b64urlToBytes(e.id) })),
      },
    })) as PublicKeyCredential | null;
  }
  if (!credential) throw new Error("No passkey was provided. Please try again.");
  const response = credential.response as AuthenticatorAttestationResponse | AuthenticatorAssertionResponse;
  const transports =
    "getTransports" in response && typeof response.getTransports === "function" ? response.getTransports() : undefined;
  return postJson("/api/public/auth/passkey/finish", {
    ticket,
    credential: {
      id: credential.id,
      type: credential.type,
      ...(transports ? { transports } : {}),
      response: {
        clientDataJSON: bytesToB64url(response.clientDataJSON),
        ...("attestationObject" in response ? { attestationObject: bytesToB64url(response.attestationObject) } : {}),
        ...("authenticatorData" in response
          ? {
              authenticatorData: bytesToB64url(response.authenticatorData),
              signature: bytesToB64url(response.signature),
              ...(response.userHandle ? { userHandle: bytesToB64url(response.userHandle) } : {}),
            }
          : {}),
      },
    },
  });
}

export async function signInWithPasskey(): Promise<void> {
  if (!passkeysSupported()) throw new Error("This browser does not support passkeys. Try Microsoft Edge or Chrome.");
  try {
    const verifier = bytesToB64url(crypto.getRandomValues(new Uint8Array(32)).buffer);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const state = bytesToB64url(crypto.getRandomValues(new Uint8Array(16)).buffer);
    const start = await postJson("/api/public/auth/passkey/login/start", {
      code_challenge: bytesToB64url(digest),
      native: true,
      state,
    });
    const ticket = start["ticket"];
    if (typeof ticket !== "string" || !ticket) throw new Error("Passkey sign-in didn't start. Please try again.");
    const result = await runCeremony(ticket);
    const redirect = result["redirect_url"];
    if (typeof redirect !== "string") throw new Error("Passkey sign-in didn't complete. Please try again.");
    const url = new URL(redirect, window.location.origin);
    const code = url.searchParams.get("code");
    if (!code || url.searchParams.get("state") !== state)
      throw new Error("That sign-in code is not valid or has expired. Please try again.");
    const exchanged = await postJson("/api/public/auth/passkey/exchange", { code, code_verifier: verifier });
    const session = (exchanged["session"] ?? exchanged) as { access_token?: string; refresh_token?: string };
    if (!session.access_token || !session.refresh_token) throw new Error("Passkey sign-in didn't complete. Please try again.");
    const { error } = await supabase.auth.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
    if (error) throw error;
  } catch (cause) {
    throw friendly(cause);
  }
}

export type PasskeyInfo = { id: string; name?: string; created_at?: string; last_used_at?: string };

async function accessToken(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sign in first, then add a passkey.");
  return token;
}

export async function listPasskeys(): Promise<PasskeyInfo[]> {
  const token = await accessToken();
  const response = await fetch("/api/public/auth/passkeys", { headers: { Authorization: `Bearer ${token}` } });
  const data = (await response.json().catch(() => ({}))) as { passkeys?: PasskeyInfo[]; error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message || "Could not load your passkeys.");
  return data.passkeys ?? [];
}

export async function addPasskey(): Promise<void> {
  if (!passkeysSupported()) throw new Error("This browser does not support passkeys. Try Microsoft Edge or Chrome.");
  try {
    const token = await accessToken();
    const start = await postJson("/api/public/auth/passkey/register/start", {}, token);
    const ticket = start["ticket"];
    if (typeof ticket !== "string" || !ticket) throw new Error("Adding a passkey didn't start. Please try again.");
    await runCeremony(ticket);
  } catch (cause) {
    throw friendly(cause);
  }
}

export async function removePasskey(id: string): Promise<void> {
  const token = await accessToken();
  const response = await fetch(`/api/public/auth/passkeys?id=${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    const data = (await response.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(data.error?.message || "Could not remove that passkey.");
  }
}
