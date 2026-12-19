// [asioguide] Abas dos Follow-ups: com o provedor, os cinco controles entram no mapa (ids e chaves
// de controles.json) e trocar de aba emite estado.mudou; sem provedor, nada é registrado nem emitido
// e as abas seguem operáveis.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContadorGeracao, MapaDaTela, type Controle, type EventoEstadoMudou } from "@asioguide/nucleo";
import { ProvedorGuia } from "@asioguide/react";

import { AbasDosFollowUps, EVENTO_DE_ESTADO_DO_GUIA } from "./AbasDosFollowUps";

// Os painéis reais leem rede (react-query); aqui só importa quem está montado.
vi.mock("./FlowsList", () => ({
  FlowsList: ({ canWrite }: { canWrite: boolean }) => (
    <p data-testid="conteudo-fluxos">lista de fluxos (canWrite={String(canWrite)})</p>
  ),
}));
vi.mock("./QueueTab", () => ({
  QueueTab: ({ canWrite }: { canWrite: boolean }) => (
    <p data-testid="conteudo-fila">fila (canWrite={String(canWrite)})</p>
  ),
}));

const EMPRESA = "00000000-0000-4000-8000-000000000001";

function controleNoMapa(mapa: MapaDaTela, id: string): Controle {
  const achados = mapa.controlesComId(id);
  expect(achados).toHaveLength(1);
  const [controle] = achados;
  if (controle === undefined) throw new Error(`controle ${id} fora do mapa`);
  return controle;
}

function renderComGuia(emitir: (evento: EventoEstadoMudou) => void) {
  const mapa = new MapaDaTela();
  const geracao = new ContadorGeracao();
  render(
    <ProvedorGuia mapa={mapa} geracao={geracao} empresa={EMPRESA}>
      <AbasDosFollowUps flows={[]} canWrite emitir={emitir} />
    </ProvedorGuia>,
  );
  return { mapa, geracao };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AbasDosFollowUps com o guia", () => {
  it("registra os cinco controles com os ids e as chaves de rótulo de controles.json", async () => {
    const { mapa } = renderComGuia(vi.fn());

    await waitFor(() => expect(mapa.controles()).toHaveLength(5));
    expect(controleNoMapa(mapa, "abas-follow-ups")).toMatchObject({
      papel: "tablist",
      rotulo: "follow_ups.abas",
      acoes: [],
      habilitado: true,
      visivel: true,
    });
    expect(controleNoMapa(mapa, "aba-fluxos")).toMatchObject({
      papel: "tab",
      rotulo: "follow_ups.aba.fluxos",
      acoes: ["selecionar"],
    });
    expect(controleNoMapa(mapa, "aba-fila")).toMatchObject({
      papel: "tab",
      rotulo: "follow_ups.aba.fila",
      acoes: ["selecionar"],
    });
    expect(controleNoMapa(mapa, "painel-fluxos")).toMatchObject({
      papel: "tabpanel",
      rotulo: "follow_ups.painel.fluxos",
      visivel: true,
    });
    expect(controleNoMapa(mapa, "painel-fila")).toMatchObject({
      papel: "tabpanel",
      rotulo: "follow_ups.painel.fila",
      visivel: false,
    });

    // Os atributos de alvo estão espalhados nos elementos certos.
    expect(screen.getByRole("tablist")).toHaveAttribute("data-ag-alvo", "abas-follow-ups");
    expect(screen.getByRole("tab", { name: "Fluxos" })).toHaveAttribute("data-ag-alvo", "aba-fluxos");
    expect(screen.getByRole("tab", { name: "Fila" })).toHaveAttribute("data-ag-alvo", "aba-fila");
    expect(screen.getByRole("tabpanel")).toHaveAttribute("data-ag-alvo", "painel-fluxos");
  });

  it("montar não é mudança: nenhum estado.mudou na primeira renderização", async () => {
    const emitir = vi.fn();
    const { mapa } = renderComGuia(emitir);

    await waitFor(() => expect(mapa.controles()).toHaveLength(5));
    expect(emitir).not.toHaveBeenCalled();
  });

  it("trocar de aba emite estado.mudou com selecionado na aba ativada, depois de o painel estar visível", async () => {
    const usuario = userEvent.setup();
    const visivelNaEmissao: boolean[] = [];
    let mapaDoTeste: MapaDaTela | null = null;
    const emitir = vi.fn((evento: EventoEstadoMudou) => {
      if (mapaDoTeste === null) throw new Error("mapa ausente");
      const painel = evento.carga.controle === "aba-fila" ? "painel-fila" : "painel-fluxos";
      visivelNaEmissao.push(controleNoMapa(mapaDoTeste, painel).visivel);
    });
    const { mapa, geracao } = renderComGuia(emitir);
    mapaDoTeste = mapa;

    await usuario.click(screen.getByRole("tab", { name: "Fila" }));

    await waitFor(() => expect(emitir).toHaveBeenCalledTimes(1));
    expect(emitir).toHaveBeenLastCalledWith({
      tipo: "estado.mudou",
      geracao: geracao.atual,
      carga: { controle: "aba-fila", estado: { selecionado: true } },
    });
    expect(screen.getByTestId("conteudo-fila")).toBeInTheDocument();
    expect(controleNoMapa(mapa, "painel-fila").visivel).toBe(true);
    expect(controleNoMapa(mapa, "painel-fluxos").visivel).toBe(false);

    await usuario.click(screen.getByRole("tab", { name: "Fluxos" }));

    await waitFor(() => expect(emitir).toHaveBeenCalledTimes(2));
    expect(emitir).toHaveBeenLastCalledWith({
      tipo: "estado.mudou",
      geracao: geracao.atual,
      carga: { controle: "aba-fluxos", estado: { selecionado: true } },
    });
    expect(visivelNaEmissao).toEqual([true, true]);
  });

  it("clicar na aba já ativa não emite de novo", async () => {
    const usuario = userEvent.setup();
    const emitir = vi.fn();
    const { mapa } = renderComGuia(emitir);
    await waitFor(() => expect(mapa.controles()).toHaveLength(5));

    await usuario.click(screen.getByRole("tab", { name: "Fluxos" }));

    expect(emitir).not.toHaveBeenCalled();
  });

  it("sem emissor explícito, o estado.mudou sai como evento de janela", async () => {
    const usuario = userEvent.setup();
    const recebidos: EventoEstadoMudou[] = [];
    const ouvir = (evento: Event): void => {
      recebidos.push((evento as CustomEvent<EventoEstadoMudou>).detail);
    };
    window.addEventListener(EVENTO_DE_ESTADO_DO_GUIA, ouvir);
    try {
      render(
        <ProvedorGuia mapa={new MapaDaTela()} geracao={new ContadorGeracao()} empresa={EMPRESA}>
          <AbasDosFollowUps flows={[]} canWrite={false} />
        </ProvedorGuia>,
      );

      await usuario.click(screen.getByRole("tab", { name: "Fila" }));

      await waitFor(() => expect(recebidos).toHaveLength(1));
      expect(recebidos[0]?.carga).toEqual({ controle: "aba-fila", estado: { selecionado: true } });
    } finally {
      window.removeEventListener(EVENTO_DE_ESTADO_DO_GUIA, ouvir);
    }
  });
});

