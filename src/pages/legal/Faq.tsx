import { useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import LegalPage from "@/components/LegalPage";
import { TextoRico } from "@/components/TextoRico";
import { LEGAL } from "@/config/legal";
import { useIdioma } from "@/contexts/IdiomaContext";
import type { ChaveDeTexto } from "@/lib/i18n";

/**
 * As perguntas saíram dos problemas que realmente apareceram usando o app —
 * métrica zerada, escopo do YouTube, LinkedIn pessoal, cota da Cloudflare.
 * Um FAQ inventado no vácuo responde o que ninguém perguntou; estes são os
 * casos que custaram tempo de verdade, então é neles que a resposta rende.
 *
 * A estrutura guarda CHAVES, não texto: constante de módulo é avaliada antes
 * de existir idioma escolhido. As respostas passam pelo TextoRico, que é
 * quem entende **ênfase**, `código` e [link](/rota) dentro da frase traduzida.
 *
 * Pergunta e resposta vêm escritas as DUAS, em vez de a segunda ser derivada
 * da primeira trocando "q" por "a". Derivar parecia mais limpo e escondia as
 * chaves de resposta de quem lê o código procurando por elas — inclusive do
 * teste que cobra que nenhuma chave do dicionário fique sem dono. Escrever as
 * duas custa uma coluna e devolve a busca por texto simples; que elas não
 * saiam de sincronia é o que faq.test.tsx confere.
 */
const GRUPOS = [
  { titulo: "faq.g1", itens: [{ p: "faq.g1q1", r: "faq.g1a1" }, { p: "faq.g1q2", r: "faq.g1a2" }, { p: "faq.g1q3", r: "faq.g1a3" }, { p: "faq.g1q4", r: "faq.g1a4" }] },
  { titulo: "faq.g2", itens: [{ p: "faq.g2q1", r: "faq.g2a1" }, { p: "faq.g2q2", r: "faq.g2a2" }, { p: "faq.g2q3", r: "faq.g2a3" }, { p: "faq.g2q4", r: "faq.g2a4" }] },
  { titulo: "faq.g3", itens: [{ p: "faq.g3q1", r: "faq.g3a1" }, { p: "faq.g3q2", r: "faq.g3a2" }, { p: "faq.g3q3", r: "faq.g3a3" }, { p: "faq.g3q4", r: "faq.g3a4" }, { p: "faq.g3q5", r: "faq.g3a5" }] },
  { titulo: "faq.g4", itens: [{ p: "faq.g4q1", r: "faq.g4a1" }, { p: "faq.g4q2", r: "faq.g4a2" }, { p: "faq.g4q3", r: "faq.g4a3" }, { p: "faq.g4q4", r: "faq.g4a4" }] },
  { titulo: "faq.g5", itens: [{ p: "faq.g5q1", r: "faq.g5a1" }, { p: "faq.g5q2", r: "faq.g5a2" }, { p: "faq.g5q3", r: "faq.g5a3" }] },
  { titulo: "faq.g6", itens: [{ p: "faq.g6q1", r: "faq.g6a1" }, { p: "faq.g6q2", r: "faq.g6a2" }, { p: "faq.g6q3", r: "faq.g6a3" }] },
  { titulo: "faq.g7", itens: [{ p: "faq.g7q1", r: "faq.g7a1" }, { p: "faq.g7q2", r: "faq.g7a2" }, { p: "faq.g7q3", r: "faq.g7a3" }] },
] as const satisfies readonly {
  titulo: ChaveDeTexto;
  itens: readonly { p: ChaveDeTexto; r: ChaveDeTexto }[];
}[];


function Item({ pergunta, texto, resposta }: { pergunta: ChaveDeTexto; texto: string; resposta: string }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="border-b last:border-0" style={{ borderColor: "var(--border-subtle)" }}>
      <button
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        className="w-full flex items-start gap-3 py-3.5 text-left group"
      >
        <ChevronDown
          className={`w-4 h-4 mt-0.5 shrink-0 text-[var(--text-muted)] transition-transform ${aberto ? "rotate-180" : ""}`}
        />
        <span className="flex-1 font-medium text-[var(--text-primary)] group-hover:text-[var(--accent-primary)] transition">
          {texto}
        </span>
      </button>
      {aberto && (
        <div className="pb-4 pl-7 pr-2 text-[15px] leading-relaxed" data-pergunta={pergunta}>
          <TextoRico texto={resposta} />
        </div>
      )}
    </div>
  );
}

export default function Faq() {
  const { t } = useIdioma();
  const [busca, setBusca] = useState("");
  const termo = busca.trim().toLowerCase();

  // A busca compara o texto JÁ TRADUZIDO, e não a chave: quem digita procura
  // pela dúvida na língua em que está lendo a página.
  const grupos = GRUPOS.map((grupo) => ({
    titulo: grupo.titulo,
    itens: grupo.itens
      .map((item) => ({ ...item, texto: t(item.p, { app: LEGAL.appName }) }))
      .filter(({ texto }) => !termo || texto.toLowerCase().includes(termo)),
  })).filter((grupo) => grupo.itens.length > 0);

  return (
    <LegalPage title={t("faq.titulo")} subtitle={t("faq.subtitulo")}>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-muted)]" />
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder={t("faq.buscar")}
          className="w-full pl-10 pr-3 py-2.5 rounded-lg text-sm outline-none"
          style={{
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        />
      </div>

      {grupos.length === 0 ? (
        <p className="text-center py-8">
          {t("faq.semResultadoA", { termo: busca.trim() })}{" "}
          <a href={`mailto:${LEGAL.contactEmail}`} className="text-[var(--accent-primary)] hover:underline">
            {LEGAL.contactEmail}
          </a>{" "}
          {t("faq.semResultadoB")}
        </p>
      ) : (
        grupos.map((grupo) => (
          <section key={grupo.titulo}>
            <h2 className="text-lg font-bold text-[var(--text-primary)] mb-1">{t(grupo.titulo)}</h2>
            <div>
              {grupo.itens.map(({ p, r, texto }) => (
                <Item key={p} pergunta={p} texto={texto} resposta={t(r, { app: LEGAL.appName })} />
              ))}
            </div>
          </section>
        ))
      )}

      <div
        className="rounded-xl border p-4 mt-2"
        style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}
      >
        <h3 className="font-semibold text-[var(--text-primary)] mb-1.5">{t("faq.naoAchou")}</h3>
        <p className="text-sm">
          <TextoRico texto={t("faq.naoAchouTexto", { email: LEGAL.contactEmail })} />
        </p>
      </div>
    </LegalPage>
  );
}
