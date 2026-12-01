import { z } from 'zod'
import {
  EncryptedFaultBundleSchema,
  FaultDecoratorSchema,
  type EncryptedFaultBundle,
  type FaultDecorator,
} from './index'

export const DEFAULT_FAULT_PBKDF2_ITERATIONS = 210_000
const SALT_BYTE_LENGTH = 16
const IV_BYTE_LENGTH = 12

interface SubtleCryptoLike {
  importKey(
    format: 'raw',
    keyData: Uint8Array,
    algorithm: { name: 'PBKDF2' },
    extractable: boolean,
    keyUsages: readonly string[],
  ): Promise<unknown>
  deriveKey(
    algorithm: {
      name: 'PBKDF2'
      salt: Uint8Array
      iterations: number
      hash: 'SHA-256'
    },
    baseKey: unknown,
    derivedKeyType: { name: 'AES-GCM'; length: 256 },
    extractable: boolean,
    keyUsages: readonly string[],
  ): Promise<unknown>
  encrypt(
    algorithm: { name: 'AES-GCM'; iv: Uint8Array },
    key: unknown,
    data: Uint8Array,
  ): Promise<ArrayBuffer>
  decrypt(
    algorithm: { name: 'AES-GCM'; iv: Uint8Array },
    key: unknown,
    data: Uint8Array,
  ): Promise<ArrayBuffer>
}

interface CryptoLike {
  readonly subtle?: SubtleCryptoLike
  getRandomValues<T extends ArrayBufferView>(array: T): T
}

function getWebCrypto(): CryptoLike & { readonly subtle: SubtleCryptoLike } {
  const c = (globalThis as { crypto?: CryptoLike }).crypto
  if (!c || !c.subtle || typeof c.getRandomValues !== 'function') {
    throw new Error('webcrypto_subtle_unavailable')
  }
  return c as CryptoLike & { readonly subtle: SubtleCryptoLike }
}

export function utf8Encode(text: string): Uint8Array {
  const bytes: number[] = []
  for (let i = 0; i < text.length; i++) {
    let code = text.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const low = text.charCodeAt(i + 1)
      if (low >= 0xdc00 && low <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00)
        i += 1
      }
    }
    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code < 0x10000) {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    } else {
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      )
    }
  }
  return new Uint8Array(bytes)
}

export function utf8Decode(bytes: Uint8Array): string {
  let out = ''
  let i = 0
  while (i < bytes.length) {
    const b0 = bytes[i++] ?? 0
    if (b0 < 0x80) {
      out += String.fromCharCode(b0)
    } else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
      const b1 = bytes[i++] ?? 0
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f))
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      const b1 = bytes[i++] ?? 0
      const b2 = bytes[i++] ?? 0
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f))
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      const b1 = bytes[i++] ?? 0
      const b2 = bytes[i++] ?? 0
      const b3 = bytes[i++] ?? 0
      const cp =
        (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) - 0x10000
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff))
    } else {
      out += '\uFFFD'
    }
  }
  return out
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const BASE64_LOOKUP = new Int16Array(128).fill(-1)
for (let i = 0; i < BASE64_ALPHABET.length; i++) {
  BASE64_LOOKUP[BASE64_ALPHABET.charCodeAt(i)] = i
}

export function bytesToBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0
    const b1 = bytes[i + 1] ?? 0
    const b2 = bytes[i + 2] ?? 0
    const trip = (b0 << 16) | (b1 << 8) | b2
    out += BASE64_ALPHABET[(trip >> 18) & 63]
    out += BASE64_ALPHABET[(trip >> 12) & 63]
    out += i + 1 < bytes.length ? BASE64_ALPHABET[(trip >> 6) & 63] : '='
    out += i + 2 < bytes.length ? BASE64_ALPHABET[trip & 63] : '='
  }
  return out
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '')
  if (clean.length % 4 !== 0) {
    throw new Error('fault_bundle_invalid_base64')
  }
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0
  const outLen = (clean.length / 4) * 3 - pad
  const out = new Uint8Array(outLen)
  let o = 0
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_LOOKUP[clean.charCodeAt(i)] ?? -1
    const c1 = BASE64_LOOKUP[clean.charCodeAt(i + 1)] ?? -1
    const ch2 = clean.charCodeAt(i + 2)
    const ch3 = clean.charCodeAt(i + 3)
    const c2 = ch2 === 61 ? 0 : (BASE64_LOOKUP[ch2] ?? -1)
    const c3 = ch3 === 61 ? 0 : (BASE64_LOOKUP[ch3] ?? -1)
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
      throw new Error('fault_bundle_invalid_base64')
    }
    const trip = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3
    if (o < outLen) out[o++] = (trip >> 16) & 0xff
    if (o < outLen) out[o++] = (trip >> 8) & 0xff
    if (o < outLen) out[o++] = trip & 0xff
  }
  return out
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: 'encrypt' | 'decrypt',
): Promise<unknown> {
  if (!passphrase || passphrase.length < 4) {
    throw new Error('fault_bundle_passphrase_too_short')
  }
  const crypto = getWebCrypto()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    utf8Encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  )
}

/**
 * Encrypts an array of `FaultDecorator` items into a `.plcproj` `EncryptedFaultBundle`
 * using PBKDF2-SHA256 + AES-256-GCM so student exam archives do not expose plaintext answers.
 */
export async function encryptFaultBundle(
  faults: readonly FaultDecorator[],
  passphrase: string,
  iterations: number = DEFAULT_FAULT_PBKDF2_ITERATIONS,
): Promise<EncryptedFaultBundle> {
  if (!Number.isInteger(iterations) || iterations < 100_000) {
    throw new Error('fault_bundle_iterations_too_low')
  }
  const validatedFaults = z.array(FaultDecoratorSchema).parse(faults)
  const crypto = getWebCrypto()
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTE_LENGTH))
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTE_LENGTH))
  const key = await deriveAesKey(passphrase, salt, iterations, 'encrypt')
  const plaintext = utf8Encode(JSON.stringify(validatedFaults))
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext)
  return EncryptedFaultBundleSchema.parse({
    kdf: 'PBKDF2-SHA256',
    iterations,
    cipher: 'AES-256-GCM',
    saltBase64: bytesToBase64(salt),
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuf)),
  })
}

/**
 * Decrypts and Zod-validates an `EncryptedFaultBundle` using the teacher passphrase.
 * Throws `fault_bundle_decryption_failed` on wrong passphrase or tampered ciphertext.
 */
export async function decryptFaultBundle(
  bundle: EncryptedFaultBundle,
  passphrase: string,
): Promise<FaultDecorator[]> {
  const validatedBundle = EncryptedFaultBundleSchema.parse(bundle)
  const salt = base64ToBytes(validatedBundle.saltBase64)
  const iv = base64ToBytes(validatedBundle.ivBase64)
  const ciphertext = base64ToBytes(validatedBundle.ciphertextBase64)
  const crypto = getWebCrypto()
  const key = await deriveAesKey(passphrase, salt, validatedBundle.iterations, 'decrypt')

  let plainBuf: ArrayBuffer
  try {
    plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext)
  } catch {
    throw new Error('fault_bundle_decryption_failed')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(utf8Decode(new Uint8Array(plainBuf)))
  } catch {
    throw new Error('fault_bundle_corrupt_payload')
  }
  return z.array(FaultDecoratorSchema).parse(parsed)
}
