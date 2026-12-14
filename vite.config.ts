import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: { port: 7000, strictPort: true },
  preview: { port: 7000, strictPort: true },
  test: { include: ["src/**/*.test.ts"], testTimeout: 30000 },
});
