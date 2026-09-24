# Séries e personagens

Entrada: `/video-studio?mode=series`. Usa o KV já configurado e permite escolher **HyperFrames + BytePlus** ou **Kie.ai + HyperFrames**. A geração muda de provedor; a montagem final continua no renderer HyperFrames existente.

## Produção

1. Crie a série e cadastre personagens, cenários e objetos, com descrição e até 4 fotos oficiais por elemento (frente, perfil, corpo inteiro, close do rosto — todas com o mesmo visual). A primeira é a principal. As fotos podem vir de upload ou da Biblioteca de Mídia.
2. Crie o episódio: ele recebe uma cópia do elenco da série. Edições futuras do elenco principal não reescrevem esse episódio.
3. Em cada cena, selecione os elementos presentes. Escreva cada turno como `Personagem: fala`. O servidor confirma que o personagem está na cena e instrui o modelo a mover somente a boca do falante ativo; os demais reagem com a boca fechada. Não são criadas legendas nem voz de narrador.
4. Escolha o motor e o modelo. No BytePlus estão disponíveis Seedance 2.5, 2.0, 2.0 Fast, 2.0 Mini, 1.5 Pro, 1.0 Pro e 1.0 Pro Fast; 1.0 Pro/Fast são deliberadamente marcados como mudos. Na Kie.ai estão disponíveis todos os Seedance publicados (2.5, 2.0, 2.0 Fast, 2.0 Mini, 1.5 Pro e as variantes V1), Veo e Gemini Omni. GPT Image 2 continua criando o quadro revisável.
5. Em cada cena, escolha **como gerar o vídeo**:
   - **Quadro inicial** (todos os modelos com imagem): gera a imagem da cena com as fotos do elenco, você revisa e ela é animada.
   - **Fotos do elenco** (só Seedance 2.0/2.5, BytePlus ou Kie.ai): as fotos vão direto ao vídeo como referência de identidade (até 9), sem imagem intermediária. O Seedance não combina referências com quadro inicial na mesma geração, por isso é um ou outro.
6. **Continuar da cena anterior** (opcional, a partir da cena 2): a imagem aprovada da cena anterior entra como referência de local, luz e posições.
7. O andamento é guardado por cena; reabrir o episódio consulta as gerações existentes. Depois de todas as cenas terminarem, monte e renderize o episódio no HyperFrames.

### Várias fotos e limites

As fotos são distribuídas em rodadas: primeiro a principal de cada elemento, depois a segunda de cada um, até o limite do modelo (10 na imagem da cena; 9 no vídeo em modo "fotos do elenco"). Se só as principais já passam do limite, a geração é recusada em vez de cortar um personagem. Com uma foto só por elemento, o prompt é idêntico ao de antes.

### Outras versões (tomadas)

Repetir "gerar" nunca cobra de novo: devolve a versão pronta ou em andamento. "Gerar outra imagem"/"Gerar outra versão do vídeo" pede confirmação, cria uma nova geração (cobrada) e guarda a anterior (até 8). "Usar esta versão" troca a que entra na montagem. Depois de refazer a imagem, o vídeo passa a depender da versão de imagem escolhida.

### Resumo do episódio

O resumo entra no prompt como `Episode context`. Ele não faz parte da assinatura da mídia: editar o resumo afeta as próximas gerações, mas não invalida cenas já geradas.

Cada episódio aceita até dez cenas. As durações exibidas vêm do modelo selecionado (Seedance 1.x: 4–12 s; Seedance 2.0/Fast/Mini: 4–15 s; Seedance 2.5: 4–30 s; Veo 3.1 Fast: 5 ou 10 s; Gemini Omni: 4–10 s). Os limites do Seedance 2.x foram conferidos em fontes públicas de terceiros e devem ser reconferidos na documentação oficial do provedor. O fluxo recomendado é cenas de 8 a 10 segundos: clipes longos custam mais para refazer e têm mais chance de o rosto mudar. O resultado final preserva o áudio dos clipes. A qualidade da identidade, voz e lip-sync deve ser revisada nos resultados; referências não são garantia de fidelidade perfeita nem substituem as regras do provedor.

## Áudio, cobrança e limites

- `speechMode: "native"` envia `generate_audio: true` somente a modelos compatíveis. Tentar usar fala em Seedance 1.0/V1 é rejeitado antes de gastar crédito.
- `characterVoices` repete a mesma descrição vocal em todas as cenas. `characterVoiceRefs` (personagem → URL https de áudio) envia a voz como `reference_audio` no Seedance 2.x, só no modo "fotos do elenco" e só para quem fala na cena (até 3 vozes, 15 s somados). Gemini Omni também aceita até três `omniCharacterIds` e `omniAudioIds` criados na conta Kie.ai.
- Fotos de pessoas reais podem ser recusadas pelo filtro da ByteDance. Personagens gerados por IA são o caso previsto; ainda assim, um rosto muito realista pode ser confundido — teste uma cena curta com um modelo Fast/Mini antes de produzir.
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

`manage_video_series`: `list`, `get`, `save`, `prepare`, `image`, `video`, `status`, `cancel`, `select_take`, `compose`. `image`/`video` com `new_take: true` geram outra versão; `select_take` recebe `kind` e `take_id`.

`save` recebe o documento inteiro com sua revisão atual, incluindo `generationProvider`, `byteplusVideoModel`, `kieImageModel`, `kieVideoModel`, `speechMode`, `characterVoices`, `omniCharacterIds` e `omniAudioIds`. `get` antes de editar. `prepare` retorna provedor, modelos, prompts, cobrança e ordem das referências sem gerar mídia. `image` e `video` podem consumir créditos da conta. `compose` cria o projeto HyperFrames; use `render_video` e `get_render_status` para renderizar e obter a URL final.

Os geradores existentes `generate_hyperframes_image` e `generate_hyperframes_video` recebem também `image_urls`. Seedream aceita até dez referências nesta integração. Seedance 1.x recebe um único quadro inicial; várias identidades devem ser combinadas no quadro de cena antes da animação. No Seedance 2.x, `generate_hyperframes_video` aceita `image_role: "reference_image"` (até 9 fotos) e `audio_urls` (até 3 vozes).

O cliente MCP pode precisar atualizar a lista de ferramentas após o deploy. O fluxo manual e o MCP compartilham a mesma lógica de série.

## Verificação

`npx vitest run src/test/videoSeries.test.ts src/test/videoSeriesApi.test.ts src/test/kieaiSeries.test.ts src/test/videoSeriesReferencias.test.ts`

Os testes cobrem roteamento BytePlus/Kie.ai/Omni, `generate_audio`, campos oficiais `input_urls`, `first_frame_url`, `reference_image_urls`, `character_ids` e `audio_ids`, validação de turnos, bloqueio de modelos mudos, referências realmente enviadas, isolamento de contas, ausência de reserva de chave do dono, retomada, invalidação e montagem com áudio. As respostas pagas são simuladas; uma geração real exige a chave/créditos do usuário e revisão audiovisual.
