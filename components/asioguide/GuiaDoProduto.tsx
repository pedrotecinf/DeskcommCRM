"use client";

/**
 * [asioguide] GUIA DO PRODUTO: liga o SDK do AsioGuide dentro do contexto autenticado.
 *
 * O produto só fornece CONFIGURAÇÃO (SPEC do AsioGuide, P1). Sessão, renovação, lista, barra, Parar e desenho moram
 * no SDK (`@asioguide/react`), que baixa o núcleo num pedaço à parte e só com o guia ligado.
 *
 * Por padrão o guia é o Professor: aponta e explica, e nunca digita, salva ou navega. Copiloto e Piloto só existem se a
 * ponte liberar (`ASIOGUIDE_MODO_MAXIMO`), e mesmo assim o guia só chama as ações que as telas registram, de um plano
 * que a pessoa aprovou. Quem a pessoa é, e até que modo ela vai, vem do token que a PONTE assina no servidor
 * (`POST /api/v1/asioguide/sessao`); nada do que está aqui declara identidade ao serviço.
 *
 * Desligado (sem `NEXT_PUBLIC_ASIOGUIDE_URL`, sem organização, ou papel abaixo de `agent`): nada é baixado, registrado
 * nem desenhado, e a tela é a mesma.
 */
import * as Sentry from "@sentry/nextjs";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { ProvedorGuia } from "@asioguide/react";

import { roleAtLeast } from "@/lib/auth/types";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { VARIAVEL_DA_OCUPACAO } from "@/lib/ui/rodape-ocupado";

/**
 * O que o produto já ocupa no fundo da janela (menu do celular, painel de voz e, por `composer.ts`, o campo de escrever):
 * o guia fica acima disso. O campo cresce com o texto, e o teto deixa sempre lugar para a barra e o cartão na tela.
 */
const RODAPE_DO_PRODUTO = `max(var(${VARIAVEL_DA_OCUPACAO}, 0px), env(safe-area-inset-bottom, 0px), min(var(--asioguide-composer, 0px), 100dvh - 12rem))`;

const pedirToken = (sinal: AbortSignal): Promise<string> => import("./ligado").then((m) => m.pedirToken(sinal));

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
  const router = useRouter();
  // As únicas telas para onde uma tarefa leva, pelo nome da ação no contrato do guia: nunca um endereço que venha de lá.
  const navegacao = {
    "abrir-follow-ups": () => router.push("/app/ai/followups"),
    "abrir-respostas-rapidas": () => router.push("/app/templates"),
  };
  const ligado = guiaLigado(urlServico, papel) && organizacao !== "" && usuario !== "";

  useEffect(() => {
    if (!ligado) return;
    let desligar: (() => void) | null = () => {};
    import("./ligado").then((m) => {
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
              navegacao,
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
