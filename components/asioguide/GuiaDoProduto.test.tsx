// [asioguide] O que o Deskcomm fornece ao SDK: quando liga, de onde vêm rota, parâmetros, idioma e pessoa, e o que
// `pedirToken` devolve. Sessão, renovação, barra e Parar são do SDK e têm teste lá.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import type { ConfiguracaoDoGuia } from "@asioguide/react";

import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";

import { GuiaDoProduto, guiaLigado } from "./GuiaDoProduto";
import { ROTA_DA_PONTE } from "./ligado";

const m = vi.hoisted(() => ({
  post: vi.fn(),
  captureException: vi.fn(),
  rota: "/app/ai/followups",
  parametros: {} as Record<string, string>,
  configuracoes: [] as unknown[],
  desligar: vi.fn(),
  acompanhar: vi.fn(),
  router: { push: vi.fn() },
}));

vi.mock("./composer", () => ({ acompanharComposer: m.acompanhar }));

vi.mock("@/lib/api/client", () => ({ apiClient: { post: m.post } }));
vi.mock("@sentry/nextjs", () => ({ captureException: m.captureException }));
vi.mock("next/navigation", () => ({ usePathname: () => m.rota, useParams: () => m.parametros, useRouter: () => m.router }));
vi.mock("@asioguide/react", () => ({
  ProvedorGuia: ({ configuracao, children }: { configuracao: unknown; children: ReactNode }) => {
    m.configuracoes.push(configuracao);
    return <>{children}</>;
  },
}));

const ORG = "00000000-0000-4000-8000-000000000001";
const ANA = "00000000-0000-4000-8000-0000000000aa";
const URL_SERVICO = "https://guia.exemplo.test";

/** Monta de novo a cada chamada e devolve a configuração entregue ao SDK. */
function montar(props: Partial<{ urlServico: string; organizacao: string; usuario: string; papel: string }> = {}, idioma = "pt-BR") {
  cleanup();
  render(
    <IdiomaProvider locale={idioma}>
      <GuiaDoProduto urlServico={URL_SERVICO} organizacao={ORG} usuario={ANA} papel="admin" {...props}>
        <button type="button">Novo fluxo</button>
      </GuiaDoProduto>
    </IdiomaProvider>,
  );
  expect(screen.getByRole("button", { name: "Novo fluxo" })).toBeInTheDocument();
  return m.configuracoes.at(-1) as ConfiguracaoDoGuia | null;
}

beforeEach(() => {
  m.configuracoes.length = 0;
  m.rota = "/app/ai/followups";
  m.parametros = {};
  m.post.mockReset();
  m.captureException.mockReset();
  m.desligar.mockReset();
  m.acompanhar.mockReset().mockReturnValue(m.desligar);
});
afterEach(cleanup);

describe("GuiaDoProduto", () => {
  it.each([
    ["sem endereço do serviço", { urlServico: "" }],
    ["endereço só com espaços", { urlServico: "   " }],
    ["viewer", { papel: "viewer" }],
    ["sem organização ativa", { organizacao: "" }],
    ["sem usuário", { usuario: "" }],
  ])("%s: desligado, com a tela inteira", (_nome, props) => {
    expect(montar(props)).toBeNull();
    expect(m.post).not.toHaveBeenCalled();
  });

  it.each(["agent", "manager", "admin"])("%s: rota, parâmetros, idioma e pessoa vêm do produto", (papel) => {
    m.rota = "/app/contatos/joao-silva";
    m.parametros = { id: "joao-silva" };
    expect(montar({ papel, urlServico: `${URL_SERVICO}/ ` })).toMatchObject({
      urlServico: URL_SERVICO,
      rota: "/app/contatos/joao-silva",
      parametros: { id: "joao-silva" },
      idioma: "pt-BR",
      pessoa: `${ORG}:${ANA}`,
      rodapeOcupado:
        "max(var(--rodape-ocupado, 0px), env(safe-area-inset-bottom, 0px), min(var(--asioguide-composer, 0px), 100dvh - 12rem))",
    });
  });

  it("só mede o campo de escrever com o guia ligado, e para ao sair", async () => {
    montar({ urlServico: "" });
    await new Promise((pronto) => setTimeout(pronto, 50));
    expect(m.acompanhar).not.toHaveBeenCalled();
    montar();
    await vi.waitFor(() => expect(m.acompanhar).toHaveBeenCalledOnce());
    expect(m.desligar).not.toHaveBeenCalled();
    cleanup();
    expect(m.desligar).toHaveBeenCalledOnce();
  });

  it("uma tarefa só leva às telas da lista, pelo nome", () => {
    const { navegacao = {} } = montar()!;
    expect(Object.keys(navegacao).sort()).toEqual(["abrir-follow-ups", "abrir-respostas-rapidas"]);
    navegacao["abrir-follow-ups"]!();
    navegacao["abrir-respostas-rapidas"]!();
    expect(m.router.push.mock.calls).toEqual([["/app/ai/followups"], ["/app/templates"]]);
  });

  it("a pessoa muda com a organização e com o usuário", () => {
    const base = montar()?.pessoa;
    expect(montar({ organizacao: "outra-org" })?.pessoa).not.toBe(base);
    expect(montar({ usuario: "outro-usuario" })?.pessoa).not.toBe(base);
  });

  it("o idioma é o da tela, e não um valor fixo", () => {
    expect(montar({}, "es")?.idioma).toBe("es");
  });

  it("pedirToken chama a ponte com o sinal do guia e devolve só o token", async () => {
    m.post.mockResolvedValue({ data: { token: "token-de-teste", expira: 1 } });
    const sinal = new AbortController().signal;
    await expect(montar()?.pedirToken(sinal)).resolves.toBe("token-de-teste");
    expect(m.post).toHaveBeenCalledExactlyOnceWith(ROTA_DA_PONTE, undefined, expect.objectContaining({ signal: sinal }));
  });

  it("ponte que recusa rejeita, e a falha do guia vai ao Sentry como aviso", async () => {
    const recusa = new Error("ponte recusou");
    m.post.mockRejectedValue(recusa);
    const configuracao = montar();
    await expect(configuracao?.pedirToken(new AbortController().signal)).rejects.toBe(recusa);
    configuracao?.aoErro?.(recusa);
    expect(m.captureException).toHaveBeenCalledExactlyOnceWith(recusa, { level: "warning", tags: { area: "asioguide" } });
  });
});

it("guiaLigado exige o serviço e papel agent ou acima", () => {
  for (const papel of ["admin", "manager", "agent"]) expect(guiaLigado(URL_SERVICO, papel)).toBe(true);
  for (const papel of ["viewer", null, undefined, "owner"]) expect(guiaLigado(URL_SERVICO, papel)).toBe(false);
  for (const url of ["", "  ", null, undefined]) expect(guiaLigado(url, "admin")).toBe(false);
});
