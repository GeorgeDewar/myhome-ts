/** The most one copy may take, for the sake of older readers. */
const MAX_COPY = 0xffff;
const MAX_INSERT = 127;
/** Shorter matches than this aren't worth the bytes it takes to copy them. */
const MIN_COPY = 12;
/** How many places with the same line to try. */
const MAX_CANDIDATES = 16;
const NEWLINE = 10;

/** Says how to make `target` from `base`, in git's delta format, matching them line by line. */
export function makeDelta(base: Uint8Array, target: Uint8Array): Uint8Array {
  const out: number[] = [];
  const size = (value: number) => {
    for (; value >= 128; value = Math.floor(value / 128)) out.push((value % 128) | 128);
    out.push(value);
  };
  const insert = (from: number, to: number) => {
    for (; from < to; from += MAX_INSERT) {
      const end = Math.min(to, from + MAX_INSERT);
      out.push(end - from);
      for (let i = from; i < end; i++) out.push(target[i]);
    }
  };
  const copy = (offset: number, length: number) => {
    for (; length > 0; offset += MAX_COPY, length -= MAX_COPY) {
      // Only the bytes that aren't zero are written, marked in the first byte
      const at = out.push(128) - 1;
      const taken = Math.min(length, MAX_COPY);
      [offset, offset >>> 8, offset >>> 16, offset >>> 24, taken, taken >>> 8].forEach((value, bit) => {
        if ((value & 255) === 0) return;
        out[at] |= 1 << bit;
        out.push(value & 255);
      });
    }
  };
  size(base.length);
  size(target.length);

  // Most changes are in one place, so what's the same on either side of it is found first
  const shorter = Math.min(base.length, target.length);
  let start = 0;
  while (start < shorter && base[start] === target[start]) start++;
  let after = 0;
  while (after < shorter - start && base[base.length - 1 - after] === target[target.length - 1 - after]) after++;
  if (start < MIN_COPY) start = 0;
  if (after < MIN_COPY) after = 0;
  const end = target.length - after;
  if (start > 0) copy(0, start);

  if (end - start < MIN_COPY) insert(start, end);
  else {
    const decoder = new TextDecoder("latin1");
    const lineAt = (bytes: Uint8Array, from: number) => {
      const newline = bytes.indexOf(NEWLINE, from);
      const to = newline < 0 ? bytes.length : newline + 1;
      return { to, text: decoder.decode(bytes.subarray(from, to)) };
    };
    const places = new Map<string, number[]>();
    for (let at = 0; at < base.length;) {
      const { to, text } = lineAt(base, at);
      const known = places.get(text);
      if (known) known.push(at);
      else places.set(text, [at]);
      at = to;
    }
    let pending = start;
    // Where the base carries on after the last copy, which the target most likely does too
    let expected = start;
    for (let at = target.lastIndexOf(NEWLINE, start - 1) + 1; at < end;) {
      const line = lineAt(target, at);
      const candidates = places.get(line.text) ?? [];
      const nearest = candidates.findIndex((place) => place >= expected);
      let best = { from: 0, to: 0, place: 0 };
      const first = Math.max(0, (nearest < 0 ? candidates.length : nearest) - MAX_CANDIDATES / 2);
      for (const place of candidates.slice(first, first + MAX_CANDIDATES)) {
        let from = at;
        while (from > pending && place - (at - from) > 0 && target[from - 1] === base[place - (at - from) - 1]) from--;
        let to = Math.max(at, pending);
        while (to < end && place + (to - at) < base.length && target[to] === base[place + (to - at)]) to++;
        from = Math.max(from, pending);
        if (to - from > best.to - best.from) best = { from, to, place: place + (from - at) };
      }
      if (best.to - best.from >= MIN_COPY) {
        insert(pending, best.from);
        copy(best.place, best.to - best.from);
        pending = best.to;
        expected = best.place + (best.to - best.from);
        at = Math.max(best.to, line.to);
        if (at < end && target[at - 1] !== NEWLINE) at = lineAt(target, at).to;
      } else at = line.to;
    }
    insert(pending, end);
  }
  if (after > 0) copy(base.length - after, after);
  return Uint8Array.from(out);
}

/** Makes what a delta describes from its base. Throws if it doesn't fit the base. */
export function applyDelta(base: Uint8Array, delta: Uint8Array): Uint8Array {
  let at = 0;
  const size = () => {
    let value = 0;
    for (let scale = 1; ; scale *= 128) {
      const byte = delta[at++];
      value += (byte & 127) * scale;
      if (!(byte & 128)) return value;
    }
  };
  if (size() !== base.length) throw new Error("A delta doesn't fit its base.");
  const target = new Uint8Array(size());
  let made = 0;
  while (at < delta.length) {
    const op = delta[at++];
    if (op & 128) {
      let offset = 0;
      let length = 0;
      for (let i = 0; i < 4; i++) if (op & (1 << i)) offset += delta[at++] * 2 ** (8 * i);
      for (let i = 0; i < 3; i++) if (op & (16 << i)) length += delta[at++] * 2 ** (8 * i);
      length ||= 0x10000;
      if (offset + length > base.length) throw new Error("A delta doesn't fit its base.");
      target.set(base.subarray(offset, offset + length), made);
      made += length;
    } else {
      if (op === 0) throw new Error("A delta has a command that isn't known.");
      target.set(delta.subarray(at, at + op), made);
      at += op;
      made += op;
    }
  }
  if (made !== target.length) throw new Error("A delta is cut short.");
  return target;
}
