/**
 * [asioguide] Salvar pelo Piloto ou pelo Copiloto: chama o mesmo envio do botão e conta ao guia o que o servidor
 * respondeu. Sai por `ligado.ts`, que a tela só baixa com o guia ligado.
 */
import type { RetornoDaAcao } from "@asioguide/react";

import { escritasRepetidas } from "@/lib/api/registro-de-retentativa";
import { ApiError } from "@/lib/api/types";

import { RECUSADA } from "./acoes";

/**
 * Só a recusa que o SERVIDOR respondeu ao único envio vira recusa: ela diz que nada foi gravado. Tempo esgotado, rede,
 * 5xx e o pedido repetido ainda em curso não dizem isso. Recusa depois de o cliente HTTP repetir o envio também não: o
 * 409 de nome repetido pode ser do registro que a primeira tentativa gravou. Aí a função LANÇA, e o guia mostra que não
 * deu para confirmar e nunca repete. O erro lançado é novo, para não levar valor de campo.
 * `validacao` quer dizer que o motivo está na tela e a pessoa resolve ali, como o nome que já existe (409 `conflict`).
 */
export async function salvar(gravar: () => Promise<RetornoDaAcao>): Promise<RetornoDaAcao> {
  const antes = escritasRepetidas();
  try {
    return await gravar();
  } catch (erro) {
    if (
      escritasRepetidas() === antes &&
      erro instanceof ApiError &&
      !erro.semEnvelope &&
      erro.status >= 400 &&
      erro.status < 500 &&
      erro.code !== "idempotency_in_progress"
    ) {
      const deValidacao = erro.status === 400 || erro.status === 422 || erro.code === "conflict";
      return deValidacao ? { aceita: false, motivo: "validacao" } : RECUSADA;
    }
    throw new Error("asioguide: sem confirmação");
  }
}
