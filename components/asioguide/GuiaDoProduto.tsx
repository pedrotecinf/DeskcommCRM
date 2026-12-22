"use client";

/**
 * [asioguide] GUIA DO PRODUTO: o provedor do AsioGuide dentro do contexto autenticado.
 *
 * Plano: MUDANCAS-NO-FORK.md, seção 2. Contratos: ARQUITETURA.md, seção 5.1 (sessão).
 *
 * ─── O que faz ─────────────────────────────────────────────────────────────────────────────
 * 1. Envolve `children` (a casca inteira, onde moram os controles das páginas) num
 *    `<ProvedorGuia>` com `empresa` = organização ativa. Os controles instrumentados
 *    (`useControle`) entram no mapa por ele.
 * 2. Pede o token da sessão à PONTE DO PRODUTO (`POST /api/v1/asioguide/sessao`), abre a
 *    sessão no serviço em `NEXT_PUBLIC_ASIOGUIDE_URL` e monta o guia do núcleo (fila, camada
 *    de desenho, barra, conexão) — o mesmo desenho de `replica/src/guia.ts`, trocando o
 *    emissor de laboratório pela ponte. Quem a pessoa é vem do token assinado pelo servidor;
 *    o navegador nunca declara isso ao serviço.
 *
 * ─── Modo Professor ────────────────────────────────────────────────────────────────────────
 * O guia só aponta e explica. Nenhuma capacidade de escrita é registrada aqui, e a ponte
 * assina `modo_maximo: professor`: o guia nunca aciona botão, salva fluxo ou chama escrita.
 *
 * ─── Desligado = exatamente como antes ─────────────────────────────────────────────────────
 * Sem `urlServico` (a `NEXT_PUBLIC_ASIOGUIDE_URL` vazia), ou com papel abaixo de `agent`
 * (o `viewer`, que a ponte recusa), renderiza `children` direto: sem provedor, sem rede.
 * Os controles instrumentados ficam inertes fora do provedor (`useGuiaOpcional` do SDK).
 *
 * ─── Mapa e geração: um por aba ────────────────────────────────────────────────────────────
 * Vivem no MÓDULO, fora do provedor: a geração precisa continuar subindo entre empresas
 * (`ProvedorGuia` sobe `troca_empresa` quando a chave muda) e o mapa sobrevive à troca. No
 * servidor, cada render ganha um par novo — singleton de módulo no servidor seria
 * compartilhado entre pessoas.
 */
import * as Sentry from "@sentry/nextjs";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { z } from "zod";

import {
  BarraDeControle,
  CamadaDeDesenho,
  ClienteTransporte,
  ConexaoDoGuia,
  ContadorGeracao,
  FilaDeComandos,
  MapaDaTela,
  ResolvedorDeAlvo,
  abrirSessao,
  encerrarSessao,
  medidorDoNavegador,
  observadorDoNavegador,
  observarNavegador,
  relogioDoNavegador,
  type Evento,
} from "@asioguide/nucleo";
import { ProvedorGuia } from "@asioguide/react";

import { apiClient } from "@/lib/api/client";
import { roleAtLeast } from "@/lib/auth/types";
import { useIdioma } from "@/lib/i18n/IdiomaProvider";
import { VARIAVEL_DA_OCUPACAO } from "@/lib/ui/rodape-ocupado"; // [asioguide]
import { EVENTO_DE_ESTADO_DO_GUIA } from "@/app/app/ai/followups/_components/AbasDosFollowUps"; // [asioguide]

/** A ponte do produto: emite o token 5.1 para a pessoa logada na organização ativa. */
export const ROTA_DA_PONTE = "/api/v1/asioguide/sessao";

const RespostaDaPonte = z.object({
  data: z.object({
    token: z.string().min(1),
    expira: z.number(),
  }),
});

interface NucleoDaAba {
  readonly mapa: MapaDaTela;
  readonly geracao: ContadorGeracao;
}

let nucleoDaAba: NucleoDaAba | null = null;

/** Mapa e geração desta aba. No servidor, um par descartável por chamada. */
function obterNucleoDaAba(): NucleoDaAba {
  if (typeof window === "undefined") {
    return { mapa: new MapaDaTela(), geracao: new ContadorGeracao() };
  }
  nucleoDaAba ??= { mapa: new MapaDaTela(), geracao: new ContadorGeracao() };
  return nucleoDaAba;
}

const SEGMENTO_LITERAL = /^[a-z][a-z0-9_-]*$/;

