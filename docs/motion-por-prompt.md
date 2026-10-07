# Motion completo por prompt

No HyperFrames Studio, o painel **Motion Designer — criar por prompt** cria uma composição visual completa: markup HTML/SVG, CSS e movimentos por elemento compilados em uma timeline GSAP. A criação não fica restrita aos quatro presets de estilo.

Escolha formato e duração (2–60 segundos), escreva o briefing e adicione capturas, logos ou imagens de produto da biblioteca. Os exemplos de apresentação de app, showreel, lançamento, produto e apresentação pessoal preenchem o briefing para você adaptar.

**Criar motion completo** cria uma nova composição. **Ajustar motion atual** envia a composição existente com o novo pedido, incluindo referências e duração escolhida. **Voltar à composição anterior** restaura o estado anterior à última criação nesta sessão. O projeto salva o briefing, provedor, modelo, referências, composição e HTML. A edição manual do HTML permanece disponível em **Editar código (avançado)**; depois de editar manualmente, use uma nova criação para voltar ao fluxo por prompt.

O modelo econômico é o padrão. Um modelo explicitamente informado usa o preço do modelo escolhido, sem escalada automática. OpenRouter permite selecionar modelos de outros fornecedores pelo identificador completo. As chamadas usam somente a chave da conta autenticada para o provedor selecionado.

A geração usa os áudios de narração/música já escolhidos no projeto. Estes entram no manifesto que o servidor de render mistura no MP4. Um prompt textual sozinho não gera gravações de voz, fotografias reais ou modelos 3D: para representar seu produto real, forneça as mídias. Mockups e perspectiva são composições HTML/SVG/CSS.

Antes de aplicar, a composição passa por validação estrutural e por uma prévia isolada que carrega o GSAP local, verifica a duração e percorre a timeline. Falhas mantêm a composição anterior; respostas de um projeto anterior não são aplicadas ao projeto atual. A prévia não acessa a sessão do aplicativo. Scripts, callbacks e requisições de rede gerados pelo modelo não são executados: a aplicação compila apenas a especificação visual validada. Os scripts GSAP do aplicativo são os mesmos da prévia e do servidor.

Validação: testes de API (autenticação, isolamento, modelo e resposta inválida), especificação visual, interface (geração, ajustes, falha de prévia e troca de projeto) e smoke em Chrome real (quadros em seis pontos, seek reverso determinístico e sandbox). Esses testes verificam o motor; a qualidade artística de cada geração depende do modelo e do briefing e deve ser revisada na prévia.
