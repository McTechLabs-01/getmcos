// Server-only product-key and activation-token cryptography.
//
// Product keys are 25 characters in five groups of five
// (XXXXX-XXXXX-XXXXX-XXXXX-XXXXX) drawn from a 32-character alphabet with
// the ambiguous characters 0, O, 1 and I removed. Only a SHA-256 hash (for
// lookup) and an AES-GCM ciphertext (so the owner can reveal the key again)
// are ever stored; the plaintext key exists only in the response that
// creates or reveals it.
//
// Encryption key material comes from MCOS_KEY_ENCRYPTION_SECRET, falling
// back to SUPABASE_SERVICE_ROLE_KEY. Rotating whichever secret is in use
// makes previously stored ciphertexts undecryptable, so set
// MCOS_KEY_ENCRYPTION_SECRET explicitly before issuing real keys.

/** Features unlocked by an activated product key. */
export const FEATURES = [
  "personalization",
  "cloud_sync",
  "dynamic_island_customization",
  "smooth_scaling",
] as const;

export type McOSFeature = (typeof FEATURES)[number];

/** How long an activation token stays valid before McOS must re-activate. */
export const ACTIVATION_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// A-Z without I and O, plus 2-9: exactly 32 symbols, so masking a random
// byte with 31 is an unbiased draw.
const KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const KEY_GROUPS = 5;
const KEY_GROUP_LENGTH = 5;
const KEY_LENGTH = KEY_GROUPS * KEY_GROUP_LENGTH;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** SHA-256 of a string (UTF-8) or raw bytes, as lowercase hex. */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const data = typeof input === "string" ? textEncoder.encode(input) : input;
  const digest = await crypto.subtle.digest("SHA-256", data as BufferSource);
  return toHex(new Uint8Array(digest));
}

/** Generate a new product key, e.g. "K7QX2-9M4TD-...". */
export function generateProductKey(): string {
  const random = new Uint8Array(KEY_LENGTH);
  crypto.getRandomValues(random);
  const chars = Array.from(random, (byte) => KEY_ALPHABET[byte & 31]);
  const groups: string[] = [];
  for (let i = 0; i < KEY_GROUPS; i += 1) {
    groups.push(chars.slice(i * KEY_GROUP_LENGTH, (i + 1) * KEY_GROUP_LENGTH).join(""));
  }
  return groups.join("-");
}

/**
 * Canonicalize user-typed key input (any case, dashes/spaces optional) to
 * the XXXXX-XXXXX-XXXXX-XXXXX-XXXXX form, or return null if it cannot be a
 * product key.
 */
export function normalizeProductKey(input: string): string | null {
  const compact = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (compact.length !== KEY_LENGTH) return null;
  for (const char of compact) {
    if (!KEY_ALPHABET.includes(char)) return null;
  }
  const groups: string[] = [];
  for (let i = 0; i < KEY_GROUPS; i += 1) {
    groups.push(compact.slice(i * KEY_GROUP_LENGTH, (i + 1) * KEY_GROUP_LENGTH));
  }
  return groups.join("-");
}

/** Last group of a key, safe to display for identification. */
export function productKeyLastGroup(key: string): string {
  const normalized = normalizeProductKey(key);
  return normalized ? normalized.slice(-KEY_GROUP_LENGTH) : key.slice(-KEY_GROUP_LENGTH);
}

/** SHA-256 hash used for product-key lookup. Throws on malformed keys. */
export async function hashProductKey(key: string): Promise<string> {
  const normalized = normalizeProductKey(key);
  if (!normalized) throw new Error("That product key is not valid.");
  return sha256Hex(normalized);
}

let encryptionKeyPromise: Promise<CryptoKey> | null = null;

function getEncryptionKey(): Promise<CryptoKey> {
  if (!encryptionKeyPromise) {
    encryptionKeyPromise = (async () => {
      const secret =
        process.env["MCOS_KEY_ENCRYPTION_SECRET"] || process.env["SUPABASE_SERVICE_ROLE_KEY"];
      if (!secret) {
        throw new Error(
          "Missing MCOS_KEY_ENCRYPTION_SECRET (or SUPABASE_SERVICE_ROLE_KEY) for product-key encryption.",
        );
      }
      const keyMaterial = await crypto.subtle.digest("SHA-256", textEncoder.encode(secret));
      return crypto.subtle.importKey("raw", keyMaterial, { name: "AES-GCM" }, false, [
        "encrypt",
        "decrypt",
      ]);
    })().catch((error) => {
      encryptionKeyPromise = null;
      throw error;
    });
  }
  return encryptionKeyPromise;
}

/** Encrypt a product key for storage. Format: "v1.<iv>.<ciphertext>" (base64url). */
export async function encryptProductKey(key: string): Promise<string> {
  const normalized = normalizeProductKey(key);
  if (!normalized) throw new Error("That product key is not valid.");
  const cryptoKey = await getEncryptionKey();
  const iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource },
    cryptoKey,
    textEncoder.encode(normalized) as BufferSource,
  );
  return `v1.${toBase64Url(iv)}.${toBase64Url(new Uint8Array(ciphertext))}`;
}

/** Decrypt a stored product-key ciphertext back to the plaintext key. */
export async function decryptProductKey(ciphertext: string): Promise<string> {
  const parts = ciphertext.split(".");
  if (parts.length !== 3 || parts[0] !== "v1" || !parts[1] || !parts[2]) {
    throw new Error("That stored product key cannot be read.");
  }
  const cryptoKey = await getEncryptionKey();
  try {
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromBase64Url(parts[1]) as BufferSource },
      cryptoKey,
      fromBase64Url(parts[2]) as BufferSource,
    );
    return textDecoder.decode(plaintext);
  } catch {
    throw new Error("That stored product key cannot be decrypted.");
  }
}

export type ProductKeyMaterial = {
  /** Plaintext key; return it to the owner once, never store it. */
  key: string;
  keyHash: string;
  keyCiphertext: string;
  lastGroup: string;
};

/** Generate a key plus everything needed to store it in `product_keys`. */
export async function createProductKeyMaterial(): Promise<ProductKeyMaterial> {
  const key = generateProductKey();
  const [keyHash, keyCiphertext] = await Promise.all([hashProductKey(key), encryptProductKey(key)]);
  return { key, keyHash, keyCiphertext, lastGroup: productKeyLastGroup(key) };
}

/** Generate an opaque activation token to hand to a McOS device. */
export function generateActivationToken(): string {
  const random = new Uint8Array(32);
  crypto.getRandomValues(random);
  return `mcos_at_${toBase64Url(random)}`;
}

/** SHA-256 hash used for activation-token lookup; only the hash is stored. */
export async function hashActivationToken(token: string): Promise<string> {
  return sha256Hex(token.trim());
}

// Aliases used by the admin key-issuing flow; identical to the product-key
// functions above so hashes and ciphertexts stay interchangeable.
export const hashSecret = hashProductKey;
export const encryptSecret = encryptProductKey;
export const decryptSecret = decryptProductKey;
