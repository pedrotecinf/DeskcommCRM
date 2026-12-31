// [asioguide] O que as provas do guia têm em comum: pessoas novas no Supabase local, o que há na tela do guia e a rede
// entre o navegador e o serviço.
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { createClient } from "@supabase/supabase-js";

import { expect, type BrowserContext, type Page, type Request } from "../e2e/helpers/test";

export const SERVICO = process.env.NEXT_PUBLIC_ASIOGUIDE_URL ?? "";
export const ORIGEM = "http://localhost:3120";
export const SEM_GUIA = "http://localhost:3121";
export const PONTE = "/api/v1/asioguide/sessao";
export const FOLLOW_UPS = "/app/ai/followups";
export const NOVO_FLUXO = "follow-ups-novo-fluxo";
export const LER_FILA = "follow-ups-leitura-fila";
export const INBOX = "/app/inbox";
export const RESPOSTAS = "/app/templates";
export const ATENDER = "inbox-atender-conversa";
export const RESPOSTAS_RAPIDAS = "respostas-rapidas-criar-e-usar";
export const TELAS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

const SENHA = `Local-${randomUUID()}`;
const banco = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", {
  auth: { autoRefreshToken: false, persistSession: false },
});

export type Papel = "admin" | "manager" | "agent" | "viewer";
export interface Pessoa {
  id: string;
  email: string;
  senha: string;
  orgs: { id: string; nome: string }[];
}

function sem<R extends { data: unknown; error: { message: string } | null }>(resposta: R): NonNullable<R["data"]> {
  if (resposta.error || resposta.data === null || resposta.data === undefined) throw new Error(resposta.error?.message ?? "sem dados");
  return resposta.data;
}

/** Pessoa e empresa novas: o convite, o progresso e o Parar de um teste não chegam a outro. */
export async function criarPessoa(papel: Papel, empresas = 1): Promise<Pessoa> {
  const marca = randomUUID().slice(0, 8);
  const email = `guia-${marca}@deskcomm.test`;
  const { user } = sem(await banco.auth.admin.createUser({ email, password: SENHA, email_confirm: true, user_metadata: { full_name: `Guia ${marca}` } }));
  if (!user) throw new Error("usuário não criado");
  const orgs: Pessoa["orgs"] = [];
  for (let i = 0; i < empresas; i += 1) {
    const nome = `Empresa ${marca} ${i + 1}`;
    const org = sem(
      await banco
        .from("organizations")
        .insert({ slug: `guia-${marca}-${i}`, display_name: nome, legal_name: nome, timezone: "America/Sao_Paulo", locale: "pt-BR", onboarded_at: new Date().toISOString() })
        .select("id")
        .single(),
    ) as { id: string };
    sem(await banco.from("user_organizations").insert({ user_id: user.id, organization_id: org.id, role: papel, accepted_at: new Date().toISOString() }).select());
    orgs.push({ id: org.id, nome });
  }
  return { id: user.id, email, senha: SENHA, orgs };
}

