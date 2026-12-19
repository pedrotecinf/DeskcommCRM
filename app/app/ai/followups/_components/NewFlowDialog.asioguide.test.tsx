// [asioguide] Diálogo de novo fluxo com o guia: abrir emite `estado.mudou` com `aberto: true` (depois de
// os quatro controles estarem no mapa), fechar emite `aberto: false`, e os quatro controles entram e saem
// do mapa com o diálogo. O guia só DESCREVE: nunca leva o valor do campo e nunca aciona o salvar.
// Sem provedor (ou no fluxo de atendimento), nada é registrado nem emitido.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { ContadorGeracao, MapaDaTela, type Controle, type EventoEstadoMudou } from "@asioguide/nucleo";
import { ProvedorGuia } from "@asioguide/react";

import type { FollowupFlowSurface } from "@/lib/followup/api-schemas";

import { NewFlowDialog } from "./NewFlowDialog";

const criar = vi.fn();
vi.mock("@/hooks/followup/useFollowupFlows", () => ({
  useCreateFollowupFlow: () => ({ mutate: criar, isPending: false }),
}));

// O emissor padrão mora nas abas. Trocado por um espião: as abas (com a lista e a fila, que leem rede)
// não carregam neste teste, e dá para provar que o diálogo usa o padrão quando ninguém passa o seu.
const emitirPadrao = vi.hoisted(() => vi.fn());
vi.mock("./AbasDosFollowUps", () => ({ emitirNaJanela: emitirPadrao }));

const EMPRESA = "00000000-0000-4000-8000-000000000001";

const IDS_DO_DIALOGO = [
  "dialogo-novo-fluxo",
  "dialogo-novo-fluxo-cancelar",
  "dialogo-novo-fluxo-nome",
  "dialogo-novo-fluxo-salvar",
];

function idsNoMapa(mapa: MapaDaTela): string[] {
  return mapa
    .controles()
    .map((controle) => controle.id)
    .sort();
}

function controleNoMapa(mapa: MapaDaTela, id: string): Controle {
  const achados = mapa.controlesComId(id);
  expect(achados).toHaveLength(1);
  const [controle] = achados;
  if (controle === undefined) throw new Error(`controle ${id} fora do mapa`);
  return controle;
}

interface PropsCenario {
  emitir?: (evento: EventoEstadoMudou) => void;
  surface?: FollowupFlowSurface;
}

/** A tela como o `FlowsList` usa o diálogo: um botão abre, o próprio diálogo fecha (Cancelar). */
function Cenario({ emitir, surface }: PropsCenario): ReactNode {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAberto(true)}>
        Abrir diálogo
      </button>
      <NewFlowDialog open={aberto} onOpenChange={setAberto} surface={surface} emitir={emitir} />
    </>
  );
}

function renderComGuia(props: PropsCenario) {
  const mapa = new MapaDaTela();
  const geracao = new ContadorGeracao();
  const tela = render(
    <ProvedorGuia mapa={mapa} geracao={geracao} empresa={EMPRESA}>
      <Cenario {...props} />
    </ProvedorGuia>,
  );
  return { mapa, geracao, tela };
}

async function abrir(usuario: ReturnType<typeof userEvent.setup>): Promise<void> {
  await usuario.click(screen.getByRole("button", { name: "Abrir diálogo" }));
  await screen.findByRole("dialog");
}

