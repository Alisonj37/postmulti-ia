// A semana como unidade de trabalho, não o post.
//
// POR QUE ISTO EXISTE:
//
// Quem tem muitos artigos e vários sites não publica *um* post — abastece uma
// fila. O app inteiro, até aqui, só sabia falar de um post por vez: escrever,
// escolher a hora, publicar, repetir. Um artigo que merece cinco posts em
// cinco redes custava cinco voltas na mesma tela, e ninguém conseguia olhar a
// semana inteira para ver que quinta-feira ficou vazia e terça tem três posts
// em cima da mesma hora.
//
// Este módulo é a parte que decide QUANDO cada post entra. É onde moram os
// erros que ninguém vê até acontecer:
//
// • Agendar para um horário que já passou (planejar a semana na quarta-feira
//   e o plano começar na segunda).
// • Empilhar dois posts do mesmo canal na mesma hora, ou grudados demais.
// • Perder um post em silêncio quando não havia horário livre para ele.
//
// Os três estão cobertos por teste. O que não fica aqui: nada de rede, nada
// de fuso do servidor — o planejamento acontece no relógio de quem publica.

import type { SocialChannel } from "./socialPost";

export interface ChannelSchedule {
  /** Horários do dia em que este canal publica, em "HH:MM". */
  times: string[];
  /** Dias da semana em que publica. 0 = domingo. */
  weekdays: number[];
  /** Horas mínimas entre dois posts do mesmo canal. */
  minGapHours: number;
}

const TODOS_OS_DIAS = [0, 1, 2, 3, 4, 5, 6];
const DIAS_UTEIS = [1, 2, 3, 4, 5];

/**
 * Ponto de partida, não verdade revelada.
 *
 * Estes horários são espaçados e plausíveis — não são uma afirmação sobre
 * "melhor horário para engajamento", que varia por público e que eu não teria
 * como comprovar aqui. O LinkedIn em dia útil é a única regra com motivo
 * óbvio: é rede de trabalho, e domingo de manhã ali é conversa com ninguém.
 * Tudo é editável na tela.
 */
export const DEFAULT_SCHEDULE: Record<SocialChannel, ChannelSchedule> = {
  instagram: { times: ["11:00", "18:00"], weekdays: TODOS_OS_DIAS, minGapHours: 5 },
  facebook: { times: ["10:00", "19:00"], weekdays: TODOS_OS_DIAS, minGapHours: 5 },
  linkedin: { times: ["08:30", "12:30"], weekdays: DIAS_UTEIS, minGapHours: 6 },
  youtube: { times: ["17:00"], weekdays: TODOS_OS_DIAS, minGapHours: 20 },
  tiktok: { times: ["12:00", "20:00"], weekdays: TODOS_OS_DIAS, minGapHours: 5 },
  x: { times: ["09:00", "14:00", "19:00"], weekdays: TODOS_OS_DIAS, minGapHours: 3 },
  pinterest: { times: ["15:00"], weekdays: TODOS_OS_DIAS, minGapHours: 20 },
};

/** Segunda-feira da semana da data dada, à meia-noite. */
export function startOfWeek(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  // getDay(): 0 = domingo. Domingo pertence à semana que começou na segunda
  // anterior, seis dias antes — não à que começa amanhã.
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return d;
}

/**
 * Quantos dias ainda restam na semana da data dada, contando o próprio dia.
 *
 * Serve para não abrir a agenda numa semana que já acabou: planejar no domingo
 * à noite não pode oferecer uma grade com um dia só, ainda por cima um em que
 * o LinkedIn nem publica.
 */
export function daysLeftInWeek(now: Date): number {
  return 7 - ((now.getDay() + 6) % 7);
}

export function weekDays(weekStart: Date, days = 7): Date[] {
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + i);
    return d;
  });
}

function atTime(day: Date, time: string): Date | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  const d = new Date(day);
  d.setHours(hour, minute, 0, 0);
  return d;
}

export interface PlanItem {
  id: string;
  channel: SocialChannel;
  /** O texto que vai publicado neste canal. */
  text: string;
  /** Rótulo de origem, para a pessoa reconhecer o post na grade. */
  label?: string;
  /** Imagem do post. Instagram e TikTok recusam post sem mídia. */
  imageUrl?: string;
}

