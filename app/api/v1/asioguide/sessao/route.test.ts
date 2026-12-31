// @vitest-environment node
/**
 * [asioguide] A ponte que emite a sessão do guia (ARQUITETURA.md 5.1).
 *
 * Cada recusa tem o seu caso, e cada caso prova também que NENHUM token saiu. O caso do token
 * válido decodifica com a chave PÚBLICA do par gerado aqui mesmo — é o que o serviço AsioGuide
 * faz com a chave registrada na instalação — e confere que o conteúdo tem exatamente os nove
 * campos do contrato, sem e-mail.
 */
import { generateKeyPairSync, type KeyObject } from "node:crypto";

import { conferirPonte } from "@asioguide/react/testes";
import { decodeProtectedHeader, jwtVerify } from "jose";
import { beforeEach, describe, expect, it, vi } from "vitest";

// `vi.mock` é içado acima dos imports: a rota já nasce com as dependências dubladas.
import { POST } from "./route";

const h = vi.hoisted(() => ({
  env: {
    ASIOGUIDE_INSTALACAO_ID: "",
    ASIOGUIDE_PONTE_CHAVE_PRIVADA: "",
    ASIOGUIDE_ORIGEM: "",
    ASIOGUIDE_VERSAO_PRODUTO: "",
    ASIOGUIDE_MODO_MAXIMO: "",
    ASIOGUIDE_MODO_PAPEIS: "",
    NEXT_PUBLIC_ASIOGUIDE_URL: "",
  },
  loadAuthUser: vi.fn(),
  mfaEmDivida: vi.fn(),
  orgAtivaDaApi: vi.fn(),
  requireSupportWrite: vi.fn(),
  logError: vi.fn(),
}));

