// BLAKE2b-512 (RFC 7693). Va propio porque el `crypto` del editor (BoringSSL) no lo trae, aunque el de Node sí.
// Cada número de 64 bits son dos de 32: el bajo en la posición par y el alto en la que sigue.
const IV = Uint32Array.of(
  0xf3bcc908, 0x6a09e667, 0x84caa73b, 0xbb67ae85, 0xfe94f82b, 0x3c6ef372, 0x5f1d36f1, 0xa54ff53a,
  0xade682d1, 0x510e527f, 0x2b3e6c1f, 0x9b05688c, 0xfb41bd6b, 0x1f83d9ab, 0x137e2179, 0x5be0cd19,
)
const ORDER = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
]
const ROUNDS = [...ORDER, ORDER[0], ORDER[1]].map((r) => Uint8Array.from(r, (i) => i * 2))
const BLOCK = 128

const v = new Uint32Array(32)
const m = new Uint32Array(32)

function mix(a, b, c, d, x, y) {
  let low = v[a] + v[b] + m[x]
  v[a + 1] = v[a + 1] + v[b + 1] + m[x + 1] + Math.floor(low / 0x100000000)
  v[a] = low
  let l = v[d] ^ v[a]
  let h = v[d + 1] ^ v[a + 1]
  v[d] = h
  v[d + 1] = l
  low = v[c] + v[d]
  v[c + 1] = v[c + 1] + v[d + 1] + (low > 0xffffffff ? 1 : 0)
  v[c] = low
  l = v[b] ^ v[c]
  h = v[b + 1] ^ v[c + 1]
  v[b] = (l >>> 24) | (h << 8)
  v[b + 1] = (h >>> 24) | (l << 8)
  low = v[a] + v[b] + m[y]
  v[a + 1] = v[a + 1] + v[b + 1] + m[y + 1] + Math.floor(low / 0x100000000)
  v[a] = low
  l = v[d] ^ v[a]
  h = v[d + 1] ^ v[a + 1]
  v[d] = (l >>> 16) | (h << 16)
  v[d + 1] = (h >>> 16) | (l << 16)
  low = v[c] + v[d]
  v[c + 1] = v[c + 1] + v[d + 1] + (low > 0xffffffff ? 1 : 0)
  v[c] = low
  l = v[b] ^ v[c]
  h = v[b + 1] ^ v[c + 1]
  v[b] = (h >>> 31) | (l << 1)
  v[b + 1] = (l >>> 31) | (h << 1)
}

module.exports = function blake2b() {
  const h = IV.slice()
  h[0] ^= 0x01010040
  const block = Buffer.alloc(BLOCK)
  let filled = 0
  let total = 0

  function compress(last) {
    for (let i = 0; i < 32; i++) m[i] = block.readUInt32LE(i * 4)
    v.set(h)
    v.set(IV, 16)
    v[24] ^= total
    v[25] ^= Math.floor(total / 0x100000000)
    if (last) {
      v[28] = ~v[28]
      v[29] = ~v[29]
    }
    for (const s of ROUNDS) {
      mix(0, 8, 16, 24, s[0], s[1])
      mix(2, 10, 18, 26, s[2], s[3])
      mix(4, 12, 20, 28, s[4], s[5])
      mix(6, 14, 22, 30, s[6], s[7])
      mix(0, 10, 20, 30, s[8], s[9])
      mix(2, 12, 22, 24, s[10], s[11])
      mix(4, 14, 16, 26, s[12], s[13])
      mix(6, 8, 18, 28, s[14], s[15])
    }
    for (let i = 0; i < 16; i++) h[i] ^= v[i] ^ v[i + 16]
  }

  return {
    update(data) {
      for (let at = 0; at < data.length; ) {
        // El último bloque se cierra distinto: uno lleno espera a saber si viene más.
        if (filled === BLOCK) {
          compress(false)
          filled = 0
        }
        const n = data.copy(block, filled, at, at + BLOCK - filled)
        at += n
        filled += n
        total += n
      }
      return this
    },
    digest() {
      block.fill(0, filled)
      compress(true)
      const out = Buffer.alloc(64)
      h.forEach((word, i) => out.writeUInt32LE(word, i * 4))
      return out
    },
  }
}
