import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "vsp-gatepass",
    entrypoint: "./worker.ts",
    compatibilityDate: "2026-12-28",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      // Shared by every server instance in a Cloudflare location, unlike the counter inside the app.
      SIGN_IN_LIMIT: bindings.rateLimit({ namespace: "1001", simple: { limit: 10, period: 60 } }),
      // Set on Cloudflare as secrets; read from .env files for local preview.
      APP_URL: bindings.secret(),
      SMTP_URL: bindings.secret(),
      MAIL_FROM: bindings.secret(),
    },
  }),
});
