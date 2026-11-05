// Um vídeo inteiro numa geração só, sem dividir em cenas e sem render final.
//
// ── POR QUE ISTO EXISTE
//
// O HyperFrames monta vídeo por CENAS: gera um clipe para cada trecho do
// roteiro e depois junta tudo com ffmpeg. Isso é obrigatório acima de doze
// segundos, porque nenhum modelo disponível hoje gera mais que isso de uma vez
// — o Seedance para em 12s e o Veo, do Kie.ai, em 10s.
//
// Abaixo desse teto, porém, a divisão é trabalho desperdiçado: são N chamadas
// pagas em vez de uma, mais uma renderização que pode falhar, para um
// resultado que o modelo entregaria pronto. E cada junção é uma emenda a mais
// onde a imagem pode não casar.
//
// ── O LIMITE NÃO É ESCOLHA NOSSA
//
// DOZE SEGUNDOS é o que a API da BytePlus aceita para o Seedance. Pedir mais
// não dá erro: a rota corta para 12 silenciosamente. Por isso o corte também
// mora aqui, onde a tela consegue AVISAR antes de a pessoa esperar por um
// vídeo de 16s e receber um de 12.

/** O máximo que o Seedance gera numa chamada. Limite da BytePlus, não nosso. */
export const MAXIMO_DE_SEGUNDOS = 12;
/** O máximo que o Google Gemini Omni Flash 1.1 gera numa chamada (até 10s). */
export const MAXIMO_DE_SEGUNDOS_OMNI = 10;
/** Menos que isto não vira vídeo, vira piscada. */
export const MINIMO_DE_SEGUNDOS = 2;

export function maximoDeSegundosPorModelo(modelo?: string): number {
  const m = String(modelo || "").trim().toLowerCase();
  if (
    m === "gemini-omni-1.1-flash" ||
    m === "google/gemini-omni-flash-1-1" ||
    m === "gemini-omni-video" ||
    m.startsWith("gemini-omni")
  ) {
    return MAXIMO_DE_SEGUNDOS_OMNI;
  }
  return MAXIMO_DE_SEGUNDOS;
}

export interface VeredictoDeDuracao {
  /** A duração que será pedida de fato. */
  segundos: number;
  /** Verdadeiro quando o pedido não cabe numa geração só. */
  precisaDeCenas: boolean;
}

/**
 * O que fazer com a duração pedida.
 *
 * Não corrige em silêncio o que não cabe: devolve `precisaDeCenas` para a tela
 * dizer à pessoa que, acima do limite do modelo (10s no Omni Flash 1.1 ou 12s
 * no Seedance), o caminho é a montagem por cenas.
 */
export function avaliarDuracao(pedida: unknown, modelo?: string): VeredictoDeDuracao {
  const teto = maximoDeSegundosPorModelo(modelo);
  const bruto = Number(pedida);
  if (!Number.isFinite(bruto) || bruto <= 0) {
    return { segundos: MINIMO_DE_SEGUNDOS, precisaDeCenas: false };
  }
  const inteiro = Math.round(bruto);
  if (inteiro > teto) return { segundos: teto, precisaDeCenas: true };
  return { segundos: Math.max(MINIMO_DE_SEGUNDOS, inteiro), precisaDeCenas: false };
}

export interface PedidoDeVideoUnico {
  roteiro: string;
  marca?: string;
  cta?: string;
  instrucaoPropria?: string;
}

/** Limpa espaços repetidos e quebras, que só gastam tokens do prompt. */
function limpar(valor: string): string {
  return String(valor || "").replace(/\s+/g, " ").trim();
}

/**
 * O roteiro inteiro vira UM prompt.
 *
 * Ao contrário do caminho por cenas, aqui o modelo recebe a história completa
 * e decide sozinho o ritmo interno. Por isso o pedido diz "uma tomada
 * contínua": sem essa instrução o Seedance costuma inventar cortes, e o
 * resultado fica com a mesma cara emendada que este modo existe para evitar.
 *
 * Sai em INGLÊS por decisão técnica, não de gosto: os modelos de vídeo foram
 * treinados majoritariamente nessa língua, e o mesmo pedido em português
 * devolve resultado pior. O roteiro do cliente entra como está — é ele que
 * carrega o conteúdo.
 */
export function promptDeVideoUnico(pedido: PedidoDeVideoUnico): string {
  const roteiro = limpar(pedido.roteiro);
  if (!roteiro) return "";

  const partes = [
    "One continuous cinematic shot for a social media video, realistic, high detail.",
    "No on-screen text, no captions, no watermark, no logo.",
    `The video must tell this in a single flowing take: ${roteiro}`,
  ];

  const marca = limpar(pedido.marca || "");
  if (marca) partes.push(`Visual mood consistent with the brand "${marca}".`);

  const cta = limpar(pedido.cta || "");
  // O CTA entra como INTENÇÃO, não como texto: pedir a frase escrita traria
  // letras tortas na imagem, que é o defeito clássico de texto gerado por IA.
  if (cta) partes.push(`End on a shot that visually invites the viewer to: ${cta}`);

  const extra = limpar(pedido.instrucaoPropria || "");
  if (extra) partes.push(extra);

  return partes.join(" ");
}
