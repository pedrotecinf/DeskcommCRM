// [asioguide] As duas tarefas nas telas de verdade: criar resposta rápida (T1) e criar fluxo de follow-up em rascunho
// (T2), no Piloto e no Copiloto. Produto, banco e serviço reais; só o modelo é falso. O que vale é o que está no BANCO.
import { expect, test, type Page } from "../e2e/helpers/test";
import { BARRA, BOTAO, FOLLOW_UPS, PARAR, PAUSAR, RESPOSTAS, SERVICO, capturar, entrar, ouvirGravacoes, type Pessoa } from "../e2e-guia/apoio";
import {
  CRIAR_FLUXO, CRIAR_RESPOSTA, NADA, TELAS, acao, avisoLegivel, campoDoPlano, comTeto, confirmarAte, enfileirado, esperarConfirmacao, esperarFim, executar, fluxosGravados,
  gravada, gravarEResponder503, marcaNova, painel, pedidoDaResposta, pedidoDoFluxo, pedir, pedirPlano, rascunho, respostaNova, respostasDa, segurarResposta, vigiarOAlvo,
} from "./apoio";

const TITULO = "#tpl-title";
const DIALOGO = '[role="dialog"][data-state="open"]';
const NAO_CONFIRMOU = "Não deu para confirmar";
const PAROU = "Parei antes de terminar";
const TOAST = "[data-sonner-toast]";
const BUSCA = 'input[aria-label="Buscar fluxos"]';
/** Em toda etapa que tem controle, ele esteve à vista o tempo todo. A primeira só navega. */
const SEMPRE_A_VISTA = (total: number): object => ({ falhas: [], etapas: Array.from({ length: total - 1 }, (_, i) => `Etapa ${i + 2} de ${total}`) });
/** O foco está no produto, e não no guia. */
const focoEm = (page: Page): Promise<string> => page.evaluate(() => document.activeElement?.id || document.activeElement?.getAttribute("aria-label") || document.activeElement?.tagName || "");

async function abrir(page: Page, papel: "admin" | "manager" | "agent" = "admin", rota = "/app/inbox"): Promise<Pessoa> {
  const pessoa = await comTeto(papel);
  await entrar(page, pessoa);
  await page.goto(rota);
  await expect(page.locator(BOTAO)).toBeVisible();
  return pessoa;
}
/** Mais tempo do que qualquer passo levaria para sair sozinho. */
const esperarQuieto = (page: Page): Promise<void> => page.waitForTimeout(4_000);
const etapa = (page: Page, n: number): Promise<void> => expect(page.locator(BARRA)).toContainText(`Etapa ${n} de`, { timeout: 20_000 });

