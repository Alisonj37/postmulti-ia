// A tela do Continuity Lock.
//
// Duas decisões de interface que vêm do que o mecanismo exige:
//
// 1. O campo da descrição diz "em inglês" e mostra um exemplo REAL. Não é
//    pedantismo: a descrição vai crua para o modelo, e um "mulher de jaqueta
//    vermelha" entrega resultado pior do que o mesmo texto em inglês. Dizer
//    isso no rótulo é mais honesto do que traduzir escondido e às vezes errar.
//
// 2. Elemento sem descrição aparece com AVISO, e não some da lista. É o caso
//    que mais engana: ele existe, dá a impressão de que a continuidade está
//    ligada, e não entra em prompt nenhum.

import { Plus, Trash2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useIdioma } from "@/contexts/IdiomaContext";
import { ReferenceImages } from "@/components/ReferenceImages";
import type { ChaveDeTexto } from "@/lib/i18n";
import {
  elementosSemDescricao,
  type Elenco,
  type TipoDeElemento,
  type Travas,
} from "../../cf-shared/continuidade";

const TIPOS: { id: TipoDeElemento; nome: ChaveDeTexto }[] = [
  { id: "personagem", nome: "continuidade.tipo.personagem" },
  { id: "cenario", nome: "continuidade.tipo.cenario" },
  { id: "objeto", nome: "continuidade.tipo.objeto" },
  { id: "estilo", nome: "continuidade.tipo.estilo" },
];

const TRAVAS: { id: keyof Travas; nome: ChaveDeTexto }[] = [
  { id: "rosto", nome: "continuidade.trava.rosto" },
  { id: "roupa", nome: "continuidade.trava.roupa" },
  { id: "cenario", nome: "continuidade.trava.cenario" },
  { id: "objetos", nome: "continuidade.trava.objetos" },
  { id: "estilo", nome: "continuidade.trava.estilo" },
  { id: "iluminacao", nome: "continuidade.trava.iluminacao" },
];

export default function PainelDeContinuidade({
  elenco,
  aoMudar,
  showLocks = true,
  maxReferencias = 1,
}: {
  elenco: Elenco;
  aoMudar: (proximo: Elenco) => void;
  showLocks?: boolean;
  /** Fotos por elemento. A primeira é a principal e continua em `referenciaUrl`. */
  maxReferencias?: number;
}) {
  const { t } = useIdioma();
  const incompletos = elementosSemDescricao(elenco);

  const adicionar = () =>
    aoMudar({
      ...elenco,
      elementos: [
        ...elenco.elementos,
        {
          id: `el_${Date.now()}_${elenco.elementos.length}`,
          tipo: "personagem",
          nome: "",
          descricao: "",
        },
      ],
    });

  const mudarElemento = (id: string, patch: Partial<Elenco["elementos"][number]>) =>
    aoMudar({
      ...elenco,
      elementos: elenco.elementos.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    });

  const remover = (id: string) =>
    aoMudar({ ...elenco, elementos: elenco.elementos.filter((e) => e.id !== id) });

  return (
    <div className="space-y-3">
      <div>
        <Label>{t("continuidade.titulo")}</Label>
        <p className="text-xs text-[var(--text-muted)] mt-1">{t("continuidade.ajuda")}</p>
      </div>

      {elenco.elementos.length === 0 && (
        <p className="text-xs text-[var(--text-muted)] italic">{t("continuidade.vazio")}</p>
      )}

      {incompletos.length > 0 && (
        <p className="flex items-start gap-1.5 text-xs text-amber-500">
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          {t("continuidade.semDescricao", { quantos: incompletos.length })}
        </p>
      )}

      <div className="space-y-3">
        {elenco.elementos.map((elemento) => (
          <div
            key={elemento.id}
            className="rounded-[var(--radius-md)] p-3 space-y-2"
            style={{ background: "var(--bg-elevated)", border: "1px solid var(--border-subtle)" }}
          >
            <div className="flex gap-2">
              <Select
                value={elemento.tipo}
                onValueChange={(v) => mudarElemento(elemento.id, { tipo: v as TipoDeElemento })}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIPOS.map((tipo) => (
                    <SelectItem key={tipo.id} value={tipo.id}>
                      {t(tipo.nome)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                className="flex-1"
                placeholder={t("continuidade.nome")}
                value={elemento.nome}
                onChange={(e) => mudarElemento(elemento.id, { nome: e.target.value })}
              />
              <Button
                size="icon"
                variant="outline"
                aria-label={t("continuidade.remover")}
                onClick={() => remover(elemento.id)}
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
            <Input
              placeholder={t("continuidade.descricaoDica")}
              value={elemento.descricao}
              onChange={(e) => mudarElemento(elemento.id, { descricao: e.target.value })}
            />
            <p className="text-[11px] text-[var(--text-muted)]">{t("continuidade.descricao")}</p>
            <ReferenceImages
              urls={[...new Set([elemento.referenciaUrl, ...(elemento.referenciaUrls ?? [])].filter((v): v is string => !!v))].slice(0, maxReferencias)}
              onChange={(urls) => mudarElemento(elemento.id, maxReferencias > 1
                ? { referenciaUrl: urls[0], referenciaUrls: urls.length ? urls : undefined }
                : { referenciaUrl: urls[0] })}
              max={maxReferencias}
              hint={maxReferencias > 1
                ? `Até ${maxReferencias} fotos oficiais: a primeira é a principal. Use frente, perfil, corpo inteiro e close do rosto, com o mesmo visual.`
                : "Imagem oficial deste personagem, cenário ou objeto."} />
          </div>
        ))}
      </div>

      <Button variant="outline" size="sm" onClick={adicionar}>
        <Plus className="w-4 h-4 mr-1" />
        {t("continuidade.adicionar")}
      </Button>

      {showLocks && <div className="space-y-1.5">
        <Label className="text-xs">{t("continuidade.travas")}</Label>
        <div className="flex flex-wrap gap-1.5">
          {TRAVAS.map((trava) => {
            const ligada = !!elenco.travas[trava.id];
            return (
              <button
                key={trava.id}
                type="button"
                aria-pressed={ligada}
                onClick={() => aoMudar({ ...elenco, travas: { ...elenco.travas, [trava.id]: !ligada } })}
                className="px-2.5 py-1 rounded-full text-xs font-medium transition"
                style={
                  ligada
                    ? { background: "var(--gradient-accent)", color: "#fff" }
                    : {
                        background: "var(--bg-elevated)",
                        border: "1px solid var(--border-subtle)",
                        color: "var(--text-secondary)",
                      }
                }
              >
                {t(trava.nome)}
              </button>
            );
          })}
        </div>
      </div>}

      {showLocks && <div className="space-y-1.5">
        <Label className="text-xs">{t("continuidade.nota")}</Label>
        <Input
          placeholder={t("continuidade.notaDica")}
          value={elenco.notaFixa || ""}
          onChange={(e) => aoMudar({ ...elenco, notaFixa: e.target.value })}
        />
      </div>}
    </div>
  );
}
