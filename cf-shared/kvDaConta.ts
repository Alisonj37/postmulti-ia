// O KV visto de dentro de uma conta.
//
// POR QUE ISTO EXISTE:
//
// O aplicativo nasceu de dono único, e por isso guarda tudo em chave global do
// KV: "api_keys", "profiles", "video_job:<id>". Com dois clientes, isso é o dado
// de um aparecendo para o outro — e a chave de API de um sendo gasta pelo outro.
//
// Em vez de sair trocando o nome de cada chave em cinquenta arquivos (onde uma
// esquecida vira vazamento silencioso), este módulo embrulha o próprio KV: as
// rotas continuam pedindo "api_keys", e quem traduz para
// "c:<id-da-conta>:api_keys" é o embrulho. Um lugar só para acertar, um lugar só
// para conferir.
//
// ========================= A MIGRAÇÃO DO DONO, SEM SUSTO =========================
//
// O dono já tem dados nas chaves globais, e eles não podem sumir quando a conta
// dele passar a existir. Por isso existe `herdarGlobais`: a leitura tenta a
// chave da conta e, se não houver nada, CAI NA CHAVE GLOBAL antiga. A escrita
// sempre vai para a chave da conta. Na prática, cada dado migra sozinho no
// primeiro salvamento.
//
// E isso vale SÓ PARA O DONO. Se a herança fosse geral, um cliente novo abriria
// o aplicativo já enxergando as chaves de API do dono — exatamente o vazamento
// que este arquivo existe para impedir. É por isso que o parâmetro é explícito
// e não tem padrão verdadeiro.
//
// ============================== APAGAR APAGA OS DOIS ==============================
//
// Quando há herança, apagar precisa apagar a chave da conta E a global. Apagar
// só a da conta faria o valor antigo RESSUSCITAR na leitura seguinte, pela
// própria regra de reserva acima.

export interface KVBasico {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete?(key: string): Promise<void>;
  list?(options: { prefix: string }): Promise<{ keys: { name: string }[] }>;
}

export interface OpcoesDoEscopo {
  /**
   * Ler as chaves globais antigas quando a chave da conta ainda não existe.
   * SÓ para a conta do dono — ver o comentário do topo.
   */
  herdarGlobais?: boolean;
}

/** O prefixo de todas as chaves desta conta. */
export function prefixoDaConta(contaId: string): string {
  return `c:${contaId}:`;
}

/**
 * Devolve um KV que enxerga apenas o pedaço desta conta.
 *
 * Sem `contaId`, devolve o KV original sem embrulho nenhum: é o que mantém a
 * instalação de dono único funcionando exatamente como sempre funcionou.
 */
export function kvDaConta<T extends KVBasico>(kv: T | undefined, contaId: string | null | undefined, opcoes: OpcoesDoEscopo = {}): T | undefined {
  if (!kv || !contaId) return kv;
  const prefixo = prefixoDaConta(contaId);
  const herdar = opcoes.herdarGlobais === true;

  const escopo: KVBasico = {
    async get(chave: string) {
      const daConta = await kv.get(prefixo + chave);
      if (daConta !== null && daConta !== undefined) return daConta;
      return herdar ? kv.get(chave) : null;
    },

    async put(chave: string, valor: string, opcoesDoPut?: { expirationTtl?: number }) {
      await kv.put(prefixo + chave, valor, opcoesDoPut);
    },

    async delete(chave: string) {
      await kv.delete?.(prefixo + chave);
      // Sem isto, o valor global voltaria a aparecer na próxima leitura.
      if (herdar) await kv.delete?.(chave);
    },

    async list(opcoesDaLista: { prefix: string }) {
      if (typeof kv.list !== "function") return { keys: [] };
      const { keys } = await kv.list({ prefix: prefixo + (opcoesDaLista?.prefix || "") });
      // Quem chamou pediu por "video_job:"; devolver "c:<id>:video_job:..."
      // faria o chamador trabalhar com um nome que ele não sabe montar de volta.
      return { keys: keys.map(({ name }) => ({ name: name.slice(prefixo.length) })) };
    },
  };

  return escopo as T;
}
