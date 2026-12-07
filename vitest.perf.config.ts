import { defineConfig, mergeConfig } from "vitest/config";
import base from "./vite.config.ts";

// Benchmarks, which `pnpm test` leaves out: `pnpm perf:3d`
export default mergeConfig(base, defineConfig({ test: { include: ["src/**/*.perf.ts"] } }));
