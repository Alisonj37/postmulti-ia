# HyperFrames: geração manual, estado e cancelamento

## Evidência e limites do diagnóstico

- A interface e `render_video` do MCP usam `projects/:id/render`. Não são renderizadores diferentes.
- A tela impunha mínimo de três cenas; as gerações de mídia ignoravam a quantidade indicada por tempo por cena.
- O polling ignorava todos os erros e não guardava o ID para recuperar o acompanhamento na mesma aba.
- Worker e Durable Object escreviam estado no KV por read/modify/write independentes. Um callback atrasado podia sobrescrever um estado final.
- Não havia rota de cancelamento. O tipo `cancelled` sozinho não interrompia nenhum processo.

Não foram obtidos o jobId nem logs do render específico das capturas. Portanto, a causa daquele travamento em “finalizando codec” não está comprovada. A correção remove falhas verificadas no código; não representa um teste de vídeo concluído em produção.

## Mudanças

- Quantidade explícita de 1–10 cenas e mesma escolha para montagem própria, fotos, Seedream e Seedance. Padrões editoriais anteriores permanecem quando não há quantidade explícita.
- Montagem manual com intervalos iguais; duração ajustada para preservar a narração.
- Consulta sequencial, timeout de rede, alerta de estado sem atualização, pausa após cinco falhas e botão para retomar consultas. ID do render preservado em sessionStorage na mesma aba.
- Estado serializado no Durable Object e espelhado no KV. Estados terminais não aceitam callbacks atrasados; status é consultado no DO, com fallback 404 para Worker antigo durante rollout.
- `POST /api/hyperframes/render/:jobId/cancel` autenticado encaminha ao Worker/DO/container. “Cancelado” só é confirmado após resposta do container; falha mantém “cancelling” e permite nova tentativa.
- Processos do render são agrupados e interrompidos junto com descendentes. Prazo global de dez minutos inclui captura, áudio, finalização e streaming. Cancelamento não exclui as cenas, mídias originais ou vídeos concluídos.

## Validação

`npm run test:hyperframes-manual` (Node 22.15+ ou 24): 17 testes sem provedores pagos, incluindo planejador, composição, manifesto de áudio, estados concorrentes, cancelamento, autenticação, status fresco e interrupção de processos/descendentes. O binding Container é simulado nesses testes; não substitui validação na Cloudflare.

Além disso: executar lint, typecheck, suíte existente e build no CI. Antes de aprovar produção, testar um render de 10s com imagens e narração; 60s/6 cenas; cancelamento durante captura/finalização; erro de rede; retorno à página na mesma aba; e um render via MCP. Validar o MP4 e o áudio reais.

## Publicação

Esta branch não publica produção. Após revisão, publicar Worker/container e Pages. O Pages novo reconhece status via fallback se o Worker estiver antigo, mas cancelamento exige Worker novo. Os workflows de produção existentes disparam em main; acompanhar ambos após eventual merge. Não alterar secrets, desligar proteções ou ampliar permissões para passar nos testes.
