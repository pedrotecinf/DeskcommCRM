"use client";

/**
 * [asioguide] ABAS DOS FOLLOW-UPS: Fluxos e Fila, controladas, com os controles do guia.
 *
 * Plano: MUDANCAS-NO-FORK.md, seção 4 (item 1). A página é componente de SERVIDOR e as
 * abas eram não controladas (`defaultValue`); hook não roda no servidor e o `selecionado`
 * precisa de estado. Por isso as abas moram aqui, e a página só passa `flows` e `canWrite`.
 *
 * ─── Controles ─────────────────────────────────────────────────────────────────────────────
 * Ids, papéis, rótulos e ações são os de `replica/src/controles.json` do AsioGuide (a fonte
 * única que roteiro, importador e bateria leem). O rótulo é CHAVE de tradução, nunca o texto
 * da tela: o `t("Fluxos")` do Deskcomm continua só no que a pessoa vê.
 *
 * ─── Estado ────────────────────────────────────────────────────────────────────────────────
 * Trocar de aba emite `estado.mudou` (`selecionado: true` na aba ativada). Os
 * `useControle` vêm ANTES do `useEstadoMudou`: efeitos do mesmo componente rodam na ordem de
 * declaração, então o painel novo já está marcado visível no mapa quando o evento sai.
 *
 * ─── Sem guia = exatamente como antes ──────────────────────────────────────────────────────
 * Fora de um `ProvedorGuia` (instalação sem `NEXT_PUBLIC_ASIOGUIDE_URL`, ou papel viewer) os
 * hooks do SDK ficam inertes: não registram, não validam e não emitem. As abas seguem
 * operáveis e o DOM só ganha o atributo `data-ag-alvo`, igual com o guia ligado ou não.
 *
 * Modo Professor: nada aqui aciona botão, salva fluxo ou chama escrita.
 */
import { useState, type ReactNode } from "react";

import type { Controle, EventoEstadoMudou } from "@asioguide/nucleo";
import { useControle, useEstadoMudou, type EmissorEstado } from "@asioguide/react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { FollowupFlowPointerRow } from "@/hooks/followup/useFollowupFlows";
import { useT } from "@/hooks/i18n/useT";

import { FlowsList } from "./FlowsList";
import { QueueTab } from "./QueueTab";

export type AbaDosFollowUps = "fluxos" | "fila";

const ABA_INICIAL: AbaDosFollowUps = "fluxos";

/** Espelho de `replica/src/controles.json` (só os cinco controles das abas). */
const CONTROLES_DAS_ABAS = {
  "abas-follow-ups": { papel: "tablist", rotulo: "follow_ups.abas", acoes: [] },
  "aba-fluxos": { papel: "tab", rotulo: "follow_ups.aba.fluxos", acoes: ["selecionar"] },
  "aba-fila": { papel: "tab", rotulo: "follow_ups.aba.fila", acoes: ["selecionar"] },
  "painel-fluxos": { papel: "tabpanel", rotulo: "follow_ups.painel.fluxos", acoes: [] },
  "painel-fila": { papel: "tabpanel", rotulo: "follow_ups.painel.fila", acoes: [] },
} as const satisfies Record<string, { papel: string; rotulo: string; acoes: readonly string[] }>;

export type IdControleDasAbas = keyof typeof CONTROLES_DAS_ABAS;

const ID_ABA = { fluxos: "aba-fluxos", fila: "aba-fila" } as const satisfies Record<
  AbaDosFollowUps,
  IdControleDasAbas
>;

/** Controle pronto para `useControle`: definição canônica mais o estado atual na tela. */
function controleDasAbas(id: IdControleDasAbas, visivel: boolean): Controle {
  const definicao = CONTROLES_DAS_ABAS[id];
  return {
    id,
    papel: definicao.papel,
    rotulo: definicao.rotulo,
    habilitado: true,
    visivel,
    acoes: [...definicao.acoes],
  };
}

function ehAba(valor: string): valor is AbaDosFollowUps {
  return valor === "fluxos" || valor === "fila";
}

/**
 * Nome do evento de janela que leva o `estado.mudou` das abas até quem fala com o serviço.
 * O detalhe é o evento já conferido pelo contrato 5.2 (o SDK valida antes de entregar).
 */
export const EVENTO_DE_ESTADO_DO_GUIA = "asioguide:estado.mudou";

/** Emissor padrão: entrega o `estado.mudou` como evento de janela. Só é chamado com provedor. */
export const emitirNaJanela: EmissorEstado = (evento: EventoEstadoMudou) => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<EventoEstadoMudou>(EVENTO_DE_ESTADO_DO_GUIA, { detail: evento }));
};

export interface PropsAbasDosFollowUps {
  /** Lista inicial de fluxos, lida pela página no servidor (como antes). */
  flows: FollowupFlowPointerRow[];
  /** Fluxos (edição) exige manager+; a Fila é de qualquer membro (gate dentro das abas). */
  canWrite: boolean;
  /** Destino dos `estado.mudou`. Padrão: evento de janela (`EVENTO_DE_ESTADO_DO_GUIA`). */
  emitir?: EmissorEstado;
}

export function AbasDosFollowUps({
  flows,
  canWrite,
  emitir = emitirNaJanela,
}: PropsAbasDosFollowUps): ReactNode {
  const t = useT();
  const [aba, setAba] = useState<AbaDosFollowUps>(ABA_INICIAL);

  // Registro primeiro (ordem dos efeitos): o mapa já reflete o painel visível quando o evento sai.
  const alvoAbas = useControle(controleDasAbas("abas-follow-ups", true));
  const alvoAbaFluxos = useControle(controleDasAbas("aba-fluxos", true));
  const alvoAbaFila = useControle(controleDasAbas("aba-fila", true));
  // O Radix mantém o elemento do painel inativo na tela, oculto (`hidden`) e sem conteúdo.
  const alvoPainelFluxos = useControle(controleDasAbas("painel-fluxos", aba === "fluxos"));
  const alvoPainelFila = useControle(controleDasAbas("painel-fila", aba === "fila"));

  useEstadoMudou(aba, (atual) => ({ controle: ID_ABA[atual], estado: { selecionado: true } }), emitir);

  const aoTrocarDeAba = (valor: string): void => {
    if (ehAba(valor)) setAba(valor);
  };

  return (
    <Tabs value={aba} onValueChange={aoTrocarDeAba} className="flex flex-1 flex-col">
      <TabsList {...alvoAbas}>
        <TabsTrigger value="fluxos" {...alvoAbaFluxos}>
          {t("Fluxos")}
        </TabsTrigger>
        <TabsTrigger value="fila" {...alvoAbaFila}>
          {t("Fila")}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="fluxos" {...alvoPainelFluxos}>
        <FlowsList initialData={flows} canWrite={canWrite} />
      </TabsContent>
      <TabsContent value="fila" {...alvoPainelFila}>
        <QueueTab canWrite={canWrite} />
      </TabsContent>
    </Tabs>
  );
}
