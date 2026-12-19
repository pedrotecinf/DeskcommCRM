// [asioguide] Botões de criação da lista de Follow-ups no mapa do guia (S2-botoes): quem pode criar
// (manager ou acima) tem `comecar-de-modelo` e `novo-fluxo` registrados com os ids e as chaves de
// controles.json; o agent não vê "Novo fluxo" e não o registra. O comportamento e a variante visual
// dos botões não mudam, com o guia ligado ou não.
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContadorGeracao, MapaDaTela, type Controle } from "@asioguide/nucleo";
import { ProvedorGuia } from "@asioguide/react";

import { Button } from "@/components/ui/button";
import type { FollowupFlowPointerRow } from "@/hooks/followup/useFollowupFlows";

import { FlowsList } from "./FlowsList";

// A lista real relê a rede (react-query); aqui ela devolve o que a página entregou.
vi.mock("@/hooks/followup/useFollowupFlows", () => ({
  useFollowupFlows: ({ initialData }: { initialData: FollowupFlowPointerRow[] }) => ({ data: initialData }),
}));
// Diálogos e ações por fluxo falam com a API: só importa se abriram.
vi.mock("./NewFlowDialog", () => ({
  NewFlowDialog: ({ open }: { open: boolean }) => (open ? <p data-testid="novo-fluxo-aberto" /> : null),
}));
vi.mock("./ModelosDialog", () => ({
  ModelosDialog: ({ open }: { open: boolean }) => (open ? <p data-testid="modelos-aberto" /> : null),
}));
vi.mock("./ImportFlowDialog", () => ({ ImportFlowDialog: () => null }));
vi.mock("./RenameFollowupFlowButton", () => ({ RenameFollowupFlowButton: () => null }));
vi.mock("./DuplicateFollowupFlowButton", () => ({ DuplicateFollowupFlowButton: () => null }));
vi.mock("./ExportFollowupFlowButton", () => ({ ExportFollowupFlowButton: () => null }));
vi.mock("./DeleteFollowupFlowButton", () => ({ DeleteFollowupFlowButton: () => null }));
vi.mock("./FlowsListFilters", () => ({ FlowsListFilters: () => null }));
vi.mock("./FlowStatusBadge", () => ({ FlowStatusBadge: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, className, children }: { href: string; className?: string; children: ReactNode }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

const EMPRESA = "00000000-0000-4000-8000-000000000001";

const FLUXO: FollowupFlowPointerRow = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Reengajar silêncio",
  status: "draft",
  active_version_id: null,
  handoff_policy: "pause",
  updated_at: "2026-12-01T12:00:00.000Z",
  trigger_kind: null,
};

function controleNoMapa(mapa: MapaDaTela, id: string): Controle {
  const achados = mapa.controlesComId(id);
  expect(achados).toHaveLength(1);
  const [controle] = achados;
  if (controle === undefined) throw new Error(`controle ${id} fora do mapa`);
  return controle;
}

function renderComGuia(props: {
  canWrite: boolean;
  flows?: FollowupFlowPointerRow[];
  surface?: "atendimento";
}) {
  const mapa = new MapaDaTela();
  const resultado = render(
    <ProvedorGuia mapa={mapa} geracao={new ContadorGeracao()} empresa={EMPRESA}>
      <FlowsList
        initialData={props.flows ?? []}
        canWrite={props.canWrite}
        {...(props.surface ? { surface: props.surface } : {})}
      />
    </ProvedorGuia>,
  );
  return { mapa, ...resultado };
}

function esperarOsDoisBotoesNoMapa(mapa: MapaDaTela): void {
  expect(mapa.controles()).toHaveLength(2);
  expect(controleNoMapa(mapa, "comecar-de-modelo")).toEqual({
    id: "comecar-de-modelo",
    papel: "button",
    rotulo: "follow_ups.botao.comecar_de_modelo",
    habilitado: true,
    visivel: true,
    acoes: ["abrir"],
  });
  expect(controleNoMapa(mapa, "novo-fluxo")).toEqual({
    id: "novo-fluxo",
    papel: "button",
    rotulo: "follow_ups.botao.novo_fluxo",
    habilitado: true,
    visivel: true,
    acoes: ["abrir"],
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("FlowsList com o guia", () => {
  it("admin na lista vazia: comecar-de-modelo e novo-fluxo registrados, com o alvo no botão certo", () => {
    const { mapa } = renderComGuia({ canWrite: true });

    esperarOsDoisBotoesNoMapa(mapa);
    expect(screen.getByRole("button", { name: "Começar de um modelo" })).toHaveAttribute(
      "data-ag-alvo",
      "comecar-de-modelo",
    );
    expect(screen.getByRole("button", { name: "Novo fluxo" })).toHaveAttribute("data-ag-alvo", "novo-fluxo");
    // "Importar fluxo" não é controle da réplica: fica fora do mapa.
    expect(screen.getByTestId("import-followup-flow")).not.toHaveAttribute("data-ag-alvo");
  });

  it("admin com fluxos: os mesmos dois controles, uma vez cada, no cabeçalho", () => {
    const { mapa } = renderComGuia({ canWrite: true, flows: [FLUXO] });

    expect(screen.getByText("Reengajar silêncio")).toBeInTheDocument();
    esperarOsDoisBotoesNoMapa(mapa);
    expect(screen.getAllByRole("button", { name: "Novo fluxo" })).toHaveLength(1);
  });

  it("agent (canWrite falso): não vê Novo fluxo e não registra novo-fluxo", () => {
    const registrar = vi.spyOn(MapaDaTela.prototype, "registrar");
    const vazia = renderComGuia({ canWrite: false });

    expect(screen.queryByRole("button", { name: "Novo fluxo" })).not.toBeInTheDocument();
    expect(vazia.mapa.controlesComId("novo-fluxo")).toHaveLength(0);
    expect(vazia.mapa.controles()).toHaveLength(0);
    vazia.unmount();

    const comFluxos = renderComGuia({ canWrite: false, flows: [FLUXO] });
    expect(screen.getByText("Reengajar silêncio")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Novo fluxo" })).not.toBeInTheDocument();
    expect(comFluxos.mapa.controlesComId("novo-fluxo")).toHaveLength(0);
    expect(registrar).not.toHaveBeenCalled();
  });

  it("desmontar a lista tira os dois controles do mapa", () => {
    const { mapa, unmount } = renderComGuia({ canWrite: true });
    expect(mapa.controles()).toHaveLength(2);

    unmount();

    expect(mapa.controles()).toHaveLength(0);
  });

  it("o guia não aciona nada: clicar abre o mesmo diálogo de antes e o mapa não muda", async () => {
    const usuario = userEvent.setup();
    const { mapa } = renderComGuia({ canWrite: true });
    const revisao = mapa.revisao;

    await usuario.click(screen.getByRole("button", { name: "Novo fluxo" }));
    expect(screen.getByTestId("novo-fluxo-aberto")).toBeInTheDocument();

    await usuario.click(screen.getByRole("button", { name: "Começar de um modelo" }));
    expect(screen.getByTestId("modelos-aberto")).toBeInTheDocument();

    expect(mapa.revisao).toBe(revisao);
  });

  it("a variante visual não muda: Começar de um modelo cheio, Novo fluxo outline", () => {
    renderComGuia({ canWrite: true });
    render(
      <>
        <Button className="w-full sm:w-auto">referência cheia</Button>
        <Button variant="outline" className="w-full sm:w-auto">
          referência outline
        </Button>
      </>,
    );

    expect(screen.getByRole("button", { name: "Começar de um modelo" }).className).toBe(
      screen.getByRole("button", { name: "referência cheia" }).className,
    );
    expect(screen.getByRole("button", { name: "Novo fluxo" }).className).toBe(
      screen.getByRole("button", { name: "referência outline" }).className,
    );
  });

  it("lista de atendimento: o botão de criar segue sem registro (o controle é de Follow-ups)", () => {
    const { mapa } = renderComGuia({ canWrite: true, surface: "atendimento" });

    const botao = screen.getByRole("button", { name: "Novo fluxo de atendimento" });
    expect(botao).not.toHaveAttribute("data-ag-alvo");
    expect(screen.queryByRole("button", { name: "Começar de um modelo" })).not.toBeInTheDocument();
    expect(mapa.controles()).toHaveLength(0);
  });
});

describe("FlowsList sem o guia (modo inerte)", () => {
  it("não registra nada, o DOM tem o mesmo alvo e os botões continuam abrindo os diálogos", async () => {
    const usuario = userEvent.setup();
    const registrar = vi.spyOn(MapaDaTela.prototype, "registrar");

    render(<FlowsList initialData={[]} canWrite />);

    const novoFluxo = screen.getByRole("button", { name: "Novo fluxo" });
    expect(novoFluxo).toHaveAttribute("data-ag-alvo", "novo-fluxo");
    expect(screen.getByRole("button", { name: "Começar de um modelo" })).toHaveAttribute(
      "data-ag-alvo",
      "comecar-de-modelo",
    );

    await usuario.click(novoFluxo);
    expect(screen.getByTestId("novo-fluxo-aberto")).toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Começar de um modelo" }));
    expect(screen.getByTestId("modelos-aberto")).toBeInTheDocument();

    expect(registrar).not.toHaveBeenCalled();
  });
});
