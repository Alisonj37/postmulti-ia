import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  startVideoEditJob,
  resolveOperations,
  waitForVideoEditJob,
  runVideoEditJobAndWait,
  VIDEO_OPERATION_TYPES,
} from "../../cf-shared/videoEditor";

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonRes(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body, text: async () => JSON.stringify(body) };
}
function binaryRes(bytes: number) {
  return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(bytes) };
}

const config = {
  videoEditorUrl: "https://editor.example.com",
  videoEditorSecret: "s3cr3t",
  cloudinaryCloud: "c",
  cloudinaryPreset: "preset",
  openaiKey: "sk-xxx",
};

describe("VIDEO_OPERATION_TYPES", () => {
  it("matches the types the Worker's VideoOperation union supports", () => {
    expect(VIDEO_OPERATION_TYPES).toEqual([
      "trim",
      "burn_captions",
      "watermark",
      "concat_transition",
      "concat_clips",
      "audio_track",
      "delogo",
      "chromakey",
      "silence_trim",
      "raw_filter",
    ]);
  });
});

describe("startVideoEditJob — validation", () => {
  it("rejects an empty video_url", async () => {
    await expect(startVideoEditJob(config, "", [{ type: "trim", start: 0, end: 1 }])).rejects.toThrow(/video_url/);
  });

  it("rejects an empty operations list", async () => {
    await expect(startVideoEditJob(config, "https://x/v.mp4", [])).rejects.toThrow(/operations/);
  });

  it("rejects when the video-editor Worker isn't configured", async () => {
    await expect(
      startVideoEditJob({ ...config, videoEditorUrl: "" }, "https://x/v.mp4", [{ type: "trim", start: 0, end: 1 }]),
    ).rejects.toThrow(/Editor de vídeo/);
  });

  it("rejects an unknown operation type", async () => {
    await expect(startVideoEditJob(config, "https://x/v.mp4", [{ type: "sparkles" }])).rejects.toThrow(/desconhecido/);
  });

  it("rejects an operation without a type field", async () => {
    await expect(startVideoEditJob(config, "https://x/v.mp4", [{ start: 0 }])).rejects.toThrow(/type/);
  });
});

describe("startVideoEditJob — happy path", () => {
  it("posts sourceUrl + operations to <videoEditorUrl>/jobs with the shared-secret bearer token", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ jobId: "job1" }));

    const result = await startVideoEditJob(config, "https://x/v.mp4", [{ type: "trim", start: 0, end: 5 }]);

    expect(result).toEqual({ jobId: "job1", transcription: undefined });
    expect(fetchMock.mock.calls).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://editor.example.com/jobs");
    expect(init.headers.authorization).toBe("Bearer s3cr3t");
    const body = JSON.parse(init.body);
    expect(body).toEqual({ sourceUrl: "https://x/v.mp4", operations: [{ type: "trim", start: 0, end: 5 }] });
  });

  it("strips a trailing slash from videoEditorUrl", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ jobId: "job1" }));
    await startVideoEditJob({ ...config, videoEditorUrl: "https://editor.example.com/" }, "https://x/v.mp4", [
      { type: "trim", start: 0, end: 5 },
    ]);
    expect(fetchMock.mock.calls[0][0]).toBe("https://editor.example.com/jobs");
  });

  it("throws with the Worker's error message when the job fails to start", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ error: "quota excedida" }, false, 429));
    await expect(startVideoEditJob(config, "https://x/v.mp4", [{ type: "trim", start: 0, end: 5 }])).rejects.toThrow(/quota excedida/);
  });

  // A transcrição saiu daqui de propósito: fazê-la de forma síncrona neste
  // ponto (subir o vídeo ao Cloudinary + Whisper) estourava o limite da
  // Cloudflare em vídeos grandes, o request morria e o navegador nunca
  // recebia o jobId — a legenda "carregava para sempre". Agora esta função
  // só CRIA o job; quem transcreve é o Container, dentro do job.
  it("cria o job imediatamente para burn_captions sem words, sem transcrever aqui", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ jobId: "job1" }));

    const result = await startVideoEditJob(config, "https://x/v.mp4", [{ type: "burn_captions" }]);

    expect(result.jobId).toBe("job1");
    // Uma única chamada: a criação do job. Nada de Cloudinary nem OpenAI.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/jobs$/);
    const calls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(calls.some((u) => u.includes("cloudinary"))).toBe(false);
    expect(calls.some((u) => u.includes("openai"))).toBe(false);
  });

  it("manda a chave da OpenAI junto para o Container conseguir transcrever no job", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ jobId: "job1" }));
    await startVideoEditJob(config, "https://x/v.mp4", [{ type: "burn_captions" }]);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body.openaiKey).toBe(config.openaiKey);
  });

  it("não manda a chave quando não há legenda automática pendente", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ jobId: "job1" }));
    await startVideoEditJob(config, "https://x/v.mp4", [{ type: "trim", start: 0, end: 5 }]);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body.openaiKey).toBeUndefined();
  });
});

