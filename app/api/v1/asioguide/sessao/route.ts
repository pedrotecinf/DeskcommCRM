/**
 * [asioguide] PONTE DO PRODUTO: emite a SESSÃO DO GUIA (AsioGuide, ARQUITETURA.md 4.3 e 5.1).
 *
 * `POST /api/v1/asioguide/sessao`, sem corpo. A tela pede, para a pessoa logada na organização
 * ativa, um token curto que o serviço AsioGuide confere com a chave PÚBLICA registrada na
 * instalação. É a única peça que conhece as permissões reais: o serviço confia nela, e em mais
 * ninguém, para dizer quem é a pessoa.
 *
 * ─── Desligada por padrão ──────────────────────────────────────────────────────────────────
 * Basta UMA das quatro variáveis do servidor vazia (`ASIOGUIDE_INSTALACAO_ID`,
 * `ASIOGUIDE_PONTE_CHAVE_PRIVADA`, `ASIOGUIDE_ORIGEM`, `ASIOGUIDE_VERSAO_PRODUTO`) para a rota
 * responder 404, no desenho do `TENANT_PROVISIONING_SECRET`: instalação sem guia não muda nada.
 * Preenchida mas torta (chave que não é Ed25519, origem com caminho, versão fora do padrão) é
 * defeito de configuração: 500 com linha no log, nunca um token que a porta do serviço recusaria.
 *
 * ─── Ordem das recusas ─────────────────────────────────────────────────────────────────────
 * 1. Origem: o cabeçalho `Origin` tem de ser IGUAL a `ASIOGUIDE_ORIGEM`. O cookie já é
 *    `sameSite: strict`, mas a rota não depende só dele; e recusar aqui poupa leitura de sessão
 *    a quem chega de fora.
 * 2. Sem sessão: 401. Em acompanhamento (`user.support`, qualquer modo): 403 — o guia fala com a
 *    PESSOA, e quem acompanha não é a pessoa daquela organização.
 * 3. Organização ativa por `orgAtivaDaApi` (403 JSON para org suspensa e senha provisória).
 * 4. Papel fora de `admin`, `manager`, `agent` (o enum `papelUsuario` do contrato): 403. Inclui o
 *    `viewer`. É uma LISTA do contrato, não um limiar de rank — por isso não é `requireRole`.
 * 5. Dívida de MFA (`mfaEmDivida`): 403 `mfa_required`. Fica DEPOIS do papel, como em
 *    `requireRole`: quem nem passaria pelo papel não fica sabendo do estado do seu segundo fator.
 *
 * ─── O token ───────────────────────────────────────────────────────────────────────────────
 * JWT `alg: EdDSA` (o único que a porta aceita, `servico/src/asioguide/sessao.py`), com
 * EXATAMENTE os nove campos da seção 5.1 — o schema da sessão recusa campo fora da tabela, então
 * nada de `iat`/`exp`/`sub` padrão. `usuario` é o id interno (uuid), nunca e-mail. `modo_maximo`
 * é `professor`, a menos que `ASIOGUIDE_MODO_MAXIMO` diga outro E o papel da pessoa esteja em
 * `ASIOGUIDE_MODO_PAPEIS` (ver `modoMaximoDe`). É um teto: o serviço ainda exige a liberação dele.
 * Validade de 600 s (a porta recusa acima de 630 s).
 *
 * Nada é gravado no banco: emitir o token não muda estado do produto.
 */
import { createPrivateKey, randomBytes, randomUUID, type KeyObject } from "node:crypto";

import { SignJWT } from "jose";

import { fail, ok } from "@/lib/api/wrappers";
import { orgAtivaDaApi } from "@/lib/auth/require-role";
import { loadAuthUser, mfaEmDivida } from "@/lib/auth/server";
import { env } from "@/lib/env";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { logger } from "@/lib/logger";

