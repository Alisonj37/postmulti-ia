// Local automations store (replaces the Supabase "automations" table).
// Automations here are configuration records shown in the UI; they are kept in
// the browser so the page works without the Supabase backend.

export interface Automation {
  id: string;
  name: string;
  description: string | null;
  type: string;
  is_active: boolean;
  runs: number;
  last_run: string | null;
}

const STORE_KEY = "pmia_automations";

const SEED: Automation[] = [
  { id: "seed-1", name: "Auto-repost Instagram → X", description: "Replica posts do Instagram no X", type: "repost", is_active: false, runs: 0, last_run: null },
  { id: "seed-2", name: "Gerador de Hashtags", description: "Sugere hashtags com IA ao publicar", type: "hashtags", is_active: false, runs: 0, last_run: null },
];

export function loadAutomations(): Automation[] {
  const raw = localStorage.getItem(STORE_KEY);
  if (!raw) {
    localStorage.setItem(STORE_KEY, JSON.stringify(SEED));
    return [...SEED];
  }
  try {
    return JSON.parse(raw) as Automation[];
  } catch {
    return [...SEED];
  }
}

function persist(list: Automation[]) {
  localStorage.setItem(STORE_KEY, JSON.stringify(list));
}

export function setAutomationActive(id: string, active: boolean): Automation[] {
  const list = loadAutomations().map((a) => (a.id === id ? { ...a, is_active: active } : a));
  persist(list);
  return list;
}

export function addAutomation(input: { name: string; description: string; type: string; is_active: boolean }): Automation {
  const list = loadAutomations();
  const item: Automation = {
    id: `auto-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: input.name,
    description: input.description,
    type: input.type,
    is_active: input.is_active,
    runs: 0,
    last_run: null,
  };
  persist([...list, item]);
  return item;
}

export function deleteAutomation(id: string): Automation[] {
  const list = loadAutomations().filter((a) => a.id !== id);
  persist(list);
  return list;
}
