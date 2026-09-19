// Planejamento editorial compartilhado pelo Content Studio e pelas Functions.
// Mantém cluster, glossário e canibalização determinísticos, sem depender do
// formato livre devolvido por um provedor de IA.

import { keywords } from "./internalLinks";

export type StrategyKind = "cluster" | "glossary";
export type StrategyItemRole = "pillar" | "satellite" | "glossary";
export type StrategyItemStatus = "planned" | "queued" | "generated" | "failed";
export type StrategyProjectStatus = "planned" | "queued" | "running" | "completed" | "partial" | "failed";

export interface ContentStrategyItem {
  id: string;
  title: string;
  keyword: string;
  role: StrategyItemRole;
  letter?: string;
  status: StrategyItemStatus;
}

export interface ContentStrategyProject {
  id: string;
  kind: StrategyKind;
  name: string;
  siteId: string;
  siteLabel?: string;
  audience?: string;
  intent?: string[];
  items: ContentStrategyItem[];
  status: StrategyProjectStatus;
  batchId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExistingTitle {
  id: number;
  title: string;
  url: string;
}

export interface CannibalizationRisk {
  topic: string;
  severity: "warning" | "block";
  score: number;
  existing: ExistingTitle;
}

export const CONTENT_STRATEGY_KEY = "content_studio:strategy_projects:v1";
export const MAX_STRATEGY_ITEMS = 20;
export const DEFAULT_CLUSTER_SATELLITES = 5;

function normalized(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

export function uniqueTitles(values: unknown[], limit = MAX_STRATEGY_ITEMS): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const title = String(value || "").replace(/\s+/g, " ").trim();
    const key = normalized(title);
    if (title.length < 3 || !key || seen.has(key)) continue;
    seen.add(key);
    result.push(title.slice(0, 180));
    if (result.length >= limit) break;
  }
  return result;
}

/** Aceita JSON, lista numerada, bullets ou uma pauta por linha. */
export function parseStrategyTitles(raw: string, limit = MAX_STRATEGY_ITEMS): string[] {
  const clean = String(raw || "").replace(/```(?:json)?/gi, "").trim();
  const start = clean.indexOf("[");
  const end = clean.lastIndexOf("]");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(clean.slice(start, end + 1));
      if (Array.isArray(parsed)) {
        const values = parsed.map((item) => typeof item === "string" ? item : item && typeof item === "object" ? (item.title || item.titulo || item.term || item.termo) : "");
        const titles = uniqueTitles(values, limit);
        if (titles.length) return titles;
      }
    } catch {
      // A resposta pode parecer JSON e ainda assim estar truncada; cai na lista.
    }
  }

  return uniqueTitles(
    clean
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:[-*•]+|\d+[.)-])\s*/, "").replace(/^["']|["'],?$/g, "").trim())
      .filter((line) => line && !["[", "]", "{", "}"].includes(line)),
    limit,
  );
}

export function titleSimilarity(a: string, b: string): number {
  const na = normalized(a);
  const nb = normalized(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const aa = new Set(keywords(a));
  const bb = new Set(keywords(b));
  if (!aa.size || !bb.size) return 0;
  let common = 0;
  aa.forEach((word) => { if (bb.has(word)) common++; });
  const containment = common / Math.min(aa.size, bb.size);
  const union = new Set([...aa, ...bb]).size;
  const jaccard = union ? common / union : 0;
  return Number((containment * 0.7 + jaccard * 0.3).toFixed(3));
}

export function assessCannibalization(topics: string[], existing: ExistingTitle[]): CannibalizationRisk[] {
  const risks: CannibalizationRisk[] = [];
  for (const topic of uniqueTitles(topics)) {
    let best: { score: number; existing: ExistingTitle } | null = null;
    for (const candidate of existing) {
      const score = titleSimilarity(topic, candidate.title);
      if (!best || score > best.score) best = { score, existing: candidate };
    }
    if (best && best.score >= 0.42) {
      risks.push({
        topic,
        severity: best.score >= 0.72 ? "block" : "warning",
        score: best.score,
        existing: best.existing,
      });
    }
  }
  return risks.sort((a, b) => b.score - a.score);
}

export function letterOf(title: string): string | undefined {
  const first = normalized(title).charAt(0).toUpperCase();
  return /^[A-Z0-9]$/.test(first) ? first : undefined;
}

export interface DuplicateCandidate extends ExistingTitle {
  date?: string;
}

export interface DuplicateGroup {
  score: number;
  severity: "warning" | "block";
  keep: DuplicateCandidate;
  duplicates: (DuplicateCandidate & { score: number })[];
}

/** O mais antigo costuma ter mais tempo de indexação, então é o candidato a canônico. */
function oldestFirst(a: DuplicateCandidate, b: DuplicateCandidate): number {
  const da = Date.parse(a.date || "");
  const db = Date.parse(b.date || "");
  if (Number.isFinite(da) && Number.isFinite(db) && da !== db) return da - db;
  return a.id - b.id;
}

/**
 * Agrupa conteúdos já publicados cujos títulos se repetem, para consolidar em um
 * canônico. Diferente de assessCannibalization, que checa pautas novas antes de gerar.
 */
export function groupDuplicateTitles(posts: DuplicateCandidate[]): DuplicateGroup[] {
  const pending = posts.filter((post) => post.title.trim().length >= 3);
  const used = new Set<number>();
  const groups: DuplicateGroup[] = [];

  for (let i = 0; i < pending.length; i++) {
    const anchor = pending[i];
    if (used.has(anchor.id)) continue;
    const matches: (DuplicateCandidate & { score: number })[] = [];

    for (let j = i + 1; j < pending.length; j++) {
      const candidate = pending[j];
      if (used.has(candidate.id)) continue;
      const score = titleSimilarity(anchor.title, candidate.title);
      if (score >= 0.42) matches.push({ ...candidate, score });
    }
    if (!matches.length) continue;

    used.add(anchor.id);
    matches.forEach((match) => used.add(match.id));
    const members = [anchor, ...matches].sort(oldestFirst);
    const keep = members[0];
    // Os scores são recalculados contra o canônico, não contra a âncora do laço,
    // para o grupo não afirmar uma semelhança que as linhas exibidas não mostram.
    const duplicates = members
      .filter((member) => member.id !== keep.id)
      .map((member) => ({ ...member, score: titleSimilarity(keep.title, member.title) }))
      .sort((a, b) => b.score - a.score);
    const score = Math.max(...duplicates.map((duplicate) => duplicate.score));
    groups.push({
      score,
      severity: score >= 0.72 ? "block" : "warning",
      keep,
      duplicates,
    });
  }

  return groups.sort((a, b) => b.score - a.score);
}
