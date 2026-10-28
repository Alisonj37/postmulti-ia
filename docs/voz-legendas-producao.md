# Voz e legendas: correção e publicação

A narração do Studio agora tem estado próprio: habilitada, em geração, pronta, desatualizada ou com erro. Uma falha não pode mais ser anunciada como voz pronta. Trocar a voz inicia uma nova geração; editar o texto ou a duração invalida o áudio anterior. Respostas antigas são descartadas ao trocar de projeto ou gerar novamente.

A exportação valida a narração solicitada no navegador e no endpoint antes de enfileirar o render. Áudio externo é uma escolha explícita e não recebe legendas inventadas. É possível desativar a narração e continuar usando música. Projetos antigos sem identificação de texto/voz precisam regenerar a narração ao abrir no Studio.

As legendas do Motion preservam o relógio da fala. Marcação que termina depois do vídeo é recortada, sem adiantar as demais. Estilo de legenda e estado da voz são persistidos no projeto.

O cliente do Edge espera a conclusão do áudio e das marcações, rejeita áudio parcial e tem prazo incluindo conexão. O adaptador respeita o fechamento de metadados de msedge-tts 2.x, que destrói esse stream após o término normal do áudio. A rota valida duração, marcações e bytes antes de gravar no R2. A exportação rejeita o resultado se as faixas solicitadas desaparecerem do MP4.

## Verificações

- Suíte completa: 205 arquivos e 2.655 testes aprovados.
- Typecheck do aplicativo/Functions e do Worker; lint sem erros (avisos anteriores de Fast Refresh permanecem).
- Build de produção e verificação de segredos no bundle.
- Teste real de navegador: visibilidade das legendas, tempos originais, seek reverso, sandbox e vídeo decodificado.
- Exportação local real em container: MP4 H.264, 1080×1920, 30 fps, 10 segundos e faixa AAC 48 kHz. Usa sinal de áudio de teste; não comprova a geração de fala pelo Edge.
- Lockfiles do aplicativo e do Worker incluídos; os workflows usam instalação reproduzível.

## Portão de publicação

O deploy do Worker executa `HF_TEST_TTS=1 bash smoke/run.sh`: exige uma resposta real de voz com marcações antes de renderizar usando esse áudio. O preview também verifica `/tts` com a autenticação do Worker. Falhas do provedor bloqueiam a publicação.

O cliente antigo msedge-tts 2.0.7 recebeu HTTP 403 no teste local; a chamada real do preview também falhou (HTTP 502 na rota). Atualizar para msedge-tts 2.1.1, que implementa o protocolo Sec-MS-GEC v2 e recuperação de relógio, resolveu a recusa no mesmo ambiente: MP3 de 26.352 bytes, 3,525s e duas legendas cronometradas. A versão foi fixada no Dockerfile. A execução atualizada do preview (40767095706) construiu/publicou a imagem e passou no health, mas o Edge também recusou a chamada originada da Cloudflare com HTTP 403. Portanto, a atualização resolve a recusa local, mas ainda é necessário um provedor de voz suportado ou um ambiente aceito pelo Edge antes de promover. Não publicar como produção validada.

O teste local da imagem usa as mesmas versões do renderer/Chrome/GSAP, com certificado e download adaptados ao proxy do ambiente e sem instalar CUDA (renderização CPU). Essas adaptações locais não fazem parte do Dockerfile publicado.

## Sequência de liberação

1. Aplicar a branch de correção no preview do Pages e executar o workflow **Preview completo do HyperFrames** na mesma branch.
2. Conferir o passo de voz real. Se houver HTTP 403, analisar os logs do renderer e a conectividade da Cloudflare com o Edge antes de promover.
3. Gerar uma narração, trocar voz/texto/duração e verificar que a exportação exige áudio atualizado; testar a opção sem narração.
4. Promover após o smoke com voz real e verificar um MP4 baixado com AAC e legendas visíveis nos tempos esperados.

As correções adicionais de WordPress/Max Agent e os ajustes de testes existentes removem bloqueios encontrados no typecheck/lint da branch original, sem introduzir provedores pagos de voz.


## Alternativa OpenAI autorizada

Quando há chave OpenAI configurada, a rota do Pages prioriza essa chave, guardada na Central de APIs da própria conta. Não envia a chave ao navegador nem utiliza a chave de outra conta. A voz é gerada por `tts-1`; o mesmo MP3 é transcrito por `whisper-1` com tempos de palavras. Esses tempos são agrupados em legendas e passam pelas mesmas validações de duração e exportação. Não há estimativa de tempos por quantidade de caracteres.

O uso é cobrado na chave configurada e informado no painel. Mapeamento: Francisca → Nova, Antônio → Onyx, Thalita → Shimmer. O resultado identifica `provider: openai` e `paidCreditsRequired: true`. Se a chave não existir ou o provedor recusar, a rota informa o erro e bloqueia a narração incompleta.

O usuário autorizou explicitamente essa alternativa. O preview valida a API real usando a chave existente em memória, sem exibi-la ou gravá-la em artefatos. A amostra contém apenas áudio e marcações.


### Resultado da validação OpenAI

Na execução 40768953117, o teste leu a chave OpenAI da configuração global do KV em memória, sem exibi-la. A chamada real de speech retornou HTTP 401. A alternativa não pode ser declarada validada em produção até uma credencial aceita pela OpenAI ser configurada e o teste passar. Esse teste usa a configuração global do dono; a rota normal usa a configuração da conta autenticada. Se a conta ativa tiver uma chave diferente, validar por essa sessão.


A chave atualizada passou na geração real de voz e marcações na execução 40770741690. A mesma execução revelou concorrência insuficiente no preview (TTS ocupava a única instância, render retornou 503). O preview permite duas instâncias e usa diretamente a voz OpenAI já validada; o aplicativo prioriza a OpenAI configurada para não alocar um container Edge desnecessário. A validação de AAC aceita bitrate médio menor em trechos de silêncio, mantendo as exigências de codec e sample rate.