/**
 * Rota parametrizada do contrato (comum.schema.json, `rota`): segmento que não é literal
 * (uuid, número, código) vira `:id`. Nunca envia valor de parâmetro, query ou fragmento.
 */
export function rotaParametrizada(caminho: string): string {
  const segmentos = caminho
    .split("/")
    .filter((segmento) => segmento !== "")
    .map((segmento) => (SEGMENTO_LITERAL.test(segmento) ? segmento : ":id"));
  return `/${segmentos.join("/")}`;
}

/** O guia monta só com o serviço configurado e papel `agent` ou acima. */
export function guiaLigado(urlServico: string | null | undefined, papel: string | null | undefined): boolean {
  return (urlServico ?? "").trim() !== "" && roleAtLeast(papel, "agent");
}

function relatarErroDoGuia(erro: unknown, etapa: string): void {
  // Nunca anexa token nem credencial: só o erro e a etapa.
  Sentry.captureException(erro, { level: "warning", tags: { area: "asioguide", etapa } });
}

interface GuiaConectado {
  /** Desmonta a parte local (barra, desenho, transporte). Não avisa o serviço. */
  encerrar(): void;
  /** Avisa o serviço que esta sessão acabou (melhor esforço; sem isso ela vence sozinha em ~10 min). */
  encerrarNoServico(): void;
  /** Fim da validade da sessão (epoch em segundos): depois dele a credencial do transporte morre (401). */
  expira: number;
  /** Id da sessão no serviço: na renovação vira `sessaoAnterior` da sessão nova. */
  sessaoId: number;
  /** O que a pessoa via e pediu, para a renovação não desfazer. Vale também depois de `encerrar`. */
  estado(): EstadoDoGuia;
}

/** [asioguide] O que atravessa a renovação da sessão: renovar não é pedido da pessoa e não muda nada na tela. */
interface EstadoDoGuia {
  progresso: BarraDeControle["progresso"];
  concluido: boolean;
  pausado: boolean;
  parada: boolean;
}

/**
 * [asioguide] Quanto esperar para renovar a sessão. A sessão vale ~10 min e a credencial do transporte
 * morre junto (401 `credencial_invalida`); sem renovar, Pausar e Parar deixam de chegar ao serviço.
 * Renova `margemMs` antes de expirar; nunca antes de `minimoMs` (evita laço se a validade vier curta).
 */
export function atrasoDaRenovacao(
  expiraSegundos: number,
  agoraMs: number,
  margemMs = 60_000,
  minimoMs = 5_000,
): number {
  return Math.max(minimoMs, expiraSegundos * 1000 - agoraMs - margemMs);
}

/**
 * [asioguide] O que o produto já ocupa no fundo da janela: a barra do guia fica acima disso (D4). É o contrato de
 * `lib/ui/rodape-ocupado.tsx`, que mede o menu de abas do celular (com a área segura do iOS dentro) e vale 0 no
 * desktop sem peça fixa. A área segura entra no `max()` para a tela em que o menu não aparece.
 */
const RODAPE_DO_PRODUTO = `max(var(${VARIAVEL_DA_OCUPACAO}, 0px), env(safe-area-inset-bottom, 0px))`;

/** [asioguide] Limite da abertura da sessão no serviço: pedido pendurado vira falha, e a renovação tenta de novo. */
const LIMITE_DA_ABERTURA_MS = 30_000;

const buscaComLimite = (url: string, init: RequestInit): Promise<Response> =>
  fetch(url, { ...init, signal: AbortSignal.timeout(LIMITE_DA_ABERTURA_MS) });

interface OpcoesDeConexao {
  urlServico: string;
  rota: string;
  idioma: string;
  nucleo: NucleoDaAba;
  sinal: AbortSignal;
  /**
   * Renovação: o guia da sessão que está acabando; o novo continua do passo e do estado em que a pessoa estava.
   * Ele segue na tela até a sessão nova abrir e só então é desmontado, aqui dentro.
   */
  renovando?: GuiaConectado;
}

