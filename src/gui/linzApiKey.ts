// A per-browser LINZ Basemaps key made the way basemaps.linz.govt.nz makes its own: "c" and a lowercase ULID.
// LINZ checks only the format, so no request is needed. Like LINZ's site, a new key replaces it after 30 days.
// See the basemap section of docs/as-built.md.

const storageKey = "myhome.linzApiKey";
const maxAgeMs = 30 * 24 * 60 * 60 * 1000;
const alphabet = "0123456789abcdefghjkmnpqrstvwxyz"; // Crockford base32, as ULIDs use

export const makeApiKey = (now = Date.now(), random = crypto.getRandomValues(new Uint8Array(10))) => {
  let time = "";
  for (let rest = now, i = 0; i < 10; i++, rest = Math.floor(rest / 32)) time = alphabet[rest % 32] + time;
  // 16 characters of 5 bits each from the random bytes
  let entropy = "";
  for (let i = 0; i < 16; i++) {
    const bit = i * 5;
    const pair = (random[bit >> 3] << 8) | (random[(bit >> 3) + 1] ?? 0);
    entropy += alphabet[(pair >> (11 - (bit & 7))) & 31];
  }
  return `c${time}${entropy}`;
};

// The time a key was made, or undefined if it isn't one of these keys
export const apiKeyTime = (key: string) => {
  if (!/^c[0-9a-hjkmnp-tv-z]{26}$/.test(key)) return undefined;
  let time = 0;
  for (const letter of key.slice(1, 11)) time = time * 32 + alphabet.indexOf(letter);
  return time;
};

export const automaticApiKey = (now = Date.now()) => {
  try {
    const stored = window.localStorage.getItem(storageKey);
    const time = stored === null ? undefined : apiKeyTime(stored);
    if (stored !== null && time !== undefined && time <= now && now - time < maxAgeMs) return stored;
  } catch (error) {
    console.error("Could not load the automatic LINZ API key.", error);
  }
  const key = makeApiKey(now);
  try {
    window.localStorage.setItem(storageKey, key);
  } catch (error) {
    console.error("Could not save the automatic LINZ API key.", error);
  }
  return key;
};