export interface PlannedPost extends PlanItem {
  /** Data e hora escolhidas, em ISO. */
  at: string;
}

export interface PlanResult {
  planned: PlannedPost[];
  /** O que não coube. Sumir em silêncio seria pior do que não planejar. */
  unplaced: PlanItem[];
}

export interface PlanOptions {
  weekStart: Date;
  /** Agora — horário já passado não vira agendamento. */
  now: Date;
  schedule?: Partial<Record<SocialChannel, ChannelSchedule>>;
  /** Horários já ocupados por posts que já existem. */
  taken?: { channel: SocialChannel; at: string }[];
  days?: number;
}

const HORA = 60 * 60 * 1000;

/**
 * Distribui os posts pelos horários livres da semana.
 *
 * Um canal de cada vez, em ordem: cada post pega o próximo horário do canal
 * que ainda não passou e que respeita o intervalo mínimo em relação ao que já
 * está marcado — incluindo os posts que este mesmo planejamento acabou de
 * marcar.
 */
export function planWeek(items: PlanItem[], options: PlanOptions): PlanResult {
  const planned: PlannedPost[] = [];
  const unplaced: PlanItem[] = [];
  const days = weekDays(options.weekStart, options.days ?? 7);

  // Por canal, para o intervalo mínimo valer entre posts do mesmo canal — dois
  // posts em redes diferentes na mesma hora são normais.
  const ocupados = new Map<SocialChannel, number[]>();
  for (const t of options.taken ?? []) {
    const ms = new Date(t.at).getTime();
    if (Number.isNaN(ms)) continue;
    ocupados.set(t.channel, [...(ocupados.get(t.channel) ?? []), ms]);
  }

  const porCanal = new Map<SocialChannel, PlanItem[]>();
  for (const item of items) {
    porCanal.set(item.channel, [...(porCanal.get(item.channel) ?? []), item]);
  }

  for (const [channel, doCanal] of porCanal) {
    const conf = options.schedule?.[channel] ?? DEFAULT_SCHEDULE[channel];
    const gap = conf.minGapHours * HORA;

    const candidatos = days
      .filter((d) => conf.weekdays.includes(d.getDay()))
      .flatMap((d) => conf.times.map((t) => atTime(d, t)))
      .filter((d): d is Date => d !== null)
      .map((d) => d.getTime())
      .filter((ms) => ms > options.now.getTime())
      .sort((a, b) => a - b);

    let i = 0;
    for (const item of doCanal) {
      let escolhido: number | null = null;
      while (i < candidatos.length) {
        const ms = candidatos[i];
        i++;
        const perto = (ocupados.get(channel) ?? []).some((outro) => Math.abs(outro - ms) < gap);
        if (perto) continue;
        escolhido = ms;
        break;
      }

      if (escolhido === null) {
        unplaced.push(item);
        continue;
      }
      ocupados.set(channel, [...(ocupados.get(channel) ?? []), escolhido]);
      planned.push({ ...item, at: new Date(escolhido).toISOString() });
    }
  }

  planned.sort((a, b) => a.at.localeCompare(b.at));
  return { planned, unplaced };
}

/** Agrupa o plano por dia, para desenhar a grade da semana. */
export function groupByDay(planned: PlannedPost[], weekStart: Date, days = 7): PlannedPost[][] {
  return weekDays(weekStart, days).map((day) =>
    planned.filter((p) => {
      const d = new Date(p.at);
      return (
        d.getFullYear() === day.getFullYear() && d.getMonth() === day.getMonth() && d.getDate() === day.getDate()
      );
    }),
  );
}

// ─────────────── FREQUÊNCIA, SEMANA CHEIA E IMAGEM ───────────────

export type Frequencia = "1" | "2";

/**
 * A grade com UM horário por dia em cada canal.
 *
 * O padrão tem dois horários por dia, e sete cliques em "Distribuir" enchiam
 * segunda a quinta em vez de segunda a domingo. Com um horário e intervalo de
 * 20 h, cada post cai num dia diferente. Fica o horário da noite (o último da
 * lista), quando há mais gente no celular — e ele continua editável na grade.
 */
