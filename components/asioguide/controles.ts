/**
 * [asioguide] Os controles que este produto publica para o guia (SPEC do AsioGuide, R3). Os roteiros citam estes ids:
 * tirar ou renomear um deles quebra um dos dois testes de controles antes de a versão sair
 * (`followups/_components/controles.asioguide.test.tsx` e `components/asioguide/controles.test.tsx`).
 */
export const CONTROLES_DE_FOLLOW_UPS = [
  "aba-fila",
  "aba-fluxos",
  "abas-follow-ups",
  "comecar-de-modelo",
  "dialogo-novo-fluxo",
  "dialogo-novo-fluxo-cancelar",
  "dialogo-novo-fluxo-nome",
  "dialogo-novo-fluxo-salvar",
  "novo-fluxo",
  "painel-fila",
  "painel-fluxos",
] as const;

/** Inbox e Respostas rápidas. */
export const CONTROLES_DO_ATENDIMENTO = [
  "campo-atalho-da-resposta",
  "campo-de-resposta",
  "campo-texto-da-resposta",
  "campo-titulo-da-resposta",
  "conversa-aberta",
  "dialogo-fechar-conversa",
  "dialogo-resposta-rapida",
  "fechar-conversa",
  "lista-de-conversas",
  "lista-de-respostas",
  "modo-nota-interna",
  "modo-responder",
  "nova-resposta-rapida",
  "salvar-resposta-rapida",
] as const;

export const CONTROLES_PUBLICADOS = [...CONTROLES_DE_FOLLOW_UPS, ...CONTROLES_DO_ATENDIMENTO] as const;
