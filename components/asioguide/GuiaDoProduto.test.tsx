// [asioguide] GuiaDoProduto: desligado não muda nada, viewer fica sem provedor, ligado monta o
// provedor com a organização ativa e pede o token à ponte do produto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { useGuia } from "@asioguide/react";

import { GuiaDoProduto, ROTA_DA_PONTE, guiaLigado, rotaParametrizada } from "./GuiaDoProduto";

const { post, captureException } = vi.hoisted(() => ({
  post: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("@/lib/api/client", () => ({ apiClient: { post } }));
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/ai/followups" }));

const ORG = "00000000-0000-4000-8000-000000000001";
const URL_SERVICO = "https://guia.exemplo.test";

/** Diz se está dentro de um ProvedorGuia, e de qual empresa. */
function Sonda() {
  let empresa: string | null;
  try {
    empresa = useGuia().empresa;
  } catch {
    empresa = null;
  }
  return <span data-testid="sonda">{empresa ?? "sem-provedor"}</span>;
}

function Conteudo() {
  return (
    <>
      <button type="button">Novo fluxo</button>
      <Sonda />
    </>
  );
}

beforeEach(() => {
  // Nunca resolve: o teste não sai para o serviço; só confere que a ponte foi chamada.
  post.mockImplementation(() => new Promise(() => {}));
});

afterEach(() => {
  cleanup();
  post.mockReset();
  captureException.mockReset();
});

describe("GuiaDoProduto", () => {
  it("desligado (sem NEXT_PUBLIC_ASIOGUIDE_URL): children intactos, sem provedor e sem rede", () => {
    render(
      <GuiaDoProduto urlServico="" organizacao={ORG} papel="admin">
        <Conteudo />
      </GuiaDoProduto>,
    );

    expect(screen.getByRole("button", { name: "Novo fluxo" })).toBeInTheDocument();
    expect(screen.getByTestId("sonda")).toHaveTextContent("sem-provedor");
    expect(post).not.toHaveBeenCalled();
  });

  it("URL só com espaços conta como desligado", () => {
    render(
      <GuiaDoProduto urlServico="   " organizacao={ORG} papel="admin">
        <Conteudo />
      </GuiaDoProduto>,
    );

    expect(screen.getByTestId("sonda")).toHaveTextContent("sem-provedor");
    expect(post).not.toHaveBeenCalled();
  });

  it("viewer: sem provedor e sem pedir token, mesmo com o serviço configurado", () => {
    render(
      <GuiaDoProduto urlServico={URL_SERVICO} organizacao={ORG} papel="viewer">
        <Conteudo />
      </GuiaDoProduto>,
    );

    expect(screen.getByRole("button", { name: "Novo fluxo" })).toBeInTheDocument();
    expect(screen.getByTestId("sonda")).toHaveTextContent("sem-provedor");
    expect(post).not.toHaveBeenCalled();
  });

  it("ligado: provedor presente com empresa = organização ativa, e o token é pedido à ponte", async () => {
    render(
      <GuiaDoProduto urlServico={URL_SERVICO} organizacao={ORG} papel="admin">
        <Conteudo />
      </GuiaDoProduto>,
    );

    expect(screen.getByRole("button", { name: "Novo fluxo" })).toBeInTheDocument();
    expect(screen.getByTestId("sonda")).toHaveTextContent(ORG);
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    expect(post).toHaveBeenCalledWith(
      ROTA_DA_PONTE,
      undefined,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("agent também recebe o guia", () => {
    render(
      <GuiaDoProduto urlServico={URL_SERVICO} organizacao={ORG} papel="agent">
        <Conteudo />
      </GuiaDoProduto>,
    );

    expect(screen.getByTestId("sonda")).toHaveTextContent(ORG);
  });

  it("ponte recusou: a tela segue inteira e a falha é relatada, não engolida", async () => {
    const recusa = new Error("ponte recusou");
    post.mockImplementation(() => Promise.reject(recusa));

    render(
      <GuiaDoProduto urlServico={URL_SERVICO} organizacao={ORG} papel="manager">
        <Conteudo />
      </GuiaDoProduto>,
    );

    await waitFor(() => expect(captureException).toHaveBeenCalledTimes(1));
    expect(captureException).toHaveBeenCalledWith(
      recusa,
      expect.objectContaining({ tags: { area: "asioguide", etapa: "conexao" } }),
    );
    expect(screen.getByRole("button", { name: "Novo fluxo" })).toBeInTheDocument();
    expect(screen.getByTestId("sonda")).toHaveTextContent(ORG);
  });

  it("desmontar aborta o pedido em voo", async () => {
    const { unmount } = render(
      <GuiaDoProduto urlServico={URL_SERVICO} organizacao={ORG} papel="admin">
        <Conteudo />
      </GuiaDoProduto>,
    );
    await waitFor(() => expect(post).toHaveBeenCalled());
    const opcoes = post.mock.calls[0]?.[2] as { signal: AbortSignal };

    unmount();

    expect(opcoes.signal.aborted).toBe(true);
  });
});

describe("guiaLigado", () => {
  it("exige URL do serviço e papel agent ou acima", () => {
    expect(guiaLigado(URL_SERVICO, "admin")).toBe(true);
    expect(guiaLigado(URL_SERVICO, "manager")).toBe(true);
    expect(guiaLigado(URL_SERVICO, "agent")).toBe(true);
    expect(guiaLigado(URL_SERVICO, "viewer")).toBe(false);
    expect(guiaLigado(URL_SERVICO, null)).toBe(false);
    expect(guiaLigado("", "admin")).toBe(false);
    expect(guiaLigado(undefined, "admin")).toBe(false);
  });
});

describe("rotaParametrizada", () => {
  it("mantém segmentos literais e troca valores por :id", () => {
    expect(rotaParametrizada("/app/ai/followups")).toBe("/app/ai/followups");
    expect(rotaParametrizada("/app/inbox/0f6c2b1e-1d2a-4c3b-9e8f-123456789abc")).toBe("/app/inbox/:id");
    expect(rotaParametrizada("/app/leads/123/")).toBe("/app/leads/:id");
    expect(rotaParametrizada("/")).toBe("/");
    expect(rotaParametrizada("")).toBe("/");
  });
});
