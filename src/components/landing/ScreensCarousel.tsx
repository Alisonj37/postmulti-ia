import { useEffect, useState, useCallback } from "react";
import { ChevronLeft, ChevronRight, BarChart3, Users2, Film, Zap, PenSquare, Calendar } from "lucide-react";
import { BRANDS } from "./brands";

/**
 * Carrossel das telas do aplicativo, deslizando de um lado para o outro.
 *
 * Cada slide é uma maquete desenhada com os mesmos tokens de design do app —
 * não é print nem foto de banco de imagens. Isso importa por dois motivos:
 * uma captura de tela real vazaria conteúdo e nomes de contas de clientes, e
 * um print fica desatualizado no primeiro ajuste de layout.
 *
 * O avanço automático para no hover e some para quem pediu menos animação.
 */

const AUTO_MS = 5000;

const ACCENT = "var(--accent-primary)";

function Bar({ h, color }: { h: number; color: string }) {
  return <div className="flex-1 rounded-t" style={{ height: `${h}%`, background: color, minHeight: 4 }} />;
}

function DashboardMock() {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "Publicados", value: "128", color: "#00C8FF" },
          { label: "Agendados", value: "34", color: "#7B61FF" },
          { label: "Engajamento", value: "9.2k", color: "#00E5A0" },
        ].map((k) => (
          <div key={k.label} className="rounded-lg p-2.5" style={{ background: "var(--bg-elevated)" }}>
            <p className="text-[10px] text-[var(--text-muted)]">{k.label}</p>
            <p className="text-lg font-bold" style={{ color: k.color }}>{k.value}</p>
          </div>
        ))}
      </div>
      <div className="rounded-lg p-3" style={{ background: "var(--bg-elevated)" }}>
        <p className="text-[10px] text-[var(--text-muted)] mb-2">Desempenho — 7 dias</p>
        <div className="flex items-end gap-1.5 h-20">
          {[45, 62, 38, 78, 55, 90, 72].map((h, i) => (
            <Bar key={i} h={h} color={i % 2 ? "#7B61FF" : "#00C8FF"} />
          ))}
        </div>
      </div>
      <div className="rounded-lg p-3 flex items-center gap-2" style={{ background: "var(--bg-elevated)" }}>
        <Calendar className="w-3.5 h-3.5" style={{ color: "#7B61FF" }} />
        <span className="text-[10px] text-[var(--text-secondary)]">Próximo agendamento</span>
        <span className="text-[10px] ml-auto" style={{ color: "#7B61FF" }}>hoje, 18:30</span>
      </div>
    </div>
  );
}

