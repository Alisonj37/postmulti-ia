// O idioma escolhido, disponível para o aplicativo inteiro.
//
// Fica num contexto pelo mesmo motivo da conta: toda tela precisa dele, e cada
// uma resolvendo por conta própria daria telas em idiomas diferentes na mesma
// sessão — o cabeçalho em inglês e o corpo em português é pior do que tudo em
// português.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  CHAVE_DO_IDIOMA,
  IDIOMA_PADRAO,
  carregarIdioma,
  idiomaCarregado,
  codigoDoDocumento,
  formatarData,
  formatarDataHora,
  formatarNumero,
  formatarPreco,
  resolverIdioma,
  traduzir,
  type ChaveDeTexto,
  type Idioma,
} from "@/lib/i18n";

/**
 * O tradutor, como tipo próprio.
 *
 * Existe porque nem todo texto é montado dentro de um componente: funções
 * auxiliares fora do render — "há 3min", "comentário com X → DM na hora" —
 * também escrevem frase, e elas não podem chamar hook. Recebendo o tradutor
 * de quem as chama, continuam puras e passam a falar o idioma de quem lê.
 */
export type Traduzir = (chave: ChaveDeTexto, valores?: Record<string, string | number>) => string;

export interface EstadoDoIdioma {
  idioma: Idioma;
  definirIdioma: (novo: Idioma) => void;
  /** O texto de uma chave. Só chaves que existem em português são aceitas. */
  t: Traduzir;
  data: (quando: Date | number) => string;
  /** Data com hora — histórico, agendamento, "publicado em". */
  dataHora: (quando: Date | number | string) => string;
  numero: (valor: number, opcoes?: Intl.NumberFormatOptions) => string;
  /** Preço na moeda em que ele é cobrado, no formato de quem lê. */
  preco: (valor: number, moeda?: string) => string;
}

// O valor padrão precisa se comportar EXATAMENTE como o provider, só que no
// idioma padrão. Um padrão que "quase" funciona — que esquecesse de repassar os
// {marcadores}, por exemplo — faria uma tela fora do provider mostrar
// "Venceu em {data}." literalmente, e isso só apareceria em produção.
const IdiomaContext = createContext<EstadoDoIdioma>({
  idioma: IDIOMA_PADRAO,
  definirIdioma: () => {},
  t: (chave, valores) => traduzir(IDIOMA_PADRAO, chave, valores),
  data: (quando) => formatarData(IDIOMA_PADRAO, quando),
  dataHora: (quando) => formatarDataHora(IDIOMA_PADRAO, quando),
  numero: (valor, opcoes) => formatarNumero(IDIOMA_PADRAO, valor, opcoes),
  preco: (valor, moeda) => formatarPreco(IDIOMA_PADRAO, valor, moeda),
});

/**
 * A escolha guardada no navegador.
 *
 * Em try/catch porque `localStorage` LANÇA, e não apenas devolve vazio, quando
 * o navegador está com dados de site bloqueados ou numa janela anônima com
 * restrição. Sem isto, o aplicativo inteiro deixaria de abrir para essa
 * pessoa — por causa da preferência de idioma, que é a coisa menos importante
 * da tela.
 */
function idiomaGuardado(): string | null {
  try {
    return localStorage.getItem(CHAVE_DO_IDIOMA);
  } catch {
    return null;
  }
}

function guardarIdioma(idioma: Idioma): void {
  try {
    localStorage.setItem(CHAVE_DO_IDIOMA, idioma);
  } catch {
    /* preferência não guardada é um incômodo; travar a tela seria um defeito */
  }
}

export function IdiomaProvider({ children }: { children: ReactNode }) {
  // Resolvido UMA vez, na montagem: trocar o idioma no meio da leitura porque
  // o navegador reportou outra preferência seria assustador.
  const [idioma, setIdioma] = useState<Idioma>(() =>
    resolverIdioma(idiomaGuardado(), typeof navigator === "undefined" ? [] : navigator.languages ?? [navigator.language]),
  );

  // Idioma ainda não baixado (o main.tsx já espera o de quem chega; isto cobre
  // quem monta o provider sem passar por lá): baixa e redesenha.
  const [, setVersao] = useState(0);
  useEffect(() => {
    if (idiomaCarregado(idioma)) return;
    let vivo = true;
    void carregarIdioma(idioma).then(() => { if (vivo) setVersao((v) => v + 1); });
    return () => { vivo = false; };
  }, [idioma]);

  // O `lang` do documento acompanha a escolha — é o que o leitor de tela usa
  // para pronunciar, e o navegador para oferecer tradução da página.
  useEffect(() => {
    document.documentElement.lang = codigoDoDocumento(idioma);
  }, [idioma]);

  const definirIdioma = useCallback((novo: Idioma) => {
    guardarIdioma(novo);
    try {
      localStorage.setItem("pmia_post_language", novo);
    } catch {
      /* ignore */
    }
    // Já baixado ou sem arquivo de dicionário externo: troca na hora.
    // Ainda não: troca assim que o dicionário chegar.
    if (idiomaCarregado(novo)) {
      setIdioma(novo);
    } else {
      void carregarIdioma(novo).then(() => setIdioma(novo));
      // Se não houver carregador sob demanda, aplica imediatamente
      if (!idiomaCarregado(novo)) setIdioma(novo);
    }
  }, []);

  const valor = useMemo<EstadoDoIdioma>(
    () => ({
      idioma,
      definirIdioma,
      t: (chave, valores) => traduzir(idioma, chave, valores),
      data: (quando) => formatarData(idioma, quando),
      dataHora: (quando) => formatarDataHora(idioma, quando),
      numero: (v, opcoes) => formatarNumero(idioma, v, opcoes),
      preco: (v, moeda) => formatarPreco(idioma, v, moeda),
    }),
    [idioma, definirIdioma],
  );

  return <IdiomaContext.Provider value={valor}>{children}</IdiomaContext.Provider>;
}

export function useIdioma(): EstadoDoIdioma {
  return useContext(IdiomaContext);
}
