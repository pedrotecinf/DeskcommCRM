// [asioguide] Perguntar ao guia na tela real: a caixa no painel do botão Guia, com o serviço de verdade e um modelo falso
// (nenhuma chamada sai desta máquina). Cada pessoa é de uma empresa nova, e o teto é definido como na operação.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Locator, type Page } from "../e2e/helpers/test";
import {
  ATENDER, BARRA, BOTAO, CARTAO, FOLLOW_UPS, INBOX, PARAR, SERVICO, atendimentoDa, capturar, criarConversa, criarPessoa, entrar, escolher, esperarPasso, ouvirGravacoes, ouvirRede,
  type Papel, type Pessoa,
} from "../e2e-guia/apoio";

const LISTA = "[data-ag-lista]";
const CAIXA = "[data-ag-pergunta]";
const RESULTADO = `${CAIXA} .resultado`;
const DUVIDA = "como eu encerro um atendimento?";
const PAPEIS = ["admin", "manager", "agent"] as const;
// No celular o ponteiro é o dedo: abrir o painel não chama o teclado.
const TELAS = [
  { viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false },
  { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
];

interface Trecho { id: string; titulo: string; texto: string; papeis: Papel[] }
const MATERIAL = (JSON.parse(readFileSync(join(process.env.GUIA_MATERIAL ?? "", "deskcomm.json"), "utf8")) as { trechos: Trecho[] }).trechos;

function definirTeto(pessoa: Pessoa, valor = "50"): void {
  execFileSync(process.env.GUIA_ADMINISTRACAO ?? "", ["-m", "asioguide.administracao", "definir-teto", process.env.ASIOGUIDE_INSTALACAO_ID ?? "", "--empresa", pessoa.orgs[0]!.id, "--valor", valor]);
}
async function comTeto(papel: Papel, valor?: string): Promise<Pessoa> {
  const pessoa = await criarPessoa(papel);
  definirTeto(pessoa, valor);
  return pessoa;
}
/** Uma conversa aberta no Inbox, com o campo de escrever do produto na tela. */
async function abrirConversa(page: Page, pessoa: Pessoa): Promise<void> {
  const conversa = await criarConversa(pessoa);
  await entrar(page, pessoa);
  await page.goto(`${INBOX}/${conversa}`);
  await expect(page.getByTestId("composer")).toBeVisible();
  await expect(page.locator(BOTAO)).toBeVisible();
}
const campo = (page: Page): Locator => page.locator(`${CAIXA} textarea`);
const situacao = (page: Page, qual: string): Promise<void> => expect(page.locator(CAIXA)).toHaveAttribute("data-ag-pergunta-situacao", qual, { timeout: 15_000 });
async function abrirPainel(page: Page): Promise<void> {
  if (!(await page.locator(LISTA).isVisible())) await page.locator(BOTAO).click();
  await expect(page.locator(CAIXA)).toBeVisible();
}
async function perguntar(page: Page, texto = DUVIDA): Promise<void> {
  await abrirPainel(page);
  await campo(page).click();
  await page.keyboard.type(texto);
  await page.keyboard.press("Enter");
}
/** Peça do guia sobre controle do campo de escrever do produto, ou fora da tela. Vazio é o certo. */
const problemas = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const raiz = document.querySelector("[data-ag-guia]")?.shadowRoot;
    const caixas = (onde: ParentNode | null | undefined, quais: string) =>
      [...(onde?.querySelectorAll(quais) ?? [])].map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 0 && r.height > 0);
    const pecas = caixas(raiz, "[data-ag-barra], [data-ag-botao], [data-ag-cartao], [data-ag-lista], [data-ag-convite]");
    const controles = caixas(document.querySelector('[data-testid="composer"]'), "textarea, button, input, select, a, [role=button]");
    const erros = [...(pecas.length === 0 ? ["sem guia na tela"] : []), ...(controles.length < 4 ? ["campo de escrever sem controles"] : [])];
    for (const { el, r } of controles) {
      for (const p of pecas) {
        if (Math.min(r.right, p.r.right) > Math.max(r.left, p.r.left) && Math.min(r.bottom, p.r.bottom) > Math.max(r.top, p.r.top)) {
          erros.push(`${p.el.textContent?.trim().slice(0, 30)} sobre ${el.getAttribute("aria-label") ?? el.textContent?.trim()}`);
        }
      }
    }
    for (const { el, r } of pecas) if (r.top < 0 || r.left < 0 || r.right > innerWidth || r.bottom > innerHeight) erros.push(`fora da tela: ${el.textContent?.trim().slice(0, 30)}`);
    // Nada dentro do painel passa da largura dele.
    const lista = raiz?.querySelector<HTMLElement>("[data-ag-lista]");
    if (lista && lista.scrollWidth > lista.clientWidth) erros.push(`painel com rolagem para o lado: ${lista.scrollWidth} em ${lista.clientWidth}`);
    return erros;
  });
