import { useEffect, useRef, useState } from "react";

const THUMBNAIL_COUNT = 10;

/**
 * Extracts a handful of evenly-spaced frames client-side (offscreen
 * `<video>` + `<canvas>`, no server round-trip) so the timeline has a real
 * filmstrip instead of a blank bar. Our own /media/<key> route sends
 * Access-Control-Allow-Origin: *, so this works for anything uploaded
 * through our own Cloudinary/R2 pipeline; an arbitrary external link (a
 * third-party domain without CORS headers) will fail the canvas read, in
 * which case `failed` goes true and the caller should fall back to a plain
 * textured track instead of crashing.
 */
export function useVideoThumbnails(videoUrl: string, durationSec: number): { thumbnails: string[]; failed: boolean; loading: boolean } {
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setThumbnails([]);
    setFailed(false);
    if (!videoUrl || !durationSec || durationSec <= 0) return;

    let cancelled = false;
    setLoading(true);

    const video = document.createElement("video");
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.preload = "auto";
    video.src = videoUrl;

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    const seekTo = (t: number): Promise<void> =>
      new Promise((resolve, reject) => {
        const onSeeked = () => {
          video.removeEventListener("seeked", onSeeked);
          video.removeEventListener("error", onError);
          resolve();
        };
        const onError = () => {
          video.removeEventListener("seeked", onSeeked);
          video.removeEventListener("error", onError);
          reject(new Error("Falha ao buscar frame"));
        };
        video.addEventListener("seeked", onSeeked);
        video.addEventListener("error", onError);
        video.currentTime = t;
      });

    const extract = async () => {
      try {
        await new Promise<void>((resolve, reject) => {
          const onLoaded = () => {
            video.removeEventListener("loadedmetadata", onLoaded);
            video.removeEventListener("error", onError);
            resolve();
          };
          const onError = () => {
            video.removeEventListener("loadedmetadata", onLoaded);
            video.removeEventListener("error", onError);
            reject(new Error("Falha ao carregar vídeo"));
          };
          video.addEventListener("loadedmetadata", onLoaded);
          video.addEventListener("error", onError);
        });
        if (cancelled) return;

        canvas.width = 160;
        canvas.height = Math.round((video.videoHeight / Math.max(video.videoWidth, 1)) * 160) || 90;

        const frames: string[] = [];
        for (let i = 0; i < THUMBNAIL_COUNT; i++) {
          if (cancelled) return;
          const t = (durationSec * (i + 0.5)) / THUMBNAIL_COUNT;
          await seekTo(Math.min(t, Math.max(durationSec - 0.05, 0)));
          if (cancelled) return;
          if (!ctx) throw new Error("Canvas indisponível");
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          frames.push(canvas.toDataURL("image/jpeg", 0.6));
        }
        if (!cancelled) setThumbnails(frames);
      } catch {
        if (!cancelled) setFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    extract();
    return () => {
      cancelled = true;
      video.src = "";
    };
  }, [videoUrl, durationSec]);

  return { thumbnails, failed, loading };
}

export function ThumbnailStrip({ videoUrl, durationSec }: { videoUrl: string; durationSec: number }) {
  const { thumbnails, failed } = useVideoThumbnails(videoUrl, durationSec);
  const containerRef = useRef<HTMLDivElement>(null);

  if (failed || thumbnails.length === 0) {
    return (
      <div
        ref={containerRef}
        className="absolute inset-0 flex"
        style={{ background: "repeating-linear-gradient(90deg, var(--bg-elevated) 0px, var(--bg-elevated) 2px, var(--bg-surface) 2px, var(--bg-surface) 4px)" }}
      />
    );
  }

  return (
    <div ref={containerRef} className="absolute inset-0 flex overflow-hidden rounded-md">
      {thumbnails.map((src, i) => (
        <img key={i} src={src} alt="" className="h-full flex-1 object-cover" draggable={false} />
      ))}
    </div>
  );
}
