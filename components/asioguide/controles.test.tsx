// [asioguide] R3 no Inbox e em Respostas rápidas: as telas de verdade registram o que publicamos, e nenhum
// roteiro válido na versão que está para sair fica sem controle. Follow-ups tem o teste dele, ao lado da tela.
import { readFileSync } from "node:fs";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
    declarado: new Map<string, { controle: unknown; estado: unknown }>(),
  };
});

vi.mock("@asioguide/react", async (importar) => {
  const real = await importar<typeof SdkReact>();
  const useControle: typeof real.useControle = (controle, estado) => {
    m.declarado.set(controle.id, { controle, estado });
    return real.useControle(controle, estado);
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
}));
const LISTA = vi.hoisted(() => ({ data: { pages: [{ data: [] as unknown[] }] }, realtimeStatus: "ok" }));
vi.mock("@/hooks/inbox/useConversationsRealtime", () => ({ useConversationsRealtime: () => LISTA }));
// Leem rede e não têm controle do guia.
vi.mock("@/components/inbox/ConversationList", () => ({
  ConversationList: ({ onSelect }: { onSelect: (id: string) => void }) => <button onClick={() => onSelect(m.CONVERSA)}>Abrir conversa</button>,
}));
vi.mock("@/components/inbox/InboxFilters", () => ({ InboxFilters: () => null }));
vi.mock("@/components/inbox/ChatThread", () => ({ ChatThread: () => null }));
vi.mock("@/components/inbox/CRMSidePanel", () => ({ CRMSidePanel: () => null }));
vi.mock("@/components/inbox/RetentionNotice", () => ({ RetentionNotice: () => null }));

import { TemplatesClient } from "@/app/app/templates/_components/TemplatesClient";
import { InboxLayout } from "@/components/inbox/InboxLayout";

import { CONTROLES_DE_FOLLOW_UPS, CONTROLES_DO_ATENDIMENTO, CONTROLES_PUBLICADOS } from "./controles";

const VERSAO = /^## \[(\d+\.\d+\.\d+)\]/m.exec(readFileSync("CHANGELOG.md", "utf8"))?.[1] ?? "";
const estado = (id: string): unknown => m.declarado.get(id)?.estado;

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

    // Controle: tirar da tela e da lista qualquer um deles, que os roteiros usam todos, é acusado.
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
