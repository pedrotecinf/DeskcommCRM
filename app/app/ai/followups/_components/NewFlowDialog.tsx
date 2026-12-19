"use client";

import { useT } from "@/hooks/i18n/useT";
import { useEffect, useState, type ReactNode } from "react";
// [asioguide] Controles do guia no diálogo de novo fluxo (o diálogo, o campo e os dois botões).
import { ATRIBUTO_ALVO, type Controle } from "@asioguide/nucleo";
import {
  useControle,
  useEstadoMudou,
  type AtributosAlvo,
  type EmissorEstado,
} from "@asioguide/react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateFollowupFlow } from "@/hooks/followup/useFollowupFlows";
import type { FollowupFlowSurface } from "@/lib/followup/api-schemas";
// [asioguide] Mesmo destino dos `estado.mudou` das abas (evento de janela).
import { emitirNaJanela } from "./AbasDosFollowUps";

// [asioguide] Espelho de `replica/src/controles.json` do AsioGuide (o diálogo de novo fluxo e os três
// controles de dentro). O rótulo é CHAVE de tradução, nunca o texto da tela: o `t("Criar fluxo")`
// continua só no que a pessoa vê.
const CONTROLES_DO_DIALOGO = {
  "dialogo-novo-fluxo": { papel: "dialog", rotulo: "follow_ups.dialogo.novo_fluxo", acoes: ["fechar"] },
  "dialogo-novo-fluxo-nome": { papel: "textbox", rotulo: "follow_ups.dialogo.novo_fluxo.nome", acoes: [] },
  "dialogo-novo-fluxo-cancelar": {
    papel: "button",
    rotulo: "follow_ups.dialogo.novo_fluxo.cancelar",
    acoes: ["fechar"],
  },
  "dialogo-novo-fluxo-salvar": { papel: "button", rotulo: "follow_ups.dialogo.novo_fluxo.salvar", acoes: [] },
} as const satisfies Record<string, { papel: string; rotulo: string; acoes: readonly string[] }>;

type IdControleDoDialogo = keyof typeof CONTROLES_DO_DIALOGO;

const ID_DO_DIALOGO = "dialogo-novo-fluxo" satisfies IdControleDoDialogo;

/**
 * [asioguide] Atributo de alvo do `DialogContent`. É o MESMO que o `useControle` do diálogo devolve
 * (o SDK só devolve `data-ag-alvo` = id), escrito aqui porque o registro mora no componente de dentro
 * do conteúdo — que só existe com o diálogo aberto — e o atributo vai no elemento que o envolve.
 */
const ALVO_DO_DIALOGO: AtributosAlvo = { [ATRIBUTO_ALVO]: ID_DO_DIALOGO };

/** [asioguide] Controle pronto para `useControle`: definição canônica mais o estado atual na tela. */
function controleDoDialogo(id: IdControleDoDialogo, habilitado: boolean): Controle {
  const definicao = CONTROLES_DO_DIALOGO[id];
  return {
    id,
    papel: definicao.papel,
    rotulo: definicao.rotulo,
    habilitado,
    // Só é registrado o que está montado: o conteúdo do diálogo fechado não é renderizado.
    visivel: true,
    acoes: [...definicao.acoes],
  };
}

/** [asioguide] Atributos de alvo dos três controles de dentro do diálogo. */
interface AlvosDoNovoFluxo {
  nome: Partial<AtributosAlvo>;
  cancelar: Partial<AtributosAlvo>;
  salvar: Partial<AtributosAlvo>;
}

/** [asioguide] Fluxo de atendimento: o diálogo segue exatamente como antes, sem registro no guia. */
const SEM_ALVOS: AlvosDoNovoFluxo = { nome: {}, cancelar: {}, salvar: {} };

interface PropsControlesDoNovoFluxo {
  cancelarHabilitado: boolean;
  salvarHabilitado: boolean;
  /** Avisa o diálogo de que os quatro controles entraram (true) ou saíram (false) do mapa. */
  aoMudarPresenca: (noMapa: boolean) => void;
  children: (alvos: AlvosDoNovoFluxo) => ReactNode;
}

/**
 * [asioguide] Registra os quatro controles do diálogo ENQUANTO o conteúdo dele está montado: o Radix
 * só monta o conteúdo com o diálogo aberto, então eles entram no mapa ao abrir e saem ao fechar (ou
 * quando o diálogo inteiro desmonta).
 *
 * Só DESCREVE os controles. O valor digitado no campo nunca vai ao mapa nem a evento (o `Controle`
 * não tem campo de valor), e nada aqui aciona o botão de salvar ou chama a criação do fluxo: o
 * `habilitado` do salvar só espelha o `disabled` que a tela já mostra. Modo Professor.
 *
 * Sem `ProvedorGuia` o `useControle` fica inerte: não registra e devolve o mesmo `data-ag-alvo`.
 */
