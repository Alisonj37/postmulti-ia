import { describe, it, expect } from "vitest";
import { maskSecret, resolveSecret, readList, writeList, removeById, type KVNamespace } from "../../cf-shared/kvStore";

function fakeKV(initial: Record<string, string> = {}): KVNamespace {
  const store = new Map(Object.entries(initial));
  return {
    async get(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe("maskSecret", () => {
  it("masks a normal-length secret, keeping the last 4 chars", () => {
    expect(maskSecret("EAAG1234567890abcdef")).toBe("••••••••cdef");
  });
  it("fully masks very short values", () => {
    expect(maskSecret("abc")).toBe("••••");
  });
  it("fully masks an empty value", () => {
    expect(maskSecret("")).toBe("••••");
  });
});

describe("resolveSecret", () => {
  it("prefers the newly provided value", () => {
    expect(resolveSecret("new-token", "old-token")).toBe("new-token");
  });
  it("falls back to the existing value when nothing new is provided (edit without re-entering the secret)", () => {
    expect(resolveSecret(undefined, "old-token")).toBe("old-token");
    expect(resolveSecret("", "old-token")).toBe("old-token");
  });
  it("is undefined when neither is set (new account, no secret yet)", () => {
    expect(resolveSecret(undefined, undefined)).toBeUndefined();
  });
});

interface Item {
  id: string;
  label: string;
}

describe("readList / writeList / removeById", () => {
  it("returns an empty list when the KV key doesn't exist yet", async () => {
    const kv = fakeKV();
    expect(await readList<Item>(kv, "things")).toEqual([]);
  });

  it("returns an empty list (not a throw) on corrupted JSON", async () => {
    const kv = fakeKV({ things: "{not valid json" });
    expect(await readList<Item>(kv, "things")).toEqual([]);
  });

  it("round-trips a written list", async () => {
    const kv = fakeKV();
    const items: Item[] = [{ id: "a", label: "A" }, { id: "b", label: "B" }];
    await writeList(kv, "things", items);
    expect(await readList<Item>(kv, "things")).toEqual(items);
  });

  it("removeById drops only the matching entry", async () => {
    const kv = fakeKV();
    await writeList<Item>(kv, "things", [{ id: "a", label: "A" }, { id: "b", label: "B" }]);
    await removeById<Item>(kv, "things", "a");
    expect(await readList<Item>(kv, "things")).toEqual([{ id: "b", label: "B" }]);
  });

  it("removeById is a no-op when the KV namespace is undefined", async () => {
    await expect(removeById<Item>(undefined, "things", "a")).resolves.toBeUndefined();
  });
});
