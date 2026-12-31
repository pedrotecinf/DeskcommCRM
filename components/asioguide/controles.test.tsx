// [asioguide] R3 no Inbox e em Respostas rápidas: as telas de verdade registram o que publicamos, e nenhum
// roteiro válido na versão que está para sair fica sem controle. Follow-ups tem o teste dele, ao lado da tela.
import { readFileSync } from "node:fs";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as SdkReact from "@asioguide/react";
import { conferirControles, criarColetor } from "@asioguide/react/testes";

const m = vi.hoisted(() => {
  const ORG = "00000000-0000-4000-8000-0000000005aa";
  const CONVERSA = "00000000-0000-4000-8000-0000000005a1";
  const contato = { id: "00000000-0000-4000-8000-0000000005c1", display_name: "Contato", name: null, phone_number: "+5511900000000", tags: [] };
  return {
    ORG,
    CONVERSA,
    linha: { id: CONVERSA, organization_id: ORG, contact_id: contato.id, status: "open", tags: [], assigned_to_user_id: "u-1", contacts: contato },
    escritas: vi.fn(async () => ({ data: {} })),
    declarado: new Map<string, { controle: unknown; estado: unknown; acoes: SdkReact.AcoesDoControle | undefined }>(),
  };
});

vi.mock("@asioguide/react", async (importar) => {
  const real = await importar<typeof SdkReact>();
  const useControle: typeof real.useControle = (controle, estado, acoes) => {
    m.declarado.set(controle.id, { controle, estado, acoes });
    return real.useControle(controle, estado, acoes);
  };
  return { ...real, useControle };
});
vi.mock("@/lib/api/client", () => ({
  apiClient: {
    get: async (url: string) => (url === `/api/v1/conversations/${m.CONVERSA}` ? { data: m.linha } : url.endsWith("automatico-ativo") ? { data: { ativo: false } } : { data: [] }),
    post: m.escritas,
    patch: m.escritas,
    put: m.escritas,
    delete: m.escritas,
  },
}));
vi.mock("@/lib/supabase/browser", () => {
  const canal = { on: () => canal, subscribe: () => canal, unsubscribe: () => undefined };
  return { prepareRealtimeAuthentication: async () => undefined, createClient: () => ({ channel: () => canal, removeChannel: () => undefined }) };
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/app/templates",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/hooks/auth/AuthProvider", () => ({
  useAuth: () => ({ user: { id: "u-1", role: "agent" }, activeOrg: { orgId: m.ORG, role: "agent" } }),
  usePermission: () => true,
  usePaisDaOrgAtiva: () => "BR",
  useCapacidadesLigadas: () => [],
}));
const LISTA = vi.hoisted(() => ({ data: { pages: [{ data: [] as unknown[] }] }, realtimeStatus: "ok" }));
vi.mock("@/hooks/inbox/useConversationsRealtime", () => ({
  useConversationsRealtime: () => LISTA,
  // Sem busca ativa, o bloco CONTATOS não consulta e fica sem dado.
  useContatosDaBusca: () => ({ ...LISTA, data: undefined }),
}));
// Leem rede e não têm controle do guia.
vi.mock("@/components/inbox/ConversationList", () => ({
  ConversationList: ({ onSelect }: { onSelect: (id: string) => void }) => <button onClick={() => onSelect(m.CONVERSA)}>Abrir conversa</button>,
}));
vi.mock("@/components/inbox/InboxFilters", () => ({ InboxFilters: () => null }));
vi.mock("@/components/inbox/ChatThread", () => ({ ChatThread: () => null }));
vi.mock("@/components/inbox/CRMSidePanel", () => ({ CRMSidePanel: () => null }));
vi.mock("@/components/inbox/RetentionNotice", () => ({ RetentionNotice: () => null }));

import { TemplatesClient } from "@/app/app/templates/_components/TemplatesClient";
import { registrarRetentativa } from "@/lib/api/registro-de-retentativa";
import { ApiError } from "@/lib/api/types";
import { InboxLayout } from "@/components/inbox/InboxLayout";

import { CONTROLES_DE_FOLLOW_UPS, CONTROLES_DO_ATENDIMENTO, CONTROLES_PUBLICADOS } from "./controles";

const VERSAO = /^## \[(\d+\.\d+\.\d+)\]/m.exec(readFileSync("CHANGELOG.md", "utf8"))?.[1] ?? "";
const estado = (id: string): unknown => m.declarado.get(id)?.estado;
/** Chama a ação que a tela registrou, como o guia faz com um plano aprovado. */
async function agir(id: string, acao: string, valor: string | null = null): Promise<SdkReact.RetornoDaAcao | "lancou"> {
  const { executar } = m.declarado.get(id)!.acoes![acao]!;
  let retorno: SdkReact.RetornoDaAcao | "lancou" = "lancou";
  await act(async () => {
    retorno = await Promise.resolve(executar(valor)).catch(() => "lancou" as const);
  });
  return retorno;
}
const confere = (id: string, valor: string): boolean => m.declarado.get(id)!.acoes!.preencher!.confere!(valor);

function montar(tela: ReactNode): { controles: () => string[]; usuario: ReturnType<typeof userEvent.setup> } {
  const { Provedor, controles } = criarColetor();
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={cliente}><Provedor>{tela}</Provedor></QueryClientProvider>);
  return { controles, usuario: userEvent.setup({ delay: null }) };
}
beforeEach(() => {
  m.declarado.clear();
  m.escritas.mockClear();
  window.history.replaceState(null, "", "/app/inbox");
  LISTA.data.pages[0]!.data = [m.linha];
});
afterEach(cleanup);

