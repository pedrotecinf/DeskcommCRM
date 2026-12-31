// [asioguide] Rodadas 3 e 4: o que atravessa a renovação da sessão, com a ponte lenta ou em erro no meio.
import { expect, test } from "../e2e/helpers/test";
import {
  BARRA, NOVO_FLUXO, PARAR, PAUSAR, PONTE, abrirFollowUps, alvo, criarPessoa, entrar, escolher, esperarLimpo, esperarPasso, ouvirRede, quadros, renovarEm,
} from "./apoio";

test("pausado no passo 2: renova pausado, e Retomar segue do 2 ao fim", async ({ page }) => {
  await entrar(page, await criarPessoa("manager"));
  const abertas = await renovarEm(page, 15);
  await abrirFollowUps(page);
  await escolher(page);
  await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
  await page.locator(alvo("aba-fila")).click();
  await esperarPasso(page, "Etapa 2 de 3", "aba-fluxos");
  await page.locator(PAUSAR).click();
  expect(abertas()).toBe(1);
  await expect.poll(abertas, { timeout: 30_000 }).toBe(2);
  await page.waitForTimeout(2_000);
  await expect(page.locator(BARRA)).toContainText("Pausado");
  await expect(page.locator(BARRA)).toContainText("Etapa 2 de 3");
  await expect(page.locator(PAUSAR)).toHaveText("Retomar");
  await page.locator(PAUSAR).click();
  await esperarPasso(page, "Etapa 2 de 3", "aba-fluxos");
  await page.locator(alvo("aba-fluxos")).click();
  await esperarPasso(page, "Etapa 3 de 3", "novo-fluxo");
  await page.locator(alvo("novo-fluxo")).click();
  await expect(page.locator(BARRA)).toContainText("Roteiro concluído");
});

test("pausado no passo 1 e cumprido antes de renovar: Retomar vai direto ao 2", async ({ page }) => {
  await entrar(page, await criarPessoa("manager"));
  const abertas = await renovarEm(page, 15);
  await abrirFollowUps(page);
  await escolher(page);
  await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
  await page.locator(PAUSAR).click();
  await page.locator(alvo("aba-fila")).click();
  expect(abertas()).toBe(1);
  await expect.poll(abertas, { timeout: 30_000 }).toBe(2);
  await page.waitForTimeout(1_000);
  // Pausado, os desenhos que já estavam ficam; o do passo cumprido não pode ser refeito.
  await expect(page.locator(BARRA)).toContainText("Pausado");
  await page.locator(PAUSAR).click();
  await esperarPasso(page, "Etapa 2 de 3", "aba-fluxos");
});

test("no passo 3, com outras páginas da mesma pessoa abrindo sessões: renova no 3", async ({ page, context }) => {
  await entrar(page, await criarPessoa("manager"));
  const abertas = await renovarEm(page, 20);
  await abrirFollowUps(page);
  await escolher(page);
  await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
  await page.locator(alvo("aba-fila")).click();
  await esperarPasso(page, "Etapa 2 de 3", "aba-fluxos");
  await page.locator(alvo("aba-fluxos")).click();
  await esperarPasso(page, "Etapa 3 de 3", "novo-fluxo");
  const outra = await context.newPage();
  for (let i = 0; i < 3; i += 1) await abrirFollowUps(outra);
  await outra.close();
  await expect.poll(abertas, { timeout: 40_000 }).toBe(2);
  await esperarPasso(page, "Etapa 3 de 3", "novo-fluxo");
  await page.locator(alvo("novo-fluxo")).click();
  await expect(page.locator(BARRA)).toContainText("Roteiro concluído");
});

test("parado: a renovação não traz nada, nem quando a pessoa usa a tela", async ({ page }) => {
  await entrar(page, await criarPessoa("manager"));
  const abertas = await renovarEm(page, 12);
  await abrirFollowUps(page);
  await escolher(page);
  await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
  await page.locator(PARAR).click();
  expect(abertas()).toBe(1);
  await expect.poll(abertas, { timeout: 30_000 }).toBe(2);
  await page.locator(alvo("aba-fila")).click();
  await esperarLimpo(page, 5_000);
  await expect(page.locator(BARRA)).toContainText("Guia parado");
});

for (const [nome, atraso] of [["pendurada por 15 s", 15_000], ["respondendo 504 uma vez", 0]] as const) {
  test(`ponte ${nome} na hora de renovar: o guia fica na tela e a renovação acaba saindo`, async ({ page }) => {
    await entrar(page, await criarPessoa("manager"));
    const abertas = await renovarEm(page, 10);
    let pedidos = 0;
    await page.route(`**${PONTE}`, async (rota) => {
      pedidos += 1;
      if (pedidos !== 2) return rota.fallback();
      if (atraso === 0) return rota.fulfill({ status: 504, body: "" });
      await new Promise((pronto) => setTimeout(pronto, atraso));
      return rota.fallback();
    });
    await abrirFollowUps(page);
    await escolher(page);
    await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
    await expect.poll(() => pedidos, { timeout: 30_000 }).toBe(2);
    const vistos = await quadros(page, 10_000);
    expect(vistos.semBarra).toBe(0);
    expect(vistos.comMarca).toBe(vistos.quadros);
    // Depois de um erro, o SDK espera 30 s para tentar de novo.
    await expect.poll(abertas, { timeout: 50_000 }).toBe(2);
    await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
    await expect(page.locator(BARRA)).toHaveCount(1);
    await page.locator(alvo("aba-fila")).click();
    await esperarPasso(page, "Etapa 2 de 3", "aba-fluxos");
  });
}

test("Parar enquanto a ponte está pendurada vale na hora e depois da renovação", async ({ page }) => {
  await entrar(page, await criarPessoa("manager"));
  const rede = ouvirRede(page);
  const abertas = await renovarEm(page, 10);
  let pedidos = 0;
  await page.route(`**${PONTE}`, async (rota) => {
    pedidos += 1;
    if (pedidos === 2) await new Promise((pronto) => setTimeout(pronto, 8_000));
    return rota.fallback();
  });
  await abrirFollowUps(page);
  await escolher(page, NOVO_FLUXO);
  await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
  await expect.poll(() => pedidos, { timeout: 30_000 }).toBe(2);
  await page.locator(PARAR).click();
  await esperarLimpo(page, 2_000);
  await expect.poll(abertas, { timeout: 30_000 }).toBe(2);
  await page.locator(alvo("aba-fila")).click();
  await esperarLimpo(page, 4_000);
  await expect(page.locator(BARRA)).toContainText("Guia parado");
  expect(rede.eventos.some((e) => e.tipo === "usuario.parou")).toBe(true);
});
