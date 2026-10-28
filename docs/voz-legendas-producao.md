# Voz e legendas no Studio/Motion

## Resultado validado

A chave OpenAI atualizada foi aceita. O preview completo passou na execução [40771809063](https://github.com/Alisonj37/postmulti-ia/actions/runs/40771809063): geração real de voz e marcações, publicação do renderer, renderização, gravação no R2, ffprobe e acesso público pelo Pages.

A suíte completa passou com 2.661 testes em 206 arquivos. Typecheck do aplicativo/Functions e Worker, lint sem erros, build e verificação de segredos do bundle aprovados. O navegador confirmou a visibilidade das legendas e o seek reverso. Um MP4 local com voz real e legenda queimada também foi conferido visualmente.

## Comportamento corrigido

- Com chave OpenAI configurada, a rota do Pages usa essa chave no escopo da conta. A chave permanece no servidor.
- A voz é gerada com `tts-1`; o mesmo MP3 é transcrito com `whisper-1` e marcações de palavras. As legendas usam esses tempos, sem estimativa por caracteres.
- O uso é cobrado na chave configurada, conforme autorizado pelo usuário e informado no painel. Francisca corresponde a Nova, Antônio a Onyx e Thalita a Shimmer na OpenAI. Vozes de IA são identificadas no painel.
- Sem chave OpenAI, o Edge permanece como opção. O cliente foi fixado em msedge-tts 2.1.1; apesar de funcionar localmente, o Edge recusou a origem Cloudflare com HTTP 403, por isso não é o caminho principal quando há OpenAI configurada.
- Falhas de áudio, autenticação e marcações aparecem na tela. Não são mais anunciadas como sucesso.
- A narração é vinculada ao roteiro, à voz e à duração. Edições invalidam áudio antigo; respostas atrasadas não substituem outro projeto.
- Navegador e API impedem exportação incompleta quando narração foi solicitada. É possível escolher vídeo sem narração e manter música.
- Áudio externo não herda legendas antigas. Estado e estilo de legendas ficam salvos no projeto.
- As legendas do Motion preservam o relógio da fala. Apenas o trecho além do fim do vídeo é recortado.
- O renderer libera capacidade depois de concluir os uploads/capa ou falhar. O preview permite duas instâncias, separando TTS e renderização. O ajuste de liberação passou no typecheck do Worker e nos 15 testes focados de render/mixagem/heartbeat.

## Verificações e publicação

O workflow de preview usa a chave existente em memória, sem exibir ou gravar a credencial. Seus artefatos contêm somente áudio, marcações e evidências do render. O deploy exige teste de voz real e exportação. A validação de AAC aceita a redução do bitrate médio causada por silêncio, mantendo codec e sample rate.

Os lockfiles do aplicativo e Worker estão versionados. Os avisos anteriores de Fast Refresh do lint permanecem; não há erros de lint. Projetos antigos sem identidade da narração precisam regenerá-la ao abrir no Studio.

Para publicar, integrar o PR e acompanhar os workflows do Pages e do renderer. Depois, gerar um vídeo pela conta do aplicativo, baixar o MP4 e conferir a voz e as legendas no arquivo. Os testes de preview não substituem a verificação da versão efetivamente publicada.