const livre = async (page: Page): Promise<void> => {
  await expect.poll(() => problemas(page), { timeout: 5_000 }).toEqual([]);
};
// O mesmo modelo falso atende os planos da bateria de tarefas, que chegam sem `pergunta`.
interface Chegou { pergunta?: string; trechos: { titulo: string; texto: string }[]; cortada: boolean }
const noModelo = async (marca: string): Promise<Chegou[]> =>
  ((await (await fetch(`${process.env.GUIA_MODELO}/visto`)).json()) as Chegou[]).filter((p) => p.pergunta?.includes(marca));
/** Letras só: número a máscara do serviço poderia trocar. */
const marcaNova = (): string => Array.from({ length: 10 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");

for (const uso of TELAS) {
  const largura = uso.viewport.width;
  test.describe(`${largura} px`, () => {
    test.use(uso);

    for (const papel of PAPEIS) {
      test(`${papel}: pergunta na conversa, lê a resposta com as fontes e escolhe o roteiro sugerido`, async ({ page }) => {
        const pessoa = await comTeto(papel);
        const consola: string[] = [];
        page.on("console", (m) => consola.push(m.text()));
        const rede = ouvirRede(page);
        const gravacoes = ouvirGravacoes(page);
        await abrirConversa(page, pessoa);
        const antes = await atendimentoDa(pessoa);
        const escrever = page.getByTestId("composer").locator("textarea");
        await escrever.fill("rascunho para o cliente");
        gravacoes.length = 0;

        await abrirPainel(page);
        await livre(page);
        await perguntar(page, "mostre na tela como atender uma conversa");
        await situacao(page, "esperando");
        await livre(page);
        await situacao(page, "respondida");
        await livre(page);
        await expect(page.locator(`${RESULTADO} .fontes li`)).not.toHaveCount(0);
        await expect(page.locator(RESULTADO)).toContainText("Resposta gerada por IA. Pode ter erro");
        // Nada começou, nada foi enviado nem gravado, e o rascunho é o mesmo.
        await page.waitForTimeout(1_000);
        expect(rede.eventos.map((e) => e.tipo)).not.toContain("usuario.escolheu_roteiro");
        await expect(page.locator(BARRA)).toBeHidden();
        await expect(escrever).toHaveValue("rascunho para o cliente");
        expect(gravacoes.filter((g) => /messages|notes|claim|close|template/.test(g))).toEqual([]);
        expect(await atendimentoDa(pessoa)).toEqual(antes);
        // A pergunta e a resposta não ficam em lugar nenhum da página.
        const resposta = (await page.locator(`${RESULTADO} .resposta`).textContent())!.slice(0, 40);
        const guardado = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href, document.title, document.documentElement.outerHTML]));
        for (const texto of ["mostre na tela", resposta]) {
          expect(guardado).not.toContain(texto);
          expect(consola.join("\n")).not.toContain(texto);
        }
        // Começa só com o gesto da pessoa.
        await page.locator(`${RESULTADO} .sugestao`).click();
        await expect(page.locator(BARRA)).toBeVisible();
        expect(rede.eventos.filter((e) => e.tipo === "usuario.escolheu_roteiro")).toHaveLength(1);
        expect(rede.recusas).toEqual([]);
        await livre(page);
      });
    }

    test("não sei, falha, teto e limite: cada um com o seu texto, sem tampar o campo de escrever", async ({ page }) => {
      const pessoa = await comTeto("agent");
      await abrirConversa(page, pessoa);
      let credencial = "";
      page.on("request", (p) => {
        if (p.method() === "POST" && p.url() === `${SERVICO}/pergunta`) credencial = p.headers()["authorization"] ?? "";
      });
      await perguntar(page, "qual a escalação do flamengo?");
      await situacao(page, "nao_sei");
      await expect(page.locator(RESULTADO)).toContainText("Não achei a resposta");
      await livre(page);
      await perguntar(page, "encerrar atendimento de um jeito que não está no material");
      await expect(page.locator(RESULTADO)).toContainText("de um jeito que não está no material");
      await situacao(page, "nao_sei");
      await perguntar(page, "encerrar atendimento com o modelo fora do ar");
      await situacao(page, "indisponivel");
      await expect(page.locator(RESULTADO)).toContainText("Não consegui responder agora");
      await page.locator(CAIXA).getByRole("button", { name: "Tentar de novo" }).click();
      await situacao(page, "esperando");
      await situacao(page, "indisponivel");
      await livre(page);
      definirTeto(pessoa, "0.000100");
      await perguntar(page);
      await situacao(page, "teto_atingido");
      await expect(campo(page)).toBeHidden();
      await livre(page);
      definirTeto(pessoa);
      // Gasta o resto das 30 perguntas da hora, com a mesma credencial. O 429 é o do serviço.
      await page.reload();
      await perguntar(page);
      await situacao(page, "respondida");
      for (let i = 0; i < 40; i += 1) {
        const r = await page.request.post(`${SERVICO}/pergunta`, { headers: { authorization: credencial, origin: "http://localhost:3120" }, data: { geracao: 0, idioma: "pt-BR", texto: "qual a escalação do flamengo?" } });
        if (r.status() === 429) break;
        expect(r.status()).toBe(200);
      }
      await perguntar(page);
      await situacao(page, "limite");
      await expect(page.locator(RESULTADO)).toContainText(/Pode perguntar de novo daqui a (\d+ minutos|1 hora)/);
      await livre(page);
      // Os roteiros não dependem das perguntas.
      await page.locator(`${LISTA} [data-ag-roteiro="${ATENDER}"]`).click();
      await expect(page.locator(BARRA)).toBeVisible();
    });

    test("cancelar corta a chamada ao modelo e devolve a pergunta ao campo; a seguinte responde", async ({ page }) => {
      await abrirConversa(page, await comTeto("agent"));
      const marca = marcaNova();
      await perguntar(page, `com calma, como encerro um atendimento ${marca}`);
      await situacao(page, "esperando");
      await expect.poll(async () => (await noModelo(marca)).length).toBe(1);
      await page.locator(CAIXA).getByRole("button", { name: "Cancelar" }).click();
      await situacao(page, "livre");
      await expect(campo(page)).toHaveValue(new RegExp(marca));
      await expect.poll(async () => (await noModelo(marca))[0]?.cortada, { timeout: 3_000 }).toBe(true);
      await campo(page).fill("");
      await perguntar(page);
      await situacao(page, "respondida");
    });

    test("com roteiro em curso, perguntar não mexe no passo; Parar corta a pergunta e limpa tudo", async ({ page }) => {
      const pessoa = await comTeto("manager");
      await entrar(page, pessoa);
      await page.goto(FOLLOW_UPS);
      await escolher(page);
      await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
      const retrato = (): Promise<string> =>
        page.evaluate(() => JSON.stringify(["[data-ag-destaque]", "[data-ag-cartao]", "[data-ag-barra]"].map((s) => {
          // O cartão se afasta do painel conforme ele cresce: dele, vale o texto.
          const el = document.querySelector("[data-ag-guia]")!.shadowRoot!.querySelector(s)!;
          const r = el.getBoundingClientRect();
          return s === "[data-ag-cartao]" ? el.textContent : [el.textContent, Math.round(r.x), Math.round(r.y), Math.round(r.width)];
        })));
      // O cartão já se afasta do painel aberto, com ou sem pergunta: o retrato é com ele aberto.
      await abrirPainel(page);
      await page.waitForTimeout(800);
      const antes = await retrato();
      await perguntar(page);
      await situacao(page, "respondida");
      await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
      expect(await retrato()).toBe(antes);
      await capturar(page, `${largura}-claro-roteiro-em-curso`);
      // Escape com o painel aberto fecha o painel, e o guia segue.
      await campo(page).focus();
      await page.keyboard.press("Escape");
      await expect(page.locator(LISTA)).toBeHidden();
      await esperarPasso(page, "Etapa 1 de 3", "aba-fila");
      const marca = marcaNova();
      await perguntar(page, `com calma, como encerro um atendimento ${marca}`);
      await expect.poll(async () => (await noModelo(marca)).length).toBe(1);
      await page.locator(PARAR).click();
      await expect(page.locator(BARRA)).toContainText("Guia parado");
      await expect.poll(async () => (await noModelo(marca))[0]?.cortada, { timeout: 3_000 }).toBe(true);
      await abrirPainel(page);
      await situacao(page, "livre");
      await expect(page.locator(RESULTADO)).toBeEmpty();
      await expect(campo(page)).toHaveValue("");
      await expect(page.locator(CARTAO)).toHaveCount(0);
    });

    test("texto malicioso do modelo e da pessoa aparece como texto, e resposta comprida rola dentro do painel", async ({ page }) => {
      await abrirConversa(page, await comTeto("agent"));
      const titulo = await page.title();
      await perguntar(page, "encerrar atendimento com código <b>oi</b>");
      await situacao(page, "respondida");
      await expect(page.locator(`${RESULTADO} .resposta`)).toContainText('<img src=x onerror="document.title=');
      await expect(page.locator(RESULTADO)).toContainText("<b>oi</b>");
      expect(await page.locator(`${RESULTADO} img, ${RESULTADO} b, ${RESULTADO} a, ${RESULTADO} script`).count()).toBe(0);
      expect(await page.title()).toBe(titulo);
      await livre(page);
      await perguntar(page, "tudo o que você sabe de atendimento na inbox");
      await expect(page.locator(RESULTADO)).toContainText("tudo o que você sabe");
      await situacao(page, "respondida");
      await livre(page);
      await capturar(page, `${largura}-claro-resposta-comprida`);
    });

    for (const tema of ["claro", "escuro"] as const) {
      test(`capturas dos estados no tema ${tema}`, async ({ page }) => {
        await page.addInitScript((t) => window.localStorage.setItem("deskcomm-theme", t), tema === "escuro" ? "dark" : "light");
        const pessoa = await comTeto("agent");
        await abrirConversa(page, pessoa);
        const tirar = async (nome: string): Promise<void> => {
          await page.waitForTimeout(350);
          await livre(page);
          await capturar(page, `${largura}-${tema}-${nome}`);
        };
        await abrirPainel(page);
        await tirar("1-vazia");
        await perguntar(page, "com calma, como eu encerro um atendimento?");
        await situacao(page, "esperando");
        await tirar("2-esperando");
        await situacao(page, "respondida");
        await perguntar(page, "mostre na tela como eu atendo uma conversa");
        await expect(page.locator(`${RESULTADO} .sugestao`)).toBeVisible();
        await tirar("3-respondida");
        await perguntar(page, "qual a escalação do flamengo?");
        await situacao(page, "nao_sei");
        await tirar("4-nao-sei");
        await perguntar(page, "encerrar atendimento com o modelo fora do ar");
        await situacao(page, "indisponivel");
        await tirar("5-indisponivel");
        definirTeto(pessoa, "0.000100");
        await perguntar(page);
        await situacao(page, "teto_atingido");
        await tirar("6-teto");
        definirTeto(pessoa);
        await page.reload();
        // Só para a foto: o 429 de verdade está no teste dos estados.
        await page.route(`${SERVICO}/pergunta`, (rota) => (rota.request().method() === "POST"
          ? rota.fulfill({ status: 429, headers: { "access-control-allow-origin": "http://localhost:3120" }, json: { detail: { motivo: "limite_de_pedidos", espera: 1_500 } } })
          : rota.fallback()));
        await perguntar(page);
        await situacao(page, "limite");
        await tirar("7-limite");
      });
    }

    test("no fim da página, o painel aberto deixa o último botão ao alcance", async ({ page }) => {
      await entrar(page, await comTeto("manager"));
      await page.goto(FOLLOW_UPS);
      await abrirPainel(page);
      const visto = await page.evaluate(async () => {
        const main = document.querySelector("main")!;
        const lista = document.querySelector("[data-ag-guia]")!.shadowRoot!.querySelector("[data-ag-lista]")!;
        const botao = [...main.querySelectorAll("button, a")].filter((b) => b.getClientRects().length > 0).at(-1)!;
        main.scrollTo(0, main.scrollHeight);
        window.scrollTo(0, document.documentElement.scrollHeight);
        const noFim = botao.getBoundingClientRect();
        const painel = lista.getBoundingClientRect();
        const livre = noFim.bottom <= painel.top || noFim.right <= painel.left;
        // A folga pode levar o botão para além do topo: rolar um pouco de volta o deixa à vista, ainda livre.
        botao.scrollIntoView({ block: "start" });
        for (const el of [main, document.documentElement]) el.scrollBy(0, -80);
        const r = botao.getBoundingClientRect();
        return { livre, alcanca: botao.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) };
      });
      expect(visto).toEqual({ livre: true, alcanca: true });
    });
  });
}

