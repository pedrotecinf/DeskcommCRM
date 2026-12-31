// [asioguide] R3: as telas de verdade registram o que publicamos, e todo controle usado por roteiro válido na versão
// que está para sair existe. Tirar um controle da tela quebra aqui, antes da release. Cobre também o que cada
// controle declara (papel, estado) e o que o atendente NÃO registra.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type * as SdkReact from "@asioguide/react";
import { conferirControles, criarColetor } from "@asioguide/react/testes";

import { CONTROLES_DO_ATENDIMENTO, CONTROLES_PUBLICADOS } from "@/components/asioguide/controles";
import { registrarRetentativa } from "@/lib/api/registro-de-retentativa";
import { ApiError } from "@/lib/api/types";
import type { FollowupFlowSurface } from "@/lib/followup/api-schemas";

import { AbasDosFollowUps } from "./AbasDosFollowUps";
import { FlowsList } from "./FlowsList";

const m = vi.hoisted(() => ({ criar: vi.fn(), declarado: new Map<string, { controle: unknown; estado: unknown; acoes: SdkReact.AcoesDoControle | undefined }>() }));

vi.mock("@asioguide/react", async (importar) => {
  const real = await importar<typeof SdkReact>();
  const useControle: typeof real.useControle = (controle, estado, acoes) => {
    m.declarado.set(controle.id, { controle, estado, acoes });
    return real.useControle(controle, estado, acoes);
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

  describe("pelo guia (Piloto e Copiloto)", () => {
    interface Fim { onSuccess: () => void; onError: (erro: unknown) => void }
    const acao = (id: string, nome: string) => m.declarado.get(id)!.acoes![nome]!;
    async function preparar(): Promise<void> {
      render(<AbasDosFollowUps flows={[]} canWrite />);
      await act(async () => { await acao("novo-fluxo", "abrir-dialogo").executar(null); });
      await screen.findByRole("dialog");
      expect(m.declarado.get("dialogo-novo-fluxo-nome")?.estado).toEqual({ preenchido: false });
      await act(async () => { await acao("dialogo-novo-fluxo-nome", "preencher").executar("Clínica Aurora"); });
      expect(m.declarado.get("dialogo-novo-fluxo-nome")?.estado).toEqual({ preenchido: true });
      const { confere } = acao("dialogo-novo-fluxo-nome", "preencher");
      expect([confere!("Clínica Aurora"), confere!("Clínica"), confere!("")]).toEqual([true, false, false]);
    }
    /** Salva e deixa o servidor falso responder depois. */
    async function salvar(responder: (fim: Fim) => void): Promise<unknown> {
      let retorno: unknown = "sem resposta";
      await act(async () => {
        void Promise.resolve(acao("dialogo-novo-fluxo-salvar", "salvar").executar(null)).then((r) => { retorno = r; }, () => { retorno = "lancou"; });
        await vi.waitFor(() => expect(m.criar).toHaveBeenCalled());
      });
      expect(retorno).toBe("sem resposta");
      await act(async () => { responder(m.criar.mock.calls[0]![1] as Fim); });
      return retorno;
    }

    it("cria uma vez, só com o nome, e só responde depois do servidor", async () => {
      await preparar();
      expect(await salvar((fim) => fim.onSuccess())).toEqual({ aceita: true });
      expect(m.criar).toHaveBeenCalledOnce();
      expect(m.criar.mock.calls[0]![0]).toEqual({ name: "Clínica Aurora" });
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it.each([
      [new ApiError(409, "conflict", undefined, "r", "Já existe um fluxo com este nome."), { aceita: false, motivo: "validacao" }],
      [new ApiError(403, "forbidden_role", undefined, "r"), { aceita: false, motivo: "recusada_pelo_produto" }],
      [new ApiError(502, "internal_error", undefined, "r"), "lancou"],
      [new TypeError("Failed to fetch"), "lancou"],
    ])("falha nunca vira sucesso, e o diálogo segue aberto dizendo o porquê: %s", async (erro, esperado) => {
      await preparar();
      expect(await salvar((fim) => fim.onError(erro))).toEqual(esperado);
      expect(screen.getByTestId("new-flow-error")).toHaveTextContent(erro.message);
      expect(screen.getByLabelText("Nome")).toHaveValue("Clínica Aurora");
    });

    it("nome repetido depois de o cliente HTTP repetir o envio pode ser da própria gravação: não deu para confirmar", async () => {
      await preparar();
      const retorno = await salvar((fim) => {
        registrarRetentativa({ metodo: "POST", rota: "/api/v1/ai/followup-flows", tentativa: 2, status: 503 });
        fim.onError(new ApiError(409, "conflict", undefined, "r", "Já existe um fluxo com este nome."));
      });
      expect(retorno).toEqual("lancou");
    });

    it("sem nome, recusa sem chamar o servidor", async () => {
      await preparar();
      await act(async () => { await acao("dialogo-novo-fluxo-nome", "preencher").executar(" "); });
      expect(await acao("dialogo-novo-fluxo-salvar", "salvar").executar(null)).toEqual({ aceita: false, motivo: "recusada_pelo_produto" });
      expect(m.criar).not.toHaveBeenCalled();
    });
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
