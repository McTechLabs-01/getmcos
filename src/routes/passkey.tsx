import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { pageHead } from "@/lib/head";
import { McosWordmark } from "@/components/McosLogo";
import { Button } from "@/components/ui/button";

// Browser passkey ceremony for McOS Home: the app opens this page with a
// short-lived ticket, Windows Hello (or another platform authenticator)
// creates/asserts a discoverable credential for getmcos.lovable.app, and
// login finishes by redirecting to the app's loopback callback.

export const Route = createFileRoute("/passkey")({
  head: () =>
    pageHead("Passkey — McOS", "Sign in to your McOS account with Windows Hello or a passkey."),
  validateSearch: (search: Record<string, unknown>) => ({
    ticket: typeof search["ticket"] === "string" ? search["ticket"] : "",
  }),
  component: PasskeyPage,
});

function base64UrlToBytes(value: string): ArrayBuffer {
  const padded =
    value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function bytesToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

type OptionsResponse = {
  kind: "login" | "register";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  options: any;
};

async function postJson(path: string, payload: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const error = data["error"] as { message?: string } | undefined;
    throw new Error(error?.message || "Something went wrong. Please try again.");
  }
  return data;
}

function PasskeyPage() {
  const { ticket } = Route.useSearch();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [supported, setSupported] = useState<boolean | null>(null);

  useEffect(() => {
    setSupported(
      typeof window !== "undefined" &&
        "PublicKeyCredential" in window &&
        Boolean(navigator.credentials),
    );
  }, []);

  async function run() {
    setBusy(true);
    setError("");
    try {
      if (!ticket) {
        throw new Error("This passkey link is missing its ticket. Start again from McOS Home.");
      }
      const { kind, options } = (await postJson("/api/public/auth/passkey/options", {
        ticket,
      })) as unknown as OptionsResponse;
      let credential: PublicKeyCredential | null;
      if (kind === "register") {
        const publicKey: PublicKeyCredentialCreationOptions = {
          ...options,
          challenge: base64UrlToBytes(options.challenge),
          user: { ...options.user, id: base64UrlToBytes(options.user.id) },
          excludeCredentials: (options.excludeCredentials ?? []).map(
            (entry: { id: string; type: string; transports?: string[] }) => ({
              ...entry,
              id: base64UrlToBytes(entry.id),
            }),
          ),
        };
        credential = (await navigator.credentials.create({
          publicKey,
        })) as PublicKeyCredential | null;
      } else {
        const publicKey: PublicKeyCredentialRequestOptions = {
          ...options,
          challenge: base64UrlToBytes(options.challenge),
          allowCredentials: (options.allowCredentials ?? []).map(
            (entry: { id: string; type: string; transports?: string[] }) => ({
              ...entry,
              id: base64UrlToBytes(entry.id),
            }),
          ),
        };
        credential = (await navigator.credentials.get({
          publicKey,
        })) as PublicKeyCredential | null;
      }
      if (!credential) throw new Error("No passkey was provided. Please try again.");
      const response = credential.response as
        AuthenticatorAttestationResponse | AuthenticatorAssertionResponse;
      const transports =
        "getTransports" in response && typeof response.getTransports === "function"
          ? response.getTransports()
          : undefined;
      const result = await postJson("/api/public/auth/passkey/finish", {
        ticket,
        credential: {
          id: credential.id,
          type: credential.type,
          ...(transports ? { transports } : {}),
          response: {
            clientDataJSON: bytesToBase64Url(response.clientDataJSON),
            ...("attestationObject" in response
              ? { attestationObject: bytesToBase64Url(response.attestationObject) }
              : {}),
            ...("authenticatorData" in response
              ? {
                  authenticatorData: bytesToBase64Url(response.authenticatorData),
                  signature: bytesToBase64Url(response.signature),
                  ...(response.userHandle
                    ? { userHandle: bytesToBase64Url(response.userHandle) }
                    : {}),
                }
              : {}),
          },
        },
      });
      if (typeof result["redirect_url"] === "string") {
        setDone("You can close this tab, you're signed in in McOS Home");
        window.location.href = result["redirect_url"];
        // The loopback page also tries to close; this covers browsers
        // that let a script-opened tab close itself.
        setTimeout(() => window.close(), 1200);
        return;
      }
      setDone("Passkey added! You can close this tab, you're signed in in McOS Home");
      setTimeout(() => window.close(), 1200);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "NotAllowedError") {
        setError(
          "The passkey prompt was cancelled or timed out. Tap Continue and approve Windows Hello to try again.",
        );
      } else if (cause instanceof DOMException && cause.name === "InvalidStateError") {
        setError("That passkey is already added on this device.");
      } else {
        setError(
          cause instanceof Error ? cause.message : "Something went wrong. Please try again.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page-shell flex min-h-[85vh] items-center justify-center">
      <div className="glass-panel w-full max-w-xl p-7 sm:p-10">
        <McosWordmark className="justify-center" />
        <h1 className="mt-8 text-center text-3xl font-black tracking-tight">
          Continue with a passkey
        </h1>
        <p className="mt-3 text-center text-lg leading-8 text-muted-foreground">
          Use Windows Hello — your face, fingerprint, or PIN — to sign in to your McOS account. No
          password needed.
        </p>
        <div className="mt-8 space-y-5">
          {supported === false ? (
            <p className="form-error" role="alert">
              This browser does not support passkeys. Open this link in Microsoft Edge or Chrome on
              Windows, or sign in with your password in McOS Home instead.
            </p>
          ) : null}
          {!ticket ? (
            <p className="form-error" role="alert">
              This passkey link is missing its ticket. Start again from McOS Home.
            </p>
          ) : null}
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          {done ? (
            <p className="rounded-xl bg-success/10 p-4 text-center text-success" role="status">
              {done}
            </p>
          ) : (
            <Button
              type="button"
              className="gradient-button w-full"
              size="lg"
              disabled={busy || supported === false || !ticket}
              onClick={() => void run()}
            >
              {busy ? "Waiting for Windows Hello…" : "Continue with passkey"}
            </Button>
          )}
          <p className="text-center text-sm text-muted-foreground">
            This link expires in 10 minutes and works once. Your passkey never leaves this device —
            McOS only receives a signed proof that it is you.
          </p>
        </div>
      </div>
    </div>
  );
}