vi.mock("@/lib/env", () => ({ env: h.env }));
vi.mock("@/lib/auth/server", () => ({
  loadAuthUser: h.loadAuthUser,
  mfaEmDivida: h.mfaEmDivida,
}));
vi.mock("@/lib/auth/require-role", () => ({ orgAtivaDaApi: h.orgAtivaDaApi }));
vi.mock("@/lib/impersonate/support", () => ({ requireSupportWrite: h.requireSupportWrite }));
vi.mock("@/lib/logger", () => ({
  logger: { error: h.logError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

const ORIGEM = "https://crm.exemplo.com.br";
const INSTALACAO = "deskcomm-fork-prova";
const VERSAO = "1.149.0";
const USUARIO = "11111111-1111-4111-8111-111111111111";
const EMPRESA = "22222222-2222-4222-8222-222222222222";
const EMAIL = "ana@clinica-aurora.com.br";
const URL_DA_ROTA = "http://localhost/api/v1/asioguide/sessao";

const CAMPOS_DO_CONTRATO = [
  "empresa",
  "expira",
  "id_unico",
  "instalacao",
  "modo_maximo",
  "origem",
  "papel",
  "usuario",
  "versao_produto",
];

function parEd25519(): { privadaPem: string; publica: KeyObject } {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return {
    privadaPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publica: publicKey,
  };
}

const par = parEd25519();

function ligarPonte(): void {
  h.env.ASIOGUIDE_INSTALACAO_ID = INSTALACAO;
  h.env.ASIOGUIDE_PONTE_CHAVE_PRIVADA = par.privadaPem;
  h.env.ASIOGUIDE_ORIGEM = ORIGEM;
  h.env.ASIOGUIDE_VERSAO_PRODUTO = VERSAO;
  h.env.ASIOGUIDE_MODO_MAXIMO = "";
  h.env.ASIOGUIDE_MODO_PAPEIS = "";
  h.env.NEXT_PUBLIC_ASIOGUIDE_URL = "https://guia.exemplo.com.br";
}

function usuario(extra: Record<string, unknown> = {}) {
  return {
    id: USUARIO,
    email: EMAIL,
    full_name: "Ana Souza",
    avatar_url: null,
    is_platform_admin: false,
    idioma: "pt-BR",
    organizations: [],
    support: null,
    ...extra,
  };
}

function orgAtiva(role: string) {
  return { ok: true, org: { orgId: EMPRESA, name: "Clínica Aurora", role, org_status: "active" } };
}

function pedido(origem: string | null = ORIGEM): Request {
  const headers: Record<string, string> = { "x-request-id": "req-asioguide-1" };
  if (origem !== null) headers.origin = origem;
  return new Request(URL_DA_ROTA, { method: "POST", headers });
}

async function corpo(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

/**
 * Linhas de erro que a ROTA gravou (todas começam com `asioguide:`). Em produção o `logger` real
 * anota o `requestId` e o `fail()` 5xx não grava a sua linha genérica; aqui o `logger` é dublê,
 * essa anotação não acontece e a linha do `fail()` também cai no mock — artefato do teste, não da rota.
 */
function linhasDaRota(): unknown[][] {
  return h.logError.mock.calls.filter(
    ([mensagem]) => typeof mensagem === "string" && mensagem.startsWith("asioguide:"),
  );
}

async function codigoDoErro(res: Response): Promise<string> {
  const json = (await res.json()) as { error?: { code?: string }; data?: unknown };
  expect(json.data).toBeUndefined();
  return json.error?.code ?? "";
}

beforeEach(() => {
  vi.clearAllMocks();
  ligarPonte();
  h.loadAuthUser.mockResolvedValue(usuario());
  h.mfaEmDivida.mockResolvedValue(false);
  h.orgAtivaDaApi.mockResolvedValue(orgAtiva("admin"));
  h.requireSupportWrite.mockResolvedValue(null);
});

describe("POST /api/v1/asioguide/sessao — ponte desligada", () => {
  it.each([
    "ASIOGUIDE_INSTALACAO_ID",
    "ASIOGUIDE_PONTE_CHAVE_PRIVADA",
    "ASIOGUIDE_ORIGEM",
    "ASIOGUIDE_VERSAO_PRODUTO",
  ] as const)("%s vazia: 404, sem ler a sessão", async (chave) => {
    h.env[chave] = "";
    const res = await POST(pedido());
    expect(res.status).toBe(404);
    expect(await codigoDoErro(res)).toBe("not_found");
    expect(h.loadAuthUser).not.toHaveBeenCalled();
  });

  it("todas vazias (instalação sem guia): 404", async () => {
    h.env.ASIOGUIDE_INSTALACAO_ID = "";
    h.env.ASIOGUIDE_PONTE_CHAVE_PRIVADA = "";
    h.env.ASIOGUIDE_ORIGEM = "";
    h.env.ASIOGUIDE_VERSAO_PRODUTO = "";
    h.env.NEXT_PUBLIC_ASIOGUIDE_URL = "";
    const res = await POST(pedido());
    expect(res.status).toBe(404);
  });
});

describe("POST /api/v1/asioguide/sessao — configuração torta", () => {
  it("chave que não é Ed25519: 500 com log, sem token", async () => {
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    h.env.ASIOGUIDE_PONTE_CHAVE_PRIVADA = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    const res = await POST(pedido());
    expect(res.status).toBe(500);
    expect(await codigoDoErro(res)).toBe("internal_error");
    expect(linhasDaRota()).toHaveLength(1);
    expect(h.loadAuthUser).not.toHaveBeenCalled();
  });

  it("chave ilegível: 500, e o log não leva o material da chave", async () => {
    h.env.ASIOGUIDE_PONTE_CHAVE_PRIVADA = "-----BEGIN PRIVATE KEY-----\nlixo\n-----END PRIVATE KEY-----";
    const res = await POST(pedido());
    expect(res.status).toBe(500);
    expect(JSON.stringify(h.logError.mock.calls)).not.toContain("lixo");
  });

  it("origem com caminho: 500", async () => {
    h.env.ASIOGUIDE_ORIGEM = "https://crm.exemplo.com.br/app";
    const res = await POST(pedido("https://crm.exemplo.com.br/app"));
    expect(res.status).toBe(500);
  });

  it("versão fora do padrão X.Y.Z: 500", async () => {
    h.env.ASIOGUIDE_VERSAO_PRODUTO = "v1.149";
    const res = await POST(pedido());
    expect(res.status).toBe(500);
  });
});

describe("POST /api/v1/asioguide/sessao — recusas", () => {
  it("Origin diferente de ASIOGUIDE_ORIGEM: 403, sem ler a sessão", async () => {
    const res = await POST(pedido("https://atacante.exemplo.com"));
    expect(res.status).toBe(403);
    expect(await codigoDoErro(res)).toBe("forbidden");
    expect(h.loadAuthUser).not.toHaveBeenCalled();
  });

  it("sem cabeçalho Origin: 403", async () => {
    const res = await POST(pedido(null));
    expect(res.status).toBe(403);
    expect(await codigoDoErro(res)).toBe("forbidden");
  });

  it("sem sessão: 401", async () => {
    h.loadAuthUser.mockResolvedValue(null);
    const res = await POST(pedido());
    expect(res.status).toBe(401);
    expect(await codigoDoErro(res)).toBe("unauthenticated");
    expect(h.orgAtivaDaApi).not.toHaveBeenCalled();
  });

  it.each(["full", "readonly"])("em acompanhamento de suporte (%s): 403", async (modo) => {
    h.loadAuthUser.mockResolvedValue(
      usuario({
        support: { status: "active", organization_id: EMPRESA, name: "Clínica Aurora", access_mode: modo },
      }),
    );
    const res = await POST(pedido());
    expect(res.status).toBe(403);
    expect(await codigoDoErro(res)).toBe("forbidden");
    expect(h.orgAtivaDaApi).not.toHaveBeenCalled();
    expect(h.mfaEmDivida).not.toHaveBeenCalled();
  });

  it("a guarda de efeito do suporte recusando: a recusa dela vale", async () => {
    h.requireSupportWrite.mockResolvedValue(
      Response.json({ error: { code: "forbidden", message: "x" } }, { status: 403 }),
    );
    const res = await POST(pedido());
    expect(res.status).toBe(403);
    expect(h.orgAtivaDaApi).not.toHaveBeenCalled();
  });

  it("org suspensa ou senha provisória (recusa de orgAtivaDaApi): repassada", async () => {
    h.orgAtivaDaApi.mockResolvedValue({
      ok: false,
      response: Response.json({ error: { code: "org_suspended", message: "x" } }, { status: 403 }),
    });
    const res = await POST(pedido());
    expect(res.status).toBe(403);
    expect(await codigoDoErro(res)).toBe("org_suspended");
  });

  it("sem organização ativa: 403 forbidden_tenant", async () => {
    h.orgAtivaDaApi.mockResolvedValue({ ok: true, org: null });
    const res = await POST(pedido());
    expect(res.status).toBe(403);
    expect(await codigoDoErro(res)).toBe("forbidden_tenant");
  });

  it("papel viewer: 403 forbidden_role, sem revelar o estado da MFA", async () => {
    h.orgAtivaDaApi.mockResolvedValue(orgAtiva("viewer"));
    h.mfaEmDivida.mockResolvedValue(true);
    const res = await POST(pedido());
    expect(res.status).toBe(403);
    expect(await codigoDoErro(res)).toBe("forbidden_role");
    expect(h.mfaEmDivida).not.toHaveBeenCalled();
  });

  it.each(["ai_operator", "owner", ""])("papel fora de admin/manager/agent (%j): 403", async (papel) => {
    h.orgAtivaDaApi.mockResolvedValue(orgAtiva(papel));
    const res = await POST(pedido());
    expect(res.status).toBe(403);
    expect(await codigoDoErro(res)).toBe("forbidden_role");
  });

  it("MFA em dívida: 403 mfa_required", async () => {
    h.mfaEmDivida.mockResolvedValue(true);
    const res = await POST(pedido());
    expect(res.status).toBe(403);
    expect(await codigoDoErro(res)).toBe("mfa_required");
  });

  it("falha ao ler a MFA: 500 com log (falha fechada, nunca token)", async () => {
    h.mfaEmDivida.mockRejectedValue(new Error("rpc caiu"));
    const res = await POST(pedido());
    expect(res.status).toBe(500);
    expect(await codigoDoErro(res)).toBe("internal_error");
    expect(linhasDaRota()).toHaveLength(1);
  });
});

describe("POST /api/v1/asioguide/sessao — token válido", () => {
  it.each(["admin", "manager", "agent"])(
    "papel %s: EdDSA, os nove campos do contrato e nada mais",
    async (papel) => {
      h.orgAtivaDaApi.mockResolvedValue(orgAtiva(papel));
      const antes = Math.floor(Date.now() / 1000);
      const res = await POST(pedido());
      const depois = Math.floor(Date.now() / 1000);

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(res.headers.get("X-Request-Id")).toBe("req-asioguide-1");
      const { data } = (await corpo(res)) as { data: { token: string; expira: number } };

      expect(decodeProtectedHeader(data.token).alg).toBe("EdDSA");
      const { payload } = await jwtVerify(data.token, par.publica, { algorithms: ["EdDSA"] });

      expect(Object.keys(payload).sort()).toEqual(CAMPOS_DO_CONTRATO);
      expect(payload.instalacao).toBe(INSTALACAO);
      expect(payload.empresa).toBe(EMPRESA);
      expect(payload.usuario).toBe(USUARIO);
      expect(payload.papel).toBe(papel);
      expect(payload.modo_maximo).toBe("professor");
      expect(payload.origem).toBe(ORIGEM);
      expect(payload.versao_produto).toBe(VERSAO);
      expect(payload.expira).toBe(data.expira);
      expect(payload.expira).toBeGreaterThanOrEqual(antes + 600);
      expect(payload.expira).toBeLessThanOrEqual(depois + 600);
      expect(payload.id_unico).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
      expect(data.token).not.toContain(EMAIL);
      expect(JSON.stringify(payload)).not.toContain(EMAIL);
    },
  );

  it.each([
    // modo, papéis, o que recebem admin, manager e agent
    ["piloto", "admin", ["piloto", "professor", "professor"]],
    ["copiloto", " admin , manager ", ["copiloto", "copiloto", "professor"]],
    [" piloto ", "admin,manager,agent", ["piloto", "piloto", "piloto"]],
    ["", "admin", ["professor", "professor", "professor"]],
    ["professor", "admin", ["professor", "professor", "professor"]],
    ["Piloto", "admin", ["professor", "professor", "professor"]],
    ["autonomo", "admin", ["professor", "professor", "professor"]],
    ["piloto", "", ["professor", "professor", "professor"]],
    ["piloto", "admin,", ["professor", "professor", "professor"]],
    ["piloto", "admin,gerente", ["professor", "professor", "professor"]],
    ["piloto", "admin;manager", ["professor", "professor", "professor"]],
    ["piloto", "admin,viewer", ["professor", "professor", "professor"]],
  ])("modo %j para os papéis %j: só sobe para quem está na lista, e o que é torto vale professor", async (modo, papeis, esperado) => {
    h.env.ASIOGUIDE_MODO_MAXIMO = modo;
    h.env.ASIOGUIDE_MODO_PAPEIS = papeis;
    const recebidos: unknown[] = [];
    for (const papel of ["admin", "manager", "agent"]) {
      h.orgAtivaDaApi.mockResolvedValue(orgAtiva(papel));
      const { data } = (await corpo(await POST(pedido()))) as { data: { token: string } };
      const { payload } = await jwtVerify(data.token, par.publica, { algorithms: ["EdDSA"] });
      recebidos.push(payload.modo_maximo);
    }
    expect(recebidos).toEqual(esperado);
  });

  it("cada emissão tem id_unico próprio", async () => {
    const a = (await corpo(await POST(pedido()))) as { data: { token: string } };
    const b = (await corpo(await POST(pedido()))) as { data: { token: string } };
    const pa = (await jwtVerify(a.data.token, par.publica, { algorithms: ["EdDSA"] })).payload;
    const pb = (await jwtVerify(b.data.token, par.publica, { algorithms: ["EdDSA"] })).payload;
    expect(pa.id_unico).not.toBe(pb.id_unico);
  });

  it("assinado com OUTRA chave não verifica: a assinatura é desta instalação", async () => {
    const { data } = (await corpo(await POST(pedido()))) as { data: { token: string } };
    const outro = parEd25519();
    await expect(jwtVerify(data.token, outro.publica, { algorithms: ["EdDSA"] })).rejects.toThrow();
  });

  it("PEM com \\n literal (como chega do .env) e origem com barra final: normalizados", async () => {
    h.env.ASIOGUIDE_PONTE_CHAVE_PRIVADA = par.privadaPem.trim().replace(/\n/g, "\\n");
    h.env.ASIOGUIDE_ORIGEM = `${ORIGEM}/`;
    const res = await POST(pedido());
    expect(res.status).toBe(200);
    const { data } = (await corpo(res)) as { data: { token: string } };
    const { payload } = await jwtVerify(data.token, par.publica, { algorithms: ["EdDSA"] });
    expect(payload.origem).toBe(ORIGEM);
  });
});

// O mesmo conjunto de exemplos roda na ponte de todos os produtos (P2).
describe("POST /api/v1/asioguide/sessao — conjunto comum do AsioGuide", () => {
  it("passa em todos os casos", async () => {
    const erros = await conferirPonte({
      instalacao: INSTALACAO,
      origem: ORIGEM,
      versaoProduto: VERSAO,
      empresa: EMPRESA,
      usuario: USUARIO,
      papel: "admin",
      chavePublica: par.publica,
      pedir: async ({ configuracao, origem, pessoa, corpo: dados }) => {
        ligarPonte();
        if (configuracao === "ausente") h.env.ASIOGUIDE_INSTALACAO_ID = "";
        if (configuracao === "invalida") h.env.ASIOGUIDE_PONTE_CHAVE_PRIVADA = "lixo";
        h.loadAuthUser.mockResolvedValue(pessoa === "sem-login" ? null : usuario());
        h.orgAtivaDaApi.mockResolvedValue(orgAtiva(pessoa === "papel-sem-guia" ? "viewer" : "admin"));
        const headers: Record<string, string> = {};
        if (origem !== "ausente") headers.origin = origem === "outra" ? "https://outra.exemplo.test" : ORIGEM;
        const res = await POST(
          new Request(URL_DA_ROTA, { method: "POST", headers, ...(dados ? { body: JSON.stringify(dados) } : {}) }),
        );
        const { data } = (await res.json()) as { data?: { token?: string } };
        return { status: res.status, token: data?.token ?? null };
      },
    });
    expect(erros).toEqual([]);
  });
});