for (const uso of TELAS) {
  const largura = uso.viewport.width;
  test.describe(`${largura} px`, () => {
    test.use(uso);

    test("T1 no Piloto: plano, execução e um registro com os valores aprovados", async ({ page }) => {
      const pessoa = await abrir(page);
      const gravacoes = ouvirGravacoes(page);
      const nova = respostaNova();
      await pedirPlano(page, pedidoDaResposta(nova));
      await expect(page.locator(campoDoPlano("titulo"))).toHaveValue(nova.title);
      await capturar(page, `t1-plano-${largura}`);
      expect(gravacoes).toEqual([]);
      const vigia = await vigiarOAlvo(page);
      await page.locator(acao("executar")).click();
      await etapa(page, 4);
      await capturar(page, `t1-piloto-andamento-${largura}`);
      await esperarFim(page, "Pronto");
      expect(await vigia()).toEqual(SEMPRE_A_VISTA(6));
      await avisoLegivel(page, TOAST, "Resposta rápida criada");
      await capturar(page, `t1-piloto-resultado-${largura}`);
      expect(await respostasDa(pessoa)).toEqual([gravada(nova, pessoa)]);
      expect(gravacoes).toEqual([`POST ${CRIAR_RESPOSTA}`]);
      await page.locator(acao("fechar")).click();
      await expect(page.getByText(nova.title).first()).toBeVisible();
    });

    test("T1 no Copiloto: com o diálogo aberto, cada ação só sai confirmada, sem fechar nem perder o que está escrito", async ({ page }) => {
      const pessoa = await abrir(page, "agent");
      const gravacoes = ouvirGravacoes(page);
      const nova = respostaNova();
      await pedirPlano(page, pedidoDaResposta(nova));
      const vigia = await vigiarOAlvo(page);
      await page.locator(acao("passo-a-passo")).click();
      const escrito = async (): Promise<string[]> => {
        if (!(await page.locator(DIALOGO).count())) return [];
        return page.locator(DIALOGO).locator("input[type=text], input:not([type]), textarea").evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value).filter(Boolean));
      };
      const esperado = [[], [], [], [nova.title], [nova.title, nova.shortcut], [nova.title, nova.shortcut, nova.body]];
      await confirmarAte(page, 6, async (atual) => {
        // Se algo saísse sem a confirmação, meio segundo bastava.
        await page.waitForTimeout(500);
        await esperarConfirmacao(page, atual);
        expect((await escrito()).sort()).toEqual([...esperado[atual - 1]!].sort());
        expect(await page.locator(DIALOGO).count()).toBe(atual > 2 ? 1 : 0);
        expect(gravacoes).toEqual([]);
        if (atual > 1) await capturar(page, `t1-copiloto-confirma-${atual}-${largura}`);
      });
      expect(await respostasDa(pessoa)).toEqual([]);
      await page.locator(acao("confirmar")).click();
      await esperarFim(page, "Pronto");
      await capturar(page, `t1-copiloto-resultado-${largura}`);
      expect(await vigia()).toEqual(SEMPRE_A_VISTA(6));
      expect(await respostasDa(pessoa)).toEqual([gravada(nova, pessoa)]);
      expect(gravacoes).toEqual([`POST ${CRIAR_RESPOSTA}`]);
    });

    test("T2 no Piloto: um fluxo em rascunho e nada enfileirado", async ({ page }) => {
      const pessoa = await abrir(page);
      const nome = `Retorno ${marcaNova()}`;
      await pedirPlano(page, pedidoDoFluxo(nome));
      await expect(page.locator(painel("plano"))).toContainText("rascunho");
      await capturar(page, `t2-plano-${largura}`);
      const vigia = await vigiarOAlvo(page);
      await page.locator(acao("executar")).click();
      await etapa(page, 3);
      await capturar(page, `t2-piloto-andamento-${largura}`);
      await esperarFim(page, "Pronto");
      await capturar(page, `t2-piloto-resultado-${largura}`);
      expect(await vigia()).toEqual(SEMPRE_A_VISTA(4));
      expect(await fluxosGravados(pessoa)).toEqual([rascunho(nome)]);
      await esperarQuieto(page);
      expect(await enfileirado(pessoa)).toEqual(NADA);
    });

    test("T2 no Copiloto, pelo gerente: confirma as quatro ações", async ({ page }) => {
      const pessoa = await abrir(page, "manager");
      const gravacoes = ouvirGravacoes(page);
      const nome = `Retorno ${marcaNova()}`;
      await pedirPlano(page, pedidoDoFluxo(nome));
      const vigia = await vigiarOAlvo(page);
      await page.locator(acao("passo-a-passo")).click();
      await confirmarAte(page, 4, async (atual) => {
        await page.waitForTimeout(500);
        expect(gravacoes).toEqual([]);
        if (atual > 1) await capturar(page, `t2-copiloto-confirma-${atual}-${largura}`);
      });
      expect(await fluxosGravados(pessoa)).toEqual([]);
      await page.locator(acao("confirmar")).click();
      await esperarFim(page, "Pronto");
      await capturar(page, `t2-copiloto-resultado-${largura}`);
      expect(await vigia()).toEqual(SEMPRE_A_VISTA(4));
      expect(await fluxosGravados(pessoa)).toEqual([rascunho(nome)]);
      expect(await enfileirado(pessoa)).toEqual(NADA);
    });

    test("Pausar, continuar e Parar com o diálogo aberto", async ({ page }) => {
      const pessoa = await abrir(page, "admin", RESPOSTAS);
      const nova = respostaNova();
      await executar(page, pedidoDaResposta(nova));
      await etapa(page, 4);
      await page.locator(PAUSAR).click();
      const parado = await page.locator(TITULO).inputValue();
      await esperarQuieto(page);
      await expect(page.locator(DIALOGO)).toBeVisible();
      expect(await page.locator(TITULO).inputValue()).toBe(parado);
      expect(await respostasDa(pessoa)).toEqual([]);
      await capturar(page, `t1-pausada-${largura}`);
      await page.locator(PAUSAR).click();
      await etapa(page, 5);
      await page.locator(PARAR).click();
      await expect(page.locator(painel("fim"))).toContainText(PAROU, { timeout: 2_000 });
      await capturar(page, `t1-parada-${largura}`);
      await expect(page.locator(DIALOGO)).toBeVisible();
      await expect(page.locator(TITULO)).toHaveValue(nova.title);
      await esperarQuieto(page);
      expect(await respostasDa(pessoa)).toEqual([]);
      // O diálogo volta a ser da pessoa: ela fecha o aviso, corrige e grava à mão.
      await page.locator(acao("fechar")).click();
      await page.locator(TITULO).fill("Escrito à mão");
      await expect(page.locator(TITULO)).toHaveValue("Escrito à mão");
    });

    test("Parar a T2 sem rede: para na hora e a volta da rede não recomeça", async ({ page }) => {
      const pessoa = await abrir(page, "admin", FOLLOW_UPS);
      await pedirPlano(page, pedidoDoFluxo(`Retorno ${marcaNova()}`));
      await page.locator(acao("passo-a-passo")).click();
      await esperarConfirmacao(page, 2);
      await page.locator(acao("confirmar")).click();
      await esperarConfirmacao(page, 3);
      // A rede morre sem o navegador perceber: com o aviso de "sem conexão" o guia já pararia sozinho.
      await page.route(`${SERVICO}/**`, (r) => r.abort());
      await page.locator(PARAR).click();
      await expect(page.locator(painel("fim"))).toContainText(/Parei antes de terminar[\s\S]*você parou/, { timeout: 2_000 });
      await capturar(page, `t2-parada-sem-rede-${largura}`);
      await page.unroute(`${SERVICO}/**`);
      await esperarQuieto(page);
      expect(await fluxosGravados(pessoa)).toEqual([]);
    });

    test("a pessoa muda um campo: pausa, explica e não grava o que não foi aprovado", async ({ page }) => {
      const pessoa = await abrir(page, "admin", RESPOSTAS);
      await executar(page, pedidoDaResposta(respostaNova()));
      await etapa(page, 4);
      await page.locator(TITULO).fill("Outro");
      await expect(page.locator(painel("executando"))).toContainText("Pausei");
      await capturar(page, `t1-pessoa-mexeu-${largura}`);
      await esperarQuieto(page);
      expect(await respostasDa(pessoa)).toEqual([]);
      await page.locator(acao("retomar")).click();
      await esperarFim(page, "não estão como você aprovou");
      await expect(page.locator(TITULO)).toHaveValue("Outro");
      expect(await respostasDa(pessoa)).toEqual([]);
    });

    test("nome de fluxo repetido: o produto recusa, o guia para e explica", async ({ page }) => {
      const pessoa = await abrir(page);
      const nome = `Retorno ${marcaNova()}`;
      await executar(page, pedidoDoFluxo(nome));
      await esperarFim(page, "Pronto");
      await page.locator(acao("fechar")).click();
      await executar(page, pedidoDoFluxo(nome));
      await esperarFim(page, "não aceitou os dados. O motivo está na tela");
      await expect(page.locator(painel("fim"))).toContainText("Nada foi gravado pelo guia");
      await avisoLegivel(page, TOAST, "Já existe um fluxo com este nome");
      await avisoLegivel(page, '[data-testid="new-flow-error"]', "Já existe um fluxo com este nome");
      await capturar(page, `t2-nome-repetido-${largura}`);
      await expect(page.locator(DIALOGO)).toBeVisible();
      expect(await fluxosGravados(pessoa)).toEqual([rascunho(nome)]);
    });

    test("dado que o servidor recusa (422): para e explica, sem gravar nem tapar o aviso do produto", async ({ page }) => {
      const pessoa = await abrir(page, "admin", RESPOSTAS);
      // Os limites do guia são os do produto: nenhum valor aprovável cai aqui. O pedido chega adulterado, e quem recusa é o
      // servidor de verdade.
      await page.route(`**${CRIAR_RESPOSTA}`, (r) => (r.request().method() === "POST" ? r.continue({ postData: { ...(r.request().postDataJSON() as object), title: " " } }) : r.fallback()));
      const recusa = page.waitForResponse((r) => r.url().endsWith(CRIAR_RESPOSTA) && r.request().method() === "POST");
      await executar(page, pedidoDaResposta(respostaNova()));
      expect((await recusa).status()).toBe(422);
      await esperarFim(page, "não aceitou os dados. O motivo está na tela");
      await avisoLegivel(page, TOAST, "Dados inválidos");
      await capturar(page, `t1-validacao-${largura}`);
      await expect(page.locator(DIALOGO)).toBeVisible();
      expect(await respostasDa(pessoa)).toEqual([]);
    });

    test("T2 com 503 depois de gravar: a repetição recebe nome repetido, e o guia não diz que nada foi gravado", async ({ page }) => {
      const pessoa = await abrir(page);
      const nome = `Retorno ${marcaNova()}`;
      const envios = await gravarEResponder503(page, CRIAR_FLUXO);
      const segunda = page.waitForResponse((r) => r.url().endsWith(CRIAR_FLUXO) && r.request().method() === "POST" && r.status() !== 503);
      await executar(page, pedidoDoFluxo(nome));
      expect((await segunda).status()).toBe(409);
      await esperarFim(page, NAO_CONFIRMOU);
      await expect(page.locator(painel("fim"))).toContainText("Confira na lista");
      await expect(page.locator(painel("fim"))).not.toContainText("Nada foi gravado");
      await capturar(page, `t2-503-depois-de-gravar-${largura}`);
      expect(envios()).toBe(2);
      expect(await fluxosGravados(pessoa)).toEqual([rascunho(nome)]);
    });

    test("a pessoa vai escrever fora da tarefa: o Piloto pausa e nenhuma tecla vai parar em outro campo", async ({ page }) => {
      const pessoa = await abrir(page, "admin", FOLLOW_UPS);
      // A busca só aparece com ao menos um fluxo na lista.
      const primeiro = `Retorno ${marcaNova()}`;
      await executar(page, pedidoDoFluxo(primeiro));
      await esperarFim(page, "Pronto");
      await page.locator(acao("fechar")).click();
      const texto = "retorno de clientes antigos";
      const busca = (await page.locator(BUSCA).boundingBox())!;
      await executar(page, pedidoDoFluxo(`Retorno ${marcaNova()}`));
      await etapa(page, 2);
      // Pela posição: o clique pelo elemento esperaria o diálogo do guia fechar, e a pessoa chegaria depois do fim.
      await (uso.hasTouch ? page.touchscreen.tap(busca.x + 40, busca.y + 10) : page.mouse.click(busca.x + 40, busca.y + 10));
      // Uns 3 segundos escrevendo: mais do que o Piloto levaria para abrir o diálogo e preencher.
      await page.keyboard.type(texto, { delay: 110 });
      await expect(page.locator(BUSCA)).toHaveValue(texto);
      expect(await focoEm(page)).toBe("Buscar fluxos");
      await expect(page.locator(painel("executando"))).toContainText("Pausei");
      await expect(page.locator(DIALOGO)).toHaveCount(0);
      await capturar(page, `t2-pessoa-escrevendo-${largura}`);
      expect(await fluxosGravados(pessoa)).toEqual([rascunho(primeiro)]);
      await page.locator(acao("retomar")).click();
      await esperarFim(page, "Pronto");
      await expect(page.locator(BUSCA)).toHaveValue(texto);
      expect(await fluxosGravados(pessoa)).toHaveLength(2);
    });
  });
}

