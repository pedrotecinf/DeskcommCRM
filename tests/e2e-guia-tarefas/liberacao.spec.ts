// [asioguide] Quem recebe o quê, pelas duas variáveis do app. O esperado sai do mesmo ambiente em que o app subiu, e a
// bateria roda uma vez para cada combinação: ausente, `piloto` só para admin, `copiloto` para os três papéis.
import { expect, test } from "../e2e/helpers/test";
import { BOTAO, RESPOSTAS, SERVICO, capturar, entrar } from "../e2e-guia/apoio";
import { acao, comTeto, esperarConfirmacao, pedidoDaResposta, pedirPlano, respostaNova, respostasDa } from "./apoio";

const MODO = process.env.ASIOGUIDE_MODO_MAXIMO ?? "";
const PAPEIS = (process.env.ASIOGUIDE_MODO_PAPEIS ?? "").split(",").map((p) => p.trim());

for (const papel of ["admin", "manager", "agent"] as const) {
  const modo = ["copiloto", "piloto"].includes(MODO) && PAPEIS.includes(papel) ? MODO : "professor";
  test(`${papel} com "${MODO}" para "${PAPEIS.join(",")}": ${modo}`, async ({ page }) => {
    const pessoa = await comTeto(papel);
    const sessao = page.waitForResponse((r) => r.url() === `${SERVICO}/sessao` && r.request().method() === "POST" && r.ok());
    await entrar(page, pessoa);
    await page.goto(RESPOSTAS);
    const { execucao } = (await (await sessao).json()) as { execucao?: unknown };
    if (modo === "professor") {
      expect(execucao).toBeUndefined();
      await page.locator(BOTAO).click();
      await expect(page.locator("[data-ag-pergunta] textarea")).toBeVisible();
      await expect(page.locator("[data-ag-fazer]")).toHaveCount(0);
      await capturar(page, `sem-liberacao-${papel}-1440`);
      expect(await respostasDa(pessoa)).toEqual([]);
      return;
    }
    await pedirPlano(page, pedidoDaResposta(respostaNova()));
    await expect(page.locator(acao("passo-a-passo"))).toBeVisible();
    await expect(page.locator(acao("executar"))).toHaveCount(modo === "piloto" ? 1 : 0);
    await page.locator(acao("passo-a-passo")).click();
    await esperarConfirmacao(page, 2);
    expect(await respostasDa(pessoa)).toEqual([]);
  });
}
