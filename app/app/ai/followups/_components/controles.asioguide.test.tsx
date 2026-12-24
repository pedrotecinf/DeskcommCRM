// [asioguide] R3: as telas de verdade registram o que publicamos, e todo controle usado por roteiro válido na versão
// que está para sair existe. Tirar um controle da tela quebra aqui, antes da release. Cobre também o que cada
// controle declara (papel, estado) e o que o atendente NÃO registra.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type * as SdkReact from "@asioguide/react";
import { conferirControles, criarColetor } from "@asioguide/react/testes";

import { CONTROLES_DO_ATENDIMENTO, CONTROLES_PUBLICADOS } from "@/components/asioguide/controles";
import type { FollowupFlowSurface } from "@/lib/followup/api-schemas";

import { AbasDosFollowUps } from "./AbasDosFollowUps";
import { FlowsList } from "./FlowsList";

const m = vi.hoisted(() => ({ criar: vi.fn(), declarado: new Map<string, { controle: unknown; estado: unknown }>() }));

vi.mock("@asioguide/react", async (importar) => {
  const real = await importar<typeof SdkReact>();
  const useControle: typeof real.useControle = (controle, estado) => {
    m.declarado.set(controle.id, { controle, estado });
    return real.useControle(controle, estado);
  };
  return { ...real, useControle };
});
vi.mock("@/hooks/followup/useFollowupFlows", () => ({
  useFollowupFlows: ({ initialData }: { initialData: unknown }) => ({ data: initialData }),
  useCreateFollowupFlow: () => ({ mutate: m.criar, isPending: false }),
  useDuplicateFollowupFlow: () => ({ isPending: false }),
  useExportFollowupFlow: () => ({ isPending: false }),
}));
vi.mock("@/hooks/followup/useFollowupFlow", () => ({
  useDeleteFollowupFlow: () => ({ isPending: false }),
  useRenameFollowupFlow: () => ({ isPending: false }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}) }));
// Leem rede e não têm controle do guia.
vi.mock("./QueueTab", () => ({ QueueTab: () => <p>fila</p> }));
vi.mock("./ModelosDialog", () => ({ ModelosDialog: () => null }));
vi.mock("./ImportFlowDialog", () => ({ ImportFlowDialog: () => null }));

/** A versão que o guia recebe da ponte é a da release: a primeira numerada do CHANGELOG. */
const VERSAO = /^## \[(\d+\.\d+\.\d+)\]/m.exec(readFileSync("CHANGELOG.md", "utf8"))?.[1] ?? "";

beforeEach(() => {
  m.declarado.clear();
  m.criar.mockReset();
});
afterEach(cleanup);

async function percorrer(canWrite: boolean): Promise<string[]> {
  const usuario = userEvent.setup({ delay: null });
  const { Provedor, controles } = criarColetor();
  render(<Provedor><AbasDosFollowUps flows={[]} canWrite={canWrite} /></Provedor>);
  await usuario.click(screen.getByRole("tab", { name: "Fila" }));
  await usuario.click(screen.getByRole("tab", { name: "Fluxos" }));
  if (canWrite) {
    await usuario.click(screen.getByRole("button", { name: "Novo fluxo" }));
    await screen.findByRole("dialog");
  }
  return controles();
}

