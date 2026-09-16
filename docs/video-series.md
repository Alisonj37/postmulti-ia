# Séries e personagens

Entrada: `/video-studio?mode=series`. Usa o KV já configurado e permite escolher **HyperFrames + BytePlus** ou **Kie.ai + HyperFrames**. A geração muda de provedor; a montagem final continua no renderer HyperFrames existente.

## Produção

1. Crie a série e cadastre personagens, cenários e objetos, com descrição e imagem oficial. As referências podem vir de upload ou da Biblioteca de Mídia.
2. Crie o episódio: ele recebe uma cópia do elenco da série. Edições futuras do elenco principal não reescrevem esse episódio.
3. Em cada cena, selecione os elementos presentes. Escreva cada turno como `Personagem: fala`. O servidor confirma que o personagem está na cena e instrui o modelo a mover somente a boca do falante ativo; os demais reagem com a boca fechada. Não são criadas legendas nem voz de narrador.
4. Escolha o motor e o modelo. No BytePlus estão disponíveis Seedance 2.5, 2.0, 2.0 Fast, 2.0 Mini, 1.5 Pro, 1.0 Pro e 1.0 Pro Fast; 1.0 Pro/Fast são deliberadamente marcados como mudos. Na Kie.ai estão disponíveis todos os Seedance publicados (2.5, 2.0, 2.0 Fast, 2.0 Mini, 1.5 Pro e as variantes V1), Veo e Gemini Omni. GPT Image 2 continua criando o quadro revisável.
5. O andamento é guardado por cena; reabrir o episódio consulta as gerações existentes. Depois de todas as cenas terminarem, monte e renderize o episódio no HyperFrames.

Cada episódio aceita até dez cenas. As durações exibidas vêm do modelo selecionado; o fluxo recomendado para série é duas cenas de 10 segundos. O resultado final preserva o áudio dos clipes. A qualidade da identidade, voz e lip-sync deve ser revisada nos resultados; referências não são garantia de fidelidade perfeita nem substituem as regras do provedor.

## Áudio, cobrança e limites

- `speechMode: "native"` envia `generate_audio: true` somente a modelos compatíveis. Tentar usar fala em Seedance 1.0/V1 é rejeitado antes de gastar crédito.
- `characterVoices` repete a mesma descrição vocal em todas as cenas. Gemini Omni também aceita até três `omniCharacterIds` e `omniAudioIds` criados na conta Kie.ai.
- BytePlus usa a chave do cliente e pode consumir primeiro a cota promocional disponível nessa conta; quando ela termina, vale a cobrança configurada pelo próprio cliente.
- Kie.ai, Seedance via Kie e Gemini Omni consomem créditos pagos da chave Kie.ai do cliente. O aplicativo não anuncia vídeo Kie como grátis.
- Além do saldo do provedor, continua valendo a cota mensal do plano PostMulti IA. Nenhuma geração de cliente usa a chave do dono como reserva.

## Persistência e edição

- `video_series:<id>` guarda a série, seu elenco e os episódios. `revision` recusa edições com uma versão já desatualizada.
- `series_media:*` guarda o job e a assinatura dos prompts, referências, provedor e modelo usados. Alterar roupas, elenco, direção, provedor ou modelo invalida a mídia para a montagem atual, preservando o resultado anterior.
- A composição salva inclui `series-episode.json`. Compor novamente o mesmo episódio reutiliza o projeto; o histórico do HyperFrames permite recuperar renderizações.
- As chaves BytePlus e Kie.ai usam o KV escopado da conta no navegador e no MCP. A chave Kie.ai nunca é enviada ao navegador. Chamadas internas sem o segredo de escopo falham; clientes não usam a chave do dono como reserva.
- Resultados Kie.ai são copiados para o R2/Biblioteca do PostMulti IA quando o bucket está configurado, porque as URLs do provedor são temporárias.
- KV tem consistência eventual. A revisão é uma verificação otimista, não uma transação entre editores simultâneos. Não há garantia de cobrança única em solicitações concorrentes em regiões diferentes ou quando o provedor inicia um job mas a conexão cai antes da resposta. Evite editar ou gerar a mesma cena simultaneamente no navegador e no MCP.

## MCP

`manage_video_series`: `list`, `get`, `save`, `prepare`, `image`, `video`, `status`, `cancel`, `compose`.

`save` recebe o documento inteiro com sua revisão atual, incluindo `generationProvider`, `byteplusVideoModel`, `kieImageModel`, `kieVideoModel`, `speechMode`, `characterVoices`, `omniCharacterIds` e `omniAudioIds`. `get` antes de editar. `prepare` retorna provedor, modelos, prompts, cobrança e ordem das referências sem gerar mídia. `image` e `video` podem consumir créditos da conta. `compose` cria o projeto HyperFrames; use `render_video` e `get_render_status` para renderizar e obter a URL final.

Os geradores existentes `generate_hyperframes_image` e `generate_hyperframes_video` recebem também `image_urls`. Seedream aceita até dez referências nesta integração. Seedance 1.x recebe um único quadro inicial; várias identidades devem ser combinadas no quadro de cena antes da animação.

O cliente MCP pode precisar atualizar a lista de ferramentas após o deploy. O fluxo manual e o MCP compartilham a mesma lógica de série.

## Verificação

`npx vitest run src/test/videoSeries.test.ts src/test/videoSeriesApi.test.ts src/test/kieaiSeries.test.ts`

Os testes cobrem roteamento BytePlus/Kie.ai/Omni, `generate_audio`, campos oficiais `input_urls`, `first_frame_url`, `reference_image_urls`, `character_ids` e `audio_ids`, validação de turnos, bloqueio de modelos mudos, referências realmente enviadas, isolamento de contas, ausência de reserva de chave do dono, retomada, invalidação e montagem com áudio. As respostas pagas são simuladas; uma geração real exige a chave/créditos do usuário e revisão audiovisual.
