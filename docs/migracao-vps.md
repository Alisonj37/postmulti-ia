# PostMulti IA + OpenBot no Cloud VPS 6

Este pacote prepara o PostMulti IA para Linux/Docker e inclui o OpenBot oficial, em contêiner separado. O objetivo inicial é uma instalação de 6 vCPU e 12 GB, com um único trabalho pesado de vídeo por vez.

## Serviços e limites iniciais

| Serviço | Limite de RAM | Limite de CPU |
|---|---:|---:|
| Aplicativo, SQLite e agendador | 1,5 GiB | 1,5 vCPU |
| HyperFrames | 3 GiB | 2 vCPU |
| Editor FFmpeg | 1,5 GiB | 2 vCPU |
| OpenBot | 3 GiB | 1,5 vCPU |
| HTTPS | 128 MiB | 0,5 vCPU |

Edição e renderização compartilham uma fila persistente de admissão. Não somar os limites de CPU como trabalho simultâneo: só um dos motores recebe uma tarefa pesada por vez. Os limites de RAM somam cerca de 9,1 GiB e deixam espaço para o sistema operacional em um host com 12 GB. Eles são valores iniciais de contenção, não um benchmark de capacidade. Conteúdo complexo pode exigir ajustar um limite ou reduzir a concorrência dos agentes. A resolução e a qualidade de saída continuam sendo as do projeto.

O OpenBot não recebe o banco do aplicativo, arquivo de segredos, diretório do host nem socket Docker. As portas dos motores não são publicadas. Apenas o Caddy publica 80/443.

## 1. Preparar sem desligar a origem

Use Ubuntu 24.04 x86_64, Docker Engine e Compose V2. Reserve disco para os arquivos de mídia, imagens Docker, temporários e uma cópia extra do acervo. Aponte um domínio próprio para a VPS quando chegar à etapa de validação.

Obtenha esta revisão do repositório privado completo na VPS. Na pasta do projeto:

```bash
bash scripts/vps-install.sh app.seu-dominio.com
docker compose --env-file .env.vps -f docker-compose.vps.yml build
```

O instalador gera cinco segredos aleatórios e não inicia os serviços. Confira .env.vps; ajuste PMIA_CONTAS e PMIA_DONO_EMAIL para reproduzir a instalação existente. Não versione esse arquivo. Copie também os demais segredos de implantação necessários às integrações utilizadas; o backup KV não substitui as variáveis do ambiente.

VPS_CRON_ENABLED começa como false. Não o ative enquanto o agendador da origem estiver funcionando.

## 2. Colocar a origem em manutenção

Primeiro implante as correções de exportação na origem. Drene ou cancele vídeos em andamento. Pause os agendadores antigos, inclusive o workflow GitHub de comentário/DM, caso ainda esteja ativo.

Defina PMIA_READ_ONLY=true no projeto Pages e nos três Workers antigos: content-automation, hyperframes e video-editor. Faça os deploys necessários. O middleware bloqueia novas gravações e chamadas MCP durante a manutenção; o Worker de conteúdo não inicia ciclos novos. Chamadas de progresso de jobs já iniciados podem terminar. Confira que a fila e os trabalhos estejam encerrados.

O importador exige que a origem confirme o modo de manutenção e recusa snapshots com jobs ativos. Ele compara o banco e o inventário antes/depois da transferência, mas isso não substitui pausar todos os produtores.

## 3. Autenticar e copiar banco + mídias

A origem exige sessão de proprietário. O exemplo abaixo envia a senha pelo stdin, sem colocá-la nos argumentos de processo. Não compartilhe a sessão resultante.

```bash
umask 077
read -rs -p "Senha do proprietário na origem: " source_password
printf '%s' "$source_password" | docker compose --env-file .env.vps -f docker-compose.vps.yml run --rm -T --no-deps --entrypoint node postmulti-app --input-type=module -e '
  import fs from "node:fs";
  const response=await fetch(new URL("/api/login",process.argv[1]),{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({password:fs.readFileSync(0,"utf8")})
  });
  if(!response.ok)throw new Error("Login recusado: "+response.status);
  const result=await response.json();
  if(!result.token)throw new Error("Sessão não recebida");
  process.stdout.write(result.token);
' https://multipost-ai-suite.pages.dev > .vps-source-session
unset source_password

cat .vps-source-session | docker compose --env-file .env.vps -f docker-compose.vps.yml run --rm -T --no-deps --entrypoint node postmulti-app --import tsx scripts/vps-import.mjs https://multipost-ai-suite.pages.dev /data/app - --source-paused https://app.seu-dominio.com
rm .vps-source-session
```

