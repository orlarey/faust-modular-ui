import { defineConfig } from "vitest/config";

// The rules in Node.js; the controls in a real browser, with a real mouse and a real keyboard (Playwright).
export default defineConfig({
    test: {
        projects: [
            { test: { name: "node", include: ["tests/node/**/*.test.ts"] } },
            { test: { name: "browser", include: ["tests/browser/**/*.test.ts"], testTimeout: 20_000, hookTimeout: 60_000 } },
        ],
    },
});