beforeEach(() => {
  criar.mockReset();
  emitirPadrao.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("NewFlowDialog com o guia", () => {
  it("fechado: nenhum controle do diálogo no mapa e nenhum estado.mudou", () => {
    const emitir = vi.fn();
    const { mapa } = renderComGuia({ emitir });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mapa.controles()).toHaveLength(0);
    expect(emitir).not.toHaveBeenCalled();
  });

  it("abrir registra os quatro controles com ids e chaves de controles.json e emite aberto true", async () => {
    const usuario = userEvent.setup({ delay: null });
    const idsNaEmissao: string[][] = [];
    let mapaDoTeste: MapaDaTela | null = null;
    const emitir = vi.fn((_evento: EventoEstadoMudou) => {
      if (mapaDoTeste === null) throw new Error("mapa ausente");
      idsNaEmissao.push(idsNoMapa(mapaDoTeste));
    });
    const { mapa, geracao } = renderComGuia({ emitir });
    mapaDoTeste = mapa;

    await abrir(usuario);

    await waitFor(() => expect(emitir).toHaveBeenCalledTimes(1));
    expect(emitir).toHaveBeenLastCalledWith({
      tipo: "estado.mudou",
      geracao: geracao.atual,
      carga: { controle: "dialogo-novo-fluxo", estado: { aberto: true } },
    });
    // O guia só ouve "aberto" quando já consegue achar o diálogo e o que tem dentro.
    expect(idsNaEmissao).toEqual([IDS_DO_DIALOGO]);

    expect(idsNoMapa(mapa)).toEqual(IDS_DO_DIALOGO);
    expect(controleNoMapa(mapa, "dialogo-novo-fluxo")).toEqual({
      id: "dialogo-novo-fluxo",
      papel: "dialog",
      rotulo: "follow_ups.dialogo.novo_fluxo",
      habilitado: true,
      visivel: true,
      acoes: ["fechar"],
    });
    expect(controleNoMapa(mapa, "dialogo-novo-fluxo-nome")).toEqual({
      id: "dialogo-novo-fluxo-nome",
      papel: "textbox",
      rotulo: "follow_ups.dialogo.novo_fluxo.nome",
      habilitado: true,
      visivel: true,
      acoes: [],
    });
    expect(controleNoMapa(mapa, "dialogo-novo-fluxo-cancelar")).toEqual({
      id: "dialogo-novo-fluxo-cancelar",
      papel: "button",
      rotulo: "follow_ups.dialogo.novo_fluxo.cancelar",
      habilitado: true,
      visivel: true,
      acoes: ["fechar"],
    });
    // Campo vazio: o botão está desabilitado na tela, e o mapa diz o mesmo.
    expect(controleNoMapa(mapa, "dialogo-novo-fluxo-salvar")).toEqual({
      id: "dialogo-novo-fluxo-salvar",
      papel: "button",
      rotulo: "follow_ups.dialogo.novo_fluxo.salvar",
      habilitado: false,
      visivel: true,
      acoes: [],
    });

    // Os atributos de alvo estão nos elementos certos.
    expect(screen.getByRole("dialog")).toHaveAttribute("data-ag-alvo", "dialogo-novo-fluxo");
    expect(screen.getByLabelText("Nome")).toHaveAttribute("data-ag-alvo", "dialogo-novo-fluxo-nome");
    expect(screen.getByRole("button", { name: "Cancelar" })).toHaveAttribute(
      "data-ag-alvo",
      "dialogo-novo-fluxo-cancelar",
    );
    expect(screen.getByRole("button", { name: "Criar fluxo" })).toHaveAttribute(
      "data-ag-alvo",
      "dialogo-novo-fluxo-salvar",
    );
  });

  it("fechar (Cancelar) emite aberto false e os quatro controles saem do mapa", async () => {
    const usuario = userEvent.setup({ delay: null });
    const emitir = vi.fn();
    const { mapa, geracao } = renderComGuia({ emitir });

    await abrir(usuario);
    await waitFor(() => expect(emitir).toHaveBeenCalledTimes(1));
    expect(idsNoMapa(mapa)).toEqual(IDS_DO_DIALOGO);

    await usuario.click(screen.getByRole("button", { name: "Cancelar" }));

    await waitFor(() => expect(emitir).toHaveBeenCalledTimes(2));
    expect(emitir).toHaveBeenLastCalledWith({
      tipo: "estado.mudou",
      geracao: geracao.atual,
      carga: { controle: "dialogo-novo-fluxo", estado: { aberto: false } },
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mapa.controles()).toHaveLength(0);

    // Reabrir registra de novo e emite aberto true de novo.
    await abrir(usuario);
    await waitFor(() => expect(emitir).toHaveBeenCalledTimes(3));
    expect(emitir).toHaveBeenLastCalledWith({
      tipo: "estado.mudou",
      geracao: geracao.atual,
      carga: { controle: "dialogo-novo-fluxo", estado: { aberto: true } },
    });
    expect(idsNoMapa(mapa)).toEqual(IDS_DO_DIALOGO);
  });

  it("desmontar o diálogo aberto tira os quatro controles do mapa", async () => {
    const usuario = userEvent.setup({ delay: null });
    const emitir = vi.fn();
    const { mapa, geracao, tela } = renderComGuia({ emitir });

    await abrir(usuario);
    await waitFor(() => expect(idsNoMapa(mapa)).toEqual(IDS_DO_DIALOGO));

    tela.rerender(<ProvedorGuia mapa={mapa} geracao={geracao} empresa={EMPRESA} />);

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mapa.controles()).toHaveLength(0);
  });

  it("o guia nunca leva o valor do campo nem aciona o salvar", async () => {
    const usuario = userEvent.setup({ delay: null });
    const NOME = "Recuperação de carrinho da Clínica Aurora";
    const emitir = vi.fn();
    const { mapa } = renderComGuia({ emitir });

    await abrir(usuario);
    await waitFor(() => expect(emitir).toHaveBeenCalledTimes(1));

    await usuario.type(screen.getByLabelText("Nome"), NOME);

    // O botão passou a habilitado na tela; o mapa só descreve isso.
    await waitFor(() => expect(controleNoMapa(mapa, "dialogo-novo-fluxo-salvar").habilitado).toBe(true));
    // Nem o mapa nem evento algum carregam o que foi digitado.
    expect(JSON.stringify(mapa.controles())).not.toContain(NOME);
    expect(JSON.stringify(emitir.mock.calls)).not.toContain(NOME);
    // Digitar não é mudança de estado do diálogo: continua um só estado.mudou (o da abertura).
    expect(emitir).toHaveBeenCalledTimes(1);
    // Registrar e emitir nunca criam o fluxo: só o clique da pessoa faria isso.
    expect(criar).not.toHaveBeenCalled();
  });

  it("sem emissor explícito, o estado.mudou vai para o emissor padrão das abas", async () => {
    const usuario = userEvent.setup({ delay: null });
    renderComGuia({});

    await abrir(usuario);

    await waitFor(() => expect(emitirPadrao).toHaveBeenCalledTimes(1));
    const [evento] = emitirPadrao.mock.calls[0] ?? [];
    expect(evento).toMatchObject({
      tipo: "estado.mudou",
      carga: { controle: "dialogo-novo-fluxo", estado: { aberto: true } },
    });
  });

  it("no fluxo de atendimento nada é registrado nem emitido, e o diálogo segue como antes", async () => {
    const usuario = userEvent.setup({ delay: null });
    const emitir = vi.fn();
    const { mapa } = renderComGuia({ emitir, surface: "atendimento" });

    await abrir(usuario);
    expect(screen.getByRole("dialog")).not.toHaveAttribute("data-ag-alvo");
    expect(screen.getByLabelText("Nome")).not.toHaveAttribute("data-ag-alvo");

    await usuario.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(mapa.controles()).toHaveLength(0);
    expect(emitir).not.toHaveBeenCalled();
  });
});

describe("NewFlowDialog sem o guia (modo inerte)", () => {
  it("não registra nem emite, e o diálogo abre e fecha como antes", async () => {
    const usuario = userEvent.setup({ delay: null });
    const registrar = vi.spyOn(MapaDaTela.prototype, "registrar");
    const emitir = vi.fn();
    render(<Cenario emitir={emitir} />);

    await abrir(usuario);
    // O DOM é o mesmo com o guia ligado ou não: o atributo de alvo continua no elemento.
    expect(screen.getByRole("dialog")).toHaveAttribute("data-ag-alvo", "dialogo-novo-fluxo");

    await usuario.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(registrar).not.toHaveBeenCalled();
    expect(emitir).not.toHaveBeenCalled();
    expect(emitirPadrao).not.toHaveBeenCalled();
    expect(criar).not.toHaveBeenCalled();
  });
});
