// O kit de marca: logo, cores e tom de voz de cada cliente.
//
// ===================== O PROBLEMA QUE ISTO RESOLVE =====================
//
// O aplicativo gera carrossel, capa e artigo — e tudo sai com a cara do
// aplicativo, não com a cara da marca. Para quem atende vários clientes, essa
// é a diferença entre entregar uma peça e entregar "conteúdo de IA": o cliente
// reconhece na hora que aquilo não é dele.
//
// O kit mora POR PERFIL porque perfil já é "um cliente ou marca" neste
// aplicativo. Uma agência com cinco clientes tem cinco kits, e trocar de perfil
// troca a identidade das peças junto.
//
// ============ A PARTE DIFÍCIL NÃO É GUARDAR A COR. É USÁ-LA. ============
//
// Um campo de cor que aceita qualquer valor e joga direto no tema produz peça
// ilegível: fundo amarelo com texto branco, fundo bege com tinta creme. E o
// erro não aparece para quem escolheu — aparece para o cliente final.
//
// Então a cor da TINTA nunca é escolhida pela pessoa: é DERIVADA do fundo, por
// contraste. É isso que separa um kit de marca de um seletor de cor.

/** Contraste mínimo entre tinta e fundo. 4.5:1 é o piso do WCAG para texto. */
export const CONTRASTE_MINIMO = 4.5;

export interface KitDeMarca {
  /** O nome como a marca se escreve. Vai na assinatura das peças. */
  nomeDaMarca?: string;
  /** Endereço do logo. Só URL: o aplicativo não hospeda arquivo por conta disto. */
  logoUrl?: string;
  /** Fundo das peças. */
  corDeFundo?: string;
  /** Acento — aparece em pouca superfície, é pontuação e não preenchimento. */
  corDeDestaque?: string;
  /** Como a marca fala. Entra no prompt dos textos. */
  tomDeVoz?: string;
}

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function ehCorValida(valor: unknown): boolean {
  return typeof valor === "string" && HEX.test(valor.trim());
}

/** #abc → #aabbcc, para o resto do módulo lidar com um formato só. */
export function normalizarCor(valor: string): string {
  const cor = valor.trim().toLowerCase();
  if (cor.length !== 4) return cor;
  return `#${cor[1]}${cor[1]}${cor[2]}${cor[2]}${cor[3]}${cor[3]}`;
}

function canais(cor: string): [number, number, number] {
  const c = normalizarCor(cor);
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}

/**
 * Luminância relativa, na fórmula do WCAG.
 *
 * Não é a média dos canais: o olho enxerga verde muito mais que azul, e usar a
 * média faria azul-escuro passar por "claro" e receber tinta preta ilegível.
 */
