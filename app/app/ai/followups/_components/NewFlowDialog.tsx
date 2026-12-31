"use client";

import { useT } from "@/hooks/i18n/useT";
import { useState, type ReactNode } from "react";
// [asioguide] Controles do guia no diálogo de novo fluxo (o diálogo, o campo e os dois botões).
import {
  useControle,
  useEstadoDoControle,
  type AcaoDoProduto,
  type AtributosAlvo,
  type Controle,
} from "@asioguide/react";

import { RECUSADA, acaoDePreencher, salvarPeloGuia } from "@/components/asioguide/acoes";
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

// [asioguide] Espelho de `replica/src/controles.json` do AsioGuide (o diálogo de novo fluxo e os três
// controles de dentro). O rótulo é CHAVE de tradução, nunca o texto da tela: o `t("Criar fluxo")`
// continua só no que a pessoa vê.
const CONTROLES_DO_DIALOGO = {
  "dialogo-novo-fluxo": { papel: "dialog", rotulo: "follow_ups.dialogo.novo_fluxo", acoes: ["fechar"] },
  "dialogo-novo-fluxo-nome": { papel: "textbox", rotulo: "follow_ups.dialogo.novo_fluxo.nome", acoes: ["preencher"] },
  "dialogo-novo-fluxo-cancelar": {
    papel: "button",
    rotulo: "follow_ups.dialogo.novo_fluxo.cancelar",
    acoes: ["fechar"],
  },
  "dialogo-novo-fluxo-salvar": {
    papel: "button",
    rotulo: "follow_ups.dialogo.novo_fluxo.salvar",
    acoes: ["salvar"],
  },
} as const satisfies Record<string, { papel: string; rotulo: string; acoes: readonly string[] }>;

type IdControleDoDialogo = keyof typeof CONTROLES_DO_DIALOGO;

const ID_DO_DIALOGO = "dialogo-novo-fluxo" satisfies IdControleDoDialogo;

/**
 * [asioguide] Atributo de alvo do `DialogContent`. É o MESMO que o `useControle` do diálogo devolve
 * (o SDK só devolve `data-ag-alvo` = id), escrito aqui porque o registro mora no componente de dentro
 * do conteúdo — que só existe com o diálogo aberto — e o atributo vai no elemento que o envolve.
 */
const ALVO_DO_DIALOGO: AtributosAlvo = { "data-ag-alvo": ID_DO_DIALOGO };

/** [asioguide] Controle pronto para `useControle`: definição canônica mais o estado atual na tela. */
function controleDoDialogo(id: IdControleDoDialogo, habilitado: boolean): Controle {
  const definicao = CONTROLES_DO_DIALOGO[id];
  return {
    ...definicao,
    id,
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
  preenchido: boolean;
  preencher: AcaoDoProduto;
  salvar: AcaoDoProduto;
  children: (alvos: AlvosDoNovoFluxo) => ReactNode;
}

/**
 * [asioguide] Registra os quatro controles do diálogo ENQUANTO o conteúdo dele está montado: o Radix
 * só monta o conteúdo com o diálogo aberto, então eles entram no mapa ao abrir e saem ao fechar (ou
 * quando o diálogo inteiro desmonta).
 *
 * O valor digitado no campo nunca vai ao mapa nem a evento: o guia só sabe se há algo escrito
 * (`preenchido`). `preencher` e `salvar` só são chamadas por um plano que a pessoa aprovou, e o
 * `habilitado` do salvar espelha o `disabled` que a tela já mostra.
 *
 * Sem `ProvedorGuia` o `useControle` fica inerte: não registra e devolve o mesmo `data-ag-alvo`.
 */
function ControlesDoNovoFluxo({
  cancelarHabilitado,
  salvarHabilitado,
  preenchido,
  preencher,
  salvar: acaoDeSalvar,
  children,
}: PropsControlesDoNovoFluxo): ReactNode {
  // O retorno é o `ALVO_DO_DIALOGO`, que o `DialogContent` já recebe. Montado = aberto; ao fechar, o controle sai.
  useControle(controleDoDialogo(ID_DO_DIALOGO, true), { aberto: true });
  const nome = useControle(controleDoDialogo("dialogo-novo-fluxo-nome", true), { preenchido }, { preencher });
  const cancelar = useControle(controleDoDialogo("dialogo-novo-fluxo-cancelar", cancelarHabilitado));
  const salvar = useControle(controleDoDialogo("dialogo-novo-fluxo-salvar", salvarHabilitado), undefined, {
    salvar: acaoDeSalvar,
  });

  return children({ nome, cancelar, salvar });
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Superfície do fluxo criado. Ausente = 'followup' (default do banco). */
  surface?: FollowupFlowSurface;
}

export function NewFlowDialog({ open, onOpenChange, surface }: Props) {
  const t = useT();
  const [name, setName] = useState("");
  const create = useCreateFollowupFlow();
  const deAtendimento = surface === "atendimento";
  // [asioguide] Os controles `dialogo-novo-fluxo*` são os de Follow-ups (rótulo `follow_ups.*`).
  const registraNoGuia = !deAtendimento;
  // Fechado, o conteúdo sai da tela e leva o registro dele: quem diz que fechou é daqui.
  useEstadoDoControle(ID_DO_DIALOGO, registraNoGuia && !open ? { aberto: false } : undefined);
  const salvarDesabilitado = create.isPending || name.trim().length === 0;

  const [erro, setErro] = useState<string | null>(null);

  const gravar = (criou?: () => void, falhou?: (err: unknown) => void) => {
    setErro(null);
    create.mutate(
      { name: name.trim(), ...(surface ? { surface } : {}) },
      {
      onSuccess: () => {
        setName("");
        setErro(null);
        onOpenChange(false);
        criou?.();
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
        falhou?.(err);
      },
    });
  };
  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    gravar();
  };
  // [asioguide] O mesmo envio do botão, respondendo ao guia só depois do servidor.
  const salvar: AcaoDoProduto = {
    executar: () =>
      salvarDesabilitado
        ? RECUSADA
        : salvarPeloGuia(() => new Promise((criou, falhou) => gravar(() => criou({ aceita: true }), falhou))),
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
            preenchido={name !== ""}
            preencher={acaoDePreencher(name, setName)}
            salvar={salvar}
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
