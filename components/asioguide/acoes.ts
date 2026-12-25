/**
 * [asioguide] O que as telas usam para responder ao Piloto e ao Copiloto. Separado de `alvo.tsx` para a tela que só
 * precisa disto não baixar o resto.
 */
import type { AcaoDoProduto, RetornoDaAcao } from "@asioguide/react";

/** A tela não está em condição de fazer isto agora, e nada foi tentado. */
export const RECUSADA: RetornoDaAcao = { aceita: false, motivo: "recusada_pelo_produto" };

/** A ação `preencher` de um campo de texto controlado. `confere` lê o valor do último desenho da tela. */
export function acaoDePreencher(atual: string, mudar: (valor: string) => void): AcaoDoProduto {
  return {
    executar: (valor) => {
      mudar(valor ?? "");
      return { aceita: true };
    },
    confere: (valor) => atual === valor,
  };
}

/** `gravar` é o envio do botão: devolve o que a tela decidiu, ou rejeita com o erro da API (ver `salvar.ts`). */
export const salvarPeloGuia = (gravar: () => Promise<RetornoDaAcao>): Promise<RetornoDaAcao> =>
  import("./ligado").then((m) => m.salvar(gravar));
