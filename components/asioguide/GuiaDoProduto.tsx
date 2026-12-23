"use client";

/**
 * [asioguide] GUIA DO PRODUTO: liga o SDK do AsioGuide dentro do contexto autenticado.
 *
 * O produto só fornece CONFIGURAÇÃO (SPEC do AsioGuide, P1). Sessão, renovação, lista, barra, Parar e desenho moram
 * no SDK (`@asioguide/react`), que baixa o núcleo num pedaço à parte e só com o guia ligado.
 *
 * Modo Professor: o guia aponta e explica, e nunca clica, digita, salva ou navega. Quem a pessoa é vem do token que a
 * PONTE assina no servidor (`POST /api/v1/asioguide/sessao`); nada do que está aqui declara identidade ao serviço.
 *
 * Desligado (sem `NEXT_PUBLIC_ASIOGUIDE_URL`, sem organização, ou papel abaixo de `agent`): nada é baixado, registrado
 * nem desenhado, e a tela é a mesma.
 */
import * as Sentry from "@sentry/nextjs";
import { useParams, usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { z } from "zod";

import { ProvedorGuia } from "@asioguide/react";

import { apiClient } from "@/lib/api/client";
import { roleAtLeast } from "@/lib/auth/types";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { VARIAVEL_DA_OCUPACAO } from "@/lib/ui/rodape-ocupado";

/** A ponte do produto: emite o token da sessão para a pessoa logada na organização ativa. */
export const ROTA_DA_PONTE = "/api/v1/asioguide/sessao";

const RespostaDaPonte = z.object({ data: z.object({ token: z.string().min(1) }) });

/**
 * O que o produto já ocupa no fundo da janela (menu do celular, painel de voz e, por `composer.ts`, o campo de escrever):
 * o guia fica acima disso. O campo cresce com o texto, e o teto deixa sempre lugar para a barra e o cartão na tela.
 */
const RODAPE_DO_PRODUTO = `max(var(${VARIAVEL_DA_OCUPACAO}, 0px), env(safe-area-inset-bottom, 0px), min(var(--asioguide-composer, 0px), 100dvh - 12rem))`;

/** O login é por cookie, que o navegador manda sozinho para a própria origem. */
async function pedirToken(sinal: AbortSignal): Promise<string> {
  const resposta = await apiClient.post<z.infer<typeof RespostaDaPonte>>(ROTA_DA_PONTE, undefined, {
    schema: RespostaDaPonte,
    signal: sinal,
  });
  return resposta.data.token;
}

function relatarErro(erro: unknown): void {
  // Só o erro: nunca anexa token nem credencial.
  Sentry.captureException(erro, { level: "warning", tags: { area: "asioguide" } });
}

/** O guia monta só com o serviço configurado e papel `agent` ou acima. */
export function guiaLigado(urlServico: string | null | undefined, papel: string | null | undefined): boolean {
  return (urlServico ?? "").trim() !== "" && roleAtLeast(papel, "agent");
}

export interface PropsGuiaDoProduto {
  /** `NEXT_PUBLIC_ASIOGUIDE_URL` lida no servidor (runtime). Vazia = guia desligado. */
  urlServico: string;
  organizacao: string;
  usuario: string;
  /** Papel da pessoa na organização ativa. Abaixo de `agent`, sem guia. */
  papel: string;
  children: ReactNode;
}

export function GuiaDoProduto({ urlServico, organizacao, usuario, papel, children }: PropsGuiaDoProduto): ReactNode {
  const rota = usePathname() ?? "/";
  const parametros = useParams();
  const idioma = useIdioma();
  const ligado = guiaLigado(urlServico, papel) && organizacao !== "" && usuario !== "";

  useEffect(() => {
    if (!ligado) return;
    let desligar: (() => void) | null = () => {};
    import("./composer").then((m) => {
      if (desligar) desligar = m.acompanharComposer();
    }, relatarErro);
    return () => {
      desligar?.();
      desligar = null;
    };
  }, [ligado]);

  return (
    <ProvedorGuia
      configuracao={
        ligado
          ? {
              urlServico: urlServico.trim().replace(/\/+$/, ""),
              pedirToken,
              rota,
              parametros,
              idioma,
              pessoa: `${organizacao}:${usuario}`,
              rodapeOcupado: RODAPE_DO_PRODUTO,
              aoErro: relatarErro,
            }
          : null
      }
    >
      {children}
    </ProvedorGuia>
  );
}
