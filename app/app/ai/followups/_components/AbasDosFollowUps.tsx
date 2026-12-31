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
 * Cada aba declara se está selecionada; quem compara e avisa o serviço é o SDK. Aba inativa também
 * declara: é assim que o guia sabe que a pessoa saiu da aba do passo.
 *
 * ─── Sem guia = exatamente como antes ──────────────────────────────────────────────────────
 * Fora de um `ProvedorGuia` (instalação sem `NEXT_PUBLIC_ASIOGUIDE_URL`, ou papel viewer) os
 * hooks do SDK ficam inertes: não registram nada. As abas seguem
 * operáveis e o DOM só ganha o atributo `data-ag-alvo`, igual com o guia ligado ou não.
 *
 * Modo Professor: nada aqui aciona botão, salva fluxo ou chama escrita.
 */
import { useState, type ReactNode } from "react";

import { useControle, type Controle } from "@asioguide/react";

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

export interface PropsAbasDosFollowUps {
  /** Lista inicial de fluxos, lida pela página no servidor (como antes). */
  flows: FollowupFlowPointerRow[];
  /** Fluxos (edição) exige manager+; a Fila é de qualquer membro (gate dentro das abas). */
  canWrite: boolean;
}

export function AbasDosFollowUps({ flows, canWrite }: PropsAbasDosFollowUps): ReactNode {
  const t = useT();
  const [aba, setAba] = useState<AbaDosFollowUps>(ABA_INICIAL);

  const alvoAbas = useControle(controleDasAbas("abas-follow-ups", true));
  const alvoAbaFluxos = useControle(controleDasAbas("aba-fluxos", true), { selecionado: aba === "fluxos" });
  const alvoAbaFila = useControle(controleDasAbas("aba-fila", true), { selecionado: aba === "fila" });
  // O Radix mantém o elemento do painel inativo na tela, oculto (`hidden`) e sem conteúdo.
  const alvoPainelFluxos = useControle(controleDasAbas("painel-fluxos", aba === "fluxos"));
  const alvoPainelFila = useControle(controleDasAbas("painel-fila", aba === "fila"));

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