describe("AbasDosFollowUps sem o guia (modo inerte)", () => {
  it("não registra nem emite, e as abas continuam operáveis", async () => {
    const usuario = userEvent.setup();
    const registrar = vi.spyOn(MapaDaTela.prototype, "registrar");
    const emitir = vi.fn();
    const recebidos: Event[] = [];
    const ouvir = (evento: Event): void => {
      recebidos.push(evento);
    };
    window.addEventListener(EVENTO_DE_ESTADO_DO_GUIA, ouvir);
    try {
      render(<AbasDosFollowUps flows={[]} canWrite emitir={emitir} />);

      expect(screen.getByTestId("conteudo-fluxos")).toHaveTextContent("canWrite=true");

      await usuario.click(screen.getByRole("tab", { name: "Fila" }));
      await waitFor(() => expect(screen.getByTestId("conteudo-fila")).toBeInTheDocument());
      expect(screen.getByRole("tab", { name: "Fila" })).toHaveAttribute("aria-selected", "true");
      expect(screen.queryByTestId("conteudo-fluxos")).not.toBeInTheDocument();

      await usuario.click(screen.getByRole("tab", { name: "Fluxos" }));
      await waitFor(() => expect(screen.getByTestId("conteudo-fluxos")).toBeInTheDocument());

      expect(registrar).not.toHaveBeenCalled();
      expect(emitir).not.toHaveBeenCalled();
      expect(recebidos).toHaveLength(0);
      // O DOM é o mesmo com o guia ligado ou não: o atributo de alvo continua no elemento.
      expect(screen.getByRole("tab", { name: "Fila" })).toHaveAttribute("data-ag-alvo", "aba-fila");
    } finally {
      window.removeEventListener(EVENTO_DE_ESTADO_DO_GUIA, ouvir);
    }
  });

  it("sem emissor explícito e sem provedor, nenhum evento de janela sai", async () => {
    const usuario = userEvent.setup();
    const recebidos: Event[] = [];
    const ouvir = (evento: Event): void => {
      recebidos.push(evento);
    };
    window.addEventListener(EVENTO_DE_ESTADO_DO_GUIA, ouvir);
    try {
      render(<AbasDosFollowUps flows={[]} canWrite={false} />);

      await usuario.click(screen.getByRole("tab", { name: "Fila" }));
      await waitFor(() => expect(screen.getByTestId("conteudo-fila")).toBeInTheDocument());

      expect(recebidos).toHaveLength(0);
    } finally {
      window.removeEventListener(EVENTO_DE_ESTADO_DO_GUIA, ouvir);
    }
  });
});