describe("controles de Follow-ups (R3)", () => {
  it("a tela real registra a lista publicada, e nenhum roteiro válido fica sem controle", async () => {
    expect(VERSAO).not.toBe("");
    // Os das outras telas são cobrados, um a um, em `components/asioguide/controles.test.tsx`.
    const registrados = [...(await percorrer(true)), ...CONTROLES_DO_ATENDIMENTO];
    const base = { produto: "deskcomm", versao: VERSAO, publicados: CONTROLES_PUBLICADOS, registrados };
    expect(conferirControles(base)).toEqual([]);

    // Controle: sem um controle usado por roteiro, a mesma conferência acusa.
    for (const some of ["aba-fluxos", "aba-fila", "novo-fluxo", "dialogo-novo-fluxo"]) {
      const sem = registrados.filter((id) => id !== some);
      expect(conferirControles({ ...base, publicados: sem, registrados: sem }).join("\n")).toContain(some);
    }
  });

  it("com a lista já preenchida, os mesmos dois botões de criar, uma vez cada", () => {
    const { Provedor, controles } = criarColetor();
    const fluxo = { id: "f1", name: "Retomada", status: "draft" as const, active_version_id: null, handoff_policy: "pause" as const, updated_at: "2026-11-01T00:00:00Z" };
    render(<Provedor><FlowsList initialData={[fluxo]} canWrite /></Provedor>);
    expect(screen.getByText("Retomada")).toBeInTheDocument();
    expect(controles()).toEqual(["comecar-de-modelo", "novo-fluxo"]);
    expect(document.querySelectorAll("[data-ag-alvo]")).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Novo fluxo" })).toHaveAttribute("data-ag-alvo", "novo-fluxo");
  });

  it("atendente não registra os botões de criar nem o diálogo", async () => {
    expect(await percorrer(false)).toEqual(["aba-fila", "aba-fluxos", "abas-follow-ups", "painel-fila", "painel-fluxos"]);
  });

  it("cada aba declara se está selecionada, e o painel acompanha", async () => {
    const usuario = userEvent.setup({ delay: null });
    render(<AbasDosFollowUps flows={[]} canWrite />);
    const estado = (id: string) => m.declarado.get(id)?.estado;
    expect([estado("aba-fluxos"), estado("aba-fila")]).toEqual([{ selecionado: true }, { selecionado: false }]);
    await usuario.click(screen.getByRole("tab", { name: "Fila" }));
    expect([estado("aba-fluxos"), estado("aba-fila")]).toEqual([{ selecionado: false }, { selecionado: true }]);
    expect(m.declarado.get("painel-fila")?.controle).toMatchObject({ papel: "tabpanel", visivel: true });
    expect(m.declarado.get("painel-fluxos")?.controle).toMatchObject({ visivel: false });
    expect(screen.getByRole("tab", { name: "Fila" })).toHaveAttribute("data-ag-alvo", "aba-fila");
  });

  it("o diálogo se declara aberto, os alvos estão nos elementos certos e o texto digitado não vai ao guia", async () => {
    const usuario = userEvent.setup({ delay: null });
    render(<AbasDosFollowUps flows={[]} canWrite />);
    expect(m.declarado.has("dialogo-novo-fluxo")).toBe(false);
    await usuario.click(screen.getByRole("button", { name: "Novo fluxo" }));
    expect(await screen.findByRole("dialog")).toHaveAttribute("data-ag-alvo", "dialogo-novo-fluxo");
    expect(m.declarado.get("dialogo-novo-fluxo")).toMatchObject({ controle: { papel: "dialog" }, estado: { aberto: true } });
    expect(m.declarado.get("dialogo-novo-fluxo-salvar")?.controle).toMatchObject({ habilitado: false });

    await usuario.type(screen.getByLabelText("Nome"), "Clínica Aurora");
    expect(screen.getByLabelText("Nome")).toHaveAttribute("data-ag-alvo", "dialogo-novo-fluxo-nome");
    expect(m.declarado.get("dialogo-novo-fluxo-salvar")?.controle).toMatchObject({ habilitado: true });
    expect(JSON.stringify([...m.declarado.values()])).not.toContain("Aurora");
    expect(m.criar).not.toHaveBeenCalled();
  });

  it("a lista de fluxos de atendimento não registra nada: os controles são de Follow-ups", async () => {
    const usuario = userEvent.setup({ delay: null });
    const { Provedor, controles } = criarColetor();
    const surface: FollowupFlowSurface = "atendimento";
    render(<Provedor><FlowsList initialData={[]} canWrite surface={surface} /></Provedor>);
    await usuario.click(screen.getByRole("button", { name: "Novo fluxo de atendimento" }));
    expect(await screen.findByRole("dialog")).not.toHaveAttribute("data-ag-alvo");
    expect(controles()).toEqual([]);
  });
});