// Constantes NÃO exportadas: arquivo de rota do App Router só pode exportar os nomes que o Next conhece.
const VALIDADE_DA_SESSAO_SEGUNDOS = 600;
const MODOS_COM_EXECUCAO = ["copiloto", "piloto"] as const;
type ModoMaximo = "professor" | (typeof MODOS_COM_EXECUCAO)[number];
const PAPEIS_DO_GUIA = ["admin", "manager", "agent"] as const;
type PapelDoGuia = (typeof PAPEIS_DO_GUIA)[number];

// Padrões de `contratos/schemas/comum.schema.json` e `sessao.schema.json` do AsioGuide.
const PADRAO_IDENTIFICADOR = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const PADRAO_USUARIO = /^(?![0-9]+$)[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const PADRAO_ORIGEM = /^https?:\/\/(?:[a-z0-9-]+\.)*[a-z0-9-]+(?::[0-9]{1,5})?$/;
const PADRAO_VERSAO = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/;

const MENSAGEM_DE_MFA = "Confirme o código do aplicativo de verificação para continuar.";
const MENSAGEM_DE_FALHA = "Não foi possível abrir o guia do produto agora.";

type Ponte =
  | { estado: "desligada" }
  | { estado: "invalida"; motivo: string }
  | {
      estado: "pronta";
      instalacao: string;
      chave: KeyObject;
      origem: string;
      versaoProduto: string;
    };

function ehPapelDoGuia(papel: string): papel is PapelDoGuia {
  return (PAPEIS_DO_GUIA as readonly string[]).includes(papel);
}

/**
 * Até onde o guia pode ir com esta pessoa. Qualquer coisa fora do esperado vale `professor`, o modo que não escreve:
 * modo ausente ou desconhecido, lista vazia, ou lista com um papel que não existe (nada de aproveitar só a metade certa).
 */
function modoMaximoDe(papel: PapelDoGuia): ModoMaximo {
  const modo = MODOS_COM_EXECUCAO.find((m) => m === env.ASIOGUIDE_MODO_MAXIMO.trim());
  const papeis = env.ASIOGUIDE_MODO_PAPEIS.split(",").map((p) => p.trim());
  return modo !== undefined && papeis.every(ehPapelDoGuia) && papeis.includes(papel) ? modo : "professor";
}

/** Lida a cada requisição: trocar a variável e reiniciar basta, sem cache de módulo. */
function lerPonte(): Ponte {
  const instalacao = env.ASIOGUIDE_INSTALACAO_ID.trim();
  // PEM em variável de ambiente costuma chegar com `\n` literal (mesma normalização de jwt-de-contexto).
  const pem = env.ASIOGUIDE_PONTE_CHAVE_PRIVADA.trim().replace(/\\n/g, "\n");
  const origem = env.ASIOGUIDE_ORIGEM.trim().replace(/\/+$/, "");
  const versaoProduto = env.ASIOGUIDE_VERSAO_PRODUTO.trim();

  if (!instalacao || !pem || !origem || !versaoProduto) return { estado: "desligada" };

  if (!PADRAO_IDENTIFICADOR.test(instalacao)) {
    return { estado: "invalida", motivo: "ASIOGUIDE_INSTALACAO_ID fora do padrão identificador" };
  }
  if (!PADRAO_ORIGEM.test(origem)) {
    return { estado: "invalida", motivo: "ASIOGUIDE_ORIGEM não é uma origem (esquema, host e porta, sem caminho)" };
  }
  if (!PADRAO_VERSAO.test(versaoProduto)) {
    return { estado: "invalida", motivo: "ASIOGUIDE_VERSAO_PRODUTO fora do padrão X.Y.Z" };
  }

  let chave: KeyObject;
  try {
    chave = createPrivateKey(pem);
  } catch {
    // O erro do OpenSSL não vai ao log: a mensagem pode ecoar trecho do material da chave.
    return { estado: "invalida", motivo: "ASIOGUIDE_PONTE_CHAVE_PRIVADA não é uma chave PEM PKCS#8 legível" };
  }
  if (chave.asymmetricKeyType !== "ed25519") {
    return { estado: "invalida", motivo: "ASIOGUIDE_PONTE_CHAVE_PRIVADA não é uma chave Ed25519" };
  }

  return { estado: "pronta", instalacao, chave, origem, versaoProduto };
}

export async function POST(req: Request) {
  const requestId = req.headers.get("x-request-id") || randomUUID();

  const ponte = lerPonte();
  if (ponte.estado === "desligada") {
    return fail("not_found", "Not found.", 404, { requestId });
  }
  if (ponte.estado === "invalida") {
    logger.error("asioguide: configuração da ponte inválida", { requestId, motivo: ponte.motivo });
    return fail("internal_error", MENSAGEM_DE_FALHA, 500, { requestId });
  }

  if (req.headers.get("origin") !== ponte.origem) {
    return fail("forbidden", "Origem não autorizada para o guia do produto.", 403, { requestId });
  }

  const user = await loadAuthUser();
  if (!user) {
    return fail("unauthenticated", "Auth required.", 401, { requestId });
  }
  if (user.support) {
    return fail("forbidden", "O guia do produto não abre durante um acompanhamento.", 403, { requestId });
  }
  // Guarda de efeito do acompanhamento (gate `suporte-cobertura-de-efeitos`). Com o `support`
  // já recusado acima ela não deveria recusar nada — e, se recusar, a recusa dela vale.
  const guardaDeSuporte = await requireSupportWrite();
  if (guardaDeSuporte) return guardaDeSuporte;

  const orgDaApi = await orgAtivaDaApi(user, requestId);
  if (!orgDaApi.ok) return orgDaApi.response;
  const org = orgDaApi.org;
  if (!org) {
    return fail("forbidden_tenant", "Sem organização ativa.", 403, { requestId });
  }

  const papel = org.role;
  if (!ehPapelDoGuia(papel)) {
    return fail("forbidden_role", "O guia do produto não está disponível para o seu papel nesta organização.", 403, {
      requestId,
    });
  }

  let emDividaDeMfa: boolean;
  try {
    emDividaDeMfa = await mfaEmDivida();
  } catch (erro) {
    // Falha fechada: leitura de MFA que não aconteceu não vira "provada".
    logger.error("asioguide: falha ao conferir a MFA da sessão", {
      requestId,
      organizationId: org.orgId,
      erro: erro instanceof Error ? erro.message : String(erro),
    });
    return fail("internal_error", MENSAGEM_DE_FALHA, 500, { requestId });
  }
  if (emDividaDeMfa) {
    return fail("mfa_required", MENSAGEM_DE_MFA, 403, { requestId });
  }

  // uuid cabe nos dois padrões; conferir aqui impede emitir um token que a porta recusaria por esquema.
  if (!PADRAO_IDENTIFICADOR.test(org.orgId) || !PADRAO_USUARIO.test(user.id)) {
    logger.error("asioguide: empresa ou usuário fora do padrão do contrato", {
      requestId,
      organizationId: org.orgId,
    });
    return fail("internal_error", MENSAGEM_DE_FALHA, 500, { requestId });
  }

  const expira = Math.floor(Date.now() / 1000) + VALIDADE_DA_SESSAO_SEGUNDOS;
  let token: string;
  try {
    token = await new SignJWT({
      instalacao: ponte.instalacao,
      empresa: org.orgId,
      usuario: user.id,
      papel,
      modo_maximo: modoMaximoDe(papel),
      origem: ponte.origem,
      versao_produto: ponte.versaoProduto,
      expira,
      // 24 bytes → 32 caracteres base64url, dentro de ^[A-Za-z0-9_-]{16,128}$.
      id_unico: randomBytes(24).toString("base64url"),
    })
      .setProtectedHeader({ alg: "EdDSA", typ: "JWT" })
      .sign(ponte.chave);
  } catch (erro) {
    logger.error("asioguide: falha ao assinar a sessão do guia", {
      requestId,
      organizationId: org.orgId,
      erro: erro instanceof Error ? erro.message : String(erro),
    });
    return fail("internal_error", MENSAGEM_DE_FALHA, 500, { requestId });
  }

  return ok({ token, expira }, { requestId, headers: { "Cache-Control": "no-store" } });
}
