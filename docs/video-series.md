# Séries e personagens

Entrada: `/video-studio?mode=series`. Usa o KV já configurado e permite escolher **HyperFrames + BytePlus** ou **Kie.ai + HyperFrames**. A geração muda de provedor; a montagem final continua no renderer HyperFrames existente.

## Produção

1. Crie a série e cadastre personagens, cenários e objetos, com descrição e imagem oficial. As referências podem vir de upload ou da Biblioteca de Mídia.
2. Crie o episódio: ele recebe uma cópia do elenco da série. Edições futuras do elenco principal não reescrevem esse episódio.
3. Em cada cena, selecione os elementos presentes. Descreva local, ações e câmera em inglês, além de roupas, emoção, acessórios e falas no idioma escolhido. As roupas não ficam travadas pelo retrato de referência.
4. Escolha o motor da série. No BytePlus, Seedream cria a imagem e Seedance 1.5 Pro anima. Na Kie.ai, GPT Image 2 usa as referências ordenadas e o modelo de vídeo selecionado anima a imagem aprovada. Nos dois casos, a imagem aprovada é enviada como primeiro quadro, não como referência genérica.
5. O andamento é guardado por cena; reabrir o episódio consulta as gerações existentes. Depois de todas as cenas terminarem, monte e renderize o episódio no HyperFrames.

Cada episódio aceita até dez cenas. BytePlus permite 4–12 segundos por cena; a Kie.ai usa 5 ou 10 segundos e formato 9:16 ou 16:9. O resultado final preserva o áudio dos clipes. A qualidade da identidade e das falas deve ser revisada nos resultados; referências não são garantia de fidelidade perfeita nem substituem as regras do provedor.

## Persistência e edição

- `video_series:<id>` guarda a série, seu elenco e os episódios. `revision` recusa edições com uma versão já desatualizada.
- `series_media:*` guarda o job e a assinatura dos prompts, referências, provedor e modelo usados. Alterar roupas, elenco, direção, provedor ou modelo invalida a mídia para a montagem atual, preservando o resultado anterior.
- A composição salva inclui `series-episode.json`. Compor novamente o mesmo episódio reutiliza o projeto; o histórico do HyperFrames permite recuperar renderizações.
- As chaves BytePlus e Kie.ai usam o KV escopado da conta no navegador e no MCP. A chave Kie.ai nunca é enviada ao navegador. Chamadas internas sem o segredo de escopo falham; clientes não usam a chave do dono como reserva.
- Resultados Kie.ai são copiados para o R2/Biblioteca do PostMulti IA quando o bucket está configurado, porque as URLs do provedor são temporárias.
- KV tem consistência eventual. A revisão é uma verificação otimista, não uma transação entre editores simultâneos. Não há garantia de cobrança única em solicitações concorrentes em regiões diferentes ou quando o provedor inicia um job mas a conexão cai antes da resposta. Evite editar ou gerar a mesma cena simultaneamente no navegador e no MCP.

## MCP

`manage_video_series`: `list`, `get`, `save`, `prepare`, `image`, `video`, `status`, `cancel`, `compose`.

`save` recebe o documento inteiro com sua revisão atual, incluindo `generationProvider` (`byteplus` ou `kieai`) e, para Kie.ai, `kieImageModel` e `kieVideoModel`. `get` antes de editar. `prepare` retorna provedor, modelos, prompts e ordem das referências sem gerar mídia. `image` e `video` podem consumir créditos da conta. `compose` cria o projeto HyperFrames; use `render_video` e `get_render_status` para renderizar e obter a URL final.

Os geradores existentes `generate_hyperframes_image` e `generate_hyperframes_video` recebem também `image_urls`. Seedream aceita até dez referências nesta integração. Seedance 1.x recebe um único quadro inicial; várias identidades devem ser combinadas no quadro de cena antes da animação.

O cliente MCP pode precisar atualizar a lista de ferramentas após o deploy. O fluxo manual e o MCP compartilham a mesma lógica de série.

## Verificação

`npx vitest run src/test/videoSeries.test.ts src/test/videoSeriesApi.test.ts src/test/kieaiSeries.test.ts`

Os testes cobrem roteamento BytePlus/Kie.ai, campos oficiais `input_urls`, `first_frame_url` e `reference_image_urls`, referências realmente enviadas, prompt sem truncamento, seleção do elenco, roupa por cena, snapshots, revisão desatualizada, isolamento de contas, autenticação, ausência de reserva de chave do dono, retomada, invalidação e montagem com áudio. As respostas pagas são simuladas; uma geração real exige a chave/créditos do usuário e revisão audiovisual.