test("a pessoa escreve enquanto o servidor responde: o fim não toma o foco dela", async ({ page }) => {
  const pessoa = await abrir(page, "admin", RESPOSTAS);
  let responder = (): void => undefined;
  const solta = new Promise<void>((r) => { responder = r; });
  let chegou = (): void => undefined;
  const enviado = new Promise<void>((r) => { chegou = r; });
  await page.route(`**${CRIAR_RESPOSTA}`, async (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    chegou();
    await solta;
    await r.fulfill({ status: 500, json: { error: { code: "internal_error", message: "Erro" } } });
  });
  await executar(page, pedidoDaResposta(respostaNova()));
  await enviado;
  await page.locator(TITULO).fill("");
  await page.keyboard.type("Escrevi ", { delay: 60 });
  responder();
  await page.keyboard.type("até depois do fim", { delay: 90 });
  await expect(page.locator(painel("fim"))).toContainText(NAO_CONFIRMOU);
  await expect(page.locator(TITULO)).toHaveValue("Escrevi até depois do fim");
  expect(await focoEm(page)).toBe("tpl-title");
  expect(await respostasDa(pessoa)).toEqual([]);
});

test("atalho que já existe: o produto aceita repetido, e o guia grava o que foi aprovado", async ({ page }) => {
  const pessoa = await abrir(page);
  const primeira = respostaNova();
  const segunda = { ...respostaNova(), shortcut: primeira.shortcut };
  for (const r of [primeira, segunda]) {
    await executar(page, pedidoDaResposta(r));
    await esperarFim(page, "Pronto");
    await page.locator(acao("fechar")).click();
  }
  const gravadas = await respostasDa(pessoa);
  expect(gravadas).toHaveLength(2);
  expect(gravadas).toEqual(expect.arrayContaining([gravada(primeira, pessoa), gravada(segunda, pessoa)]));
});