async function percorrerInbox(): Promise<string[]> {
  const { controles, usuario } = montar(<InboxLayout />);
  expect(estado("conversa-aberta")).toEqual({ aberto: false });
  await usuario.click(screen.getByRole("button", { name: "Abrir conversa" }));
  await waitFor(() => expect(estado("conversa-aberta")).toEqual({ aberto: true }));
  return controles();
}
async function percorrerRespostas(): Promise<string[]> {
  const { controles, usuario } = montar(<TemplatesClient canShare={false} currentUserId="u-1" />);
  await usuario.click(await screen.findByRole("button", { name: "Nova resposta rápida" }));
  await screen.findByRole("dialog");
  return controles();
}

describe("controles do atendimento (R3)", () => {
  it("as telas reais registram a lista publicada, e nenhum roteiro válido fica sem controle", async () => {
    expect(VERSAO).not.toBe("");
    const inbox = await percorrerInbox();
    cleanup();
    const respostas = await percorrerRespostas();
    // Os de Follow-ups são cobrados, um a um, no teste daquela tela.
    const registrados = [...new Set([...inbox, ...respostas, ...CONTROLES_DE_FOLLOW_UPS])];
    const base = { produto: "deskcomm", versao: VERSAO, publicados: CONTROLES_PUBLICADOS, registrados };
    expect(conferirControles(base)).toEqual([]);

    // Controle: tirar da tela e da lista qualquer um deles, que os roteiros e as tarefas usam todos, é acusado.
    for (const some of CONTROLES_DO_ATENDIMENTO) {
      const sem = registrados.filter((id) => id !== some);
      expect(conferirControles({ ...base, publicados: sem, registrados: sem }).join("\n")).toContain(some);
    }
  });

  it("Inbox: modo, lista do / e confirmação de Fechar se declaram; o texto não vai ao guia, e nada é gravado", async () => {
    const { usuario } = montar(<InboxLayout />);
    await usuario.click(screen.getByRole("button", { name: "Abrir conversa" }));
    const nota = await screen.findByRole("button", { name: "Nota interna" });
    expect([estado("modo-responder"), estado("modo-nota-interna")]).toEqual([{ selecionado: true }, { selecionado: false }]);
    expect(nota).toHaveAttribute("data-ag-alvo", "modo-nota-interna");
    await usuario.click(nota);
    expect([estado("modo-responder"), estado("modo-nota-interna")]).toEqual([{ selecionado: false }, { selecionado: true }]);
    await usuario.click(screen.getByRole("button", { name: "Responder" }));

    expect(screen.getByTestId("composer")).toHaveAttribute("data-ag-alvo", "campo-de-resposta");
    expect(estado("campo-de-resposta")).toEqual({ expandido: false });
    await usuario.type(screen.getByRole("textbox", { name: "Mensagem" }), "/segredo");
    expect(estado("campo-de-resposta")).toEqual({ expandido: true });

    expect(estado("dialogo-fechar-conversa")).toEqual({ aberto: false });
    expect(screen.getByTestId("acao-fechar")).toHaveAttribute("data-ag-alvo", "fechar-conversa");
    await usuario.click(screen.getByTestId("acao-fechar"));
    expect(estado("dialogo-fechar-conversa")).toEqual({ aberto: true });
    await usuario.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancelar" }));
    expect(estado("dialogo-fechar-conversa")).toEqual({ aberto: false });

    expect(JSON.stringify([...m.declarado.values()])).not.toMatch(/segredo|Contato/);
    expect(m.escritas).not.toHaveBeenCalled();
  });

  it("Respostas rápidas: o formulário diz se está aberto ou fechado", async () => {
    const { usuario } = montar(<TemplatesClient canShare={false} currentUserId="u-1" />);
    const novo = await screen.findByRole("button", { name: "Nova resposta rápida" });
    expect(novo).toHaveAttribute("data-ag-alvo", "nova-resposta-rapida");
    expect(screen.getByText("Nenhuma resposta rápida ainda.").parentElement).toHaveAttribute("data-ag-alvo", "lista-de-respostas");
    expect(estado("dialogo-resposta-rapida")).toEqual({ aberto: false });
    await usuario.click(novo);
    expect(await screen.findByRole("dialog")).toHaveAttribute("data-ag-alvo", "dialogo-resposta-rapida");
    expect(estado("dialogo-resposta-rapida")).toEqual({ aberto: true });
    await usuario.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(estado("dialogo-resposta-rapida")).toEqual({ aberto: false });
    expect(m.escritas).not.toHaveBeenCalled();
  });
});

