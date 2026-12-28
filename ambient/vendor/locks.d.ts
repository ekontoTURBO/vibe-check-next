export function sha256(data: Uint8Array): Uint8Array
export function xchacha20poly1305(key: Uint8Array, nonce: Uint8Array, also?: Uint8Array): {
  encrypt(data: Uint8Array): Uint8Array
  decrypt(data: Uint8Array): Uint8Array
}
