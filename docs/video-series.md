# Séries e personagens

Entrada: `/video-studio?mode=series`. Usa o KV já configurado, a chave BytePlus da conta e o renderer HyperFrames existente. Não cria nova infraestrutura.

## Produção

1. Crie a série e cadastre personagens, cenários e objetos, com descrição e imagem oficial. As referências podem vir de upload ou da Biblioteca de Mídia.
2. Crie o episódio: ele recebe uma cópia do elenco da série. Edições futuras do elenco principal não reescrevem esse episódio.
3. Em cada cena, selecione os elementos presentes. Descreva local, ações e câmera em inglês, além de roupas, emoção, acessórios e falas no idioma escolhido. As roupas não ficam travadas pelo retrato de referência.
4. Salve e gere a imagem de cena com Seedream. Revise a imagem antes de animar. A animação usa a imagem resultante como `first_frame` no Seedance 1.5 Pro.
5. O andamento é guardado por cena; reabrir o episódio consulta as gerações existentes. Depois de todas as cenas terminarem, monte e renderize o episódio no HyperFrames.

Cada episódio aceita até dez cenas, com duração uniforme de 4–12 segundos por cena. O resultado final preserva o áudio dos clipes. A qualidade da identidade e das falas deve ser revisada nos resultados; referências não são garantia de fidelidade perfeita nem substituem as regras do provedor.

## Persistência e edição

- `video_series:<id>` guarda a série, seu elenco e os episódios. `revision` recusa edições com uma versão já desatualizada.
- `series_media:*` guarda o job e a assinatura dos prompts/referências usados. Alterar roupas, elenco ou direção invalida a mídia para a montagem atual, preservando o resultado anterior.
- A composição salva inclui `series-episode.json`. Compor novamente o mesmo episódio reutiliza o projeto; o histórico do HyperFrames permite recuperar renderizações.
- As chaves usam o KV escopado da conta no navegador e no MCP. Chamadas internas sem o segredo de escopo falham; clientes não usam a chave BytePlus do dono como reserva.
- KV tem consistência eventual. A revisão é uma verificação otimista, não uma transação entre editores simultâneos. Não há garantia de cobrança única em solicitações concorrentes em regiões diferentes ou quando o provedor inicia um job mas a conexão cai antes da resposta. Evite editar ou gerar a mesma cena simultaneamente no navegador e no MCP.

## MCP

`manage_video_series`: `list`, `get`, `save`, `prepare`, `image`, `video`, `status`, `cancel`, `compose`.

`save` recebe o documento inteiro com sua revisão atual. `get` antes de editar. `prepare` retorna os prompts e a ordem das referências para revisão sem gerar mídia. `image` e `video` podem consumir créditos da conta. `compose` cria o projeto HyperFrames; use `render_video` e `get_render_status` para renderizar e obter a URL final.

Os geradores existentes `generate_hyperframes_image` e `generate_hyperframes_video` recebem também `image_urls`. Seedream aceita até dez referências nesta integração. Seedance 1.x recebe um único quadro inicial; várias identidades devem ser combinadas no quadro de cena antes da animação.

O cliente MCP pode precisar atualizar a lista de ferramentas após o deploy. O fluxo manual e o MCP compartilham a mesma lógica de série.

## Verificação

`npx vitest run src/test/videoSeries.test.ts src/test/videoSeriesApi.test.ts`

Os testes cobrem referências realmente enviadas ao provedor, prompt sem truncamento, seleção do elenco, roupa por cena, snapshots de episódios, revisão desatualizada, isolamento de contas, autenticação, ausência de reserva de chave do dono, retomada, invalidação de clipes e montagem com áudio. As respostas BytePlus são simuladas nos testes; uma geração real exige créditos e revisão audiovisual.