export function luminancia(cor: string): number {
  const [r, g, b] = canais(cor).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste entre duas cores: 1 (iguais) a 21 (preto e branco). */
export function contraste(a: string, b: string): number {
  const la = luminancia(a);
  const lb = luminancia(b);
  const [claro, escuro] = la > lb ? [la, lb] : [lb, la];
  return (claro + 0.05) / (escuro + 0.05);
}

/** O fundo é escuro? Decide se a peça usa tinta clara ou escura. */
export function ehFundoEscuro(cor: string): boolean {
  return luminancia(cor) < 0.5;
}

// Duas escadas de tinta, da mais agradável à mais extrema. As suaves são
// preferidas — branco puro sobre fundo escuro vibra e cansa a leitura —, mas
// legibilidade ganha de estética quando as duas não cabem juntas.
const TINTAS_CLARAS = ["#f7f7f5", "#ffffff"];
const TINTAS_ESCURAS = ["#111113", "#000000"];

/**
 * A tinta que se lê sobre este fundo.
 *
 * Escolhida por contraste MEDIDO, e não por "se é escuro use branco": um fundo
 * cinza-médio falha nos dois, e aí a resposta certa é o que contrastar mais.
 *
 * A escada existe por um caso real que o teste pegou: o roxo #7B61FF fica em
 * 4,48 contra a tinta clara suave — a um décimo do mínimo. Com duas tintas
 * fixas, esse fundo produziria peça reprovada. Sobe-se para o branco puro só
 * quando é preciso.
 */
export function tintaSobre(fundo: string): string {
  const escada = luminancia(fundo) < 0.5 ? TINTAS_CLARAS : TINTAS_ESCURAS;
  for (const tinta of escada) {
    if (contraste(tinta, fundo) >= CONTRASTE_MINIMO) return tinta;
  }
  // Nenhuma da escada preferida chegou lá: vale o que contrastar mais entre
  // todas as quatro. Um fundo assim é raro, mas existe (roxos e verdes médios).
  return [...TINTAS_CLARAS, ...TINTAS_ESCURAS].reduce((melhor, tinta) =>
    contraste(tinta, fundo) > contraste(melhor, fundo) ? tinta : melhor,
  );
}

/**
 * Mistura a cor com o fundo, para gerar superfície e filete a partir dela.
 *
 * `quanto` é 0 (só o fundo) a 1 (só a cor).
 */
function misturar(fundo: string, cor: string, quanto: number): string {
  const a = canais(fundo);
  const b = canais(cor);
  const canal = (i: number) => Math.round(a[i] + (b[i] - a[i]) * quanto);
  return `#${[0, 1, 2].map((i) => canal(i).toString(16).padStart(2, "0")).join("")}`;
}

export interface TemaDaMarca {
  id: string;
  name: string;
  emoji: string;
  description: string;
  bg: string;
  surface: string;
  ink: string;
  inkSoft: string;
  accent: string;
  rule: string;
  dark: boolean;
}

/** O kit tem cor suficiente para virar tema? */
export function kitTemCores(kit: KitDeMarca | null | undefined): boolean {
  return Boolean(kit && ehCorValida(kit.corDeFundo) && ehCorValida(kit.corDeDestaque));
}

/**
 * O tema das peças desta marca.
 *
 * Só o FUNDO e o ACENTO vêm da pessoa. Tinta, superfície e filete são
 * derivados — ver o comentário do topo: são eles que decidem se a peça é
 * legível, e essa decisão não pode ser um campo de formulário.
 *
 * Devolve `null` quando não há cores: melhor não oferecer o tema do que
 * oferecer um tema quebrado.
 */
export function temaDaMarca(kit: KitDeMarca | null | undefined): TemaDaMarca | null {
  if (!kitTemCores(kit)) return null;

  const bg = normalizarCor(kit!.corDeFundo!);
  const escolhido = normalizarCor(kit!.corDeDestaque!);
  const escuro = ehFundoEscuro(bg);
  const ink = tintaSobre(bg);

  // O ACENTO É CORRIGIDO, NÃO RECUSADO. Uma marca cujo acento some no próprio
  // fundo (azul-marinho sobre preto) continua tendo direito ao tema: o acento
  // é puxado na direção da tinta até dar para ver. Recusar mandaria a pessoa
  // escolher outra cor de marca, o que não é decisão do aplicativo.
  let accent = escolhido;
  for (let passo = 1; passo <= 6 && contraste(accent, bg) < 3; passo++) {
    accent = misturar(escolhido, ink, passo * 0.12);
  }

  return {
    id: "marca",
    name: kit!.nomeDaMarca?.trim() || "Minha marca",
    emoji: "🎨",
    description: "As cores do seu kit de marca",
    bg,
    surface: misturar(bg, ink, 0.07),
    ink,
    inkSoft: misturar(bg, ink, 0.62),
    accent,
    rule: misturar(bg, ink, 0.16),
    dark: escuro,
  };
}

/**
 * O tom de voz, pronto para entrar no prompt.
 *
 * Cortado em 300 caracteres: é uma instrução de estilo, não um briefing. Um
 * texto longo demais aqui rouba espaço do que realmente importa no prompt e
 * faz o modelo obedecer menos, não mais.
 */
export function tomDoKit(kit: KitDeMarca | null | undefined): string {
  return (kit?.tomDeVoz || "").trim().slice(0, 300);
}

/** Guarda só o que é válido — campo torto não vira peça torta depois. */
export function limparKit(bruto: Partial<KitDeMarca>): KitDeMarca {
  const texto = (v: unknown, max: number) => {
    const s = typeof v === "string" ? v.trim() : "";
    return s ? s.slice(0, max) : undefined;
  };
  const cor = (v: unknown) => (ehCorValida(v) ? normalizarCor(v as string) : undefined);
  return {
    nomeDaMarca: texto(bruto.nomeDaMarca, 60),
    // Só http(s): um `javascript:` no logo viraria execução na página que o
    // mostrar, e o logo é justamente o campo que vai para dentro das peças.
    logoUrl: /^https?:\/\//i.test(String(bruto.logoUrl || "")) ? texto(bruto.logoUrl, 500) : undefined,
    corDeFundo: cor(bruto.corDeFundo),
    corDeDestaque: cor(bruto.corDeDestaque),
    tomDeVoz: texto(bruto.tomDeVoz, 300),
  };
}
