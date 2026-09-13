import { describe, expect, it } from "vitest";
import {
  MAX_BATCH_ITEMS,
  batchStatusFromItems,
  validateContentBatch,
  type ContentBatchItem,
} from "../../cf-shared/contentBatch";

function item(status: ContentBatchItem["status"], attempts = 0): ContentBatchItem {
  return {
    id: crypto.randomUUID(),
    topic: "Tema de teste",
    status,
    attempts,
    lastError: null,
    postUrl: null,
    createdAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
  };
}

describe("content batch", () => {
  it("valida o destino e exige temas", () => {
    expect(validateContentBatch({ siteId: "", items: [] })).toBe("Escolha o site de destino.");
    expect(validateContentBatch({
      siteId: "site-1",
      kind: "article",
      publishMode: "draft",
      items: [],
    })).toBe("Adicione pelo menos um tema.");
  });

  it("limita o lote ao tamanho operacional máximo", () => {
    const items = Array.from({ length: MAX_BATCH_ITEMS + 1 }, () => item("queued"));
    expect(validateContentBatch({
      siteId: "site-1",
      kind: "article",
      publishMode: "draft",
      items,
    })).toContain(`no máximo ${MAX_BATCH_ITEMS}`);
  });

  it("mantém o lote na fila até o worker iniciar um item", () => {
    expect(batchStatusFromItems([item("queued"), item("queued")])).toBe("queued");
    expect(batchStatusFromItems([item("running"), item("queued")])).toBe("running");
  });

  it("distingue concluído, parcial, falho e cancelado", () => {
    expect(batchStatusFromItems([item("succeeded"), item("succeeded")])).toBe("completed");
    expect(batchStatusFromItems([item("succeeded"), item("failed", 3)])).toBe("partial");
    expect(batchStatusFromItems([item("failed", 3)])).toBe("failed");
    expect(batchStatusFromItems([item("queued")], true)).toBe("cancelled");
  });
});