function ControlesDoNovoFluxo({
  cancelarHabilitado,
  salvarHabilitado,
  aoMudarPresenca,
  children,
}: PropsControlesDoNovoFluxo): ReactNode {
  // O retorno é o `ALVO_DO_DIALOGO`, que o `DialogContent` já recebe.
  useControle(controleDoDialogo(ID_DO_DIALOGO, true));
  const nome = useControle(controleDoDialogo("dialogo-novo-fluxo-nome", true));
  const cancelar = useControle(controleDoDialogo("dialogo-novo-fluxo-cancelar", cancelarHabilitado));
  const salvar = useControle(controleDoDialogo("dialogo-novo-fluxo-salvar", salvarHabilitado));

  // Declarado DEPOIS dos registros (efeitos do mesmo componente rodam na ordem de declaração): quando
  // o diálogo fica sabendo, os quatro já estão no mapa.
  useEffect(() => {
    aoMudarPresenca(true);
    return () => aoMudarPresenca(false);
  }, [aoMudarPresenca]);

  return children({ nome, cancelar, salvar });
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Superfície do fluxo criado. Ausente = 'followup' (default do banco). */
  surface?: FollowupFlowSurface;
  /**
   * [asioguide] Destino dos `estado.mudou` do diálogo. Padrão: o evento de janela das abas. Só é
   * chamado com o guia ligado (dentro de um `ProvedorGuia`).
   */
  emitir?: EmissorEstado;
}

export function NewFlowDialog({ open, onOpenChange, surface, emitir = emitirNaJanela }: Props) {
  const t = useT();
  const [name, setName] = useState("");
  const create = useCreateFollowupFlow();
  const deAtendimento = surface === "atendimento";
  // [asioguide] Os controles `dialogo-novo-fluxo*` são os de Follow-ups (rótulo `follow_ups.*`).
  const registraNoGuia = !deAtendimento;
  const salvarDesabilitado = create.isPending || name.trim().length === 0;

  // [asioguide] `aberto` sai da prop `open`, mas o `true` só vale com os quatro controles no mapa: o
  // portal do Radix monta o conteúdo um commit depois, e o guia não pode ouvir "aberto" de um diálogo
  // que ainda não consegue achar. O `false` sai assim que `open` cai. Sem provedor, o hook é inerte.
  const [dialogoNoMapa, setDialogoNoMapa] = useState(false);
  useEstadoMudou(
    open && dialogoNoMapa,
    (aberto) => ({ controle: ID_DO_DIALOGO, estado: { aberto } }),
    emitir,
  );

  const [erro, setErro] = useState<string | null>(null);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErro(null);
    create.mutate(
      { name: name.trim(), ...(surface ? { surface } : {}) },
      {
      onSuccess: () => {
        setName("");
        setErro(null);
        onOpenChange(false);
      },
      // Sem isto o POST podia falhar e o diálogo ficava lá, parado, sem dizer
      // nada: o usuário clica "Criar fluxo" de novo achando que não pegou. O
      // erro fica DENTRO do diálogo (não num toast que some) porque é ali que
      // ele está olhando, e o diálogo NÃO fecha — fechar apagaria o nome digitado.
      onError: (err: unknown) => {
        setErro(
          err instanceof Error && err.message
            ? t(err.message)
            : t("Não consegui criar o fluxo. Tente de novo."),
        );
      },
    });
  };

  // [asioguide] O corpo do diálogo recebe os atributos de alvo; o DOM é o mesmo com ou sem guia.
  const corpo = (alvos: AlvosDoNovoFluxo): ReactNode => (
      <>
        <DialogHeader>
          <DialogTitle>
            {deAtendimento ? t("Novo fluxo de atendimento") : t("Novo fluxo de follow-up")}
          </DialogTitle>
          <DialogDescription>
            {deAtendimento
              ? t("Nasce como rascunho. Você cadastra as perguntas e a finalização no editor em seguida.")
              : t("Nasce como rascunho. Você monta as etapas no editor visual em seguida.")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="flow-name">{t("Nome")}</Label>
            <Input
              id="flow-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("Ex: Recuperação de carrinho abandonado")}
              maxLength={80}
              required
              autoFocus
              {...alvos.nome}
            />
          </div>
          {erro && (
            <p role="alert" data-testid="new-flow-error" className="text-sm text-error-fg">
              {erro}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={create.isPending}
              {...alvos.cancelar}
            >
              {t("Cancelar")}
            </Button>
            <Button type="submit" disabled={salvarDesabilitado} {...alvos.salvar}>
              {create.isPending ? t("Criando…") : t("Criar fluxo")}
            </Button>
          </DialogFooter>
        </form>
      </>
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setName("");
          setErro(null);
        }
        onOpenChange(next);
      }}
    >
      {/* [asioguide] Fora de Follow-ups (atendimento), nada é registrado nem marcado. */}
      <DialogContent {...(registraNoGuia ? ALVO_DO_DIALOGO : {})}>
        {registraNoGuia ? (
          <ControlesDoNovoFluxo
            cancelarHabilitado={!create.isPending}
            salvarHabilitado={!salvarDesabilitado}
            aoMudarPresenca={setDialogoNoMapa}
          >
            {corpo}
          </ControlesDoNovoFluxo>
        ) : (
          corpo(SEM_ALVOS)
        )}
      </DialogContent>
    </Dialog>
  );
}
