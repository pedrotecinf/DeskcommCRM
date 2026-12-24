// [asioguide] Os roteiros do Inbox e de Respostas rápidas na tela real, com os três papéis, em 1440 e 390 px: o guia
// só aponta, nada é gravado por causa dele, e com mais de um roteiro na lista valem convite, troca de tela e Parar.
import { expect, test, type Page } from "../e2e/helpers/test";
import {
  ATENDER, BARRA, BOTAO, CARTAO, INBOX, LER_FILA, NOVO_FLUXO, PARAR, PAUSAR, RESPOSTAS, RESPOSTAS_RAPIDAS, SEM_GUIA, SERVICO, TELAS, alvo, atendimentoDa, capturar, criarConversa,
  criarPessoa, entrar, escolher, esperarLimpo, esperarPasso, gestosPorCodigo, medirGestos, ouvirGravacoes, ouvirRede,
} from "./apoio";

const CONVITE = "[data-ag-convite]";
const abrirTela = async (page: Page, rota: string): Promise<void> => {
  await page.goto(rota);
  await expect(page.locator(BOTAO)).toBeVisible();
};
/** A aba e a conversa, como a pessoa faz. */
const abrirConversa = async (page: Page, aba: "Fila" | "Minhas"): Promise<void> => {
  await page.getByRole("tab", { name: new RegExp(`^${aba}`) }).click();
  await page.getByText("Contato da prova").first().click();
  await expect(page.getByTestId("composer")).toBeVisible();
};
/** Peça do guia sobre botão ou campo do composer, cartão atrás da barra ou peça fora da tela. Vazio é o certo. */
const tampa = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const raiz = document.querySelector("[data-ag-guia]")?.shadowRoot;
    const caixas = (onde: ParentNode | null | undefined, quais: string) =>
      [...(onde?.querySelectorAll(quais) ?? [])].map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 0 && r.height > 0);
    const pecas = caixas(raiz, "[data-ag-barra], [data-ag-botao], [data-ag-cartao], [data-ag-lista], [data-ag-convite]");
    const erros = pecas.length === 0 ? ["nenhuma peça do guia na tela"] : [];
    for (const { el, r } of caixas(document.querySelector('[data-testid="composer"]'), "textarea, button")) {
      for (const p of pecas) {
        if (Math.min(r.right, p.r.right) > Math.max(r.left, p.r.left) && Math.min(r.bottom, p.r.bottom) > Math.max(r.top, p.r.top)) {
          erros.push(`${p.el.textContent?.trim().slice(0, 30)} sobre ${el.getAttribute("aria-label") ?? el.textContent?.trim()}`);
        }
      }
    }
    const [cartao, barra] = ["[data-ag-cartao]", "[data-ag-barra]"].map((s) => pecas.find((p) => p.el.matches(s))?.r);
    if (cartao && barra && cartao.bottom > barra.top && cartao.right > barra.left) erros.push("cartão atrás da barra");
    for (const { el, r } of pecas) if (r.top < 0 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) erros.push(`fora da tela: ${el.textContent?.trim().slice(0, 30)}`);
    return erros;
  });
