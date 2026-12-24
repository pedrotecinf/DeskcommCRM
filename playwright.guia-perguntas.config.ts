// [asioguide] As perguntas ao guia no navegador. Pede o mesmo ambiente da bateria do guia e mais, com o serviço no ar
// com as perguntas ligadas contra o modelo falso do repositório do AsioGuide (bateria/src/modelo-falso.ts):
//   GUIA_MODELO, o endereço do modelo falso; GUIA_MATERIAL, a pasta `material/` do AsioGuide;
//   GUIA_ADMINISTRACAO, o Python em que `-m asioguide.administracao` roda (define o teto de cada empresa).
import base from "./playwright.guia.config";

export default { ...base, testDir: "./tests/e2e-guia-perguntas", workers: 2 };
