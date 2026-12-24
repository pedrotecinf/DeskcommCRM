// [asioguide] Provas das rodadas 3 e 5 na tela real de Follow-ups, com o começo pela lista: os três papéis, 1440 e
// 390 px, claro e escuro, Parar, menu do celular, troca de aba e de empresa, teclado.
import { expect, test, type Page } from "../e2e/helpers/test";
import {
  BARRA, BOTAO, CARTAO, FOLLOW_UPS, LER_FILA, NOVO_FLUXO, PARAR, PAUSAR, PONTE, SERVICO, TELAS, abrirFollowUps, alvo, capturar, criarConversa, criarPessoa,
  entrar, escolher, esperarLimpo, esperarPasso, fluxosDa, gestosPorCodigo, medirGestos, ouvirRede, quadros,
} from "./apoio";

for (const tela of TELAS) {
  test.describe(`${tela.width} px`, () => {
    test.use({ viewport: tela });

    for (const papel of ["admin", "manager"] as const) {
      test(`${papel}: abre, escolhe, faz os três passos e fecha, sem ação do guia`, async ({ page, context }) => {
        const pessoa = await criarPessoa(papel);
        await medirGestos(context);
        const rede = ouvirRede(page);
        await entrar(page, pessoa);
        await abrirFollowUps(page);
        const nome = `${tela.width}-claro-${papel}`;

        // Abrir mostra só o botão e o convite (E1 e E2).
        await expect(page.locator("[data-ag-convite]")).toBeVisible();
        await expect(page.locator(BARRA)).toBeHidden();
        await expect(page.locator("[data-ag-destaque]")).toHaveCount(0);
        if (papel === "admin") await capturar(page, `${nome}-0-convite`);
        await page.locator(BOTAO).click();
        // O desta tela e os dois do atendimento, que começam em outras.
        await expect(page.locator("[data-ag-lista] [data-ag-roteiro]")).toHaveCount(3);
        if (papel === "admin") await capturar(page, `${nome}-0-lista`);
        await page.locator(`[data-ag-lista] [data-ag-roteiro="${NOVO_FLUXO}"]`).click();

        await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
        // Parado por 3 s: se o guia clicasse, a aba mudaria aqui.
        await page.waitForTimeout(3_000);
        await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
        if (papel === "admin") await capturar(page, `${nome}-1`);
        await page.locator(alvo("aba-fila")).click();
        await esperarPasso(page, "Etapa 2 de 3", "aba-fluxos");
        if (papel === "admin") await capturar(page, `${nome}-2`);
        await page.locator(alvo("aba-fluxos")).click();
        await esperarPasso(page, "Etapa 3 de 3", "novo-fluxo");
        if (papel === "admin") await capturar(page, `${nome}-3`);
        await page.locator(alvo("novo-fluxo")).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await expect(page.locator(BARRA)).toContainText("Roteiro concluído");
        await esperarLimpo(page, 1_000);
        if (papel === "admin") await capturar(page, `${nome}-4-fim`);
        await page.getByRole("button", { name: "Cancelar" }).click();
        await page.locator('[data-ag-acao="fechar"]').click();
        await expect(page.locator(BARRA)).toBeHidden();
        await expect(page.locator(BOTAO)).toBeVisible();

        expect(await gestosPorCodigo(page)).toEqual([]);
        expect(rede.escritas).toEqual([]);
        expect(rede.recusas).toEqual([]);
        expect(await fluxosDa(pessoa)).toBe(0);
        expect(new URL(page.url()).pathname).toBe(FOLLOW_UPS);
      });
    }

    test("atendente: só o roteiro de leitura, de um passo", async ({ page, context }) => {
      await medirGestos(context);
      await entrar(page, await criarPessoa("agent"));
      await abrirFollowUps(page);
      await page.locator(BOTAO).click();
      expect(await page.locator("[data-ag-roteiro]").evaluateAll((itens) => itens.map((i) => i.getAttribute("data-ag-roteiro")))).toContain(LER_FILA);
      await expect(page.locator(`[data-ag-roteiro="${NOVO_FLUXO}"]`)).toHaveCount(0);
      await page.locator(`[data-ag-lista] [data-ag-roteiro="${LER_FILA}"]`).click();
      await esperarPasso(page, "Etapa 1 de 1", "aba-fila");
      await page.locator(alvo("aba-fila")).click();
      await expect(page.locator(BARRA)).toContainText("Roteiro concluído");
      expect(await gestosPorCodigo(page)).toEqual([]);
    });

    test("tema escuro: os três passos continuam legíveis", async ({ page }) => {
      await page.addInitScript(() => window.localStorage.setItem("deskcomm-theme", "dark"));
      await entrar(page, await criarPessoa("manager"));
      await abrirFollowUps(page);
      await escolher(page);
      await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
      const fundo = await page.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? []);
      expect(Math.max(...fundo), `fundo ${fundo.join()}`).toBeLessThan(90);
      await page.waitForTimeout(600);
      await capturar(page, `${tela.width}-escuro-1`);
      await page.locator(alvo("aba-fila")).click();
      await esperarPasso(page, "Etapa 2 de 3", "aba-fluxos");
      await capturar(page, `${tela.width}-escuro-2`);
    });

    // `rede muda`: o serviço nunca responde e o navegador não percebe. `offline`: o navegador avisa a queda.
    for (const rede of ["com rede", "com a rede muda", "offline"]) {
      test(`Parar ${rede}: limpa na hora e nada volta em 10 s`, async ({ page, context }) => {
        await entrar(page, await criarPessoa("manager"));
        await abrirFollowUps(page);
        await escolher(page);
        await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
        if (rede === "com a rede muda") await page.route(`${SERVICO}/**`, () => undefined);
        // Controle: até o clique, o mesmo medidor vê as marcas em todos os quadros.
        const antes = await quadros(page, 300);
        expect(antes.comMarca).toBe(antes.quadros);
        if (rede === "offline") await context.setOffline(true);
        await page.locator(PARAR).click();
        await esperarLimpo(page, 10_000);
        await expect(page.locator(BARRA)).toContainText("Guia parado");
        await context.setOffline(false);
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await page.locator(alvo("aba-fila")).click();
        await esperarLimpo(page, 3_000);
        if (rede === "com rede") await capturar(page, `${tela.width}-claro-parado`);
        await escolher(page);
        await expect(page.locator(CARTAO)).toBeVisible();
      });
    }

    test("os botões do guia não tampam o fim da página nem o menu do celular", async ({ page }) => {
      await entrar(page, await criarPessoa("manager"));
      await abrirFollowUps(page);
      await escolher(page);
      await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
      // A folga publicada pelo SDK chega ao fim do conteúdo, e o último botão fica acima da barra.
      const folga = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("main")!, "::after").height));
      expect(folga).toBeGreaterThan(40);
      const sobra = await page.evaluate(() => {
        const main = document.querySelector("main")!;
        main.scrollTo(0, main.scrollHeight);
        window.scrollTo(0, document.documentElement.scrollHeight);
        const barra = document.querySelector("[data-ag-guia]")!.shadowRoot!.querySelector("[data-ag-barra]")!.getBoundingClientRect();
        const ultimo = [...main.querySelectorAll("button, a")].map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0).at(-1)!;
        return { livre: ultimo.bottom <= barra.top || ultimo.right <= barra.left, fundo: innerHeight - barra.bottom };
      });
      expect(sobra.livre).toBe(true);
      if (tela.width > 768) return;
      const menu = page.locator("[data-barra-inferior]");
      await expect(menu).toBeVisible();
      const itens = await menu.locator("a, button").all();
      expect(itens.length).toBeGreaterThan(2);
      for (const item of itens) {
        const livres = await item.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return [[0.5, 0.5], [0.15, 0.2], [0.85, 0.2], [0.15, 0.8], [0.85, 0.8]].filter(([x = 0, y = 0]) => el.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))).length;
        });
        expect(livres).toBe(5);
      }
      await menu.locator('a[href="/app/inbox"]').click();
      await page.waitForURL("**/app/inbox**");
      // Em outra tela o guia não aponta: diz para onde voltar (E4).
      await expect(page.locator(CARTAO)).toContainText("Follow-ups");
      await expect(page.locator("[data-ag-destaque]")).toHaveCount(0);
      await capturar(page, "390-claro-outra-tela");
    });
  });
}

