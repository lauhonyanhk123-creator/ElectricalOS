/**
 * Authenticated AES-256-GCM encryption for third-party OAuth tokens persisted in
 * D1, using a key derived from `BETTER_AUTH_SECRET`. Existing plaintext tokens
 * (not prefixed with `enc:v1:`) remain readable during migration and are
 * encrypted on the next token write/refresh.
 */

const PREFIX = "enc:v1:";

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function fromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveAesKey(secret: string): Promise<CryptoKey> {
  const material = new TextEncoder().encode(`electricalos-oauth:${secret}`);
  const digest = await crypto.subtle.digest("SHA-256", material);
  return crypto.subtle.importKey(
    "raw",
    digest,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptToken(
  plaintext: string,
  secret: string | undefined,
): Promise<string> {
  if (!secret) {
    throw new Error(
      "BETTER_AUTH_SECRET missing; refusing to store OAuth token unencrypted",
    );
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(secret);
  const encoded = new TextEncoder().encode(plaintext);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded),
  );
  return `${PREFIX}${toBase64(iv)}:${toBase64(cipher)}`;
}

export async function decryptToken(
  stored: string,
  secret: string | undefined,
): Promise<string> {
  if (!stored.startsWith(PREFIX)) return stored;
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET missing; cannot decrypt OAuth token");
  }
  const rest = stored.slice(PREFIX.length);
  const sep = rest.indexOf(":");
  if (sep < 0) throw new Error("Malformed encrypted OAuth token");
  const iv = fromBase64(rest.slice(0, sep));
  const cipher = fromBase64(rest.slice(sep + 1));
  const key = await deriveAesKey(secret);
  const plainBuf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv as Uint8Array<ArrayBuffer> },
    key,
    cipher as Uint8Array<ArrayBuffer>,
  );
  return new TextDecoder().decode(plainBuf);
}