test("atendente não recebe, nem faz sair para o modelo, conteúdo de gerente ou de administrador", async ({ page, browser }) => {
  const perguntas = ["como convido uma pessoa para a equipe", "como vejo o gasto da ia e o uso do mês", "como conecto um número novo de whatsapp", "como mudo o papel de alguém", "como apago a chave de api"];
  const rodar = async (aba: Page, papel: Papel): Promise<Set<string>> => {
    await entrar(aba, await comTeto(papel));
    await aba.goto(INBOX);
    const vistos = new Set<string>();
    for (const pergunta of perguntas) {
      const marca = marcaNova();
      await perguntar(aba, `tudo o que você sabe: ${pergunta} ${marca}`);
      await expect(aba.locator(RESULTADO)).toContainText(marca);
      await expect(aba.locator(CAIXA)).toHaveAttribute("data-ag-pergunta-situacao", /respondida|nao_sei/, { timeout: 15_000 });
      const chegou = (await noModelo(marca)).flatMap((p) => p.trechos);
      for (const { titulo, texto } of chegou) {
        const donos = MATERIAL.filter((t) => t.titulo === titulo && t.texto === texto);
        expect(donos.length, titulo).toBeGreaterThan(0);
        for (const dono of donos) if (!dono.papeis.includes("agent")) vistos.add(dono.id);
      }
      // O que a tela mostra como fonte saiu do que foi ao modelo.
      for (const fonte of await aba.locator(`${RESULTADO} .fontes li`).allTextContents()) expect(chegou.map((t) => t.titulo)).toContain(fonte);
    }
    return vistos;
  };
  expect([...(await rodar(page, "agent"))]).toEqual([]);
  // Controle: as mesmas perguntas, feitas por quem pode, trazem esse conteúdo.
  const outro = await browser.newContext({ baseURL: "http://localhost:3120", locale: "pt-BR", serviceWorkers: "block" });
  expect((await rodar(await outro.newPage(), "admin")).size).toBeGreaterThan(4);
  await outro.close();
});

