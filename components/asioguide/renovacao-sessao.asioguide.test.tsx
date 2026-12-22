// [asioguide] A sessão do guia vale ~10 min. O componente a renova um minuto antes de expirar, continuando do
// passo em que a pessoa estava (`retomar` + `sessaoAnterior`), e avisa o serviço da sessão que acabou. A
// primeira abertura espera o efeito assentar para não criar sessão abandonada.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { GuiaDoProduto } from "./GuiaDoProduto";

const m = vi.hoisted(() => ({
  post: vi.fn(),
  abrirSessao: vi.fn(),
  encerrarSessao: vi.fn(),
  barraEncerrar: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({ apiClient: { post: m.post } }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/ai/followups" }));

vi.mock("@asioguide/nucleo", async (importar) => {
  const real = await importar<typeof import("@asioguide/nucleo")>();
  const tudoQuieto = () => ({ encerrar: vi.fn(), iniciar: vi.fn(), emitir: vi.fn() });
  return {
    ...real,
    abrirSessao: m.abrirSessao,
    encerrarSessao: m.encerrarSessao,
    ClienteTransporte: class {
      encerrar = vi.fn();
    },
    ConexaoDoGuia: class {
      constructor() {
        Object.assign(this, tudoQuieto());
      }
    },
    FilaDeComandos: class {
      encerrar = vi.fn();
    },
    CamadaDeDesenho: class {
      encerrar = vi.fn();
    },
    BarraDeControle: class {
      encerrar = m.barraEncerrar;
      atualizar = vi.fn();
    },
    ResolvedorDeAlvo: class {},
    medidorDoNavegador: () => ({}),
    observadorDoNavegador: () => ({}),
    relogioDoNavegador: () => ({}),
    observarNavegador: () => () => undefined,
  };
});

const ORG = "00000000-0000-4000-8000-000000000001";
const URL_SERVICO = "https://guia.exemplo.test";

/** Sessão fictícia que expira `validadeSeg` segundos depois de `agora` (relógio simulado). */
function sessaoQueExpiraEm(id: number, validadeSeg: number) {
  return {
    sessao: id,
    credencial_transporte: `cred-${String(id)}`,
    geracao: 0,
    expira: Math.floor(Date.now() / 1000) + validadeSeg,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  m.post.mockResolvedValue({ data: { token: "token-de-teste" } });
  // Cada sessão nasce com 600 s de validade a partir do relógio simulado NA HORA em que abre.
  let proximoId = 11;
  m.abrirSessao.mockImplementation(async () => sessaoQueExpiraEm(proximoId++, 600));
  m.encerrarSessao.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  m.post.mockReset();
  m.abrirSessao.mockReset();
  m.encerrarSessao.mockReset();
  m.barraEncerrar.mockReset();
});

function montar() {
  return render(
    <GuiaDoProduto urlServico={URL_SERVICO} organizacao={ORG} papel="admin">
      <span>conteudo</span>
    </GuiaDoProduto>,
  );
}

describe("GuiaDoProduto: abertura e renovação da sessão", () => {
  it("a primeira abertura espera o efeito assentar: nada sai antes, e a abertura não manda `retomar`", async () => {
    montar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(m.post).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(m.post).toHaveBeenCalledTimes(1);
    expect(m.abrirSessao).toHaveBeenCalledTimes(1);
    const primeira = m.abrirSessao.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(primeira).not.toHaveProperty("retomar");
    expect(primeira).not.toHaveProperty("sessaoAnterior");
  });

  it("desmontar antes da espera acabar não abre sessão nenhuma (nada fica abandonado)", async () => {
    const { unmount } = montar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000);
    });
    expect(m.post).not.toHaveBeenCalled();
    expect(m.abrirSessao).not.toHaveBeenCalled();
  });

  it("renova um minuto antes de expirar com `retomar` e a sessão anterior, e só depois avisa o serviço", async () => {
    montar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(m.abrirSessao).toHaveBeenCalledTimes(1);
    expect(m.encerrarSessao).not.toHaveBeenCalled();

    // 600 s de validade, renova com 60 s de folga: ~540 s depois da abertura (o `floor` do epoch tira até 1 s).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(530_000);
    });
    expect(m.abrirSessao).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(m.abrirSessao).toHaveBeenCalledTimes(2);
    const renovacao = m.abrirSessao.mock.calls[1]?.[0] as Record<string, unknown>;
    expect(renovacao).toMatchObject({ retomar: true, sessaoAnterior: 11 });

    // A sessão 11 foi encerrada no serviço, e só depois de a 12 abrir.
    expect(m.encerrarSessao).toHaveBeenCalledTimes(1);
    expect(m.encerrarSessao.mock.calls[0]?.[0]).toMatchObject({ sessao: { credencial_transporte: "cred-11" } });
    expect(m.abrirSessao.mock.invocationCallOrder[1]).toBeLessThan(m.encerrarSessao.mock.invocationCallOrder[0] ?? 0);
  });

  it("desmontar a página encerra a sessão aberta no serviço", async () => {
    const { unmount } = montar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    unmount();
    expect(m.encerrarSessao).toHaveBeenCalledTimes(1);
    expect(m.encerrarSessao.mock.calls[0]?.[0]).toMatchObject({ sessao: { credencial_transporte: "cred-11" } });
    expect(m.barraEncerrar).toHaveBeenCalled();
  });
});