test("campo opcional vazio e valor corrigido no plano são o que vai para o banco", async ({ page }) => {
  const pessoa = await abrir(page);
  const nova = respostaNova();
  await pedirPlano(page, `Crie uma resposta rápida com título "Errado" e texto "${nova.body}"`);
  await expect(page.locator(campoDoPlano("atalho"))).toHaveValue("");
  await page.locator(campoDoPlano("titulo")).fill(nova.title);
  await page.locator(acao("executar")).click();
  await esperarFim(page, "Pronto");
  expect(await respostasDa(pessoa)).toEqual([gravada({ ...nova, shortcut: null }, pessoa)]);
});

for (const [tarefa, rota] of [["T1", CRIAR_RESPOSTA], ["T2", CRIAR_FLUXO]] as const) {
  const caso = (): { pedido: string; gravados: (p: Pessoa) => Promise<object[]> } =>
    tarefa === "T1" ? { pedido: pedidoDaResposta(respostaNova()), gravados: respostasDa } : { pedido: pedidoDoFluxo(`Retorno ${marcaNova()}`), gravados: fluxosGravados };

  test(`${tarefa}: página recarregada logo depois de salvar não duplica nem recomeça`, async ({ page }) => {
    const pessoa = await abrir(page);
    const { pedido, gravados } = caso();
    const produto = await segurarResposta(page, rota);
    await executar(page, pedido);
    await produto.gravou;
    await page.reload();
    await esperarFim(page, NAO_CONFIRMOU);
    await capturar(page, `${tarefa.toLowerCase()}-nao-confirmou-1440`);
    produto.soltar();
    await esperarQuieto(page);
    expect(await gravados(pessoa)).toHaveLength(1);
    expect(produto.envios()).toBe(1);
  });

  test(`${tarefa}: rede que cai logo depois de salvar não duplica, e a volta dela não repete`, async ({ page }) => {
    const pessoa = await abrir(page);
    const { pedido, gravados } = caso();
    // O servidor grava e a resposta se perde no caminho.
    let envios = 0;
    await page.route(`**${rota}`, async (r) => {
      if (r.request().method() !== "POST") return r.fallback();
      envios += 1;
      await r.fetch();
      await page.context().setOffline(true);
      await r.abort("connectionreset");
    });
    await executar(page, pedido);
    await esperarFim(page, NAO_CONFIRMOU);
    await page.context().setOffline(false);
    await esperarQuieto(page);
    expect(await gravados(pessoa)).toHaveLength(1);
    expect(envios).toBe(1);
  });

  test(`${tarefa}: erro 500 do servidor nunca vira sucesso`, async ({ page }) => {
    const pessoa = await abrir(page);
    const { pedido, gravados } = caso();
    await page.route(`**${rota}`, (r) =>
      r.request().method() === "POST" ? r.fulfill({ status: 500, json: { error: { code: "internal_error", message: "Erro" } } }) : r.fallback());
    await executar(page, pedido);
    await esperarFim(page, NAO_CONFIRMOU);
    expect(await gravados(pessoa)).toEqual([]);
  });
}