test("só com teclado: abre no campo, escreve teclas de atalho do produto sem acioná-las, pergunta, fecha e volta ao botão", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const pessoa = await comTeto("admin");
  await abrirConversa(page, pessoa);
  await page.evaluate(() => {
    const vistas: string[] = [];
    Reflect.set(window, "__teclas", vistas);
    for (const onde of [window, document]) onde.addEventListener("keydown", (e) => { if (e instanceof KeyboardEvent && document.activeElement?.hasAttribute("data-ag-guia")) vistas.push(e.key); });
  });
  const endereco = page.url();
  const antes = await atendimentoDa(pessoa);
  const dentro = (): Promise<string> => page.evaluate(() => {
    const el = document.querySelector("[data-ag-guia]")?.shadowRoot?.activeElement;
    return el ? `${el.tagName} ${el.className} ${el.getAttributeNames().filter((n) => n.startsWith("data-ag")).join()}` : "fora";
  });
  await page.locator(BOTAO).focus();
  await page.keyboard.press("Enter");
  await expect.poll(dentro).toContain("TEXTAREA");
  await page.evaluate(() => { (Reflect.get(window, "__teclas") as string[]).length = 0; });
  await page.keyboard.type("jkercna/? gi como encerro um atendimento");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("na inbox?");
  await page.keyboard.press("Control+a");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await situacao(page, "respondida");
  await expect.poll(dentro).toContain("resultado");
  expect(await page.evaluate(() => Reflect.get(window, "__teclas"))).toEqual([]);
  expect(page.url()).toBe(endereco);
  expect(await atendimentoDa(pessoa)).toEqual(antes);
  // Nenhum atalho abriu diálogo do produto (o painel do guia fica fora desta busca).
  expect(await page.evaluate(() => document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length)).toBe(0);
  // A região viva diz a resposta a quem não vê a tela.
  await expect(page.locator("[data-ag-aviso]")).toContainText("Resposta");
  await page.keyboard.press("Tab");
  await expect.poll(dentro).toContain("TEXTAREA");
  await page.keyboard.press("Escape");
  await expect(page.locator(LISTA)).toBeHidden();
  await expect.poll(dentro).toContain("data-ag-botao");
});

