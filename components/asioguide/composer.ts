/**
 * [asioguide] O campo de escrever das conversas fica no fundo da tela e não se declara em `--rodape-ocupado`. Aqui o
 * guia o mede e publica, numa variável só dele, quanto há do topo do campo até o fundo da janela: a barra sobe para
 * cima disso (SPEC, E9). Baixado e ligado só com o guia ligado.
 *
 * A medida vai numa variável do <html>, e não direto na configuração, porque é a mudança de estilo do <html> que faz o
 * SDK reposicionar também o cartão.
 */
const VARIAVEL = "--asioguide-composer";

export function acompanharComposer(): () => void {
  const raiz = document.documentElement;
  let composer: Element | null = null;
  let publicado = "";
  let quadro = 0;

  const medir = (): void => {
    quadro = 0;
    const atual = document.querySelector('[data-testid="composer"]');
    if (atual !== composer) {
      composer = atual;
      tamanho.disconnect();
      if (atual) {
        tamanho.observe(atual);
        // A coluna: muda de altura quando algo acima ou abaixo do campo o empurra.
        if (atual.parentElement) tamanho.observe(atual.parentElement);
      }
    }
    const caixa = atual?.getBoundingClientRect();
    const janela = raiz.clientHeight;
    const naTela = caixa !== undefined && caixa.height > 0 && caixa.top < janela && caixa.bottom > 0;
    const valor = naTela ? `${Math.ceil(janela - caixa.top)}px` : "";
    if (valor === publicado) return;
    publicado = valor;
    if (valor) raiz.style.setProperty(VARIAVEL, valor);
    else raiz.style.removeProperty(VARIAVEL);
  };
  const agendar = (): void => {
    quadro ||= requestAnimationFrame(medir);
  };

  const tamanho = new ResizeObserver(agendar);
  // O campo entra e sai com a rota, a conversa e o carregamento.
  const pagina = new MutationObserver(agendar);
  pagina.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", agendar);
  window.addEventListener("scroll", agendar, { capture: true, passive: true });
  agendar();

  return () => {
    cancelAnimationFrame(quadro);
    tamanho.disconnect();
    pagina.disconnect();
    window.removeEventListener("resize", agendar);
    window.removeEventListener("scroll", agendar, { capture: true });
    raiz.style.removeProperty(VARIAVEL);
  };
}
