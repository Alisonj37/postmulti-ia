// A prévia que toca TODOS os clipes emendados, ao vivo.
//
// POR QUE ISTO EXISTE:
//
// Antes, juntar era uma encomenda: montar a lista, apertar "rodar edição",
// esperar o ffmpeg e só então ver o resultado. Aqui, colocar o clipe na fila JÁ
// é juntar — a prévia atravessa a emenda sozinha e o ffmpeg só entra na hora de
// exportar o arquivo final.
//
// COMO NÃO PISCA NA EMENDA:
//
// Cada clipe tem o seu próprio <video>, com a `key` no id do clipe. Só o atual
// e o SEGUINTE ficam montados: o seguinte já vai baixando (preload) enquanto o
// atual toca, então na virada é só trocar quem está visível — o elemento não
// recarrega, porque a key não mudou. Trocar o `src` de um único <video> seria
// bem mais simples e daria exatamente o que este componente existe para evitar:
// um piscar preto em cada emenda.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { Play, Pause, AlertTriangle, Image as ImageIcon } from "lucide-react";
import { formatTimecode } from "./timelineMath";
import type { ClipItem } from "./ClipItem";
import { buildSegments, globalTimeOf, locate, totalDuration } from "./sequence";

/** Quanto antes do fim de um clipe a virada é disparada. */
const SWITCH_LOOKAHEAD_SEC = 0.06;

