// Profiles — group connected accounts into separate workspaces (one per
// client/brand) instead of one undivided pile.
//
// Accounts come from four places: the Zernio API (external — we don't own
// those records) plus the meta/youtube/linkedin lists in KV. Rather than add
// a profileId column to three schemas and have no place to put it for the
// fourth, membership lives in ONE assignment map keyed by "source:id". That
// treats the external Zernio accounts exactly like the local ones.
//
// Backwards compatibility is deliberate: with no profiles created, or with
// the "all" selection active, every filter is a pass-through. Existing
// installs keep seeing all their accounts until they choose to organise them.

import { readList, writeList, type KVNamespace } from "./kvStore";

export const PROFILES_KEY = "profiles";
export const ASSIGNMENTS_KEY = "profile_assignments";
export const ACTIVE_PROFILE_KEY = "active_profile";

/** Sentinel for "don't filter" — not a real profile id. */
export const ALL_PROFILES = "all";

// "wordpress" entra como quinta fonte pelo mesmo motivo que as outras quatro
// convivem aqui: um site de conteúdo pertence ao nicho tanto quanto as contas
// sociais dele, e quem toca vários nichos precisa que trocar de perfil troque
// as duas coisas de uma vez.
// "affiliate" não é uma rede social, mas é atribuível a um perfil pela mesma
// mecânica: quem toca vários nichos não quer o link da cozinha aparecendo no
// site de tecnologia.
export type AccountSource = "zernio" | "meta" | "youtube" | "linkedin" | "wordpress" | "tiktok" | "affiliate";

export interface Profile {
  id: string;
  name: string;
  /** Hex accent used by the switcher so profiles are distinguishable at a glance. */
  color: string;
  createdAt: string;
}

/** "source:accountId" — stable across the four account backends. */
export function accountRef(source: AccountSource, accountId: string): string {
  return `${source}:${accountId}`;
}

export async function loadProfiles(kv: KVNamespace | undefined): Promise<Profile[]> {
  return readList<Profile>(kv, PROFILES_KEY);
}

export async function saveProfiles(kv: KVNamespace, list: Profile[]): Promise<void> {
  await writeList(kv, PROFILES_KEY, list);
}

const DEFAULT_COLORS = ["#00c8ff", "#E1306C", "#22c55e", "#f59e0b", "#a855f7", "#ef4444"];

