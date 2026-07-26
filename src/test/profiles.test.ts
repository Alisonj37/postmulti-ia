import { describe, it, expect } from "vitest";
import type { KVNamespace } from "../../cf-shared/kvStore";
import {
  createProfile,
  loadProfiles,
  renameProfile,
  deleteProfile,
  loadAssignments,
  assignAccounts,
  getActiveProfile,
  setActiveProfile,
  filterAccountsByProfile,
  resolveProfileId,
  accountsForProfile,
  accountRef,
  ALL_PROFILES,
} from "../../cf-shared/profiles";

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

const account = (id: string) => ({ _id: id, platform: "instagram" });

describe("accountRef", () => {
  it("namespaces by source so ids from different backends can't collide", () => {
    expect(accountRef("zernio", "abc")).toBe("zernio:abc");
    expect(accountRef("meta", "abc")).not.toBe(accountRef("zernio", "abc"));
  });
});

describe("createProfile", () => {
  it("creates with an id, a colour and a timestamp", async () => {
    const kv = fakeKV();
    const profile = await createProfile(kv, "  Cliente A  ");

    expect(profile.id).toMatch(/^prof-/);
    expect(profile.name).toBe("Cliente A");
    expect(profile.color).toMatch(/^#/);
    expect(await loadProfiles(kv)).toEqual([profile]);
  });

  it("rejects an empty name", async () => {
    await expect(createProfile(fakeKV(), "   ")).rejects.toThrow(/nome/i);
  });

  it("rejects a duplicate name regardless of case", async () => {
    const kv = fakeKV();
    await createProfile(kv, "Cliente A");
    await expect(createProfile(kv, "cliente a")).rejects.toThrow(/já existe/i);
  });

  it("gives consecutive profiles different colours", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "A");
    const b = await createProfile(kv, "B");
    expect(a.color).not.toBe(b.color);
  });
});

describe("renameProfile", () => {
  it("renames only the target profile", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "A");
    const b = await createProfile(kv, "B");

    const updated = await renameProfile(kv, a.id, "Novo nome");

    expect(updated.find((p) => p.id === a.id)?.name).toBe("Novo nome");
    expect(updated.find((p) => p.id === b.id)?.name).toBe("B");
  });
});

describe("deleteProfile", () => {
  it("releases the profile's accounts instead of deleting them", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "A");
    const b = await createProfile(kv, "B");
    await assignAccounts(kv, [accountRef("zernio", "1"), accountRef("zernio", "2")], a.id);
    await assignAccounts(kv, [accountRef("zernio", "3")], b.id);

    await deleteProfile(kv, a.id);

    const assignments = await loadAssignments(kv);
    expect(assignments[accountRef("zernio", "1")]).toBeUndefined();
    expect(assignments[accountRef("zernio", "2")]).toBeUndefined();
    // The other profile's accounts are untouched.
    expect(assignments[accountRef("zernio", "3")]).toBe(b.id);
  });

  it("falls back to 'all' when the deleted profile was the active one", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "A");
    await setActiveProfile(kv, a.id);

    await deleteProfile(kv, a.id);

    expect(await getActiveProfile(kv)).toBe(ALL_PROFILES);
  });

  it("leaves the active profile alone when a different one is deleted", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "A");
    const b = await createProfile(kv, "B");
    await setActiveProfile(kv, a.id);

    await deleteProfile(kv, b.id);

    expect(await getActiveProfile(kv)).toBe(a.id);
  });
});

describe("assignAccounts", () => {
  it("moves accounts in, and removes them when the profile is null", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "A");
    const ref = accountRef("zernio", "1");

    await assignAccounts(kv, [ref], a.id);
    expect((await loadAssignments(kv))[ref]).toBe(a.id);

    await assignAccounts(kv, [ref], null);
    expect((await loadAssignments(kv))[ref]).toBeUndefined();
  });

  it("reassigning moves the account rather than duplicating it", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "A");
    const b = await createProfile(kv, "B");
    const ref = accountRef("zernio", "1");

    await assignAccounts(kv, [ref], a.id);
    await assignAccounts(kv, [ref], b.id);

    expect((await loadAssignments(kv))[ref]).toBe(b.id);
  });
});