/** Ponte → porta de sessão → guia do núcleo. Devolve `null` se foi cancelado no caminho. */
async function conectarGuiaDoProduto(opcoes: OpcoesDeConexao): Promise<GuiaConectado | null> {
  const { urlServico, rota, idioma, nucleo, sinal, renovando } = opcoes;
  const { mapa, geracao } = nucleo;

  const resposta = await apiClient.post<z.infer<typeof RespostaDaPonte>>(ROTA_DA_PONTE, undefined, {
    schema: RespostaDaPonte,
    signal: sinal,
  });
  if (sinal.aborted) return null;

  // [asioguide] Só a RENOVAÇÃO manda `retomar`: recarregar ou navegar recomeça o roteiro, como sempre.
  const sessao = await abrirSessao({
    urlServico,
    token: resposta.data.token,
    fetch: buscaComLimite,
    ...(renovando === undefined ? {} : { retomar: true, sessaoAnterior: renovando.sessaoId }),
  });
  if (sinal.aborted) {
    // Cancelado com a sessão já aberta (efeito do React que rodou de novo): ela fica abandonada no serviço.
    void encerrarSessao({ urlServico, sessao }).catch(() => undefined);
    return null;
  }
  if (sessao.geracao > geracao.atual) {
    // Sessão nova nasce na geração 0. Serviço à frente do cliente descartaria todo evento como antigo.
    throw new Error(
      `geração do serviço (${String(sessao.geracao)}) à frente da do cliente (${String(geracao.atual)})`,
    );
  }

  // [asioguide] A sessão nova existe: só agora a parte local da antiga sai da tela. Tudo daqui até o fim é síncrono,
  // então a pessoa nunca vê a página sem guia nem com dois. O estado é lido na hora da troca: Pausar ou Parar
  // clicados durante a espera valem.
  const anterior = renovando?.estado();
  renovando?.encerrar();

  const janela = window as Window & typeof globalThis;
  const documento = janela.document;
  const aoErro = (erro: unknown): void => relatarErroDoGuia(erro, "execucao");

  const transporte = new ClienteTransporte({ urlServico, sessao });
  // A conexão nasce depois da camada e da barra, que já precisam de para onde emitir.
  const ligacao: { conexao: ConexaoDoGuia | null } = { conexao: null };
  const emitir = (evento: Evento): void => {
    if (ligacao.conexao === null) throw new Error("guia ainda não conectado");
    ligacao.conexao.emitir(evento);
  };

  const medidor = medidorDoNavegador(janela);
  const fila = new FilaDeComandos({ geracao, mapa, modo: sessao.modo });
  const camada = new CamadaDeDesenho({
    documento,
    hospedeiro: documento.body,
    resolvedor: new ResolvedorDeAlvo({ mapa, medidor, raiz: documento }),
    medidor,
    geracao,
    relogio: relogioDoNavegador(janela),
    matchMedia: (consulta) => janela.matchMedia(consulta),
    observador: observadorDoNavegador(janela),
    mapa,
    emitir,
    aoErro,
  });
  const barra = new BarraDeControle({
    documento,
    hospedeiro: documento.body,
    geracao,
    modo: sessao.modo,
    emitir,
    aoErro,
    distanciaInferior: RODAPE_DO_PRODUTO,
  });
  // [asioguide] Sair da aba ou ficar sem rede apaga os desenhos; na volta o guia relê a tela e reaponta (D7, S3).
  const desligarNavegador = observarNavegador(geracao, { janela, documento }, () => ligacao.conexao?.reler());
  // [asioguide] A `barra` vai junto: sem ela a conexão funciona, mas ninguém escreve "Etapa N de M" (D1).
  const conexao = new ConexaoDoGuia({
    transporte,
    mapa,
    geracao,
    fila,
    camada,
    barra,
    rota,
    idioma,
    aoErro,
    parada: anterior?.parada ?? false,
  });
  ligacao.conexao = conexao;
  if (anterior !== undefined) {
    // Parar ganha sempre: parado não há pausa a manter.
    const pausado = anterior.pausado && !anterior.parada;
    barra.atualizar({
      progresso: anterior.progresso,
      concluido: anterior.concluido,
      parado: anterior.parada,
      pausado,
    });
    // O serviço já herda a pausa; reafirmar antes da primeira leitura da tela cobre o aviso que se perdeu na rede.
    if (pausado) conexao.emitir({ tipo: "usuario.pausou", geracao: geracao.atual, carga: {} });
  }
  conexao.iniciar();

  // [asioguide] As telas emitem `estado.mudou` como evento de janela (sem acoplar ao serviço);
  // aqui ele vira evento do guia. O SDK já validou o evento contra o contrato antes de despachar.
  const aoMudarEstado = (e: Event): void => {
    try {
      emitir((e as CustomEvent<Evento>).detail);
    } catch (erro) {
      aoErro(erro);
    }
  };
  janela.addEventListener(EVENTO_DE_ESTADO_DO_GUIA, aoMudarEstado);

  return {
    expira: sessao.expira,
    sessaoId: sessao.sessao,
    estado: () => ({
      progresso: barra.progresso,
      concluido: barra.concluido,
      pausado: barra.pausado,
      parada: conexao.parada,
    }),
    encerrarNoServico() {
      void encerrarSessao({ urlServico, sessao }).catch(() => undefined);
    },
    encerrar() {
      janela.removeEventListener(EVENTO_DE_ESTADO_DO_GUIA, aoMudarEstado);
      conexao.encerrar();
      desligarNavegador();
      fila.encerrar();
      barra.encerrar();
      camada.encerrar();
      transporte.encerrar();
    },
  };
}

