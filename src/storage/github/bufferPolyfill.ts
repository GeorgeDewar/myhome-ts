// isomorphic-git expects Node's Buffer as a global
import { Buffer } from "buffer";

const global = globalThis as unknown as { Buffer?: typeof Buffer };
global.Buffer ??= Buffer;