describe("filterAccountsByProfile", () => {
  const accounts = [account("1"), account("2"), account("3")];
  const assignments = {
    [accountRef("zernio", "1")]: "prof-a",
    [accountRef("zernio", "2")]: "prof-b",
  };
  const getId = (a: { _id: string }) => a._id;

  it("passes everything through for ALL_PROFILES — nothing disappears before profiles are set up", () => {
    expect(filterAccountsByProfile(accounts, "zernio", getId, ALL_PROFILES, assignments)).toHaveLength(3);
  });

  it("passes everything through for an empty selection", () => {
    expect(filterAccountsByProfile(accounts, "zernio", getId, "", assignments)).toHaveLength(3);
  });

  it("returns only the accounts of the selected profile", () => {
    const result = filterAccountsByProfile(accounts, "zernio", getId, "prof-a", assignments);
    expect(result.map(getId)).toEqual(["1"]);
  });

  it("excludes unassigned accounts once a profile is selected", () => {
    const result = filterAccountsByProfile(accounts, "zernio", getId, "prof-b", assignments);
    expect(result.map(getId)).toEqual(["2"]);
    expect(result.map(getId)).not.toContain("3");
  });

  it("does not match an account assigned under a different source", () => {
    const crossSource = { [accountRef("meta", "1")]: "prof-a" };
    expect(filterAccountsByProfile(accounts, "zernio", getId, "prof-a", crossSource)).toHaveLength(0);
  });

  it("returns nothing for a profile with no accounts", () => {
    expect(filterAccountsByProfile(accounts, "zernio", getId, "prof-vazio", assignments)).toHaveLength(0);
  });
});

describe("resolveProfileId", () => {
  it("prefers an explicit request over the active profile", async () => {
    const kv = fakeKV();
    await setActiveProfile(kv, "prof-active");
    expect(await resolveProfileId(kv, "prof-explicit")).toBe("prof-explicit");
  });

  it("falls back to the active profile when nothing is requested", async () => {
    const kv = fakeKV();
    await setActiveProfile(kv, "prof-active");
    expect(await resolveProfileId(kv, null)).toBe("prof-active");
    expect(await resolveProfileId(kv, "   ")).toBe("prof-active");
  });

  it("defaults to ALL_PROFILES with no KV and with nothing selected", async () => {
    expect(await resolveProfileId(undefined)).toBe(ALL_PROFILES);
    expect(await getActiveProfile(fakeKV())).toBe(ALL_PROFILES);
  });
});

describe("accountsForProfile", () => {
  it("returns no filter for ALL_PROFILES — nothing is narrowed", async () => {
    const kv = fakeKV();
    const result = await accountsForProfile(kv);
    expect(result.profileId).toBe(ALL_PROFILES);
    expect(result.accountIds).toBeUndefined();
  });

  it("returns only the zernio ids of the active profile", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "A");
    const b = await createProfile(kv, "B");
    await assignAccounts(kv, [accountRef("zernio", "1"), accountRef("zernio", "2")], a.id);
    await assignAccounts(kv, [accountRef("zernio", "3")], b.id);
    await setActiveProfile(kv, a.id);

    const { accountIds } = await accountsForProfile(kv);

    expect([...accountIds!].sort()).toEqual(["1", "2"]);
  });

  it("ignores accounts from the other backends — Analytics only reads Zernio", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "A");
    await assignAccounts(kv, [accountRef("zernio", "1"), accountRef("meta", "9"), accountRef("youtube", "8")], a.id);
    await setActiveProfile(kv, a.id);

    const { accountIds } = await accountsForProfile(kv);

    expect([...accountIds!]).toEqual(["1"]);
  });

  it("honours an explicit profile over the active one", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "A");
    const b = await createProfile(kv, "B");
    await assignAccounts(kv, [accountRef("zernio", "1")], a.id);
    await assignAccounts(kv, [accountRef("zernio", "2")], b.id);
    await setActiveProfile(kv, a.id);

    const { accountIds } = await accountsForProfile(kv, b.id);

    expect([...accountIds!]).toEqual(["2"]);
  });

  it("gives an empty set for a profile with no accounts — not 'show everything'", async () => {
    const kv = fakeKV();
    const a = await createProfile(kv, "Vazio");
    await setActiveProfile(kv, a.id);
    const { accountIds } = await accountsForProfile(kv);
    expect(accountIds).toBeDefined();
    expect(accountIds!.size).toBe(0);
  });
});