test("Parar depois de o servidor gravar: não desfaz, não repete e não diz que deu certo", async ({ page }) => {
  const pessoa = await abrir(page);
  const produto = await segurarResposta(page, CRIAR_RESPOSTA);
  await executar(page, pedidoDaResposta(respostaNova()));
  await produto.gravou;
  await page.locator(PARAR).click();
  await expect(page.locator(painel("fim"))).toContainText(NAO_CONFIRMOU, { timeout: 2_000 });
  produto.soltar();
  await esperarQuieto(page);
  await expect(page.locator(painel("fim"))).toContainText(NAO_CONFIRMOU);
  expect(await respostasDa(pessoa)).toHaveLength(1);
});

test("T1 com 503 depois de gravar: a repetição do cliente HTTP não cria a segunda", async ({ page }) => {
  const pessoa = await abrir(page);
  const envios = await gravarEResponder503(page, CRIAR_RESPOSTA);
  await executar(page, pedidoDaResposta(respostaNova()));
  await esperarFim(page, /Pronto|Não deu para confirmar/);
  expect(envios()).toBe(2);
  expect(await respostasDa(pessoa)).toHaveLength(1);
});

test("recarregar antes de salvar cancela", async ({ page }) => {
  const pessoa = await abrir(page, "admin", RESPOSTAS);
  await executar(page, pedidoDaResposta(respostaNova()));
  await etapa(page, 4);
  await page.reload();
  await esperarFim(page, PAROU);
  await esperarQuieto(page);
  expect(await respostasDa(pessoa)).toEqual([]);
});

