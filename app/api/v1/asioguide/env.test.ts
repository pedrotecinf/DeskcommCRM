/**
 * [asioguide] As variáveis do guia do produto são OPCIONAIS.
 *
 * Instalação sem guia não pode mudar de comportamento: sem nenhuma delas o
 * `lib/env.ts` sobe (ele lança no import, e isso seria 500 em todas as telas),
 * e cada uma chega como string vazia — o valor que a rota
 * `POST /api/v1/asioguide/sessao` lê como "desligado" e responde 404.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const CHAVES = [
  "ASIOGUIDE_INSTALACAO_ID",
  "ASIOGUIDE_PONTE_CHAVE_PRIVADA",
  "ASIOGUIDE_ORIGEM",
  "ASIOGUIDE_VERSAO_PRODUTO",
  "ASIOGUIDE_MODO_MAXIMO",
  "ASIOGUIDE_MODO_PAPEIS",
  "NEXT_PUBLIC_ASIOGUIDE_URL",
] as const;

const ORIGINAIS = Object.fromEntries(CHAVES.map((k) => [k, process.env[k]])) as Record<
  (typeof CHAVES)[number],
  string | undefined
>;

function restaurar(): void {
  for (const k of CHAVES) {
    const original = ORIGINAIS[k];
    if (original === undefined) delete process.env[k];
    else process.env[k] = original;
  }
}

async function carregarEnv() {
  vi.resetModules();
  const { env } = await import("@/lib/env");
  return env;
}

describe("variáveis do AsioGuide em lib/env.ts", () => {
  afterEach(() => {
    restaurar();
    vi.resetModules();
  });

  it("ausentes: o env carrega sem lançar e cada uma vale string vazia", async () => {
    for (const k of CHAVES) delete process.env[k];

    const env = await carregarEnv();

    for (const k of CHAVES) {
      expect(env[k], k).toBe("");
    }
  });

  it("vazias no .env (CHAVE=): continuam válidas e vazias — o estado que a rota trata como desligado", async () => {
    for (const k of CHAVES) process.env[k] = "";

    const env = await carregarEnv();

    for (const k of CHAVES) {
      expect(env[k], k).toBe("");
    }
    // A rota liga só com as quatro do servidor preenchidas; vazio é falsy e fecha a porta.
    const ligado =
      Boolean(env.ASIOGUIDE_INSTALACAO_ID) &&
      Boolean(env.ASIOGUIDE_PONTE_CHAVE_PRIVADA) &&
      Boolean(env.ASIOGUIDE_ORIGEM) &&
      Boolean(env.ASIOGUIDE_VERSAO_PRODUTO);
    expect(ligado).toBe(false);
  });

  it("preenchidas: os valores passam intactos", async () => {
    process.env.ASIOGUIDE_INSTALACAO_ID = "deskcomm-teste";
    process.env.ASIOGUIDE_PONTE_CHAVE_PRIVADA = "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----";
    process.env.ASIOGUIDE_ORIGEM = "https://crm.exemplo.com.br";
    process.env.ASIOGUIDE_VERSAO_PRODUTO = "1.149.0";
    process.env.NEXT_PUBLIC_ASIOGUIDE_URL = "https://guia.exemplo.com.br";

    const env = await carregarEnv();

    expect(env.ASIOGUIDE_INSTALACAO_ID).toBe("deskcomm-teste");
    expect(env.ASIOGUIDE_PONTE_CHAVE_PRIVADA).toContain("BEGIN PRIVATE KEY");
    expect(env.ASIOGUIDE_ORIGEM).toBe("https://crm.exemplo.com.br");
    expect(env.ASIOGUIDE_VERSAO_PRODUTO).toBe("1.149.0");
    expect(env.NEXT_PUBLIC_ASIOGUIDE_URL).toBe("https://guia.exemplo.com.br");
  });
});