test("aba errada: some a marca e o cartão diz para onde voltar; voltar traz o passo (E10)", async ({ page }) => {
  await entrar(page, await criarPessoa("manager"));
  await abrirFollowUps(page);
  // Com a Fila já aberta, o passo 1 nasce cumprido: o roteiro segue do 2.
  await page.locator(alvo("aba-fila")).click();
  await escolher(page);
  await esperarPasso(page, "Etapa 2 de 3", "aba-fluxos");
  await page.locator(alvo("aba-fluxos")).click();
  await esperarPasso(page, "Etapa 3 de 3", "novo-fluxo");
  await page.locator(alvo("aba-fila")).click();
  await expect(page.locator(CARTAO)).toContainText("aba Fluxos");
  await expect(page.locator("[data-ag-destaque]")).toHaveCount(0);
  await capturar(page, "1440-claro-aba-errada");
  await page.locator(alvo("aba-fluxos")).click();
  await esperarPasso(page, "Etapa 3 de 3", "novo-fluxo");
});

test("aba do navegador escondida apaga as marcas, e a volta reaponta; pausado não desenha", async ({ page }) => {
  await entrar(page, await criarPessoa("manager"));
  await abrirFollowUps(page);
  await escolher(page);
  await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
  // O Chromium sem tela não esconde a página de verdade: o estado e o evento são simulados.
  const esconder = (escondida: boolean) =>
    page.evaluate((e) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (e ? "hidden" : "visible") });
      Object.defineProperty(document, "hidden", { configurable: true, get: () => e });
      document.dispatchEvent(new Event("visibilitychange"));
    }, escondida);
  await esconder(true);
  await expect(page.locator("[data-ag-destaque]")).toHaveCount(0);
  await esconder(false);
  await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
  await page.locator(PAUSAR).click();
  await expect(page.locator(BARRA)).toContainText("Pausado");
  await esconder(true);
  await esconder(false);
  await page.waitForTimeout(500);
  await esperarLimpo(page, 2_000);
});