const livre = (page: Page): Promise<void> => expect.poll(() => tampa(page), { timeout: 5_000 }).toEqual([]);
/** O passo apontado, com o cartão inteiro à vista e sem tapar o campo de escrever. */
const esperarCartao = async (page: Page, etapa: string, id: string, texto: string): Promise<void> => {
  await esperarPasso(page, etapa, id);
  await expect(page.locator(CARTAO)).toContainText(texto);
  await livre(page);
};
/** O cartão da lista não esconde as abas de que ele fala. */
const abasLivres = async (page: Page): Promise<void> => {
  const cartao = (await page.locator(CARTAO).boundingBox())!;
  for (const nome of ["Fila", "Minhas"]) {
    const aba = (await page.getByRole("tab", { name: new RegExp(`^${nome}`) }).boundingBox())!;
    const encosta = aba.x < cartao.x + cartao.width && cartao.x < aba.x + aba.width && aba.y < cartao.y + cartao.height && cartao.y < aba.y + aba.height;
    expect(encosta, nome).toBe(false);
  }
};
const irAoInbox = async (page: Page): Promise<void> => {
  await page.locator('a[href="/app/inbox"]:visible').first().click();
  await page.waitForURL("**/app/inbox**");
};
/** Abre e cancela a confirmação de Fechar: cada volta são duas revisões da tela, e nada é gravado. */
const mudarATela = async (page: Page, voltas: number): Promise<void> => {
  for (let i = 0; i < voltas; i += 1) {
    await page.getByTestId("acao-fechar").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  }
};
/** As revisões da tela em que o serviço, o real, mandou o aviso, e a espera até não haver resposta a caminho. */
const ouvirAvisos = async (page: Page): Promise<{ avisos: Set<number>; assentar: () => Promise<void> }> => {
  const avisos = new Set<number>();
  let emVoo = 0;
  await page.route(`${SERVICO}/transporte`, async (rota) => {
    if (rota.request().method() !== "POST") return rota.fallback();
    emVoo += 1;
    try {
      const resposta = await rota.fetch();
      for (const linha of (await resposta.text()).split("\n\n").filter((l) => l.startsWith("data: "))) {
        const { name, value } = JSON.parse(linha.slice(6)) as { name?: string; value?: { tipo: string; revisao_tela: number; carga: { texto?: string } } };
        if (name === "asioguide.comando" && value?.tipo === "explicar" && value.carga.texto?.includes("volte para")) avisos.add(value.revisao_tela);
      }
      await rota.fulfill({ response: resposta });
    } finally {
      emVoo -= 1;
    }
  });
  return {
    avisos,
    assentar: async () => {
      await page.waitForTimeout(300);
      await expect.poll(() => emVoo).toBe(0);
      await page.waitForTimeout(300);
    },
  };
};
/** Anota toda troca de nó ou de texto no cartão e na região viva, e todo quadro em que o cartão não aparece. */
const vigiarCartao = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const raiz = document.querySelector("[data-ag-guia]")!.shadowRoot!;
    const visto = { mudancas: [] as string[], quadrosSemCartao: 0 };
    Reflect.set(window, "__cartao", visto);
    const pecas = "[data-ag-cartao], [data-ag-aviso]";
    const doCartao = (no: Node): boolean => {
      const el = no instanceof Element ? no : no.parentElement;
      return Boolean(el?.closest(pecas) ?? el?.querySelector(pecas));
    };
    new MutationObserver((registros) => {
      for (const { type, target, addedNodes, removedNodes } of registros) {
        const dentro = target instanceof Element ? target.closest(pecas) : target.parentElement?.closest(pecas);
        if (dentro || [...addedNodes, ...removedNodes].some(doCartao)) visto.mudancas.push(`${type}: ${target.textContent?.slice(0, 60)}`);
      }
    }).observe(raiz, { childList: true, characterData: true, subtree: true });
    const olhar = (): void => {
      if (!raiz.querySelector("[data-ag-cartao]")?.getClientRects().length) visto.quadrosSemCartao += 1;
      requestAnimationFrame(olhar);
    };
    olhar();
  });
const oQueMudou = (page: Page): Promise<{ mudancas: string[]; quadrosSemCartao: number }> =>
  page.evaluate(() => Reflect.get(window, "__cartao") as { mudancas: string[]; quadrosSemCartao: number });

