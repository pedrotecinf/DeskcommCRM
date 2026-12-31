// [asioguide] A medida do campo de escrever: entra, cresce, sai, some da tela e é desligada. O efeito na barra e no
// cartão é provado no navegador (tests/e2e-guia).
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { acompanharComposer } from "./composer";

const publicado = () => document.documentElement.style.getPropertyValue("--asioguide-composer");
const quadro = () => new Promise((pronto) => setTimeout(pronto, 40));
let desligar = () => {};

function campo(topo: number, altura: number): HTMLElement {
  const el = document.createElement("div");
  el.dataset.testid = "composer";
  mover(el, topo, altura);
  return el;
}
function mover(el: HTMLElement, topo: number, altura: number): void {
  el.getBoundingClientRect = () => new DOMRect(0, topo, 300, altura);
}

beforeEach(() => {
  vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(800);
});
afterEach(() => {
  desligar();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

it("publica quando o campo aparece, acompanha a mudança e retira quando ele sai", async () => {
  desligar = acompanharComposer();
  await quadro();
  expect(publicado()).toBe("");
  const el = campo(700, 80);
  document.body.append(el);
  await quadro();
  expect(publicado()).toBe("100px");
  mover(el, 599.5, 180);
  window.dispatchEvent(new Event("resize"));
  await quadro();
  expect(publicado()).toBe("201px");
  el.remove();
  await quadro();
  expect(publicado()).toBe("");
});

it.each([
  ["abaixo da área visível", 820, 80],
  ["acima da área visível", -100, 80],
  ["escondido", 0, 0],
])("campo %s não conta", async (_nome, topo, altura) => {
  document.body.append(campo(topo, altura));
  desligar = acompanharComposer();
  await quadro();
  expect(publicado()).toBe("");
});

it("junta as mudanças num quadro só, e desligado não mede mais", async () => {
  const el = campo(700, 80);
  document.body.append(el);
  desligar = acompanharComposer();
  await quadro();
  const medida = vi.fn(() => new DOMRect(0, 600, 300, 180));
  el.getBoundingClientRect = medida;
  for (let i = 0; i < 20; i += 1) document.dispatchEvent(new Event("scroll"));
  await quadro();
  expect(medida).toHaveBeenCalledTimes(1);
  desligar();
  expect(publicado()).toBe("");
  window.dispatchEvent(new Event("resize"));
  document.body.append(document.createElement("p"));
  await quadro();
  expect(medida).toHaveBeenCalledTimes(1);
  expect(publicado()).toBe("");
});