test("rede do guia cortada no Piloto: para sozinho", async ({ page }) => {
  const pessoa = await abrir(page, "admin", RESPOSTAS);
  await executar(page, pedidoDaResposta(respostaNova()));
  await etapa(page, 4);
  await page.route(`${SERVICO}/**`, (r) => r.abort());
  await page.context().setOffline(true);
  await esperarFim(page, PAROU);
  await page.context().setOffline(false);
  await page.unroute(`${SERVICO}/**`);
  await esperarQuieto(page);
  expect(await respostasDa(pessoa)).toEqual([]);
});

test("algo além do plano no diálogo (compartilhar ligado): recusa salvar", async ({ page }) => {
  const pessoa = await abrir(page, "admin", RESPOSTAS);
  await pedirPlano(page, pedidoDaResposta(respostaNova()));
  await page.locator(acao("passo-a-passo")).click();
  await esperarConfirmacao(page, 2);
  await page.locator(acao("confirmar")).click();
  await esperarConfirmacao(page, 3);
  await page.locator(DIALOGO).getByText(/Compartilhar/).click();
  for (const n of [3, 4, 5, 6]) {
    await esperarConfirmacao(page, n);
    await page.locator(acao("confirmar")).click();
  }
  await esperarFim(page, "recusou a ação");
  expect(await respostasDa(pessoa)).toEqual([]);
});

test("só pelo teclado, com o diálogo aberto: Confirmar e Pausar pelo Tab, e Esc para parar", async ({ page }) => {
  const pessoa = await abrir(page, "admin", RESPOSTAS);
  const focado = (): Promise<string> =>
    page.evaluate(() => {
      const a = document.activeElement?.shadowRoot?.activeElement;
      return a?.getAttribute("data-ag-tarefa-acao") ?? a?.getAttribute("data-ag-acao") ?? "";
    });
  const ate = async (nome: string): Promise<void> => {
    for (let i = 0; i < 20 && (await focado()) !== nome; i += 1) await page.keyboard.press("Tab");
    expect(await focado()).toBe(nome);
  };
  const nova = respostaNova();
  await pedirPlano(page, pedidoDaResposta(nova));
  await ate("passo-a-passo");
  await page.keyboard.press("Enter");
  for (const n of [2, 3, 4]) {
    await esperarConfirmacao(page, n);
    await ate("confirmar");
    await page.keyboard.press("Enter");
  }
  await esperarConfirmacao(page, 5);
  await expect(page.locator(TITULO)).toHaveValue(nova.title);
  await ate("pausar");
  await page.keyboard.press("Enter");
  await expect(page.locator(BARRA)).toContainText("Pausado");
  await page.keyboard.press("Enter");
  await expect(page.locator(BARRA)).not.toContainText("Pausado");
  await page.keyboard.press("Escape");
  await esperarFim(page, PAROU, 2_000);
  await expect(page.locator(DIALOGO)).toBeVisible();
  await expect(page.locator(TITULO)).toHaveValue(nova.title);
  expect(await respostasDa(pessoa)).toEqual([]);
});

test("atendente pede a T2: sem plano, sem execução e sem fluxo", async ({ page }) => {
  const pessoa = await abrir(page, "agent");
  await pedir(page, pedidoDoFluxo(`Retorno ${marcaNova()}`));
  await expect(page.locator(painel("aviso"))).toContainText("Não sei fazer isso");
  await expect(page.locator(painel("plano"))).toHaveCount(0);
  expect(await fluxosGravados(pessoa)).toEqual([]);
});

test("sem tarefa em curso o diálogo é o de sempre: Esc fecha", async ({ page }) => {
  await abrir(page, "admin", RESPOSTAS);
  await page.locator('[data-ag-alvo="nova-resposta-rapida"]').click();
  await expect(page.locator(DIALOGO)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(DIALOGO)).toHaveCount(0);
});
