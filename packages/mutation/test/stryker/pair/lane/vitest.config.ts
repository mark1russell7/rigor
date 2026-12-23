import { defineConfig } from "vitest/config";

export default defineConfig({ test: { include: ["work/**/*.test.ts"], setupFiles: ["./work/setup/setup.ts"] } });