O destino precisa estar vazio. A cópia é feita em uma pasta intermediária; falhas preservam o diagnóstico e não substituem uma instalação existente. São conferidos contagem, checksum do snapshot, tamanhos das mídias e estabilidade da origem. O manifesto final contém hashes SHA-256 dos arquivos copiados.

As URLs de mídia dentro do KV são remapeadas para o novo domínio. Links já gravados fora do aplicativo precisam de conferência separada. O domínio pages.dev pertence à hospedagem antiga: mudar DNS do domínio próprio não transfere esses links.

## 4. Iniciar e validar

```bash
docker compose --env-file .env.vps -f docker-compose.vps.yml up -d
docker compose --env-file .env.vps -f docker-compose.vps.yml ps
docker compose --env-file .env.vps -f docker-compose.vps.yml logs --tail=100 postmulti-app
```

O Caddy emite o certificado quando o domínio e as portas estiverem acessíveis. Valide login do proprietário e dos clientes, isolamento das contas, biblioteca, upload/download, intervalos de vídeo, geração de artigo/imagem, publicação, cancelamento e progresso dos dois motores.

Atualize os endereços de callback OAuth/webhooks e os conectores MCP nos serviços que usam a URL antiga. Sessões assinadas com um segredo antigo exigirão novo login se o segredo mudar.

O agendador nativo executa as rotinas de conteúdo, lotes e relógios auxiliares, com escopo de conta e sem sobrepor ciclos. Só depois da validação e da desativação dos relógios antigos, altere VPS_CRON_ENABLED=true em .env.vps e recrie o serviço:

```bash
docker compose --env-file .env.vps -f docker-compose.vps.yml up -d postmulti-app
```

## 5. Ativar o OpenBot

```bash
docker compose --env-file .env.vps -f docker-compose.vps.yml exec openbot openbot login
```

Conclua o login da conta OpenBot e a conexão do provedor escolhido. No cliente oficial ou em https://openbot.run/app, selecione o servidor e adicione o MCP do PostMulti IA em https://app.seu-dominio.com/mcp-server, com a autorização adequada à conta.

Comece com um agente e pouca concorrência. Adicionar o serviço ao Compose instala o servidor, mas não cria automaticamente uma conta, compra licença nem autoriza provedores. A versão usada é 0.54.0; atualize de modo controlado com backup integral. A licença comercial do OpenBot e os custos dos provedores são separados do aluguel da VPS.

Referências oficiais: https://github.com/nightly-labs/openbot/blob/v0.54.0/docs/docker.md e LICENSE do mesmo repositório. O perfil seccomp incluído é o publicado nessa revisão, necessário para o sandbox do Electron; não o substitua por modo privilegiado ou desativação do sandbox.

## Provedores de imagem

As integrações externas existentes usam as chaves cadastradas por cada conta. O recurso Workers AI é um serviço externo da Cloudflare: para conservá-lo via HTTP, configure CF_AI_ACCOUNT_ID e CF_AI_API_TOKEN. Sem isso, use outro provedor já suportado pelo aplicativo. A VPS não executa modelos de imagem/vídeo localmente nem fornece GPU.

## Backup e retorno

```bash
bash scripts/vps-backup.sh /caminho/privado/fora-do-projeto
```

O script para temporariamente os serviços que estavam ativos, copia os volumes completos do aplicativo e do OpenBot, grava a configuração privada e gera SHA256SUMS. Depois reinicia apenas os serviços que estavam funcionando. Copie os arquivos para fora da VPS.

Para restaurar, verifique SHA256SUMS, use volumes novos e restaure os dois arquivos tar.gz integralmente antes de iniciar os serviços. O volume do OpenBot inclui banco, keyring, senha do keyring e sessões: restaurar só uma parte pode impedir a leitura.

Em caso de retorno à origem, pare os produtores da VPS primeiro. Se houve novas gravações na VPS, reconcilie esses dados antes de reativar a origem; um retorno de DNS sozinho não preserva novas publicações e configurações.

## Validação desta preparação

Os testes locais incluem SQLite/TTL/transações, paginação acima de 1.000 entradas, autorização da migração, importação com mídias, remapeamento de URLs, servidor HTTP/MCP e produção de MP4 real com FFmpeg. A imagem completa do HyperFrames, o login do OpenBot, os provedores reais e o desempenho no host Contabo exigem smoke test no ambiente de destino. Este ambiente de desenvolvimento não dispõe de Docker, portanto não foi afirmada validação dos contêineres aqui.
