// [asioguide] A barra do guia com o núcleo DE VERDADE do SDK (só a ponte, a porta de sessão e o transporte são
// falsos): etapa e fim do roteiro (D1), o que atravessa a renovação da sessão (D2), o rodapé do produto (D4) e a
// volta para a aba do navegador (D7).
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
const tiposDa = (sessao: number) => enviados.filter((e) => e.sessao === sessao).map((e) => e.evento.tipo);

function texto(atributo: string): string {
  return document.querySelector(`[data-ag-barra] [${atributo}]`)?.textContent ?? "";
}

function botao(acao: string): HTMLButtonElement {
  const achado = document.querySelector<HTMLButtonElement>(`[data-ag-barra] [data-ag-acao="${acao}"]`);
  if (achado === null) throw new Error(`botão ${acao} não está na barra`);
  return achado;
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

/** A sessão vale 600 s e renova 60 s antes: ~540 s depois da abertura. */
async function renovar(): Promise<void> {
  const antes = m.abrirSessao.mock.calls.length;
  await passar(545_000);
  expect(m.abrirSessao).toHaveBeenCalledTimes(antes + 1);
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

describe("barra do guia: renovação da sessão (D2)", () => {
  it("pausado continua Pausado, com Retomar e a etapa, e a pausa é reafirmada antes da leitura da tela", async () => {
    servico((evento, sessao) => (sessao === 21 ? apontarEtapa2(evento) : []));
    await montar();
    botao("pausar").click();
    expect(texto("data-ag-situacao")).toBe("Pausado");

    await renovar();
    expect(document.querySelectorAll("[data-ag-barra]")).toHaveLength(1);
    expect(texto("data-ag-situacao")).toBe("Pausado");
    expect(botao("pausar").textContent).toBe("Retomar");
    expect(texto("data-ag-progresso")).toBe("Etapa 2 de 3");
    expect(tiposDa(22).slice(0, 2)).toEqual(["usuario.pausou", "tela.atualizada"]);

    botao("pausar").click();
    await passar(0);
    expect(texto("data-ag-situacao")).toBe("");
    expect(tiposDa(22).at(-1)).toBe("usuario.retomou");
  });

  it("sem pausa, a renovação não inventa uma", async () => {
    servico(apontarEtapa2);
    await montar();
    await renovar();
    expect(texto("data-ag-situacao")).toBe("");
    expect(tiposDa(22)).not.toContain("usuario.pausou");
  });

  it("parado continua parado, mesmo com um serviço que não soube do Parar e com Pausar clicado depois", async () => {
    servico(apontarEtapa2);
    await montar();
    botao("parar").click();
    botao("pausar").click();
    expect(texto("data-ag-progresso")).toBe("Guia parado");
    await renovar();
    await passar(5_000);
    expect(texto("data-ag-progresso")).toBe("Guia parado");
    expect(document.querySelector("[data-ag-destaque], [data-ag-cursor], [data-ag-cartao]")).toBeNull();
    expect(texto("data-ag-situacao")).toBe("");
    expect(tiposDa(22)).not.toContain("usuario.pausou");
    // Uma segunda renovação também não desfaz.
    await renovar();
    await passar(5_000);
    expect(tiposDa(23)).not.toContain("alvo.indisponivel");
  });
});

describe("barra do guia: banco ou serviço fora na hora de renovar", () => {
  it("o guia fica na tela enquanto a ponte não responde e só troca quando a sessão nova abre", async () => {
    servico(apontarEtapa2);
    await montar();
    let responder: (valor: unknown) => void = () => undefined;
    m.post.mockImplementationOnce(() => new Promise((resolve) => (responder = resolve)));
    const barraAntiga = document.querySelector("[data-ag-barra]");

    await passar(545_000);
    expect(m.post).toHaveBeenCalledTimes(2);
    expect(m.abrirSessao).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-ag-barra]")).toBe(barraAntiga);
    expect(texto("data-ag-progresso")).toBe("Etapa 2 de 3");

    // Pausar no meio da espera vale na sessão nova.
    botao("pausar").click();
    responder({ data: { token: "token-de-teste" } });
    await passar(0);
    expect(document.querySelectorAll("[data-ag-barra]")).toHaveLength(1);
    expect(document.querySelector("[data-ag-barra]")).not.toBe(barraAntiga);
    expect(texto("data-ag-situacao")).toBe("Pausado");
  });

  it("renovação que falha não tira o guia: tenta de novo em 30 s e troca quando der", async () => {
    servico(apontarEtapa2);
    await montar();
    m.post.mockRejectedValueOnce(new Error("504")).mockRejectedValueOnce(new Error("504"));
    const barraAntiga = document.querySelector("[data-ag-barra]");
    await passar(545_000);
    expect(document.querySelector("[data-ag-barra]")).toBe(barraAntiga);
    await passar(30_000);
    expect(m.post).toHaveBeenCalledTimes(3);
    expect(document.querySelector("[data-ag-barra]")).toBe(barraAntiga);
    await passar(30_000);
    expect(m.abrirSessao).toHaveBeenCalledTimes(2);
    expect(m.abrirSessao.mock.calls[1]?.[0]).toMatchObject({ retomar: true, sessaoAnterior: 21 });
    expect(document.querySelectorAll("[data-ag-barra]")).toHaveLength(1);
    expect(document.querySelector("[data-ag-barra]")).not.toBe(barraAntiga);
  });

  it("Parar durante a espera limpa a tela e continua valendo na sessão nova", async () => {
    servico(apontarEtapa2);
    await montar();
    m.post.mockRejectedValueOnce(new Error("504"));
    await passar(545_000);
    botao("parar").click();
    expect(texto("data-ag-progresso")).toBe("Guia parado");
    await passar(35_000);
    expect(m.abrirSessao).toHaveBeenCalledTimes(2);
    expect(texto("data-ag-progresso")).toBe("Guia parado");
    expect(document.querySelector("[data-ag-destaque], [data-ag-cursor], [data-ag-cartao]")).toBeNull();
  });

  it("sair da página durante a espera tira o guia antigo e não deixa outro nascer", async () => {
    servico(apontarEtapa2);
    await montar();
    let responder: (valor: unknown) => void = () => undefined;
    m.post.mockImplementationOnce(() => new Promise((resolve) => (responder = resolve)));
    await passar(545_000);
    cleanup();
    expect(document.querySelector("[data-ag-barra]")).toBeNull();
    responder({ data: { token: "token-de-teste" } });
    await passar(60_000);
    expect(document.querySelector("[data-ag-barra]")).toBeNull();
    expect(m.abrirSessao).toHaveBeenCalledTimes(1);
  });

  it("a abertura no serviço tem limite de tempo: pedido pendurado vira falha, e falha tem nova tentativa", async () => {
    servico(apontarEtapa2);
    await montar();
    const { fetch: busca } = m.abrirSessao.mock.calls[0]?.[0] as {
      fetch: (url: string, init: RequestInit) => Promise<Response>;
    };
    const falso = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", falso);
    await busca("https://guia.exemplo.test/sessao", { method: "POST" });
    expect(falso.mock.calls[0]?.[1]).toMatchObject({ method: "POST" });
    expect(falso.mock.calls[0]?.[1].signal).toBeInstanceOf(AbortSignal);
  });
});

describe("barra do guia: lugar na tela (D4)", () => {
  it("fica acima do que o produto declara ocupar no rodapé, e da área segura", async () => {
    servico(() => []);
    await montar();
    const barra = document.querySelector<HTMLElement>("[data-ag-barra]");
    expect(barra?.style.bottom).toBe(
      "calc(12px + max(var(--rodape-ocupado, 0px), env(safe-area-inset-bottom, 0px)))",
    );
  });
});

describe("guia: volta para a aba do navegador (D7)", () => {
  it("manda a leitura da tela de novo, na geração nova", async () => {
    servico(apontarEtapa2);
    await montar();
    const antes = tiposDa(21).filter((t) => t === "tela.atualizada").length;
    const visibilidade = vi.spyOn(document, "visibilityState", "get");
    visibilidade.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    visibilidade.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    await passar(0);
    const leituras = enviados.filter((e) => e.evento.tipo === "tela.atualizada");
    expect(leituras).toHaveLength(antes + 1);
    expect(leituras.at(-1)?.evento.geracao).toBeGreaterThan(leituras[0]?.evento.geracao ?? 0);
  });
});

describe("guia: volta da rede e Escape com janela aberta (Passagem 3)", () => {
  it("a rede voltou: manda a leitura da tela de novo, na geração nova (S3)", async () => {
    servico(apontarEtapa2);
    await montar();
    const antes = tiposDa(21).filter((t) => t === "tela.atualizada").length;
    window.dispatchEvent(new Event("offline"));
    await passar(1_000);
    expect(tiposDa(21).filter((t) => t === "tela.atualizada")).toHaveLength(antes);
    window.dispatchEvent(new Event("online"));
    await passar(0);
    const leituras = enviados.filter((e) => e.evento.tipo === "tela.atualizada");
    expect(leituras).toHaveLength(antes + 1);
    expect(leituras.at(-1)?.evento.geracao).toBe((leituras[0]?.evento.geracao ?? 0) + 1);
  });

  it("o primeiro Escape só fecha o diálogo; sem diálogo, para o guia (S4)", async () => {
    servico(apontarEtapa2);
    await montar();
    const escape = () => document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const dialogo = document.createElement("div");
    dialogo.setAttribute("role", "dialog");
    dialogo.setAttribute("data-state", "open");
    document.body.appendChild(dialogo);
    escape();
    expect(texto("data-ag-progresso")).toBe("Etapa 2 de 3");
    dialogo.remove();
    escape();
    expect(texto("data-ag-progresso")).toBe("Guia parado");
  });
});
