// Escolha das contas conectadas DIRETO — Meta, YouTube e LinkedIn, sem Zernio.
//
// Fica ao lado do seletor do Zernio na tela Criar Post, e não no lugar dele: o
// usuário tem os dois tipos de conta ao mesmo tempo e quer publicar nos dois
// no mesmo post. Antes as contas diretas só existiam na tela Publicar Direto,
// e quem quisesse usar as duas coisas tinha que escrever o post duas vezes.
//
// A Meta pede um detalhe a mais: uma conta é a Página do Facebook E o perfil do
// Instagram ligado a ela. São dois destinos atrás de um nome, então cada conta
// abre os dois botões — dá para mandar só para um, ou para os dois.

import { Facebook, Instagram, Youtube, Linkedin, Loader2, AlertTriangle } from "lucide-react";
import { Link } from "react-router-dom";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { DirectAccounts, DirectKey, MetaTarget } from "@/services/directPublish";
import { evaluateTokenValidity } from "../../cf-shared/tokenValidity";

interface Props {
  accounts: DirectAccounts;
  loading: boolean;
  selected: DirectKey[];
  onSelectedChange: (chaves: DirectKey[]) => void;
  metaTargets: Record<string, MetaTarget[]>;
  onMetaTargetsChange: (alvos: Record<string, MetaTarget[]>) => void;
}

const pill = (ativo: boolean) =>
  `px-3 py-2 min-h-[38px] rounded-lg text-xs font-medium border transition-colors ${
    ativo
      ? "bg-primary text-primary-foreground border-primary"
      : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
  }`;

export default function DirectAccountSelector({
  accounts,
  loading,
  selected,
  onSelectedChange,
  metaTargets,
  onMetaTargetsChange,
}: Props) {
  const { t } = useIdioma();
  const marcado = (k: DirectKey) => selected.includes(k);

  const alternar = (k: DirectKey) =>
    onSelectedChange(marcado(k) ? selected.filter((x) => x !== k) : [...selected, k]);

  const alternarAlvo = (id: string, alvo: MetaTarget) => {
    const chave: DirectKey = `meta:${id}`;
    const atuais = marcado(chave) ? (metaTargets[id] || ["facebook"]) : [];
    const novos = atuais.includes(alvo) ? atuais.filter((t) => t !== alvo) : [...atuais, alvo];
    onMetaTargetsChange({ ...metaTargets, [id]: novos });

    // Desmarcar as duas redes é o mesmo que não querer a conta — deixá-la
    // marcada sem destino nenhum publicaria em lugar nenhum e daria erro.
    if (novos.length === 0) onSelectedChange(selected.filter((x) => x !== chave));
    else if (!marcado(chave)) onSelectedChange([...selected, chave]);
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" />
        {t("seletorDireto.carregando")}
      </div>
    );
  }

  const vazio = accounts.meta.length === 0 && accounts.youtube.length === 0 && accounts.linkedin.length === 0;
  if (vazio) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("seletorDireto.vazio")}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {accounts.meta.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-2">Meta</p>
          <div className="space-y-2">
            {accounts.meta.map((acc) => {
              const contaMarcada = marcado(`meta:${acc.id}`);
              const alvos = contaMarcada ? (metaTargets[acc.id] || ["facebook"]) : [];
              const val = evaluateTokenValidity({
                platform: "meta",
                obtainedAt: acc.obtainedAt,
                expiresAt: acc.expiresAt,
                neverExpires: acc.neverExpires,
              });
              return (
                <div key={acc.id} className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-foreground mr-1">{acc.label}</span>
                  <button type="button" className={pill(alvos.includes("facebook"))} onClick={() => alternarAlvo(acc.id, "facebook")}>
                    <Facebook className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />
                    Facebook
                  </button>
                  {/* Sem conta do Instagram ligada à Página, o botão não aparece:
                      oferecer um destino que não existe só produz erro. */}
                  {acc.igUserId && (
                    <button type="button" className={pill(alvos.includes("instagram"))} onClick={() => alternarAlvo(acc.id, "instagram")}>
                      <Instagram className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />
                      Instagram
                    </button>
                  )}
                  {val.needsRenewal && (
                    <Link
                      to="/accounts"
                      className="inline-flex items-center gap-1 text-[11px] text-amber-400 hover:underline"
                    >
                      <AlertTriangle className="w-3 h-3" />
                      {val.status === "expired" ? "Token expirado (renovar)" : `Expira em ${val.daysRemaining}d`}
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {accounts.youtube.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-2">YouTube</p>
          <div className="flex flex-wrap gap-2">
            {accounts.youtube.map((acc) => (
              <button key={acc.id} type="button" className={pill(marcado(`youtube:${acc.id}`))} onClick={() => alternar(`youtube:${acc.id}`)}>
                <Youtube className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />
                {acc.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {accounts.linkedin.length > 0 && (
        <div>
          <p className="text-xs font-medium text-muted-foreground mb-2">LinkedIn</p>
          <div className="flex flex-wrap gap-2">
            {accounts.linkedin.map((acc) => {
              const val = evaluateTokenValidity({
                platform: "linkedin",
                obtainedAt: acc.obtainedAt,
                expiresAt: acc.expiresAt,
              });
              return (
                <div key={acc.id} className="inline-flex flex-wrap items-center gap-1.5">
                  <button type="button" className={pill(marcado(`linkedin:${acc.id}`))} onClick={() => alternar(`linkedin:${acc.id}`)}>
                    <Linkedin className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />
                    {acc.label}
                  </button>
                  {val.needsRenewal && (
                    <Link
                      to="/accounts"
                      className="inline-flex items-center gap-1 text-[11px] text-amber-400 hover:underline"
                    >
                      <AlertTriangle className="w-3 h-3" />
                      {val.status === "expired" ? "Token expirado (renovar)" : `Expira em ${val.daysRemaining}d`}
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