test("com uma confirmação do produto aberta, a digitação vai para a pergunta, e a confirmação continua lá", async ({ page }) => {
  const pessoa = await comTeto("agent");
  await abrirConversa(page, pessoa);
  await page.getByTestId("acao-fechar").click();
  const dialogo = page.getByRole("alertdialog");
  await expect(dialogo).toBeVisible();
  const antes = await atendimentoDa(pessoa);
  await perguntar(page);
  await situacao(page, "respondida");
  await expect(page.locator(RESULTADO)).toContainText(DUVIDA);
  await expect(dialogo).toBeVisible();
  expect(await atendimentoDa(pessoa)).toEqual(antes);
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toHaveCount(0);
});

test("sessão renovada no meio da espera: a resposta chega do mesmo jeito", async ({ page }) => {
  let abertas = 0;
  await page.route(`${SERVICO}/sessao`, async (rota) => {
    if (rota.request().method() !== "POST") return rota.fallback();
    const resposta = await rota.fetch();
    const corpo = (await resposta.json()) as { expira: number; hora_servidor: number };
    abertas += 1;
    // A renovação sai 25 s depois da abertura que vale para a conversa aberta.
    corpo.expira = Math.floor(corpo.hora_servidor / 1000) + (abertas <= 2 ? 85 : 600);
    await rota.fulfill({ response: resposta, json: corpo });
  });
  await abrirConversa(page, await comTeto("agent"));
  const aoAbrir = abertas;
  await page.waitForTimeout(18_000);
  await perguntar(page, "com calma, como eu encerro um atendimento?");
  await situacao(page, "esperando");
  await expect.poll(() => abertas, { timeout: 10_000 }).toBeGreaterThan(aoAbrir);
  await situacao(page, "esperando");
  await situacao(page, "respondida");
});

test.describe("teclado do celular", () => {
  test.use(TELAS[1]!);
  test("com a área visível encolhida, o campo da pergunta fica acima do teclado", async ({ page }) => {
    await abrirConversa(page, await comTeto("agent"));
    await perguntar(page);
    await situacao(page, "respondida");
    // O navegador de teste não tem teclado virtual: a área visível é encolhida à mão, como o celular faz.
    await page.evaluate(() => {
      const vista = window.visualViewport!;
      Object.defineProperty(vista, "height", { configurable: true, value: innerHeight - 320 });
      vista.dispatchEvent(new Event("resize"));
    });
    await campo(page).click();
    await page.waitForTimeout(400);
    const caixa = (await campo(page).boundingBox())!;
    const lista = (await page.locator(LISTA).boundingBox())!;
    await capturar(page, "390-claro-teclado");
    expect(caixa.y).toBeGreaterThanOrEqual(0);
    expect(caixa.y + caixa.height).toBeLessThanOrEqual(844 - 320);
    expect(lista.y).toBeGreaterThanOrEqual(0);
  });
});