export async function createProfile(kv: KVNamespace, name: string, color?: string): Promise<Profile> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("O nome do perfil é obrigatório");

  const list = await loadProfiles(kv);
  if (list.some((p) => p.name.toLowerCase() === trimmed.toLowerCase())) {
    throw new Error(`Já existe um perfil chamado "${trimmed}"`);
  }
  const profile: Profile = {
    id: `prof-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: trimmed,
    color: color || DEFAULT_COLORS[list.length % DEFAULT_COLORS.length],
    createdAt: new Date().toISOString(),
  };
  await saveProfiles(kv, [...list, profile]);
  return profile;
}

export async function renameProfile(kv: KVNamespace, id: string, name: string): Promise<Profile[]> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("O nome do perfil é obrigatório");
  const list = await loadProfiles(kv);
  const updated = list.map((p) => (p.id === id ? { ...p, name: trimmed } : p));
  await saveProfiles(kv, updated);
  return updated;
}

/** Removing a profile also releases its accounts (they become unassigned, never deleted). */
export async function deleteProfile(kv: KVNamespace, id: string): Promise<Profile[]> {
  const list = (await loadProfiles(kv)).filter((p) => p.id !== id);
  await saveProfiles(kv, list);

  const assignments = await loadAssignments(kv);
  for (const [ref, profileId] of Object.entries(assignments)) {
    if (profileId === id) delete assignments[ref];
  }
  await saveAssignments(kv, assignments);

  if ((await getActiveProfile(kv)) === id) await setActiveProfile(kv, ALL_PROFILES);
  return list;
}

// ---- Assignments ----

export type Assignments = Record<string, string>;

export async function loadAssignments(kv: KVNamespace | undefined): Promise<Assignments> {
  if (!kv) return {};
  try {
    const blob = await kv.get(ASSIGNMENTS_KEY);
    return blob ? (JSON.parse(blob) as Assignments) : {};
  } catch {
    return {};
  }
}

export async function saveAssignments(kv: KVNamespace, assignments: Assignments): Promise<void> {
  await kv.put(ASSIGNMENTS_KEY, JSON.stringify(assignments));
}

/** Moves accounts into a profile, or out of any profile when profileId is null. */
export async function assignAccounts(
  kv: KVNamespace,
  refs: string[],
  profileId: string | null
): Promise<Assignments> {
  const assignments = await loadAssignments(kv);
  for (const ref of refs) {
    if (profileId) assignments[ref] = profileId;
    else delete assignments[ref];
  }
  await saveAssignments(kv, assignments);
  return assignments;
}

// ---- O perfil automático dos sites WordPress ----

/**
 * O nome do perfil que os sites WordPress ganham sozinhos.
 *
 * Site de conteúdo é trabalho de outra natureza: não se publica nele o mesmo
 * que numa rede social, e quem gerencia vários sites quer alternar entre eles
 * sem esbarrar nas redes. Deixá-los soltos, como estavam, obrigava a criar o
 * perfil à mão toda vez que um site novo entrava.
 */
export const NOME_DO_PERFIL_DOS_SITES = "Sites do WordPress";

/** A chave onde os sites moram — a mesma que `functions/api/wp-sites.ts` lê. */
export const SITES_KEY = "wordpress_sites";

/**
 * A marca de que a mudança de uma vez já aconteceu.
 *
 * Ela existe para que a arrumação possa ser DUAS COISAS DIFERENTES: uma
 * faxina inicial, que recolhe os sites espalhados pelos perfis de clientes, e
 * depois uma regra de boas-vindas, que só adota site novo.
 *
 * Sem essa marca só haveria duas opções, ambas ruins. Recolher sempre tornaria
 * impossível pôr um site no perfil de um cliente — o próximo F5 o traria de
 * volta, e a tela estaria oferecendo uma ação que se desfaz sozinha. Nunca
 * recolher deixaria os sites de hoje espalhados para sempre.
 */
export const MIGRACAO_DOS_SITES_KEY = "wordpress_profile_migracao:v1";

export interface PerfilDosSites {
  profiles: Profile[];
  assignments: Assignments;
  /** O perfil, quando esta chamada o criou. Ausente quando já existia. */
  criado?: Profile;
  /** Quantos sites entraram agora. Zero quando não havia o que organizar. */
  adotados: number;
}

/**
 * Garante que existe o perfil dos sites, com os sites soltos dentro dele.
 *
 * ─────────────── O QUE ELA NÃO FAZ, DE PROPÓSITO ───────────────
 *
 * NÃO MOVE SITE QUE JÁ TEM DONO. Um site posto à mão no perfil de um cliente
 * está ali porque alguém decidiu isso — e o comentário no topo deste arquivo
 * diz por quê: o site de conteúdo pertence ao nicho tanto quanto as contas
 * sociais dele. Arrastá-lo para cá desfaria a organização do cliente em nome
 * de "organizar".
 *
 * NÃO CRIA O PERFIL QUANDO NÃO HÁ SITE SOLTO. Um perfil vazio aparecendo na
 * tela de quem nunca usou WordPress é sujeira, não arrumação.
 *
 * É idempotente: a segunda chamada não muda nada.
 */
export async function garantirPerfilDosSites(
  kv: KVNamespace | undefined,
  siteIds: string[],
): Promise<PerfilDosSites> {
  const profiles = await loadProfiles(kv);
  const assignments = await loadAssignments(kv);
  if (!kv) return { profiles, assignments, adotados: 0 };
  // ZERO SITE TAMBÉM ENCERRA A FAXINA. A saída antecipada daqui deixava a
  // marca por gravar, e aí a instalação sem site nenhum guardava uma faxina
  // "pendente": o primeiro site que o dono conectasse e pusesse no perfil de um
  // cliente seria recolhido na leitura seguinte. Não havia o que recolher — e
  // é justamente por isso que a faxina está encerrada.
  if (siteIds.length === 0) {
    if (!(await kv.get(MIGRACAO_DOS_SITES_KEY))) {
      await kv.put(MIGRACAO_DOS_SITES_KEY, new Date().toISOString());
    }
    return { profiles, assignments, adotados: 0 };
  }

  // A PRIMEIRA PASSADA RECOLHE TUDO; AS SEGUINTES, SÓ O QUE ESTÁ SOLTO.
  //
  // Na estreia os sites estavam espalhados pelos perfis de clientes, e juntá-los
  // é justamente o que se pediu. Depois disso, mover um site para o perfil de um
  // cliente volta a ser uma decisão que se respeita — senão a tela ofereceria
  // uma ação que se desfaz sozinha no próximo F5.
  const jaMigrou = !!(await kv.get(MIGRACAO_DOS_SITES_KEY));
  const candidatos = jaMigrou
    ? siteIds.filter((id) => id && !assignments[accountRef("wordpress", id)])
    : siteIds.filter((id) => !!id);
  const soltos = candidatos;
  const existente = profiles.find(
    (p) => p.name.trim().toLowerCase() === NOME_DO_PERFIL_DOS_SITES.toLowerCase(),
  );
  // Sem site a recolher não há nada a fazer — nem criar o perfil, nem tocar no
  // que já existe. A marca é gravada mesmo assim: a faxina ACONTECEU, e o fato
  // de não ter encontrado nada não é motivo para ela rodar de novo amanhã e
  // recolher o que o dono tiver organizado nesse meio-tempo.
  if (soltos.length === 0) {
    if (!jaMigrou) await kv.put(MIGRACAO_DOS_SITES_KEY, new Date().toISOString());
    return { profiles, assignments, adotados: 0 };
  }

  const perfil = existente ?? (await createProfile(kv, NOME_DO_PERFIL_DOS_SITES));
  for (const id of soltos) assignments[accountRef("wordpress", id)] = perfil.id;
  await saveAssignments(kv, assignments);
  if (!jaMigrou) await kv.put(MIGRACAO_DOS_SITES_KEY, new Date().toISOString());

  return {
    profiles: existente ? profiles : [...profiles, perfil],
    assignments,
    criado: existente ? undefined : perfil,
    adotados: soltos.length,
  };
}

// ---- Active profile ----

export async function getActiveProfile(kv: KVNamespace | undefined): Promise<string> {
  if (!kv) return ALL_PROFILES;
  try {
    return (await kv.get(ACTIVE_PROFILE_KEY)) || ALL_PROFILES;
  } catch {
    return ALL_PROFILES;
  }
}

export async function setActiveProfile(kv: KVNamespace, profileId: string): Promise<string> {
  await kv.put(ACTIVE_PROFILE_KEY, profileId);
  return profileId;
}

// ---- Filtering ----

/**
 * Narrows a list of accounts to the given profile. `ALL_PROFILES` (or an
 * unknown/empty selection) passes everything through untouched, so nothing
 * disappears for an install that never set profiles up.
 */
export function filterAccountsByProfile<T>(
  accounts: T[],
  source: AccountSource,
  getId: (account: T) => string | undefined,
  profileId: string,
  assignments: Assignments
): T[] {
  if (!profileId || profileId === ALL_PROFILES) return accounts;
  return accounts.filter((account) => {
    const id = getId(account);
    if (!id) return false;
    return assignments[accountRef(source, id)] === profileId;
  });
}

/**
 * The Zernio account ids belonging to the profile in effect, or `undefined`
 * when everything should pass through (no profile selected).
 *
 * Analytics can't use filterAccountsByProfile: it filters the *posts* too, and
 * those arrive from a different endpoint with a different shape. A set of ids
 * is the piece both halves can share.
 */
export async function accountsForProfile(
  kv: KVNamespace | undefined,
  requested?: string | null
): Promise<{ profileId: string; accountIds?: Set<string> }> {
  const profileId = await resolveProfileId(kv, requested);
  if (!profileId || profileId === ALL_PROFILES) return { profileId: ALL_PROFILES };

  const assignments = await loadAssignments(kv);
  const prefix = `zernio:`;
  const accountIds = new Set<string>();
  for (const [ref, owner] of Object.entries(assignments)) {
    if (owner === profileId && ref.startsWith(prefix)) accountIds.add(ref.slice(prefix.length));
  }
  return { profileId, accountIds };
}

/** Resolves which profile a request should act on: explicit override, else the active one. */
export async function resolveProfileId(
  kv: KVNamespace | undefined,
  requested?: string | null
): Promise<string> {
  const trimmed = (requested || "").trim();
  if (trimmed) return trimmed;
  return getActiveProfile(kv);
}
