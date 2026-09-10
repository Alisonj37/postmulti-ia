import { useEffect, useRef, useState } from "react";
import { Sparkles, Check, Loader2, Image as ImageIcon, Send } from "lucide-react";
import { BRANDS } from "./brands";
import { useIdioma } from "@/contexts/IdiomaContext";

/**
 * Simulação animada da interface, em loop.
 *
 * É desenhada em código, não é um vídeo gravado — de propósito. Um .mp4 de
 * demonstração custa alguns megabytes no primeiro carregamento, fica
 * desatualizado a cada mudança de layout e não se adapta ao celular. Isto pesa
 * poucos kilobytes, acompanha o tema do app e continua nítido em qualquer
 * tela. Se um dia houver uma gravação real, ela entra no lugar deste bloco.
 *
 * Respeita prefers-reduced-motion: quem pediu menos animação vê o estado
 * final, completo, sem a sequência.
 */

// O prompt da demonstração é TEXTO NA TELA, não configuração — então ele
// também é traduzido. Deixou de ser constante de módulo porque `t()` vem de um
// hook: agora é lido dentro do componente.

type Phase = "typing" | "generating" | "result" | "publishing" | "done";

const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export default function AppDemo() {
  const { t } = useIdioma();
  const PROMPT = t("demo.prompt");
  const reduced = useRef(prefersReducedMotion());
  const [typed, setTyped] = useState(reduced.current ? PROMPT : "");
  const [phase, setPhase] = useState<Phase>(reduced.current ? "done" : "typing");
  const [published, setPublished] = useState<number>(reduced.current ? BRANDS.length : 0);

  useEffect(() => {
    if (reduced.current) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let cancelled = false;

    const run = () => {
      if (cancelled) return;
      setTyped("");
      setPhase("typing");
      setPublished(0);

      // Digitação letra a letra — é o que dá a sensação de "alguém usando".
      PROMPT.split("").forEach((_, i) => {
        timers.push(setTimeout(() => !cancelled && setTyped(PROMPT.slice(0, i + 1)), 45 * i));
      });
      const afterTyping = 45 * PROMPT.length + 400;

      timers.push(setTimeout(() => !cancelled && setPhase("generating"), afterTyping));
      timers.push(setTimeout(() => !cancelled && setPhase("result"), afterTyping + 1600));
      timers.push(setTimeout(() => !cancelled && setPhase("publishing"), afterTyping + 3000));

      BRANDS.forEach((_, i) => {
        timers.push(
          setTimeout(() => !cancelled && setPublished(i + 1), afterTyping + 3200 + i * 260)
        );
      });

      const total = afterTyping + 3200 + BRANDS.length * 260 + 2600;
      timers.push(setTimeout(() => !cancelled && setPhase("done"), afterTyping + 3200 + BRANDS.length * 260));
      timers.push(setTimeout(run, total));
    };

    run();
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
    // `PROMPT` entra aqui porque ele é TEXTO TRADUZIDO. Com a lista vazia, um
    // visitante que trocasse para inglês veria a animação continuar digitando
    // em português até recarregar a página — meia tradução, que é pior que
    // nenhuma. A limpeza acima é completa, então reiniciar é seguro.
  }, [PROMPT]);

  const showResult = phase === "result" || phase === "publishing" || phase === "done";

  return (
    <div
      className="rounded-2xl border overflow-hidden shadow-2xl"
      style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}
      aria-label={t("demo.rotulo")}
    >
      {/* Barra da janela */}
      <div
        className="flex items-center gap-2 px-4 py-3 border-b"
        style={{ borderColor: "var(--border-subtle)", background: "var(--bg-elevated)" }}
      >
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#FF5F57" }} />
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#FEBC2E" }} />
        <span className="w-2.5 h-2.5 rounded-full" style={{ background: "#28C840" }} />
        <span className="ml-3 text-[11px] text-[var(--text-muted)]" style={{ fontFamily: "var(--font-mono)" }}>
          {t("demo.barra")}
        </span>
      </div>

      <div className="p-5 space-y-4 min-h-[420px]">
        {/* Campo do prompt */}
        <div>
          <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] mb-2">{t("demo.descreva")}</p>
          <div
            className="rounded-lg border px-3.5 py-3 text-sm min-h-[46px] flex items-center"
            style={{ borderColor: "var(--border-accent)", background: "var(--bg-base)" }}
          >
            <span className="text-[var(--text-primary)]">{typed}</span>
            {phase === "typing" && <span className="demo-caret ml-0.5" />}
          </div>
        </div>

        {/* Botão / estado de geração */}
        <div
          className="flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold text-white"
          style={{ background: "var(--gradient-accent)", opacity: phase === "typing" ? 0.5 : 1 }}
        >
          {phase === "generating" ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> {t("demo.gerando")}
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" /> {t("demo.gerar")}
            </>
          )}
        </div>

        {/* Resultado */}
        <div
          className="transition-all duration-500"
          style={{
            opacity: showResult ? 1 : 0,
            transform: showResult ? "translateY(0)" : "translateY(8px)",
          }}
        >
          <div
            className="rounded-lg border p-4 space-y-3"
            style={{ borderColor: "var(--border-subtle)", background: "var(--bg-base)" }}
          >
            <div className="flex gap-3">
              <div
                className="w-16 h-16 rounded-lg shrink-0 flex items-center justify-center"
                style={{ background: "var(--gradient-accent)" }}
              >
                <ImageIcon className="w-6 h-6 text-white/90" />
              </div>
              <div className="flex-1 space-y-1.5 min-w-0">
                <p className="text-sm text-[var(--text-primary)] leading-snug">
                  {t("demo.postGerado")}
                </p>
                <p className="text-xs text-[var(--accent-primary)]">
                  {t("demo.hashtags")}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Publicação nas redes */}
        <div
          className="transition-opacity duration-500"
          style={{ opacity: phase === "publishing" || phase === "done" ? 1 : 0.25 }}
        >
          <div className="flex items-center gap-2 mb-2.5">
            <Send className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              {t("demo.publicandoEm", { quantas: BRANDS.length })}
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {BRANDS.map((b, i) => {
              const ok = published > i;
              return (
                <div
                  key={b.name}
                  className="flex items-center gap-2 rounded-lg border px-2.5 py-2 transition-all duration-300"
                  style={{
                    borderColor: ok ? b.color : "var(--border-subtle)",
                    background: ok ? `${b.color}14` : "transparent",
                  }}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0 transition-all"
                    style={{ background: ok ? b.color : "var(--text-muted)" }}
                  />
                  <span
                    className="text-xs font-medium truncate transition-colors"
                    style={{ color: ok ? b.color : "var(--text-muted)" }}
                  >
                    {b.name}
                  </span>
                  {ok && <Check className="w-3.5 h-3.5 ml-auto shrink-0" style={{ color: b.color }} />}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