for (const tela of TELAS) {
  test.describe(`${tela.width} px`, () => {
    test.use({ viewport: tela });

    for (const papel of ["admin", "manager", "agent"] as const) {
      // O atendente pega a conversa sem dono, na Fila; os outros, a que já é deles.
      const aba = papel === "agent" ? "Fila" : "Minhas";

      test(`${papel}: atende uma conversa até a confirmação de Fechar, e nada é gravado pelo guia`, async ({ page, context }) => {
        const pessoa = await criarPessoa(papel);
        await criarConversa(pessoa, aba === "Fila");
        const antes = await atendimentoDa(pessoa);
        await medirGestos(context);
        const rede = ouvirRede(page);
        const gravacoes = ouvirGravacoes(page);
        await entrar(page, pessoa);
        await abrirTela(page, INBOX);
        const foto = (n: string): Promise<void> => capturar(page, `inbox-${tela.width}-${papel}-${n}`);
        await expect(page.locator(CONVITE)).toBeVisible();
        await foto("0-convite");
        await page.locator(BOTAO).click();
        await expect(page.locator(`[data-ag-lista] [data-ag-roteiro="${ATENDER}"]`)).toBeVisible();
        await foto("0-lista");
        await page.locator(`[data-ag-lista] [data-ag-roteiro="${ATENDER}"]`).click();

        await esperarPasso(page, "Etapa 1 de 4", "lista-de-conversas");
        // Parado por 3 s: se o guia clicasse, uma conversa abriria aqui.
        await page.waitForTimeout(3_000);
        await esperarPasso(page, "Etapa 1 de 4", "lista-de-conversas");
        await page.getByRole("tab", { name: new RegExp(`^${aba}`) }).click();
        await expect(page.getByText("Contato da prova").first()).toBeVisible();
        await abasLivres(page);
        await foto("1");
        await page.getByText("Contato da prova").first().click();
        await esperarCartao(page, "Etapa 2 de 4", "conversa-aberta", "Clique em Nota interna");
        await livre(page);
        await expect(page.getByTestId("acao-assumir")).toHaveCount(aba === "Fila" ? 1 : 0);
        await foto("2");
        await page.locator(alvo("modo-nota-interna")).click();
        await esperarCartao(page, "Etapa 3 de 4", "conversa-aberta", "clique em Responder");
        await livre(page);
        await foto("3");
        await page.locator(alvo("modo-responder")).click();
        await esperarPasso(page, "Etapa 4 de 4", "fechar-conversa");
        await livre(page);
        await foto("4");
        await page.locator(alvo("fechar-conversa")).click();
        await expect(page.getByRole("alertdialog")).toBeVisible();
        await expect(page.locator(BARRA)).toContainText("Roteiro concluído");
        await esperarLimpo(page, 1_000);
        await foto("5-fim");
        await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
        await expect(page.getByRole("alertdialog")).toHaveCount(0);

        expect(await gestosPorCodigo(page)).toEqual([]);
        expect(rede.recusas).toEqual([]);
        expect(await atendimentoDa(pessoa)).toEqual(antes);

        // Os mesmos gestos na mesma tela sem o guia: os pedidos de gravação são os mesmos, nenhum a mais.
        const outra = await criarPessoa(papel);
        await criarConversa(outra, aba === "Fila");
        const aba2 = await (await context.browser()!.newContext({ viewport: tela, locale: "pt-BR", serviceWorkers: "block" })).newPage();
        const semGuia = ouvirGravacoes(aba2);
        await entrar(aba2, outra, SEM_GUIA);
        await aba2.goto(`${SEM_GUIA}${INBOX}`);
        await abrirConversa(aba2, aba);
        await aba2.getByRole("button", { name: "Nota interna" }).click();
        await aba2.getByRole("button", { name: "Responder", exact: true }).click();
        await aba2.getByTestId("acao-fechar").click();
        await aba2.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
        await aba2.waitForTimeout(1_000);
        await expect(aba2.locator("[data-ag-guia]")).toHaveCount(0);
        await aba2.context().close();
        expect([...new Set(gravacoes)].sort()).toEqual([...new Set(semGuia)].sort());
      });

      test(`${papel}: cria e usa respostas rápidas, de uma tela para a outra, sem salvar nem enviar`, async ({ page, context }) => {
        const pessoa = await criarPessoa(papel);
        await criarConversa(pessoa, aba === "Fila");
        const antes = await atendimentoDa(pessoa);
        await medirGestos(context);
        const rede = ouvirRede(page);
        const gravacoes = ouvirGravacoes(page);
        await entrar(page, pessoa);
        await abrirTela(page, RESPOSTAS);
        const foto = (n: string): Promise<void> => capturar(page, `respostas-${tela.width}-${papel}-${n}`);
        await expect(page.locator(CONVITE)).toBeVisible();
        await foto("0-convite");
        await escolher(page, RESPOSTAS_RAPIDAS);
        await esperarPasso(page, "Etapa 1 de 5", "nova-resposta-rapida");
        await foto("1");
        await page.locator(alvo("nova-resposta-rapida")).click();
        await esperarCartao(page, "Etapa 2 de 5", "dialogo-resposta-rapida", "use Cancelar");
        await foto("2");
        // O formulário continua aberto e utilizável com o guia por cima.
        await page.getByLabel("Título").fill("Rascunho da prova");
        await expect(page.locator(BARRA)).toContainText("Etapa 2 de 5");
        await page.getByRole("dialog").getByRole("button", { name: "Cancelar" }).click();
        await esperarCartao(page, "Etapa 3 de 5", "lista-de-respostas", "abra o Inbox no menu");
        await foto("3");
        await irAoInbox(page);
        await esperarPasso(page, "Etapa 4 de 5", "lista-de-conversas");
        await page.getByRole("tab", { name: new RegExp(`^${aba}`) }).click();
        await expect(page.getByText("Contato da prova").first()).toBeVisible();
        await abasLivres(page);
        await foto("4");
        await page.getByText("Contato da prova").first().click();
        await esperarCartao(page, "Etapa 5 de 5", "conversa-aberta", "digite / (barra)");
        await livre(page);
        await foto("5");
        await page.getByTestId("composer").getByRole("textbox", { name: "Mensagem" }).pressSequentially("/");
        await expect(page.getByRole("listbox")).toBeVisible();
        await expect(page.locator(BARRA)).toContainText("Roteiro concluído");
        await esperarLimpo(page, 1_000);
        await foto("6-fim");

        expect(await gestosPorCodigo(page)).toEqual([]);
        expect(rede.recusas).toEqual([]);
        expect(gravacoes.filter((g) => /template|messages|notes|claim|close/.test(g))).toEqual([]);
        expect(await atendimentoDa(pessoa)).toEqual(antes);
      });
    }

    test("lista por tela: em cada uma, o roteiro dela; com três na lista, trocar de tela e voltar traz o passo (E4)", async ({ page }) => {
      const pessoa = await criarPessoa("manager");
      await criarConversa(pessoa);
      await entrar(page, pessoa);
      const nomes = (): Promise<(string | null)[]> => page.locator("[data-ag-lista] [data-ag-roteiro]").evaluateAll((itens) => itens.map((i) => i.getAttribute("data-ag-roteiro")));
      await abrirTela(page, RESPOSTAS);
      await page.locator(BOTAO).click();
      await expect.poll(nomes).toContain(RESPOSTAS_RAPIDAS);
      expect((await nomes())[0]).toBe(RESPOSTAS_RAPIDAS);
      expect([...(await nomes())].sort()).toEqual([NOVO_FLUXO, ATENDER, RESPOSTAS_RAPIDAS].sort());
      expect(await nomes()).not.toContain(LER_FILA);
      await capturar(page, `lista-${tela.width}-respostas`);
      await page.locator(`[data-ag-lista] [data-ag-roteiro="${RESPOSTAS_RAPIDAS}"]`).click();
      await esperarPasso(page, "Etapa 1 de 5", "nova-resposta-rapida");

      await page.locator('a[href="/app/agenda"]:visible').first().click();
      await page.waitForURL("**/app/agenda**");
      await expect(page.locator(CARTAO)).toContainText("volte para a tela Respostas rápidas");
      await expect(page.locator("[data-ag-destaque]")).toHaveCount(0);
      await capturar(page, `e4-${tela.width}-fora`);
      await page.goBack();
      await esperarPasso(page, "Etapa 1 de 5", "nova-resposta-rapida");

      // Para o Inbox, que publica os controles dele logo depois de abrir: o aviso tem de chegar do mesmo jeito.
      await irAoInbox(page);
      await expect(page.locator(CARTAO)).toContainText("volte para a tela Respostas rápidas", { timeout: 5_000 });
      await expect(page.locator("[data-ag-destaque]")).toHaveCount(0);
      // Com um roteiro em curso, o convite do Inbox não aparece por cima dele.
      await expect(page.locator(CONVITE)).toBeHidden();
      await expect(page.locator(BARRA)).toContainText("Etapa 1 de 5");
      await capturar(page, `e4-${tela.width}-fora-inbox`);
      await page.goBack();
      await esperarPasso(page, "Etapa 1 de 5", "nova-resposta-rapida");
    });

    test("com o aviso na tela e ela mudando 20 vezes, o cartão não pisca nem é anunciado de novo; Pausar, voltar e Parar valem", async ({ page }) => {
      const pessoa = await criarPessoa("manager");
      await criarConversa(pessoa);
      const leituras = await ouvirAvisos(page);
      await entrar(page, pessoa);
      await abrirTela(page, RESPOSTAS);
      await escolher(page, RESPOSTAS_RAPIDAS);
      await esperarPasso(page, "Etapa 1 de 5", "nova-resposta-rapida");
      await irAoInbox(page);
      const aviso = page.locator(CARTAO);
      await expect(aviso).toContainText("volte para a tela Respostas rápidas", { timeout: 5_000 });
      await abrirConversa(page, "Minhas");
      await leituras.assentar();

      await vigiarCartao(page);
      const antes = leituras.avisos.size;
      await mudarATela(page, 10);
      await leituras.assentar();
      // O serviço repetiu o aviso em cada uma das revisões, e nada disso chegou aos olhos nem ao leitor de tela.
      expect(leituras.avisos.size - antes).toBeGreaterThanOrEqual(20);
      expect(await oQueMudou(page)).toEqual({ mudancas: [], quadrosSemCartao: 0 });

      await page.locator(PAUSAR).click();
      const naPausa = leituras.avisos.size;
      await mudarATela(page, 2);
      await leituras.assentar();
      expect(leituras.avisos.size).toBe(naPausa);
      expect(await oQueMudou(page)).toEqual({ mudancas: [], quadrosSemCartao: 0 });
      await page.locator(PAUSAR).click();
      await expect(aviso).toContainText("volte para a tela Respostas rápidas");
      await mudarATela(page, 2);

      for (let i = 0; i < 5 && page.url().includes(INBOX); i += 1) await page.goBack();
      await page.waitForURL(`**${RESPOSTAS}**`);
      await esperarPasso(page, "Etapa 1 de 5", "nova-resposta-rapida");
      // Controle: a mesma vigia enxerga o cartão quando ele muda de verdade.
      expect((await oQueMudou(page)).mudancas.length).toBeGreaterThan(0);

      await irAoInbox(page);
      await expect(aviso).toContainText("volte para a tela Respostas rápidas", { timeout: 5_000 });
      await abrirConversa(page, "Minhas");
      await page.locator(PARAR).click();
      await mudarATela(page, 3);
      await esperarLimpo(page, 3_000);
      await expect(page.locator(BARRA)).toContainText("Guia parado");
    });

    test("conversa fechada no meio: diz para voltar a ela; abrir de novo traz o passo (E10); Parar limpa", async ({ page }) => {
      const pessoa = await criarPessoa("manager");
      const conversa = await criarConversa(pessoa);
      await entrar(page, pessoa);
      await abrirTela(page, `${INBOX}?id=${conversa}`);
      // Com a conversa já aberta, a etapa 1 nasce cumprida.
      await escolher(page, ATENDER);
      await esperarCartao(page, "Etapa 2 de 4", "conversa-aberta", "Clique em Nota interna");
      if (tela.width < 768) await page.getByRole("button", { name: "Conversas", exact: true }).click();
      else await irAoInbox(page); // sem recarregar: recarregar encerra a sessão do guia (SV4)
      await expect(page.locator(CARTAO)).toContainText("volte para: a conversa");
      await expect(page.locator("[data-ag-destaque]")).toHaveCount(0);
      await capturar(page, `e10-${tela.width}-conversa-fechada`);
      await abrirConversa(page, "Minhas");
      await esperarCartao(page, "Etapa 2 de 4", "conversa-aberta", "Clique em Nota interna");

      await page.locator(PARAR).click();
      await expect(page.locator(BARRA)).toContainText("Guia parado");
      await page.locator(alvo("modo-nota-interna")).click();
      await esperarLimpo(page, 5_000);
      // Parado um, o outro da lista começa normalmente.
      await escolher(page, RESPOSTAS_RAPIDAS);
      await expect(page.locator(CARTAO)).toContainText("volte para a tela Respostas rápidas");
    });

    test("com o convite na tela, o campo de escrever e o menu continuam livres", async ({ page }) => {
      const pessoa = await criarPessoa("agent");
      const conversa = await criarConversa(pessoa);
      await entrar(page, pessoa);
      await abrirTela(page, `${INBOX}?id=${conversa}`);
      await expect(page.locator(CONVITE)).toBeVisible();
      await expect(page.getByTestId("composer")).toBeVisible();
      await livre(page);
      await capturar(page, `convite-${tela.width}-conversa`);
      await page.getByRole("button", { name: "Agora não" }).click();
      await expect(page.locator(CONVITE)).toBeHidden();
    });
  });
}