export function gradePorFrequencia(freq: Frequencia): Record<SocialChannel, ChannelSchedule> {
  if (freq === "2") return DEFAULT_SCHEDULE;
  const saida = {} as Record<SocialChannel, ChannelSchedule>;
  for (const [canal, conf] of Object.entries(DEFAULT_SCHEDULE) as [SocialChannel, ChannelSchedule][]) {
    saida[canal] = { ...conf, times: [conf.times[conf.times.length - 1]], minGapHours: Math.max(conf.minGapHours, 20) };
  }
  return saida;
}

/**
 * Um ângulo diferente para cada dia. Sete posts iguais sobre o mesmo assunto
 * seriam repetição; o mesmo assunto por sete portas é uma semana de conteúdo.
 */
export const ANGULOS_DA_SEMANA = [
  "Apresente o assunto com um gancho de curiosidade.",
  "Dê uma dica prática que a pessoa possa usar hoje.",
  "Mostre um erro comum sobre o assunto e como evitar.",
  "Faça uma pergunta ao público e convide a responder nos comentários.",
  "Explique o porquê: o motivo por trás do assunto, em linguagem simples.",
  "Resuma o assunto em três pontos curtos.",
  "Feche a semana com uma chamada direta para saber mais.",
];

/** Quantos dias da semana ainda podem receber post (a semana atual perde os que já passaram). */
export function diasRestantes(weekStart: Date, now: Date): number {
  const fim = new Date(weekStart);
  fim.setDate(fim.getDate() + 7);
  if (now.getTime() >= fim.getTime()) return 0;
  if (now.getTime() < weekStart.getTime()) return 7;
  return daysLeftInWeek(now);
}

/** Redes que recusam post só com texto. */
export const CANAIS_QUE_EXIGEM_MIDIA: SocialChannel[] = ["instagram", "tiktok", "youtube", "pinterest"];

export function exigeMidia(channel: SocialChannel): boolean {
  return CANAIS_QUE_EXIGEM_MIDIA.includes(channel);
}

/** O pedido de imagem de um dia: o assunto pelo ângulo do dia, sem texto na arte. */
export function promptDeImagem(tema: string, angulo: string): string {
  return [
    `Imagem para post de rede social sobre: ${tema}.`,
    `Ideia do post: ${angulo}`,
    "Fotografia ou ilustração editorial, vibrante, composição limpa, que represente o assunto de forma concreta.",
    "Não escreva nenhum texto, letra ou logotipo na imagem.",
  ].join(" ");
}

// ─────────────── FORMATO DA IMAGEM POR REDE ───────────────

export type FormatoImagem = "1:1" | "4:5" | "9:16" | "16:9" | "2:3";

/**
 * O formato em que cada rede mostra a imagem do post sem cortar:
 * Instagram e Facebook no retrato 4:5 (ocupa mais tela no feed), LinkedIn no
 * quadrado, TikTok e Pinterest em pé, X e YouTube deitados.
 */
export const FORMATO_DA_REDE: Record<SocialChannel, FormatoImagem> = {
  instagram: "4:5",
  facebook: "4:5",
  linkedin: "1:1",
  tiktok: "9:16",
  youtube: "16:9",
  x: "16:9",
  pinterest: "2:3",
};

export type GeradorDeImagem = "cloudflare" | "seedream" | "kie";

/**
 * O Seedream só gera 1:1, 4:5, 9:16 e 16:9. O 2:3 do Pinterest cai no 9:16,
 * o mais próximo em pé.
 */
export function formatoParaGerador(formato: FormatoImagem, gerador: GeradorDeImagem): FormatoImagem {
  if (gerador === "seedream" && formato === "2:3") return "9:16";
  return formato;
}

/** Posts sem imagem: nenhum post é agendado só com texto. */
export function postsSemImagem<T extends { imageUrl?: string }>(posts: T[]): T[] {
  return posts.filter((p) => !p.imageUrl);
}
