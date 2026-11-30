import type { EncryptedVaultBundle, SecretKeyBundle } from '../types/wallet.ts';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

// Pure-JS SHA-256 + HMAC-SHA256 + PBKDF2 fallback when crypto.subtle is unavailable
// (e.g. testing on a mobile browser over non-HTTPS LAN IP)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Fallback(data: Uint8Array): Uint8Array {
  const bitLen = data.length * 8;
  const padLen = ((55 - (data.length % 64)) + 64) % 64;
  const padded = new Uint8Array(data.length + 1 + padLen + 8);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(padded.length - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function hmacSha256Fallback(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  const k = key.length > blockSize ? sha256Fallback(key) : key;
  const ipad = new Uint8Array(blockSize + message.length);
  const opad = new Uint8Array(blockSize + 32);
  ipad.fill(0x36, 0, blockSize);
  opad.fill(0x5c, 0, blockSize);
  for (let i = 0; i < k.length; i++) {
    ipad[i] ^= k[i];
    opad[i] ^= k[i];
  }
  ipad.set(message, blockSize);
  opad.set(sha256Fallback(ipad), blockSize);
  return sha256Fallback(opad);
}

function pbkdf2Sha256Fallback(
  passwordBytes: Uint8Array,
  salt: Uint8Array,
  iterations: number
): Uint8Array {
  const block = new Uint8Array(salt.length + 4);
  block.set(salt);
  block[salt.length + 3] = 1;
  let u = hmacSha256Fallback(passwordBytes, block);
  const t = new Uint8Array(u);
  for (let i = 1; i < iterations; i++) {
    u = hmacSha256Fallback(passwordBytes, u);
    for (let j = 0; j < 32; j++) {
      t[j] ^= u[j];
    }
  }
  return t;
}

async function deriveKeyBits(
  password: string,
  salt: Uint8Array,
  iterations = 100_000
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const passwordBytes = encoder.encode(password);

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const baseKey = await crypto.subtle.importKey(
      'raw',
      passwordBytes,
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt as unknown as BufferSource,
        iterations,
        hash: 'SHA-256',
      },
      baseKey,
      256
    );
    return new Uint8Array(bits);
  }

  return pbkdf2Sha256Fallback(passwordBytes, salt, iterations);
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations = 100_000
): Promise<CryptoKey> {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error('Browser tidak mendukung enkripsi WebCrypto (pastikan halaman dibuka melalui HTTPS).');
  }
  const encoder = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function createOwnerPasswordVerifier(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await deriveKeyBits(password, salt);
  return `pbkdf2:${bytesToBase64(salt)}:${bytesToBase64(derived)}`;
}

export async function verifyOwnerPasswordHash(
  password: string,
  storedVerifier: string
): Promise<boolean> {
  const parts = storedVerifier.split(':');
  if (parts.length !== 3 || parts[0] !== 'pbkdf2') return false;
  try {
    const salt = base64ToBytes(parts[1]);
    const expected = base64ToBytes(parts[2]);
    const candidate = await deriveKeyBits(password, salt);
    return constantTimeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export async function encryptVaultSecrets(
  secrets: SecretKeyBundle,
  password: string
): Promise<EncryptedVaultBundle> {
  if (!secrets.mnemonic && !secrets.evmPrivateKey && !secrets.solanaSecretKey) {
    return { vaultCiphertext: '', vaultIv: '', vaultSalt: '' };
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveAesKey(password, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(secrets));
  const ciphertextBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    aesKey,
    plaintext
  );
  return {
    vaultCiphertext: bytesToBase64(new Uint8Array(ciphertextBuffer)),
    vaultIv: bytesToBase64(iv),
    vaultSalt: bytesToBase64(salt),
  };
}

export async function decryptVaultSecrets(
  bundle: EncryptedVaultBundle,
  password: string
): Promise<SecretKeyBundle> {
  if (!bundle.vaultCiphertext || !bundle.vaultIv || !bundle.vaultSalt) {
    return { mnemonic: null, evmPrivateKey: null, solanaSecretKey: null };
  }
  const salt = base64ToBytes(bundle.vaultSalt);
  const iv = base64ToBytes(bundle.vaultIv);
  const ciphertext = base64ToBytes(bundle.vaultCiphertext);
  const aesKey = await deriveAesKey(password, salt);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    aesKey,
    ciphertext as unknown as BufferSource
  );
  const decoded = new TextDecoder().decode(plainBuffer);
  const parsed = JSON.parse(decoded) as Partial<SecretKeyBundle>;
  return {
    mnemonic: typeof parsed.mnemonic === 'string' ? parsed.mnemonic : null,
    evmPrivateKey: typeof parsed.evmPrivateKey === 'string' ? parsed.evmPrivateKey : null,
    solanaSecretKey: Array.isArray(parsed.solanaSecretKey) ? parsed.solanaSecretKey : null,
  };
}
