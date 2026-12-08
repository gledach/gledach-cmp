import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    environment: "happy-dom",
    include: ["test/**/*.test.ts"],
    // Unit tests never load real scripts/iframes (that is what the Playwright suite checks).
    environmentOptions: {
      happyDOM: { settings: { disableJavaScriptFileLoading: true, handleDisabledFileLoadingAsSuccess: true, navigation: { disableChildFrameNavigation: true } } },
    },
  },
});