export function SequencePreview({
  clips,
  firstClipRange,
  playing,
  onPlayingChange,
  activeVideoRef,
  onFirstClipMetadata,
  onClipDurationMeasured,
  onFirstClipTime,
  overlay,
}: {
  clips: ClipItem[];
  /** Corte do primeiro clipe — o único com alças na timeline. */
  firstClipRange?: { start: number; end: number };
  playing: boolean;
  onPlayingChange: (playing: boolean) => void;
  /** O <video> do clipe ATUAL, para quem precisa dele por fora (o seletor de região do delogo). */
  activeVideoRef?: RefObject<HTMLVideoElement | null>;
  onFirstClipMetadata?: (duration: number, width: number, height: number) => void;
  /** Um clipe que ainda não tinha duração acabou de ser medido pelo navegador. */
  onClipDurationMeasured?: (clipId: string, durationSec: number) => void;
  /** Posição dentro do primeiro clipe, para o cursor da timeline (que é do clipe 1). */
  onFirstClipTime?: (seconds: number) => void;
  overlay?: ReactNode;
}) {
  const elements = useRef(new Map<string, HTMLVideoElement>());
  const [index, setIndex] = useState(0);
  const [globalTime, setGlobalTime] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  const segments = useMemo(() => buildSegments(clips, firstClipRange), [clips, firstClipRange]);
  const total = useMemo(() => totalDuration(segments), [segments]);
  const current = segments[index];
  const next = segments[index + 1];

  const registerEl = useCallback(
    (clipId: string) => (el: HTMLVideoElement | null) => {
      if (el) elements.current.set(clipId, el);
      else elements.current.delete(clipId);
    },
    [],
  );

  // Depois do commit, e não durante a renderização: o mapa de elementos só
  // está preenchido depois que o React monta os <video>.
  useEffect(() => {
    if (!activeVideoRef) return;
    (activeVideoRef as { current: HTMLVideoElement | null }).current = current
      ? elements.current.get(current.clipId) ?? null
      : null;
  });

  // Um clipe removido, ou a lista encurtando, não pode deixar o cursor apontando
  // para um clipe que não existe mais.
  useEffect(() => {
    if (index > segments.length - 1) setIndex(Math.max(0, segments.length - 1));
  }, [segments.length, index]);

  useEffect(() => setLoadError(null), [current?.url]);

  const seekTo = useCallback(
    (t: number) => {
      const alvo = locate(segments, t);
      if (!alvo) return;
      setIndex(alvo.index);
      setGlobalTime(Math.min(Math.max(t, 0), total));
      const seg = segments[alvo.index];
      const el = elements.current.get(seg.clipId);
      if (el) el.currentTime = alvo.localTime;
      if (alvo.index === 0) onFirstClipTime?.(alvo.localTime);
    },
    [segments, total, onFirstClipTime],
  );

  const avancar = useCallback(() => {
    if (index >= segments.length - 1) {
      onPlayingChange(false);
      setGlobalTime(total);
      return;
    }
    const proximo = segments[index + 1];
    const el = elements.current.get(proximo.clipId);
    if (el) el.currentTime = proximo.inPoint;
    setIndex(index + 1);
    setGlobalTime(proximo.offset);
  }, [index, segments, total, onPlayingChange]);

  // Quem toca é sempre só o clipe atual; os outros ficam parados e prontos.
  useEffect(() => {
    for (const [clipId, el] of elements.current) {
      if (clipId !== current?.clipId && !el.paused) el.pause();
    }
    if (!current) return;
    const el = elements.current.get(current.clipId);
    if (!el) return;
    if (playing && current.type === "video") {
      // O play() é uma promessa que rejeita quando o clipe é trocado no meio —
      // é esperado, e engolir isso evita um erro não tratado no console.
      void el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  }, [playing, current, index]);

  // Imagem não tem relógio próprio: o tempo dela corre aqui.
  useEffect(() => {
    if (!playing || current?.type !== "image") return;
    const inicio = Date.now();
    const base = globalTime;
    const id = window.setInterval(() => {
      const t = base + (Date.now() - inicio) / 1000;
      if (t >= current.offset + current.duration) avancar();
      else setGlobalTime(t);
    }, 100);
    return () => window.clearInterval(id);
    // globalTime de propósito fora: ele muda a cada tique e reiniciaria o
    // relógio sem parar. O valor do momento em que a imagem entrou basta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, current, avancar]);

  const aoAndar = (seg: typeof current, tempoLocal: number) => {
    if (!seg) return;
    // O fim do trecho pode ser antes do fim do arquivo (corte do primeiro
    // clipe), então não dá para esperar o evento `ended`.
    if (tempoLocal >= seg.outPoint - SWITCH_LOOKAHEAD_SEC) {
      if (playing) avancar();
      return;
    }
    setGlobalTime(globalTimeOf(segments, seg.index, tempoLocal));
    if (seg.index === 0) onFirstClipTime?.(tempoLocal);
  };

  const montados = [current, next].filter(Boolean) as typeof segments;

  return (
    <div className="relative w-full rounded-xl overflow-hidden bg-black" style={{ boxShadow: "var(--shadow-glow)" }}>
      <div className="relative w-full aspect-video bg-black" onClick={() => onPlayingChange(!playing)}>
        {montados.map((seg) => {
          const ativo = seg.index === index;
          const visivel = ativo ? "opacity-100" : "opacity-0 pointer-events-none";
          if (seg.type === "image") {
            return (
              <img
                key={seg.clipId}
                src={seg.url}
                alt=""
                className={`absolute inset-0 w-full h-full object-contain bg-black transition-opacity ${visivel}`}
              />
            );
          }
          return (
            <video
              key={seg.clipId}
              ref={registerEl(seg.clipId)}
              src={seg.url}
              // O clipe seguinte já baixa enquanto o atual toca — é o que faz a
              // virada ser instantânea em vez de um piscar preto.
              preload="auto"
              playsInline
              className={`absolute inset-0 w-full h-full object-contain bg-black transition-opacity ${visivel}`}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                setLoadError(null);
                if (seg.index === 0) onFirstClipMetadata?.(v.duration, v.videoWidth, v.videoHeight);
                if (Number.isFinite(v.duration) && v.duration > 0) {
                  onClipDurationMeasured?.(seg.clipId, v.duration);
                }
                if (seg.inPoint > 0 && Math.abs(v.currentTime - seg.inPoint) > 0.05) v.currentTime = seg.inPoint;
              }}
              onError={() => {
                if (ativo)
                  setLoadError(
                    'O navegador não conseguiu abrir este clipe. Se o link for do Google Drive, confirme que o compartilhamento está como "qualquer pessoa com o link" — e prefira importar pelo botão de upload, que passa o arquivo pelo servidor.',
                  );
              }}
              onTimeUpdate={(e) => {
                if (ativo) aoAndar(seg, e.currentTarget.currentTime);
              }}
              onEnded={() => {
                if (ativo && playing) avancar();
              }}
            />
          );
        })}

        {!current && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <ImageIcon className="w-8 h-8 opacity-40" />
            <p className="text-xs">Nenhum clipe na sequência.</p>
          </div>
        )}

        {loadError && (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center"
            style={{ background: "rgba(8,11,18,0.92)" }}
          >
            <AlertTriangle className="w-8 h-8" style={{ color: "var(--accent-warning)" }} />
            <p className="text-xs text-muted-foreground max-w-sm">{loadError}</p>
          </div>
        )}
        {overlay}
      </div>

      {/* Barra da SEQUÊNCIA inteira, com a emenda marcada — é aqui que se vê
          que os clipes já estão juntos, sem exportar nada. */}
      <div className="absolute bottom-12 left-3 right-3">
        <div
          className="relative h-1.5 rounded-full cursor-pointer"
          style={{ background: "rgba(255,255,255,0.22)" }}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            if (total > 0) seekTo(((e.clientX - r.left) / r.width) * total);
          }}
        >
          <div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ width: total > 0 ? `${(globalTime / total) * 100}%` : "0%", background: "var(--gradient-accent)" }}
          />
          {segments.slice(1).map((s) => (
            <div
              key={s.clipId}
              className="absolute inset-y-0 w-px"
              style={{ left: total > 0 ? `${(s.offset / total) * 100}%` : 0, background: "rgba(8,11,18,0.9)" }}
            />
          ))}
        </div>
      </div>

      <button
        onClick={() => onPlayingChange(!playing)}
        className="absolute bottom-3 left-3 flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:brightness-125"
        style={{ background: "rgba(8,11,18,0.65)", border: "1px solid var(--border-subtle)" }}
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        {formatTimecode(globalTime)} / {formatTimecode(total)}
      </button>

      {segments.length > 1 && (
        <span
          className="absolute bottom-3 right-3 rounded-full px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md"
          style={{ background: "rgba(8,11,18,0.65)", border: "1px solid var(--border-subtle)" }}
        >
          Clipe {index + 1} de {segments.length}
        </span>
      )}
    </div>
  );
}
