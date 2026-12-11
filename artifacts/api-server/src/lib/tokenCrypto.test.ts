import { describe, expect, it } from "vitest";
import { decryptToken, encryptToken } from "./tokenCrypto";

describe("tokenCrypto", () => {
  it("encrypts and decrypts OAuth tokens using AES-256-GCM with unique random IVs", async () => {
    const secret = "test-better-auth-secret-32-chars-minimum";
    const c1 = await encryptToken("my-secret-refresh-token", secret);
    const c2 = await encryptToken("my-secret-refresh-token", secret);

    expect(c1.startsWith("enc:v1:")).toBe(true);
    expect(c2.startsWith("enc:v1:")).toBe(true);
    expect(c1).not.toBe(c2);

    expect(await decryptToken(c1, secret)).toBe("my-secret-refresh-token");
    expect(await decryptToken(c2, secret)).toBe("my-secret-refresh-token");
  });

  it("passes through legacy unencrypted tokens cleanly and rejects tampering/missing secret", async () => {
    expect(await decryptToken("legacy-plaintext-token", "any-secret")).toBe(
      "legacy-plaintext-token",
    );
    const cipher = await encryptToken("top-secret", "correct-secret-123456789");
    await expect(decryptToken(cipher, undefined)).rejects.toThrow();
    await expect(
      decryptToken(cipher, "wrong-secret-1234567890"),
    ).rejects.toThrow();
  });
});
