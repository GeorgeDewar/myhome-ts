import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // Relative to this checkout, so that tests still run from within a worktree
  test: { exclude: [...configDefaults.exclude, ".claude/worktrees/**", ".shots/**"], setupFiles: ["src/test/failOnConsole.ts"] },
});