function ComposeMock() {
  return (
    <div className="space-y-3">
      <div className="rounded-lg p-3" style={{ background: "var(--bg-elevated)" }}>
        <p className="text-[10px] text-[var(--text-muted)] mb-1.5">Conteúdo</p>
        <div className="space-y-1.5">
          <div className="h-2 rounded" style={{ width: "92%", background: "var(--bg-hover)" }} />
          <div className="h-2 rounded" style={{ width: "76%", background: "var(--bg-hover)" }} />
          <div className="h-2 rounded" style={{ width: "58%", background: ACCENT, opacity: 0.5 }} />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {BRANDS.slice(0, 6).map((b) => (
          <div
            key={b.name}
            className="rounded-lg px-2 py-1.5 text-[10px] font-medium text-center truncate"
            style={{ background: `${b.color}1A`, color: b.color, border: `1px solid ${b.color}40` }}
          >
            {b.name}
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <div
          className="flex-1 rounded-lg px-3 py-2 text-[10px] flex items-center gap-2"
          style={{ background: "var(--bg-elevated)", color: "var(--text-muted)" }}
        >
          <Calendar className="w-3 h-3" /> Hoje, 18:30
        </div>
        <div
          className="rounded-lg px-4 py-2 text-[10px] font-semibold text-white"
          style={{ background: "var(--gradient-accent)" }}
        >
          Publicar
        </div>
      </div>
    </div>
  );
}

function AnalyticsMock() {
  return (
    <div className="space-y-3">
      <div className="rounded-lg p-3" style={{ background: "var(--bg-elevated)" }}>
        <p className="text-[10px] text-[var(--text-muted)] mb-2.5">Alcance por rede</p>
        <div className="space-y-2">
          {BRANDS.slice(0, 4).map((b, i) => (
            <div key={b.name} className="flex items-center gap-2">
              <span className="text-[10px] w-14 shrink-0" style={{ color: b.color }}>{b.name}</span>
              <div className="flex-1 h-1.5 rounded-full" style={{ background: "var(--bg-hover)" }}>
                <div
                  className="h-full rounded-full"
                  style={{ width: `${[88, 64, 47, 72][i]}%`, background: b.color }}
                />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {[
          { l: "Seguidores", v: "12.4k", c: "#00E5A0" },
          { l: "Impressões", v: "84.1k", c: "#FFB020" },
        ].map((k) => (
          <div key={k.l} className="rounded-lg p-2.5" style={{ background: "var(--bg-elevated)" }}>
            <p className="text-[10px] text-[var(--text-muted)]">{k.l}</p>
            <p className="text-base font-bold" style={{ color: k.c }}>{k.v}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function ProfilesMock() {
  const profiles = [
    { name: "Cliente A", color: "#00C8FF", count: 4 },
    { name: "Cliente B", color: "#7B61FF", count: 3 },
    { name: "Minha marca", color: "#00E5A0", count: 5 },
  ];
  return (
    <div className="space-y-2">
      {profiles.map((p) => (
        <div key={p.name} className="rounded-lg p-3" style={{ background: "var(--bg-elevated)" }}>
          <div className="flex items-center gap-2 mb-2">
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: p.color }} />
            <span className="text-xs font-semibold text-[var(--text-primary)]">{p.name}</span>
            <span className="text-[10px] text-[var(--text-muted)] ml-auto">{p.count} contas</span>
          </div>
          <div className="flex gap-1.5">
            {BRANDS.slice(0, p.count).map((b) => (
              <span key={b.name} className="w-5 h-5 rounded" style={{ background: `${b.color}33`, border: `1px solid ${b.color}` }} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function VideoMock() {
  return (
    <div className="space-y-3">
      <div
        className="rounded-lg h-[168px] flex items-center justify-center relative overflow-hidden"
        style={{ background: "var(--gradient-accent)" }}
      >
        <Film className="w-8 h-8 text-white/80" />
        <div className="absolute bottom-2 left-2 right-2 rounded px-2 py-1 text-[10px] text-white text-center" style={{ background: "rgba(0,0,0,0.55)" }}>
          legenda queimada automaticamente
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {["9:16", "1:1", "16:9"].map((r, i) => (
          <div
            key={r}
            className="rounded-lg py-2 text-[10px] font-medium text-center"
            style={{
              background: i === 0 ? "var(--accent-glow)" : "var(--bg-elevated)",
              color: i === 0 ? ACCENT : "var(--text-muted)",
              border: i === 0 ? "1px solid var(--border-accent)" : "1px solid transparent",
            }}
          >
            {r}
          </div>
        ))}
      </div>
    </div>
  );
}

const SLIDES = [
  { id: "dash", icon: BarChart3, title: "Dashboard", desc: "Tudo que importa numa tela só", node: <DashboardMock /> },
  { id: "compose", icon: PenSquare, title: "Criar Post", desc: "Um editor, seis redes", node: <ComposeMock /> },
  { id: "analytics", icon: Zap, title: "Analytics", desc: "Desempenho real por rede", node: <AnalyticsMock /> },
  { id: "profiles", icon: Users2, title: "Perfis", desc: "Cada cliente no seu lugar", node: <ProfilesMock /> },
  { id: "video", icon: Film, title: "Vídeo com IA", desc: "Gere, legende e publique", node: <VideoMock /> },
];

export default function ScreensCarousel() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const go = useCallback((dir: 1 | -1) => {
    setIndex((i) => (i + dir + SLIDES.length) % SLIDES.length);
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || paused) return;
    const t = setInterval(() => go(1), AUTO_MS);
    return () => clearInterval(t);
  }, [paused, go]);

  return (
    <div className="min-w-0 w-full" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div
        className="relative rounded-2xl border overflow-hidden"
        style={{ borderColor: "var(--border-subtle)", background: "var(--bg-surface)" }}
      >
        {/* Trilho: os slides ficam lado a lado e a faixa inteira desliza. */}
        <div
          className="flex transition-transform duration-700 ease-out"
          style={{ transform: `translateX(-${index * 100}%)` }}
        >
          {SLIDES.map((s) => (
            <div key={s.id} className="w-full shrink-0 p-5 sm:p-6 min-h-[300px]" aria-hidden={SLIDES[index].id !== s.id}>
              <div className="flex items-center gap-2.5 mb-4">
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                  style={{ background: "var(--accent-glow)" }}
                >
                  <s.icon className="w-4 h-4" style={{ color: ACCENT }} />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-[var(--text-primary)] leading-tight">{s.title}</p>
                  <p className="text-xs text-[var(--text-secondary)]">{s.desc}</p>
                </div>
              </div>
              {s.node}
            </div>
          ))}
        </div>

        <button
          onClick={() => go(-1)}
          aria-label="Anterior"
          className="absolute left-2 top-1/2 -translate-y-1/2 p-2 rounded-full border transition hover:bg-[var(--bg-hover)]"
          style={{ borderColor: "var(--border-subtle)", background: "rgba(8,11,18,0.75)" }}
        >
          <ChevronLeft className="w-4 h-4 text-[var(--text-primary)]" />
        </button>
        <button
          onClick={() => go(1)}
          aria-label="Próximo"
          className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-full border transition hover:bg-[var(--bg-hover)]"
          style={{ borderColor: "var(--border-subtle)", background: "rgba(8,11,18,0.75)" }}
        >
          <ChevronRight className="w-4 h-4 text-[var(--text-primary)]" />
        </button>
      </div>

      <div className="flex justify-center gap-2 mt-4">
        {SLIDES.map((s, i) => (
          <button
            key={s.id}
            onClick={() => setIndex(i)}
            aria-label={`Ir para ${s.title}`}
            className="h-1.5 rounded-full transition-all"
            style={{
              width: i === index ? 28 : 8,
              background: i === index ? "var(--gradient-accent)" : "var(--bg-hover)",
            }}
          />
        ))}
      </div>
    </div>
  );
}
