const PRIMES = Array.from({ length: 311 }, (_, i) => i + 2).filter((value) =>
  Array.from({ length: value - 2 }, (_, i) => i + 2).every((divisor) => value % divisor !== 0),
);
// The first 32 bits of the fractional parts of the primes' roots
const fraction = (value: number) => ((value - Math.floor(value)) * 0x100000000) | 0;
const START = PRIMES.slice(0, 8).map((prime) => fraction(Math.sqrt(prime)));
const CONSTANTS = Int32Array.from(PRIMES, (prime) => fraction(Math.cbrt(prime)));

const rotate = (value: number, bits: number) => (value >>> bits) | (value << (32 - bits));

/**
 * The SHA-256 hash of some bytes, in hex. The browser's own (`crypto.subtle`) isn't available on pages served over plain
 * HTTP, as a phone's is during development.
 */
export function sha256(bytes: Uint8Array): string {
  // Padded with a 1 bit, zeros, and the length in bits, to a whole number of 64-byte blocks
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
  view.setUint32(padded.length - 4, (bytes.length << 3) >>> 0);
  const hash = Int32Array.from(START);
  const words = new Int32Array(64);
  for (let block = 0; block < padded.length; block += 64) {
    for (let i = 0; i < 16; i++) words[i] = view.getInt32(block + i * 4);
    for (let i = 16; i < 64; i++) {
      const [x, y] = [words[i - 15], words[i - 2]];
      const mixedX = rotate(x, 7) ^ rotate(x, 18) ^ (x >>> 3);
      const mixedY = rotate(y, 17) ^ rotate(y, 19) ^ (y >>> 10);
      words[i] = words[i - 16] + mixedX + words[i - 7] + mixedY;
    }
    let [a, b, c, d, e, f, g, h] = hash;
    for (let i = 0; i < 64; i++) {
      const mixedE = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
      const first = (h + mixedE + ((e & f) ^ (~e & g)) + CONSTANTS[i] + words[i]) | 0;
      const mixedA = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
      const second = (mixedA + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + first) | 0;
      d = c;
      c = b;
      b = a;
      a = (first + second) | 0;
    }
    [a, b, c, d, e, f, g, h].forEach((word, i) => (hash[i] += word));
  }
  return Array.from(hash, (word) => (word >>> 0).toString(16).padStart(8, "0")).join("");
}
