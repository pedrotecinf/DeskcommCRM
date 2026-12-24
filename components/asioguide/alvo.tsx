"use client";

/**
 * [asioguide] Como uma tela do produto publica um controle para o guia, numa linha. Só registra e devolve o
 * `data-ag-alvo`: nada aqui clica, digita ou navega. Com o guia desligado o registro é inerte (`@asioguide/react`).
 */
import type { ReactNode } from "react";

import { useControle, type AtributosAlvo, type EstadoControle } from "@asioguide/react";

import type { CONTROLES_DO_ATENDIMENTO } from "./controles";

type IdDoControle = (typeof CONTROLES_DO_ATENDIMENTO)[number];

export function useAlvo(id: IdDoControle, papel: string, estado?: EstadoControle, visivel = true): AtributosAlvo {
  return useControle({ id, papel, rotulo: `atendimento.${id}`, habilitado: true, visivel, acoes: [] }, estado);
}

/** Para controle que nem sempre está na tela: registra só enquanto montado. */
export function Alvo({ id, papel, children }: { id: IdDoControle; papel: string; children: (alvo: AtributosAlvo) => ReactNode }): ReactNode {
  const alvo = useAlvo(id, papel);
  return children(alvo);
}