export async function fluxosDa(pessoa: Pessoa): Promise<number> {
  const { count, error } = await banco
    .from("followup_flow_pointers")
    .select("id", { count: "exact", head: true })
    .in("organization_id", pessoa.orgs.map((o) => o.id));
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function entrar(page: Page, pessoa: Pessoa, base = ORIGEM): Promise<void> {
  await page.goto(`${base}/login`);
  await page.getByLabel(/e-?mail/i).fill(pessoa.email);
  await page.getByLabel(/senha/i).fill(pessoa.senha);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await page.waitForURL(/\/app(\/|$)|\/login\/mfa/, { timeout: 30_000 });
}

/** O que foi feito por código na página (nenhum clique, digitação ou navegação do guia pode aparecer aqui). */
export async function medirGestos(contexto: BrowserContext): Promise<void> {
  await contexto.addInitScript(() => {
    const programa: string[] = [];
    Reflect.set(window, "__programa", programa);
    for (const tipo of ["click", "keydown", "input", "change", "submit"]) {
      window.addEventListener(
        tipo,
        (e) => {
          const alvo = e.target instanceof Element ? e.target : null;
          if (!e.isTrusted && alvo?.closest("[data-ag-alvo]")) programa.push(`${tipo} ${alvo.closest("[data-ag-alvo]")?.getAttribute("data-ag-alvo")}`);
        },
        true,
      );
    }
    const clicar = HTMLElement.prototype.click;
    HTMLElement.prototype.click = function click(this: HTMLElement) {
      programa.push(`click() ${this.getAttribute("data-ag-alvo") ?? this.tagName}`);
      clicar.call(this);
    };
  });
}

export const gestosPorCodigo = (page: Page): Promise<string[]> => page.evaluate(() => Reflect.get(window, "__programa") as string[]);

/** Pedidos do navegador: os que vão ao serviço e os que escrevem no produto. */
export function ouvirRede(page: Page): { servico: string[]; escritas: string[]; eventos: { tipo: string; pedido: Request }[]; recusas: string[] } {
  const visto = { servico: [] as string[], escritas: [] as string[], eventos: [] as { tipo: string; pedido: Request }[], recusas: [] as string[] };
  page.on("request", (pedido) => {
    const url = new URL(pedido.url());
    if (pedido.url().startsWith(SERVICO)) {
      if (pedido.method() === "OPTIONS") return;
      visto.servico.push(`${pedido.method()} ${url.pathname}`);
      if (url.pathname === "/transporte") {
        const corpo = JSON.parse(pedido.postData() ?? "{}") as { forwardedProps?: { evento?: { tipo?: string } } };
        visto.eventos.push({ tipo: corpo.forwardedProps?.evento?.tipo ?? "", pedido });
      }
    } else if (["POST", "PUT", "PATCH", "DELETE"].includes(pedido.method()) && /follow|flow/.test(url.pathname + (pedido.headers()["next-action"] ?? ""))) {
      visto.escritas.push(`${pedido.method()} ${url.pathname}`);
    }
  });
  page.on("response", (r) => {
    if (r.url().startsWith(SERVICO) && r.status() >= 400) visto.recusas.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  return visto;
}

export const alvo = (id: string): string => `[data-ag-alvo="${id}"]`;
export const PARAR = '[data-ag-acao="parar"]';
/** O mesmo botão vira Retomar enquanto pausado. */
export const PAUSAR = '[data-ag-acao="pausar"]';
export const CARTAO = "[data-ag-cartao]";
export const BARRA = "[data-ag-barra]";
export const BOTAO = "[data-ag-botao]";

export async function abrirFollowUps(page: Page): Promise<void> {
  await page.goto(FOLLOW_UPS);
  await expect(page.locator(BOTAO)).toBeVisible();
}

/** Escolhe na lista, como a pessoa faz: nada começa sozinho. */
export async function escolher(page: Page, roteiro = NOVO_FLUXO): Promise<void> {
  await page.locator(BOTAO).click();
  await page.locator(`[data-ag-lista] [data-ag-roteiro="${roteiro}"]`).click();
}

/** O destaque está em volta do controle certo, e não só em algum lugar da tela. */
export async function esperarPasso(page: Page, etapa: string, id: string, prazo = 15_000): Promise<void> {
  await expect(page.locator(BARRA)).toContainText(etapa, { timeout: prazo });
  await expect(page.locator(CARTAO)).toBeVisible({ timeout: prazo });
  await expect
    .poll(
      async () => {
        const d = await page.locator("[data-ag-destaque]").boundingBox();
        const a = await page.locator(alvo(id)).boundingBox();
        return Boolean(d && a && Math.abs(d.x + d.width / 2 - (a.x + a.width / 2)) < 6 && Math.abs(d.y + d.height / 2 - (a.y + a.height / 2)) < 6);
      },
      { timeout: prazo },
    )
    .toBe(true);
}

/** Olha todo quadro por um tempo e conta em quantos havia marca (cursor, destaque, cartão ou convite) e barra. */
export function quadros(page: Page, ms: number): Promise<{ quadros: number; comMarca: number; semBarra: number }> {
  return page.evaluate(
    (duracao) =>
      new Promise((pronto) => {
        const conta = { quadros: 0, comMarca: 0, semBarra: 0 };
        const fim = performance.now() + duracao;
        const olhar = (): void => {
          const raiz = document.querySelector("[data-ag-guia]")?.shadowRoot;
          const visivel = (s: string): boolean => [...(raiz?.querySelectorAll(s) ?? [])].some((el) => el.getClientRects().length > 0);
          conta.quadros += 1;
          if (visivel("[data-ag-cursor], [data-ag-destaque], [data-ag-cartao], [data-ag-convite]")) conta.comMarca += 1;
          if (!visivel("[data-ag-barra]")) conta.semBarra += 1;
          if (performance.now() < fim) requestAnimationFrame(olhar);
          else pronto(conta);
        };
        olhar();
      }),
    ms,
  );
}

/** Nada do guia além do botão e da barra durante o tempo dado. */
export async function esperarLimpo(page: Page, ms: number): Promise<void> {
  const visto = await quadros(page, ms);
  expect(visto.quadros).toBeGreaterThan(ms / 100);
  expect(visto.comMarca).toBe(0);
}

/**
 * A sessão vale 10 minutos de verdade. Só o prazo que o navegador lê é encurtado: a renovação sai `segundos` depois de
 * a primeira sessão abrir. Ponte, sessão e serviço são os reais. Devolve quantas sessões abriram.
 */
export async function renovarEm(page: Page, segundos: number): Promise<() => number> {
  let abertas = 0;
  await page.route(`${SERVICO}/sessao`, async (rota) => {
    if (rota.request().method() !== "POST") return rota.fallback();
    const resposta = await rota.fetch();
    const corpo = (await resposta.json()) as { expira: number; hora_servidor: number };
    abertas += 1;
    if (abertas === 1) corpo.expira = Math.floor(corpo.hora_servidor / 1000) + 60 + segundos;
    await rota.fulfill({ response: resposta, json: corpo });
  });
  return () => abertas;
}

export async function capturar(page: Page, nome: string): Promise<void> {
  const pasta = process.env.GUIA_CAPTURAS ?? "test-results/capturas";
  mkdirSync(pasta, { recursive: true });
  await page.screenshot({ path: join(pasta, `${nome}.png`) });
}

/** Uma conversa aberta na empresa da pessoa, já dela ou, sem dono, esperando na Fila. */
export async function criarConversa(pessoa: Pessoa, semDono = false): Promise<string> {
  const organization_id = pessoa.orgs[0]!.id;
  const inserir = async (tabela: string, linha: object): Promise<string> =>
    (sem(await banco.from(tabela).insert({ organization_id, ...linha }).select("id").single()) as { id: string }).id;
  const channel_session_id = await inserir("channel_sessions", { waha_session_name: `guia-${pessoa.id.slice(0, 8)}`, display_name: "Número da prova", webhook_secret_encrypted: "\\x00" });
  const contact_id = await inserir("contacts", { display_name: "Contato da prova" });
  return inserir("conversations", { channel_session_id, contact_id, status: "open", assigned_to_user_id: semDono ? null : pessoa.id });
}

/** O que há gravado no atendimento da empresa: é o que não pode mudar por causa do guia. */
export async function atendimentoDa(pessoa: Pessoa): Promise<{ conversas: unknown; mensagens: number; notas: number; respostas: number }> {
  const organization_id = pessoa.orgs[0]!.id;
  const contar = async (tabela: string): Promise<number> => {
    const { count, error } = await banco.from(tabela).select("id", { count: "exact", head: true }).eq("organization_id", organization_id);
    if (error) throw new Error(`${tabela}: ${error.message}`);
    return count ?? 0;
  };
  return {
    conversas: sem(await banco.from("conversations").select("id, status, assigned_to_user_id").eq("organization_id", organization_id)),
    mensagens: await contar("messages"),
    notas: await contar("conversation_notes"),
    respostas: await contar("message_templates"),
  };
}

/** Tudo que a página pede para gravar no produto. A ponte do guia não grava nada do produto. */
export function ouvirGravacoes(page: Page): string[] {
  const vistas: string[] = [];
  page.on("request", (pedido) => {
    const { pathname, host } = new URL(pedido.url());
    if (["GET", "HEAD", "OPTIONS"].includes(pedido.method()) || pedido.url().startsWith(SERVICO) || pathname === PONTE) return;
    if (host !== new URL(page.url()).host && !pathname.startsWith("/rest/v1")) return;
    vistas.push(`${pedido.method()} ${pathname.replace(/[0-9a-f-]{36}/g, ":id")}`);
  });
  return vistas;
}
