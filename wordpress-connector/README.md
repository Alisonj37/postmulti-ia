# PostMulti IA — Conector WordPress

Dá ao PostMulti IA gestão completa de um site WordPress já conectado (mesmo cadastro do Content Studio, em **Configurações → Sites WordPress** / `list_sites`): editar posts já publicados, instalar/ativar plugins (de uma lista vetada), gravar SEO num post existente e editar o robots.txt. Isso é além de `create_article`/`publish_article`, que só criam posts novos.

## 1. Instale o conector no site WordPress

1. Copie `postmulti-connector.php` para `wp-content/mu-plugins/postmulti-connector.php` no site (crie a pasta `mu-plugins` se não existir).
2. Pronto — mu-plugins carregam sozinhos, sem precisar ativar em **Plugins**.

Sem esse arquivo:
- **Posts e plugins continuam funcionando normalmente** (usam só a REST API nativa do WordPress).
- **`update_wordpress_seo`** ainda funciona parcialmente — mas se os campos do Rank Math/Yoast não estiverem registrados pro REST, a resposta volta com `rank_math_snippet` preenchido pedindo esse mesmo arquivo (é o aviso que o `publish_article` já mostra ao criar).
- **`get_wordpress_robots_txt`/`update_wordpress_robots_txt`** dependem 100% dele — sem o arquivo, essas duas ferramentas retornam um erro pedindo pra instalar.

## 2. Confirme a Application Password do site

O mesmo site já cadastrado em **Sites WordPress** (Content Studio) serve — nenhum cadastro novo é necessário. Se ainda não tiver: no wp-admin, **Usuários → Perfil** (do usuário Administrador) → **Senhas de Aplicativo** → dê um nome → **Adicionar Nova Senha de Aplicativo**. Copie a senha gerada (com os espaços) — só aparece uma vez.

Use um usuário com papel **Administrador**. Sem isso, instalar/ativar plugin e editar posts de outros autores falha por falta de permissão.

## O que NÃO está incluído (por design)

- **Instalar/trocar tema** e **editar arquivos PHP/tema** — fora do escopo por segurança (equivale a execução remota de código no site).
- **Criar um site novo do zero** — depende 100% da hospedagem, não é uma operação do WordPress em si.
- **Instalar plugin fora da lista vetada** (`VETTED_PLUGINS` em `cf-shared/wordpress.ts`) — a IA recusa por padrão; edite essa lista no código se quiser liberar outro plugin confiável.