test("trocar de empresa encerra a sessão de uma e começa a da outra do zero", async ({ page }) => {
  const pessoa = await criarPessoa("manager", 2);
  const rede = ouvirRede(page);
  await entrar(page, pessoa);
  await abrirFollowUps(page);
  const seletor = page.getByTestId("tenant-switcher");
  const atual = (await seletor.innerText()).includes(pessoa.orgs[0]!.nome) ? 0 : 1;
  const outra = pessoa.orgs[1 - atual]!;
  await escolher(page);
  await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
  await page.locator(alvo("aba-fila")).click();
  await esperarPasso(page, "Etapa 2 de 3", "aba-fluxos");
  const antiga = rede.eventos.at(-1)!.pedido;

  await seletor.click();
  await page.getByTestId(`tenant-switcher-item-${outra.id}`).click();
  await expect(seletor).toContainText(outra.nome, { timeout: 30_000 });
  await page.goto(FOLLOW_UPS);
  // Pessoa nova nesta empresa: só o convite, nada do roteiro que estava em curso na outra.
  await expect(page.locator("[data-ag-convite]")).toBeVisible();
  await expect(page.locator(BARRA)).toBeHidden();
  await escolher(page);
  await esperarPasso(page, "Etapa 1 de 3", "aba-fila");

  // O último evento da sessão antiga, reenviado com a credencial dela, não vale mais.
  await expect
    .poll(async () => (await page.request.post(`${SERVICO}/transporte`, { headers: await antiga.allHeaders(), data: antiga.postData() ?? "" })).status())
    .toBe(401);
});

test("só com teclado e movimento reduzido, em 390 px: escolhe, percorre e Escape para", async ({ page, context }) => {
  await medirGestos(context);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await entrar(page, await criarPessoa("manager"));
  await abrirFollowUps(page);
  const irAte = async (atributo: string): Promise<void> => {
    for (let i = 0; i < 80; i += 1) {
      const aqui = await page.evaluate(() => {
        const el = document.querySelector("[data-ag-guia]")?.shadowRoot?.activeElement ?? document.activeElement;
        return ["data-ag-roteiro", "data-ag-alvo", "data-ag-botao"].map((a) => (el?.hasAttribute(a) ? `${a}=${el.getAttribute(a) ?? ""}` : "")).join("");
      });
      if (aqui.includes(atributo)) return;
      await page.keyboard.press("Tab");
    }
    throw new Error(`Tab não chega em ${atributo}`);
  };
  await irAte("data-ag-botao");
  await page.keyboard.press("Enter");
  await irAte(NOVO_FLUXO);
  await page.keyboard.press("Enter");
  await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
  // As abas do produto são um grupo só no Tab; dentro dele andam as setas.
  await irAte("aba-fluxos");
  await page.keyboard.press("ArrowRight");
  await esperarPasso(page, "Etapa 2 de 3", "aba-fluxos");
  await page.keyboard.press("ArrowLeft");
  await esperarPasso(page, "Etapa 3 de 3", "novo-fluxo");
  await page.keyboard.press("Escape");
  await esperarLimpo(page, 2_000);
  await expect(page.locator(BARRA)).toContainText("Guia parado");
  expect(await gestosPorCodigo(page)).toEqual([]);
});

