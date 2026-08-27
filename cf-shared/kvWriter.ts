// Gravação no KV respeitando o limite de UMA ESCRITA POR SEGUNDO POR CHAVE.
//
// O PROBLEMA QUE ISTO RESOLVE:
//
// O Cloudflare KV recusa (429) a segunda escrita na mesma chave dentro do mesmo
// segundo. O laço do agente gravava a conversa inteira depois da mensagem do
// modelo e de novo depois de CADA ferramenta — num passo que chama três
// ferramentas são quatro escritas na mesma chave em poucos segundos, com as
// últimas recusadas.
//
// O estrago não parecia um erro de gravação. A escrita recusada derrubava a
// tarefa; a conversa ficava marcada como "trabalhando" para sempre e as
// mensagens do passo não estavam lá. Ou seja: o sintoma era "o Max travou e
// perdeu a memória", que não aponta para lugar nenhum perto da causa.
//
// POR QUE COALESCER RESOLVE DE VERDADE:
//
// Cada gravação manda a conversa INTEIRA — é uma foto, não um diário. Então
// duas gravações seguidas na mesma chave não somam nada: a segunda contém tudo
// que a primeira tinha. Guardar só a mais nova e escrever uma vez é idêntico em
// resultado, e cabe no limite. Não é perda de dado, é remover repetição.

/** O mínimo que o KV exige entre duas escritas na mesma chave, com folga. */
export const MIN_WRITE_INTERVAL_MS = 1100;

interface KVPut {
  put(key: string, value: string): Promise<void>;
}

const sleep = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

/**
 * Enfileira gravações por chave: no máximo uma por segundo, sempre a mais nova.
 *
 * Um valor novo agendado enquanto o anterior ainda espera SUBSTITUI o anterior
 * — quem chegou depois já contém o que o outro tinha.
 */
export class CoalescingKvWriter {
  private ultimaEscrita = new Map<string, number>();
  private pendente = new Map<string, string>();
  private emAndamento = new Map<string, Promise<void>>();

  constructor(
    private readonly kv: KVPut,
    private readonly minIntervalMs = MIN_WRITE_INTERVAL_MS,
  ) {}

  /**
   * Agenda a gravação. A promessa devolvida termina quando este valor — ou um
   * mais novo, que o substituiu — chegou no KV.
   */
  write(key: string, value: string): Promise<void> {
    this.pendente.set(key, value);

    let corrente = this.emAndamento.get(key);
    if (!corrente) {
      corrente = this.drenar(key).finally(() => {
        this.emAndamento.delete(key);
      });
      this.emAndamento.set(key, corrente);
    }
    return corrente;
  }

  private async drenar(key: string): Promise<void> {
    while (this.pendente.has(key)) {
      const desdeUltima = Date.now() - (this.ultimaEscrita.get(key) ?? 0);
      if (desdeUltima < this.minIntervalMs) await sleep(this.minIntervalMs - desdeUltima);

      // Pega o valor DEPOIS da espera: se algo mais novo chegou enquanto
      // esperávamos, é ele que vale.
      const valor = this.pendente.get(key);
      if (valor === undefined) return;
      this.pendente.delete(key);
      this.ultimaEscrita.set(key, Date.now());

      try {
        await this.kv.put(key, valor);
      } catch {
        // Uma tentativa a mais depois do intervalo. Se falhar de novo, engole:
        // perder o registro é ruim, mas derrubar a tarefa que está publicando
        // por causa dele é pior.
        await sleep(this.minIntervalMs);
        try {
          this.ultimaEscrita.set(key, Date.now());
          await this.kv.put(key, valor);
        } catch {
          /* segue o trabalho */
        }
      }
    }
  }

  /** Espera tudo que ficou agendado. Precisa ser chamado antes de a tarefa acabar. */
  async flush(): Promise<void> {
    while (this.emAndamento.size > 0) {
      await Promise.all([...this.emAndamento.values()]);
    }
  }
}
