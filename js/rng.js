// rng.js: seeded random numbers. Every random event in a session (ID, round
// order, name/position shuffles, payouts) comes from one mulberry32 stream
// started from the saved seed, so any session can be re-created and audited.

// mulberry32: a tiny, well-known 32-bit PRNG. Returns a function that gives
// a new number in [0, 1) on each call.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The seed itself must be truly random (not from the PRNG), so we use the
// browser's crypto source. Works in browsers and in Node 19+.
export function newSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

// Whole number from 0 to n - 1.
export function randInt(rng, n) {
  return Math.floor(rng() * n);
}

// Fisher-Yates shuffle. Returns a new array and leaves the input untouched.
export function shuffle(items, rng) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