test("viewer: a ponte recusa, e não há botão nem pedido ao serviço", async ({ page }) => {
  const rede = ouvirRede(page);
  await entrar(page, await criarPessoa("viewer"));
  await page.goto(FOLLOW_UPS);
  await page.waitForTimeout(3_000);
  await expect(page.locator("[data-ag-guia]")).toHaveCount(0);
  expect(rede.servico).toEqual([]);
  expect((await page.request.post(PONTE, { headers: { origin: "http://localhost:3120" } })).status()).toBe(403);
});

for (const tela of TELAS) {
  test.describe(`numa conversa do Inbox, em ${tela.width} px`, () => {
    test.use({ viewport: tela });
    const VARIAS_LINHAS = Array.from({ length: 12 }, (_, i) => `Linha ${i + 1} da resposta`).join("\n");

    /**
     * O que está errado com o guia agora: retângulo de peça que encosta em algum controle do campo de escrever,
     * controle com o centro coberto, ou peça que não cabe inteira na tela. Vazio é o certo.
     */
    const problemas = (page: Page): Promise<string[]> =>
      page.evaluate(() => {
        const raiz = document.querySelector("[data-ag-guia]")?.shadowRoot;
        const composer = document.querySelector('[data-testid="composer"]');
        const caixas = (onde: ParentNode | null | undefined, quais: string) =>
          [...(onde?.querySelectorAll(quais) ?? [])].map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 0 && r.height > 0);
        const pecas = caixas(raiz, "[data-ag-barra], [data-ag-botao], [data-ag-cartao], [data-ag-lista]");
        const controles = caixas(composer, "textarea, button, input, select, a, [role=button]");
        const nome = (el: Element): string => el.getAttribute("aria-label") ?? (el.textContent?.trim() || el.tagName);
        const erros: string[] = [];
        if (pecas.length === 0) erros.push("nenhuma peça do guia na tela");
        if (composer && controles.length < 4) erros.push("campo de escrever sem controles");
        for (const { el, r } of controles) {
          for (const p of pecas) {
            const largura = Math.min(r.right, p.r.right) - Math.max(r.left, p.r.left);
            const altura = Math.min(r.bottom, p.r.bottom) - Math.max(r.top, p.r.top);
            if (largura > 0 && altura > 0) erros.push(`${nome(p.el)} sobre ${nome(el)}`);
          }
          if (document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.hasAttribute("data-ag-guia")) erros.push(`centro coberto: ${nome(el)}`);
        }
        for (const { el, r } of pecas) {
          if (r.top < 0 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) erros.push(`fora da tela: ${nome(el)}`);
        }
        const cartao = pecas.find((p) => p.el.matches("[data-ag-cartao]"));
        const barra = pecas.find((p) => p.el.matches("[data-ag-barra]"));
        if (cartao && barra && cartao.r.bottom > barra.r.top) erros.push("cartão sobre a barra");
        return erros;
      });
    const livre = async (page: Page): Promise<void> => {
      await expect.poll(() => problemas(page), { timeout: 5_000 }).toEqual([]);
      // E continua assim, com tudo assentado.
      await page.waitForTimeout(500);
      expect(await problemas(page)).toEqual([]);
    };
    /** Distância do botão Guia até o fundo da janela. */
    const altura = (page: Page): Promise<number> => page.locator(BOTAO).evaluate((el) => Math.round(innerHeight - el.getBoundingClientRect().bottom));
    /** Do topo do campo de escrever até o botão Guia: não muda, tenha o campo o tamanho que tiver. */
    const folga = async (page: Page): Promise<number> =>
      (await altura(page)) - (await page.getByTestId("composer").evaluate((el) => Math.round(innerHeight - el.getBoundingClientRect().top)));
    const conversaNova = async (page: Page): Promise<string> => {
      const pessoa = await criarPessoa("manager");
      const conversa = await criarConversa(pessoa);
      await entrar(page, pessoa);
      return `/app/inbox/${conversa}`;
    };
    const abrirConversa = async (page: Page): Promise<void> => {
      await page.goto(await conversaNova(page));
      await expect(page.getByTestId("composer")).toBeVisible();
      await expect(page.locator(BOTAO)).toBeVisible();
    };
    const comRoteiro = async (page: Page): Promise<void> => {
      await escolher(page);
      await expect(page.locator(CARTAO)).toContainText("Follow-ups");
    };

    test("o botão Guia e a lista aberta não tampam nada do campo de escrever", async ({ page }) => {
      await abrirConversa(page);
      await livre(page);
      await capturar(page, `${tela.width}-claro-inbox-botao`);
      await page.locator(BOTAO).click();
      await expect(page.locator("[data-ag-lista]")).toBeVisible();
      await livre(page);
      await capturar(page, `${tela.width}-claro-inbox-lista`);
    });

    test("a barra e o cartão, com um roteiro em curso e depois parado, não tampam nada", async ({ page }) => {
      await abrirConversa(page);
      await comRoteiro(page);
      await livre(page);
      await capturar(page, `${tela.width}-claro-inbox-barra`);
      await page.locator(PARAR).click();
      await expect(page.locator(BARRA)).toContainText("Guia parado");
      await livre(page);
      await capturar(page, `${tela.width}-claro-inbox-parado`);
    });

    test("o campo cresce com o texto, e a barra e o cartão sobem e descem com ele", async ({ page }) => {
      await abrirConversa(page);
      await comRoteiro(page);
      await livre(page);
      const antes = await altura(page);
      const distancia = await folga(page);
      expect(distancia).toBeGreaterThan(0);
      const campo = page.getByTestId("composer").locator("textarea");
      await campo.fill(VARIAS_LINHAS);
      await expect.poll(() => altura(page)).toBeGreaterThan(antes + 60);
      await livre(page);
      expect(await folga(page)).toBe(distancia);
      const crescido = await altura(page);
      await capturar(page, `${tela.width}-claro-inbox-varias-linhas`);
      // Com a página rolada até o fim o campo sobe, e o guia vai junto.
      await page.evaluate(() => document.querySelector("main")?.scrollTo(0, 99_999));
      await livre(page);
      await page.evaluate(() => document.querySelector("main")?.scrollTo(0, 0));
      await page.locator(BOTAO).click();
      await expect(page.locator("[data-ag-lista]")).toBeVisible();
      await livre(page);
      await campo.fill("");
      // O campo vazio não volta ao tamanho exato de antes (o texto de exemplo quebra linha em 390 px): vale a folga.
      await expect.poll(() => altura(page)).toBeLessThan(crescido - 60);
      await livre(page);
      expect(await folga(page)).toBe(distancia);
    });

    test("chegar à conversa com o roteiro em curso e sair dela devolve a barra ao lugar", async ({ page }) => {
      const conversa = (await conversaNova(page)).split("/").pop() ?? "";
      await abrirFollowUps(page);
      await escolher(page);
      await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
      const normal = await altura(page);
      const barra = page.locator(BARRA);

      // Pela navegação do produto, sem recarregar: o roteiro é o mesmo e segue em curso.
      await page.locator('a[href="/app/inbox"]:visible').first().click();
      await page.waitForURL("**/app/inbox**");
      await page.getByRole("tab", { name: /^Minhas/ }).click();
      await page.getByText("Contato da prova").first().click();
      await page.waitForURL((url) => url.href.includes(conversa));
      await expect(page.getByTestId("composer")).toBeVisible();
      await expect(barra).toBeVisible();
      await expect(page.locator(CARTAO)).toContainText("Follow-ups");
      await livre(page);
      expect(await altura(page)).toBeGreaterThan(normal + 20);
      await capturar(page, `${tela.width}-claro-inbox-em-curso`);

      // Voltar do navegador, tela a tela, até Follow-ups.
      for (let i = 0; i < 5 && page.url().includes("/app/inbox"); i += 1) await page.goBack();
      await page.waitForURL("**/app/ai/followups**");
      await expect(page.getByTestId("composer")).toHaveCount(0);
      await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
      await expect.poll(() => altura(page)).toBe(normal);
      expect(await page.evaluate(() => document.documentElement.style.getPropertyValue("--asioguide-composer"))).toBe("");
      await capturar(page, `${tela.width}-claro-inbox-de-volta`);
    });
  });
}