describe("Respostas rápidas pelo guia (Piloto e Copiloto)", () => {
  const CAMPOS = [
    ["campo-titulo-da-resposta", "Saudação"],
    ["campo-atalho-da-resposta", "oi"],
    ["campo-texto-da-resposta", "Oi, tudo bem?\nComo posso ajudar?"],
  ] as const;
  async function preparar(canShare = false) {
    const { usuario } = montar(<TemplatesClient canShare={canShare} currentUserId="u-1" />);
    await screen.findByRole("button", { name: "Nova resposta rápida" });
    expect(await agir("nova-resposta-rapida", "abrir-dialogo")).toEqual({ aceita: true });
    await screen.findByRole("dialog");
    for (const [campo, valor] of CAMPOS) {
      expect([estado(campo), confere(campo, ""), confere(campo, valor)]).toEqual([{ preenchido: false }, true, false]);
      expect(await agir(campo, "preencher", valor)).toEqual({ aceita: true });
      expect([estado(campo), confere(campo, valor), confere(campo, `${valor} `)]).toEqual([{ preenchido: true }, true, false]);
      expect(document.querySelector(`[data-ag-alvo="${campo}"]`)).toHaveValue(valor);
    }
    return usuario;
  }
  const salvar = () => agir("salvar-resposta-rapida", "salvar");

  it("grava uma vez, com os valores do plano, e só responde depois do servidor", async () => {
    await preparar(true);
    let responder: (v: { data: object }) => void = () => undefined;
    m.escritas.mockReturnValueOnce(new Promise((pronto) => { responder = pronto; }));
    let retorno: unknown = null;
    const { executar } = m.declarado.get("salvar-resposta-rapida")!.acoes!.salvar!;
    await act(async () => {
      void Promise.resolve(executar(null)).then((r) => { retorno = r; });
      await new Promise((r) => setTimeout(r, 30));
    });
    expect([retorno, estado("dialogo-resposta-rapida")]).toEqual([null, { aberto: true }]);
    // Com o envio em curso, outra chamada não vira outro POST.
    expect(await salvar()).toEqual({ aceita: false, motivo: "recusada_pelo_produto" });
    await act(async () => { responder({ data: { id: "r-1" } }); });
    await waitFor(() => expect(retorno).toEqual({ aceita: true }));
    expect(estado("dialogo-resposta-rapida")).toEqual({ aberto: false });
    expect(m.escritas.mock.calls).toEqual([[
      "/api/v1/message-templates",
      { title: CAMPOS[0][1], shortcut: CAMPOS[1][1], body: CAMPOS[2][1], shared: false, mostrar_na_barra: true, grupo_id: null },
    ]]);
  });

  it.each([
    [new ApiError(422, "validation_failed", undefined, "r", "inválido"), { aceita: false, motivo: "validacao" }],
    [new ApiError(403, "forbidden_role", undefined, "r"), { aceita: false, motivo: "recusada_pelo_produto" }],
    [new ApiError(409, "idempotency_in_progress", undefined, "r"), "lancou"],
    [new ApiError(500, "internal_error", undefined, "r"), "lancou"],
    [new ApiError(403, "forbidden", undefined, "r", "<html>", true), "lancou"],
    [new TypeError("Failed to fetch"), "lancou"],
    [new DOMException("tempo", "TimeoutError"), "lancou"],
  ])("falha do servidor nunca vira sucesso, e o formulário segue aberto com o que foi escrito: %s", async (erro, esperado) => {
    await preparar();
    m.escritas.mockRejectedValueOnce(erro);
    expect(await salvar()).toEqual(esperado);
    expect(m.escritas).toHaveBeenCalledOnce();
    expect(estado("dialogo-resposta-rapida")).toEqual({ aberto: true });
    expect(CAMPOS.every(([campo, valor]) => confere(campo, valor))).toBe(true);
  });

  it("recusa depois de o cliente HTTP repetir o envio não diz que nada foi gravado", async () => {
    await preparar();
    m.escritas.mockImplementationOnce(() => {
      registrarRetentativa({ metodo: "POST", rota: "/api/v1/message-templates", tentativa: 2, status: 503 });
      return Promise.reject(new ApiError(409, "conflict", undefined, "r"));
    });
    expect(await salvar()).toEqual("lancou");
    // A repetição de antes não conta contra o envio de agora.
    m.escritas.mockRejectedValueOnce(new ApiError(422, "validation_failed", undefined, "r"));
    expect(await salvar()).toEqual({ aceita: false, motivo: "validacao" });
  });

  it("sem conteúdo, é recusa de validação e nada sai", async () => {
    await preparar();
    await agir("campo-texto-da-resposta", "preencher", "  ");
    expect(await salvar()).toEqual({ aceita: false, motivo: "validacao" });
    expect(m.escritas).not.toHaveBeenCalled();
  });

  it("escolha da pessoa fora do plano não é gravada pelo guia", async () => {
    const usuario = await preparar(true);
    await usuario.click(screen.getByRole("switch", { name: "Compartilhar com a equipe" }));
    expect(await salvar()).toEqual({ aceita: false, motivo: "recusada_pelo_produto" });
    expect(m.escritas).not.toHaveBeenCalled();
  });
});
