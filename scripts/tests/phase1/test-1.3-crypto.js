import assert from "node:assert/strict";
import { encrypt, decrypt } from "../../../server/src/services/crypto.service.js";

export async function run() {
  console.log("--- Running Test 1.3: AES-256-GCM Token Encryption Vault ---");

  // 1. Basic round-trip encryption/decryption
  const secretText = "ya29.a0AfH6SMD_SampleGoogleOAuthAccessToken_VerySensitive12345";
  const encrypted = encrypt(secretText);

  assert.ok(encrypted, "Encrypted payload must not be null/undefined");
  assert.equal(typeof encrypted, "string", "Encrypted output must be a string");
  assert.notEqual(encrypted, secretText, "Encrypted output must not equal plaintext");

  const decrypted = decrypt(encrypted);
  assert.equal(decrypted, secretText, "Decrypted text must strictly match original plaintext");
  console.log("  [1/5] Round-trip encryption and decryption: PASSED");

  // 2. Ciphertext non-determinism (Unique IV per encryption)
  const encrypted2 = encrypt(secretText);
  assert.notEqual(encrypted, encrypted2, "Subsequent encryptions of same text must produce different ciphertexts");
  assert.equal(decrypt(encrypted2), secretText, "Second ciphertext must decrypt to original plaintext");
  console.log("  [2/5] Unique IV randomization per encryption: PASSED");

  // 3. Tamper detection on ciphertext (Authenticated GCM mode)
  const parts = encrypted.split(":");
  assert.equal(parts.length, 3, "Serialized format must be iv:authTag:encryptedData");
  const [iv, authTag, data] = parts;

  const tamperedData = data.substring(0, data.length - 2) + (data.endsWith("a") ? "b" : "a");
  const tamperedPayload = `${iv}:${authTag}:${tamperedData}`;

  assert.throws(
    () => decrypt(tamperedPayload),
    (err) => err instanceof Error,
    "Tampered ciphertext must fail authentication check"
  );
  console.log("  [3/5] Tampered ciphertext authentication failure: PASSED");

  // 4. Tamper detection on authTag (flip bit preserving 16-byte length)
  const tagBuffer = Buffer.from(authTag, "hex");
  tagBuffer[0] ^= 0xff; // flip byte
  const tamperedTag = tagBuffer.toString("hex");

  assert.throws(
    () => decrypt(`${iv}:${tamperedTag}:${data}`),
    (err) => err instanceof Error,
    "Tampered auth tag must fail authentication check"
  );
  console.log("  [4/5] Tampered authTag authentication failure: PASSED");

  // 5. Invalid format rejection
  assert.throws(() => decrypt("not-a-valid-encrypted-string"), /Malformed ciphertext format/i);
  assert.throws(() => encrypt(null), /Cannot encrypt null or undefined/i);
  console.log("  [5/5] Invalid payload format rejection: PASSED");

  console.log("Test 1.3: All 5 assertions passed cleanly! \u2705\n");
}

if (process.argv[1]?.endsWith("test-1.3-crypto.js")) {
  run().catch((err) => {
    console.error("Test 1.3 Failed:", err);
    process.exit(1);
  });
}
