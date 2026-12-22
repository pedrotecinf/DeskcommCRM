// [asioguide] A barra do guia com o núcleo DE VERDADE do SDK (só a ponte, a porta de sessão e o transporte são
// falsos): etapa e fim do roteiro (D1).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import type { Evento } from "@asioguide/nucleo";

import { GuiaDoProduto } from "./GuiaDoProduto";

const m = vi.hoisted(() => ({
  post: vi.fn(),
  abrirSessao: vi.fn(),
  /** O "serviço": recebe o evento e o id da sessão e devolve os comandos. */
  responder: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({ apiClient: { post: m.post } }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/ai/followups" }));

vi.mock("@asioguide/nucleo", async (importar) => {
  const real = await importar<typeof import("@asioguide/nucleo")>();
  return {
    ...real,
    abrirSessao: m.abrirSessao,
    encerrarSessao: vi.fn(async () => undefined),
    ClienteTransporte: class {
      readonly #sessao: number;
      constructor(opcoes: { sessao: { sessao: number } }) {
        this.#sessao = opcoes.sessao.sessao;
      }
      async enviar(evento: Evento) {
        const comandos: unknown = m.responder(evento, this.#sessao);
        return {
          recibo: { evento: evento.tipo, resultado: "aceito", motivo: null, geracao: evento.geracao },
          comandos: comandos ?? [],
        };
      }
      encerrar(): void {}
    },
  };
});

let revisao = 0;
let enviados: { sessao: number; evento: Evento }[] = [];

function comando(evento: Evento, tipo: string, carga: Record<string, unknown>) {
  return { tipo, passo: "voltar-a-fluxos", geracao: evento.geracao, revisao_tela: revisao, prazo: Date.now() + 60_000, carga };
}

/** Serviço falso: a cada leitura da tela responde com `comandosDaTela`. */
function servico(comandosDaTela: (evento: Evento, sessao: number) => unknown[]) {
  m.responder.mockImplementation((evento: Evento, sessao: number) => {
    enviados.push({ sessao, evento });
    if (evento.tipo !== "tela.atualizada") return [];
    revisao = evento.carga.revisao_tela;
    return comandosDaTela(evento, sessao);
  });
}

const apontarEtapa2 = (evento: Evento) => [comando(evento, "apontar", { alvo: "aba-fluxos", etapa: 2, total: 3 })];
function texto(atributo: string): string {
  return document.querySelector(`[data-ag-barra] [${atributo}]`)?.textContent ?? "";
}

async function passar(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function montar(): Promise<void> {
  render(
    <GuiaDoProduto urlServico="https://guia.exemplo.test" organizacao="org-1" papel="admin">
      <span>conteudo</span>
    </GuiaDoProduto>,
  );
  await passar(300);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  enviados = [];
  m.post.mockResolvedValue({ data: { token: "token-de-teste" } });
  let proximoId = 21;
  m.abrirSessao.mockImplementation(async () => ({
    sessao: proximoId++,
    credencial_transporte: "cred",
    modo: "professor",
    modo_maximo: "professor",
    versao_produto: "1.149.0",
    geracao: 0,
    expira: Math.floor(Date.now() / 1000) + 600,
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  m.post.mockReset();
  m.abrirSessao.mockReset();
  m.responder.mockReset();
});

describe("barra do guia: andamento do roteiro (D1)", () => {
  it("mostra Etapa N de M quando o serviço aponta", async () => {
    servico(apontarEtapa2);
    await montar();
    expect(texto("data-ag-progresso")).toBe("Etapa 2 de 3");
  });

  it("mostra Roteiro concluído quando o serviço encerra o roteiro", async () => {
    servico((evento) => [comando(evento, "limpar", { concluido: true })]);
    await montar();
    expect(texto("data-ag-progresso")).toBe("Roteiro concluído");
  });
});