export interface PropsGuiaDoProduto {
  /** `NEXT_PUBLIC_ASIOGUIDE_URL` lida no servidor (runtime). Vazia = guia desligado. */
  urlServico: string;
  /** Organização ativa: vira a `empresa` do provedor (e do token, na ponte). */
  organizacao: string;
  /** Papel da pessoa na organização ativa. Abaixo de `agent`, sem guia. */
  papel: string;
  children: ReactNode;
}

export function GuiaDoProduto({ urlServico, organizacao, papel, children }: PropsGuiaDoProduto): ReactNode {
  // Inicializador preguiçoso: no navegador devolve SEMPRE o par da aba (módulo), então a
  // troca de empresa sem recarregar reaproveita mapa e geração.
  const [nucleo] = useState(obterNucleoDaAba);
  const caminho = usePathname();
  const idioma = useIdioma();

  const ligado = guiaLigado(urlServico, papel) && organizacao !== "";
  const urlNormalizada = urlServico.trim().replace(/\/+$/, "");
  const rota = rotaParametrizada(caminho ?? "/");

  useEffect(() => {
    if (!ligado) return;
    const controle = new AbortController();
    let guia: GuiaConectado | null = null;
    let renovacao: ReturnType<typeof setTimeout> | null = null;

    // [asioguide] Abre a sessão e agenda a renovação: um minuto antes de expirar, abre outra pela ponte (a
    // credencial do transporte morre com a sessão). A nova recebe `renovando` para continuar do passo e do estado
    // (pausado, parado) em que a pessoa estava. O guia antigo fica na tela, e em `guia`, até a nova abrir: se o
    // banco ou o serviço travar bem nessa hora, a pessoa continua vendo o passo e podendo Parar. Só depois de a
    // nova abrir o serviço é avisado de que a antiga acabou.
    const abrir = (renovando: GuiaConectado | null = null): void => {
      conectarGuiaDoProduto({
        urlServico: urlNormalizada,
        rota,
        idioma,
        nucleo,
        sinal: controle.signal,
        ...(renovando === null ? {} : { renovando }),
      }).then(
        (conectado) => {
          if (conectado === null) return;
          // Desmontou enquanto a sessão abria: encerra na hora, nada fica pendurado na tela.
          if (controle.signal.aborted) {
            conectado.encerrar();
            conectado.encerrarNoServico();
            return;
          }
          renovando?.encerrarNoServico();
          guia = conectado;
          renovacao = setTimeout(() => {
            if (!controle.signal.aborted) abrir(conectado);
          }, atrasoDaRenovacao(conectado.expira, Date.now()));
        },
        (erro: unknown) => {
          if (controle.signal.aborted) return;
          relatarErroDoGuia(erro, "conexao");
          // Falha ao RENOVAR (rede caiu, por exemplo): tenta de novo em 30 s. A primeira abertura não repete
          // (um 403 de papel ou MFA não melhora sozinho).
          if (renovando !== null) {
            renovacao = setTimeout(() => abrir(renovando), 30_000);
          }
        },
      );
    };
    // [asioguide] A primeira abertura espera o efeito assentar: idioma e rota costumam estabilizar logo após
    // a montagem e o efeito roda de novo; sem esta espera, a primeira sessão nascia e era abandonada.
    renovacao = setTimeout(() => abrir(), 200);

    return () => {
      controle.abort();
      if (renovacao !== null) clearTimeout(renovacao);
      guia?.encerrar();
      guia?.encerrarNoServico();
      guia = null;
    };
    // `organizacao` entra para a troca de empresa sem recarregar abrir sessão nova.
  }, [ligado, urlNormalizada, rota, idioma, organizacao, nucleo]);

  if (!ligado) return <>{children}</>;

  return (
    <ProvedorGuia mapa={nucleo.mapa} geracao={nucleo.geracao} empresa={organizacao}>
      {children}
    </ProvedorGuia>
  );
}
