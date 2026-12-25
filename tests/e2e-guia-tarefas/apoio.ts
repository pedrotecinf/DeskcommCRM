// [asioguide] O que as provas das tarefas (Piloto e Copiloto) têm em comum: pedir, aprovar e ler o banco de verdade.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

import { createClient } from "@supabase/supabase-js";

import { expect, type Page } from "../e2e/helpers/test";
import { BOTAO, criarPessoa, type Papel, type Pessoa } from "../e2e-guia/apoio";

const banco = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", {
  auth: { autoRefreshToken: false, persistSession: false },
});

// No celular o ponteiro é o dedo.
export const TELAS = [
  { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false },
  { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
];
export const CRIAR_RESPOSTA = "/api/v1/message-templates";
export const CRIAR_FLUXO = "/api/v1/ai/followup-flows";

export const painel = (situacao: string): string => `[data-ag-tarefa="${situacao}"]`;
export const acao = (nome: string): string => `[data-ag-tarefa-acao="${nome}"]`;
export const campoDoPlano = (nome: string): string => `[data-ag-tarefa-campo="${nome}"]`;

export async function comTeto(papel: Papel): Promise<Pessoa> {
  const pessoa = await criarPessoa(papel);
  execFileSync(process.env.GUIA_ADMINISTRACAO ?? "", ["-m", "asioguide.administracao", "definir-teto", process.env.ASIOGUIDE_INSTALACAO_ID ?? "", "--empresa", pessoa.orgs[0]!.id, "--valor", "50"]);
  return pessoa;
}

/** Só letras (número a máscara do serviço poderia trocar). GUIA_MARCAS guarda todas, para a varredura do fim. */
export function marcaNova(): string {
  const marca = `zq${Array.from({ length: 12 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("")}`;
  if (process.env.GUIA_MARCAS) appendFileSync(process.env.GUIA_MARCAS, `${marca}\n`);
  return marca;
}

export interface Resposta { title: string; shortcut: string | null; body: string }
export const respostaNova = (): Resposta => {
  const marca = marcaNova();
  return { title: `Horário ${marca}`, shortcut: `s${marca}`, body: `Aos sábados atendemos das 8h às 12h. ${marca}` };
};
export const pedidoDaResposta = (r: Resposta): string => `Crie uma resposta rápida com título "${r.title}", atalho "${r.shortcut}" e texto "${r.body}"`;
export const pedidoDoFluxo = (nome: string): string => `Crie um fluxo de follow-up com nome "${nome}"`;

export async function respostasDa(pessoa: Pessoa): Promise<object[]> {
  const { data, error } = await banco
    .from("message_templates")
    .select("title, shortcut, body, owner_user_id, grupo_id, mostrar_na_barra")
    .eq("organization_id", pessoa.orgs[0]!.id);
  if (error) throw new Error(error.message);
  return data;
}
/** O registro da T1: os valores aprovados, e o resto como o produto cria. */
export const gravada = (r: Resposta, pessoa: Pessoa): object => ({ ...r, owner_user_id: pessoa.id, grupo_id: null, mostrar_na_barra: true });

export async function fluxosGravados(pessoa: Pessoa): Promise<object[]> {
  const { data, error } = await banco
    .from("followup_flow_pointers")
    .select("name, status, active_version_id, trigger_config")
    .eq("organization_id", pessoa.orgs[0]!.id);
  if (error) throw new Error(error.message);
  return data;
}
export const rascunho = (name: string): object => ({ name, status: "draft", active_version_id: null, trigger_config: { kind: "manual" } });

/** Tudo por onde um fluxo dispararia mensagem, agendamento ou automação. */
export async function enfileirado(pessoa: Pessoa): Promise<Record<string, number>> {
  const contas: Record<string, number> = {};
  for (const tabela of ["followup_enrollments", "followup_enrollment_events", "followup_delivery_events", "event_log", "job_queue", "messages"]) {
    const { count, error } = await banco.from(tabela).select("id", { count: "exact", head: true }).eq("organization_id", pessoa.orgs[0]!.id);
    if (error) throw new Error(`${tabela}: ${error.message}`);
    contas[tabela] = count ?? 0;
  }
  return contas;
}
export const NADA = { followup_enrollments: 0, followup_enrollment_events: 0, followup_delivery_events: 0, event_log: 0, job_queue: 0, messages: 0 };

export async function pedir(page: Page, texto: string): Promise<void> {
  await page.locator(BOTAO).click();
  await page.locator("[data-ag-pergunta] textarea").fill(texto);
  await page.locator("[data-ag-fazer]").click();
}
export async function pedirPlano(page: Page, texto: string): Promise<void> {
  await pedir(page, texto);
  await expect(page.locator(painel("plano"))).toBeVisible();
}
export async function executar(page: Page, texto: string): Promise<void> {
  await pedirPlano(page, texto);
  await page.locator(acao("executar")).click();
}
export async function esperarFim(page: Page, texto: string | RegExp, prazo = 45_000): Promise<void> {
  await expect(page.locator(painel("fim"))).toContainText(texto, { timeout: prazo });
}
/** Confirma no painel até a etapa dada ficar esperando a confirmação. */
export async function confirmarAte(page: Page, etapa: number, antes: (feita: number) => Promise<void> = async () => undefined): Promise<void> {
  for (let atual = 1; ; atual += 1) {
    await esperarConfirmacao(page, atual);
    await antes(atual);
    if (atual === etapa) return;
    await page.locator(acao("confirmar")).click();
  }
}
export async function esperarConfirmacao(page: Page, etapa: number): Promise<void> {
  await expect(page.locator(painel("executando"))).toContainText(`Etapa ${etapa} de`, { timeout: 20_000 });
  await expect(page.locator(acao("confirmar"))).toBeVisible();
}
/** Segura a resposta do produto DEPOIS de o servidor gravar. Devolve o aviso de que gravou, quem solta e a contagem. */
export async function segurarResposta(page: Page, rota: string): Promise<{ gravou: Promise<void>; soltar: () => void; envios: () => number }> {
  let envios = 0;
  let avisar = (): void => undefined;
  let soltar = (): void => undefined;
  const gravou = new Promise<void>((r) => { avisar = r; });
  const solta = new Promise<void>((r) => { soltar = r; });
  await page.route(`**${rota}`, async (pedido) => {
    if (pedido.request().method() !== "POST") return pedido.fallback();
    envios += 1;
    const resposta = await pedido.fetch();
    avisar();
    await solta;
    await pedido.fulfill({ response: resposta }).catch(() => undefined);
  });
  return { gravou, soltar: () => soltar(), envios: () => envios };
}

/**
 * Vigia, a cada quadro, se o controle da vez (o que o destaque contorna) fica à vista: dentro da tela e sem painel, barra
 * ou etiqueta do guia por cima, e a etiqueta sem cair em cima do painel nem da barra. Chamar antes de aprovar o plano.
 */
export async function vigiarOAlvo(page: Page): Promise<() => Promise<{ falhas: string[]; etapas: string[] }>> {
  await page.evaluate(() => {
    const falhas = new Set<string>();
    const etapas = new Set<string>();
    const olhar = (): void => {
      const raiz = document.querySelector("[data-ag-guia]")?.shadowRoot;
      const caixa = (seletor: string): DOMRect | null => {
        const r = raiz?.querySelector(seletor)?.getBoundingClientRect();
        return r && r.width > 0 && r.height > 0 ? r : null;
      };
      const cruzam = (a: DOMRect, b: DOMRect): boolean =>
        Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
      const alvo = caixa("[data-ag-destaque]");
      const etapa = /Etapa \d+ de \d+/.exec(raiz?.querySelector("[data-ag-barra]")?.textContent ?? "")?.[0] ?? "sem etapa";
      if (alvo) {
        etapas.add(etapa);
        const pecas = { painel: caixa("[data-ag-tarefa]"), barra: caixa(".linha"), etiqueta: caixa("[data-ag-cartao]") };
        for (const [nome, r] of Object.entries(pecas)) if (r && cruzam(r, alvo)) falhas.add(`${etapa}: ${nome} por cima do controle`);
        for (const nome of ["painel", "barra"] as const) {
          const r = pecas[nome];
          if (r && pecas.etiqueta && cruzam(r, pecas.etiqueta)) falhas.add(`${etapa}: etiqueta em cima de ${nome}`);
        }
        if (alvo.top < 0 || alvo.left < 0 || alvo.bottom > innerHeight || alvo.right > innerWidth) falhas.add(`${etapa}: controle fora da tela (${Math.round(alvo.top)} a ${Math.round(alvo.bottom)} de ${innerHeight})`);
        for (const [nome, r] of Object.entries(pecas)) if (r && (r.top < 0 || r.bottom > innerHeight)) falhas.add(`${etapa}: ${nome} fora da tela`);
      }
      requestAnimationFrame(olhar);
    };
    requestAnimationFrame(olhar);
    Object.assign(window, { lerVigia: () => ({ falhas: [...falhas], etapas: [...etapas] }) });
  });
  return () => page.evaluate(() => (window as unknown as { lerVigia: () => { falhas: string[]; etapas: string[] } }).lerVigia());
}

/** O aviso do produto está inteiro na tela e nada do guia passa por cima dele. */
export async function avisoLegivel(page: Page, seletor: string, texto: string | RegExp): Promise<void> {
  const aviso = page.locator(seletor).filter({ hasText: texto });
  await expect(aviso).toBeVisible();
  await expect.poll(() => aviso.evaluate((el) => {
    const a = el.getBoundingClientRect();
    const raiz = document.querySelector("[data-ag-guia]")!.shadowRoot!;
    const porCima = ["[data-ag-tarefa]", ".linha", "[data-ag-cartao]"].filter((s) => {
      const r = raiz.querySelector(s)?.getBoundingClientRect();
      return r && r.width > 0 && Math.min(a.right, r.right) > Math.max(a.left, r.left) && Math.min(a.bottom, r.bottom) > Math.max(a.top, r.top);
    });
    return a.top >= 0 && a.bottom <= innerHeight && a.left >= 0 && a.right <= innerWidth ? porCima : ["fora da tela"];
  }), { timeout: 2_500 }).toEqual([]);
}
/** O primeiro envio é gravado, e a resposta vira um 503, que o cliente HTTP do produto repete. Devolve a contagem. */
export async function gravarEResponder503(page: Page, rota: string): Promise<() => number> {
  let envios = 0;
  await page.route(`**${rota}`, async (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    envios += 1;
    if (envios > 1) return r.continue();
    await r.fetch();
    await r.fulfill({ status: 503, headers: { "retry-after": "1" }, json: { error: { code: "internal_error", message: "Erro" } } });
  });
  return () => envios;
}
