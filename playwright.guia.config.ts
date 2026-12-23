// [asioguide] Bateria do guia no navegador, contra o serviço REAL do AsioGuide e um Supabase local. Fica fora de
// `tests/e2e/` porque depende dos dois. Antes de rodar, no ambiente (nada é lido de arquivo):
//   as variáveis do app (as do `.env.e2e`), apontando para um Supabase local;
//   NEXT_PUBLIC_ASIOGUIDE_URL e ASIOGUIDE_*, com a instalação cadastrada no serviço para http://localhost:3120;
//   GUIA_CAPTURAS, a pasta das imagens, e GUIA_CHROMIUM, o executável do navegador (opcionais).
// O build precisa ter sido feito com o mesmo ambiente.
import { defineConfig, devices } from "@playwright/test";

const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(SUPABASE)) throw new Error("a bateria do guia só roda contra Supabase local");

const PORTA = 3120;
const app = (porta: number, env: Record<string, string>) => ({
  command: `node node_modules/next/dist/bin/next start -p ${porta}`,
  url: `http://localhost:${porta}/login`,
  // Todo teste entra pelo mesmo IP: o teto por IP do login é o único configurável.
  env: { NODE_ENV: "production", AUTH_RATE_LIMIT_LOGIN_IP: "100000", ...env },
  timeout: 120_000,
});

export default defineConfig({
  testDir: "./tests/e2e-guia",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: 3,
  reporter: [["list"]],
  outputDir: process.env.GUIA_SAIDA ?? "test-results",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${PORTA}`,
    viewport: { width: 1440, height: 900 },
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    serviceWorkers: "block",
    launchOptions: process.env.GUIA_CHROMIUM ? { executablePath: process.env.GUIA_CHROMIUM } : {},
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  // O segundo é o mesmo build sem o endereço do serviço: a tela como se o guia não existisse.
  webServer: [app(PORTA, {}), app(PORTA + 1, { NEXT_PUBLIC_ASIOGUIDE_URL: "" })],
});
