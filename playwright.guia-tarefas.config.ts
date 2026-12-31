// [asioguide] O Piloto e o Copiloto no navegador. Pede o mesmo ambiente da bateria de perguntas e mais, no serviço:
// `liberar-modo <instalação> piloto` e `ligar-execucao`. No app, ASIOGUIDE_MODO_MAXIMO e ASIOGUIDE_MODO_PAPEIS:
//   tarefas.spec.ts roda com `piloto` e `admin,manager,agent`;
//   liberacao.spec.ts lê os dois e confere o que cada papel recebe: rode uma vez para cada combinação.
import base from "./playwright.guia.config";

const saida = { stdout: "pipe", stderr: "pipe" } as const;
export default { ...base, testDir: "./tests/e2e-guia-tarefas", workers: 2, webServer: [base.webServer].flat().flatMap((s) => (s ? [{ ...s, ...saida }] : [])) };
