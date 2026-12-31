/**
 * [asioguide] O que só o guia ligado usa. O `GuiaDoProduto` e `acoes.ts` importam este arquivo de forma dinâmica:
 * desligado, a tela não baixa nada daqui.
 */
import { z } from "zod";

import { apiClient } from "@/lib/api/client";

export { acompanharComposer } from "./composer";
export { salvar } from "./salvar";

/** A ponte do produto: emite o token da sessão para a pessoa logada na organização ativa. */
export const ROTA_DA_PONTE = "/api/v1/asioguide/sessao";

const RespostaDaPonte = z.object({ data: z.object({ token: z.string().min(1) }) });

/** O login é por cookie, que o navegador manda sozinho para a própria origem. */
export async function pedirToken(sinal: AbortSignal): Promise<string> {
  const resposta = await apiClient.post<z.infer<typeof RespostaDaPonte>>(ROTA_DA_PONTE, undefined, {
    schema: RespostaDaPonte,
    signal: sinal,
  });
  return resposta.data.token;
}