describe("resolveOperations — burn_captions auto-transcribe", () => {
  it("leaves non-burn_captions operations untouched, with no transcription info", async () => {
    const result = await resolveOperations(config, "https://x/v.mp4", [{ type: "watermark", imageUrl: "https://x/logo.png", position: "south" }]);
    expect(result).toEqual({ operations: [{ type: "watermark", imageUrl: "https://x/logo.png", position: "south" }], transcription: undefined });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips transcription when words are already supplied", async () => {
    const words = [{ word: "oi", start: 0, end: 0.3 }];
    const result = await resolveOperations(config, "https://x/v.mp4", [{ type: "burn_captions", words }]);
    expect(result).toEqual({ operations: [{ type: "burn_captions", words }], transcription: undefined });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deixa burn_captions sem words passar intacto — quem transcreve é o Container, não esta função", async () => {
    const result = await resolveOperations(config, "https://x/v.mp4", [{ type: "burn_captions" }]);

    expect(result.operations).toEqual([{ type: "burn_captions" }]);
    // O ponto do fix: nenhuma chamada de rede pesada acontece aqui dentro.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("não sobe nada ao Cloudinary nem chama o Whisper, mesmo com várias operações", async () => {
    await resolveOperations(config, "https://x/v.mp4", [{ type: "burn_captions" }, { type: "trim", start: 0, end: 1 }]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("não exige mais o Cloudinary para legenda automática (o Container extrai o áudio com ffmpeg local)", async () => {
    const result = await resolveOperations({ ...config, cloudinaryCloud: null }, "https://x/v.mp4", [{ type: "burn_captions" }]);
    expect(result.operations).toEqual([{ type: "burn_captions" }]);
  });

  it("continua exigindo a chave da OpenAI, e falha cedo com mensagem clara", async () => {
    await expect(
      resolveOperations({ ...config, openaiKey: null }, "https://x/v.mp4", [{ type: "burn_captions" }]),
    ).rejects.toThrow(/OpenAI/);
  });
});

function kvWith(records: Record<string, unknown>) {
  return { get: vi.fn(async (key: string) => (key in records ? JSON.stringify(records[key]) : null)) };
}

describe("waitForVideoEditJob", () => {
  it("returns immediately once the job is done", async () => {
    const kv = kvWith({ "video_job:job1": { status: "done", resultKey: "video-editor/job1.mp4" } });
    const result = await waitForVideoEditJob(kv, "job1", { pollIntervalMs: 1 });
    expect(result).toEqual({ status: "done", resultKey: "video-editor/job1.mp4" });
  });

  it("returns the error once the job fails", async () => {
    const kv = kvWith({ "video_job:job1": { status: "error", error: "ffmpeg quebrou" } });
    const result = await waitForVideoEditJob(kv, "job1", { pollIntervalMs: 1 });
    expect(result).toEqual({ status: "error", error: "ffmpeg quebrou" });
  });

  it("keeps polling while the job is queued/processing, then returns once done", async () => {
    let calls = 0;
    const kv = {
      get: vi.fn(async () => {
        calls++;
        if (calls < 3) return JSON.stringify({ status: "processing" });
        return JSON.stringify({ status: "done", resultKey: "video-editor/job1.mp4" });
      }),
    };
    const result = await waitForVideoEditJob(kv, "job1", { pollIntervalMs: 1 });
    expect(result).toEqual({ status: "done", resultKey: "video-editor/job1.mp4" });
    expect(calls).toBe(3);
  });

  it("times out with an error if the job never finishes in time", async () => {
    const kv = kvWith({ "video_job:job1": { status: "processing" } });
    const result = await waitForVideoEditJob(kv, "job1", { timeoutMs: 5, pollIntervalMs: 3 });
    expect(result.status).toBe("error");
    expect(result.error).toMatch(/Tempo esgotado/);
  });
});

describe("runVideoEditJobAndWait", () => {
  it("starts the job, waits for it, and builds the final /media/<key> URL from the given origin", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ jobId: "job1" }));
    const kv = kvWith({ "video_job:job1": { status: "done", resultKey: "video-editor/job1.mp4" } });

    const result = await runVideoEditJobAndWait(config, kv, "https://app.example.com", "https://x/v.mp4", [{ type: "trim", start: 0, end: 5 }], {
      pollIntervalMs: 1,
    });

    expect(result.videoUrl).toBe("https://app.example.com/media/video-editor/job1.mp4");
  });

  it("strips a trailing slash from origin", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ jobId: "job1" }));
    const kv = kvWith({ "video_job:job1": { status: "done", resultKey: "video-editor/job1.mp4" } });

    const result = await runVideoEditJobAndWait(config, kv, "https://app.example.com/", "https://x/v.mp4", [{ type: "trim", start: 0, end: 5 }], {
      pollIntervalMs: 1,
    });

    expect(result.videoUrl).toBe("https://app.example.com/media/video-editor/job1.mp4");
  });

  it("throws when the job fails", async () => {
    fetchMock.mockResolvedValueOnce(jsonRes({ jobId: "job1" }));
    const kv = kvWith({ "video_job:job1": { status: "error", error: "ffmpeg quebrou" } });

    await expect(
      runVideoEditJobAndWait(config, kv, "https://app.example.com", "https://x/v.mp4", [{ type: "trim", start: 0, end: 5 }], { pollIntervalMs: 1 }),
    ).rejects.toThrow(/ffmpeg quebrou/);
  });
});
