# Portfólio — Designer UX/UI & Gráfico

Dois sites que conversam com o mesmo banco no **Supabase**:

| Site | Caminho | O que faz |
| ---- | ------- | --------- |
| **Portfólio** | `/` | Hero com buraco negro animado (canvas): as letras são atraídas pelo cursor e, ao chegar perto do buraco, entram em órbita e voltam letra por letra. No **tema claro** ele vira um **buraco branco** numa nebulosa: empurra as letras e arremessa o hero para longe. Também tem dock flutuante só com ícones, faixa de habilidades com lupa, cursor elástico, projeto destaque contado pela rolagem (o buraco negro do topo desce até ele, as imagens e um vídeo do projeto passam por uma moldura e a capa abre na tela inteira), projetos com pesquisa + filtro por tags e paginação (6 por página), modal com galeria de imagens e vídeos, sobre mim, trajetória (trabalho atual, formação, cursos e certificados), contato com a malha do espaço-tempo, redes sociais, tema claro/escuro e rodapé. |
| **Painel** | `/admin/` | Login e edição de **tudo** o que aparece no portfólio: textos, imagens, vídeos, tags, links, cores, logos e tema. Mesmo visual, com o buraco negro (ou branco) só na tela de login. |
| **404** | qualquer endereço que não existe | Uma página só para os dois sites, com o "404" e o gato puxados (ou empurrados) pelo cursor e botão de tema. Em `/admin/...` ela mostra os botões do painel. |
| **IDV Visual** | `/idv/` | Identidade visual da marca (logos para baixar, cores, tipografia) e do site e do painel. |

## Telas

### Portfólio

<img src="docs/screenshots/portfolio-hero-escuro.jpg" alt="Hero com o buraco negro no tema escuro" width="49%"> <img src="docs/screenshots/portfolio-hero-claro.jpg" alt="Hero com o buraco branco e a nebulosa no tema claro" width="49%">
<img src="docs/screenshots/portfolio-destaque-portal.jpg" alt="Projeto destaque abrindo pelo portal" width="49%"> <img src="docs/screenshots/portfolio-destaque.jpg" alt="Projeto destaque aberto" width="49%">
<img src="docs/screenshots/portfolio-projetos.jpg" alt="Lista de projetos com pesquisa e filtro" width="49%"> <img src="docs/screenshots/portfolio-projeto-aberto.jpg" alt="Projeto aberto com galeria e links" width="49%">
<img src="docs/screenshots/portfolio-sobre.jpg" alt="Sobre mim com as habilidades" width="49%"> <img src="docs/screenshots/portfolio-trajetoria.jpg" alt="Trajetória com formação e cursos" width="49%">
<img src="docs/screenshots/portfolio-contato.jpg" alt="Contato com a malha do espaço-tempo" width="49%"> <img src="docs/screenshots/404.jpg" alt="Página 404 com o gato no lugar do zero" width="49%">

### Painel

<img src="docs/screenshots/painel-login.jpg" alt="Login do painel com o buraco negro ao fundo" width="49%"> <img src="docs/screenshots/painel-projetos.jpg" alt="Lista de projetos no painel" width="49%">
<img src="docs/screenshots/painel-editar-projeto.jpg" alt="Editando um projeto" width="49%"> <img src="docs/screenshots/painel-tags.jpg" alt="Tags com os estados dos projetos" width="49%">
<img src="docs/screenshots/painel-trajetoria.jpg" alt="Trajetória separada por tipo" width="49%"> <img src="docs/screenshots/painel-cores.jpg" alt="Cores e tema editados na prévia" width="49%">
<img src="docs/screenshots/painel-identidade.jpg" alt="Identidade com as logos" width="49%"> <img src="docs/screenshots/painel-projetos-claro.jpg" alt="Painel no tema claro" width="49%">

## Feito para ser leve

- **HTML, CSS e JavaScript puros**: sem framework e sem build. As duas bibliotecas de animação (GSAP e Three.js, veja abaixo) ficam prontas em `assets/vendor/`, então o site não depende do `node_modules` nem de outro site para funcionar.
- O que carrega ao abrir o portfólio pesa **~70 KB comprimido** (código, estilos e ícones). O GSAP (~57 KB) vem logo depois, quando o navegador fica livre, sem atrasar a primeira tela. O resto (destaque, habilidades, fundo do contato com o Three.js, easter eggs) só é baixado quando aparece na tela ou é ativado.
- O site público **não carrega o SDK do Supabase**: faz **uma única requisição** (`get_portfolio()`) que devolve tudo em JSON.
- **Cache local**: na segunda visita o conteúdo aparece na hora e é atualizado em segundo plano.
- Animações em canvas param sozinhas fora da tela e com a aba oculta; os efeitos de rolagem só calculam o que está visível.
- Imagens carregam só quando chegam perto da tela; vídeos do YouTube/Vimeo só quando você abre a mídia.
- Respeita `prefers-reduced-motion`: com movimento reduzido, tudo fica estático e legível.

## Animações: GSAP e Three.js

O site usa duas bibliotecas, cada uma onde faz diferença. O resto dos efeitos continua em CSS e JavaScript puro, porque já era leve e não mudaria nada na tela.

| Biblioteca | Onde | Como carrega |
| --- | --- | --- |
| **[GSAP 3](https://gsap.com)** (ScrollTrigger, Flip, SplitText) | troca de abas dos projetos, capa que voa do card até a janela do projeto, projeto destaque inteiro ligado à rolagem, passagem de lado do Sobre para a Trajetória, janela do certificado | depois da primeira tela, quando o navegador fica livre (`requestIdleCallback`) |
| **[Three.js](https://threejs.org)** (só as peças usadas) | malha 3D do espaço-tempo no contato | só quando a pessoa chega perto do contato |

- **Troca de abas:** os cards saem para o lado contrário da aba escolhida e os novos entram pelo outro lado. A grade muda de altura suavemente, sem esticar os cards.
- **Abrir projeto:** uma cópia da capa sai do card e pousa no lugar da imagem na janela (e volta ao fechar, se o card ainda estiver na tela). Só usa `transform`, o que a placa de vídeo faz sem esforço. A primeira mídia e as miniaturas só carregam quando a capa pousa, para a animação não engasgar.
- **Destaque:** uma linha do tempo do GSAP presa à rolagem (ScrollTrigger com meio segundo de suavidade), que mexe só em transform, opacidade e no tamanho da capa:
  1. o buraco negro do topo desce até o meio da tela e gira, com o nome do projeto passando atrás dele;
  2. o buraco some, e a moldura e a etiqueta "Projeto destaque" nascem no lugar dele;
  3. até 4 mídias do projeto passam pela moldura, a atual grande e as outras pequenas dos lados. Na 2ª posição vai sempre um vídeo, se o projeto tiver (o enviado toca sem som; o do YouTube entra pela miniatura);
  4. a capa, já na moldura, cresce até a tela inteira, e os textos entram. Aberta, ela acompanha o mouse e ganha uma luz na cor do projeto.

  Saltos grandes (botão voltar, link direto) vão direto ao ponto, sem repetir a animação inteira. Com movimento reduzido, ou sem GSAP, aparece direto a capa aberta com os textos.
- **Certificado:** a janela cresce a partir do botão "Ver certificado".
- **Sobre → Trajetória de lado:** a tela fica presa e as duas seções ficam lado a lado num trilho. A rolagem primeiro sobe o texto do Sobre (no computador a foto fica parada), depois desliza para a Trajetória e então a desce. Os links da dock para as duas vão direto ao ponto certo. Com movimento reduzido, elas ficam uma embaixo da outra.
- **Contato em 3D:** a malha é uma superfície 3D de verdade; a profundidade do poço é calculada na placa de vídeo (vertex shader). O poço segue o mouse, a malha escorre para dentro e as estrelas descem em espiral; no tema claro vira o buraco branco. No celular usa menos linhas e estrelas. Sem WebGL, aparece o desenho 2D de antes (`spacetime.js`).
- **O buraco negro do topo continua em canvas 2D:** é a primeira coisa da tela e os easter eggs dependem dele. Para descer até o destaque, o canvas dele vira uma camada fixa atrás da página, e por isso a faixa de habilidades fica depois do destaque. Em Three.js ele teria o mesmo visual, mas obrigaria a baixar a biblioteca na abertura e derrubaria a nota de desempenho.
- **Celular:** os projetos ficam numa faixa para arrastar de lado (encaixe em cada card, setas, contador e barra de progresso), todos juntos, sem abas.
- Com **movimento reduzido**, nenhuma dessas animações roda: tudo abre e troca na hora.

### Atualizar as bibliotecas

As bibliotecas vêm do `npm` e são montadas num arquivo só cada, em `assets/vendor/`:

```bash
npm install          # baixa gsap, three e esbuild (só no seu computador)
npm run vendor       # gera assets/vendor/gsap.js e assets/vendor/three.js
```

O que entra em cada arquivo está em `scripts/vendor/gsap.entry.js` e `scripts/vendor/three.entry.js`. Para usar outra peça do Three.js (ou outro plugin do GSAP), adicione-a lá e rode `npm run vendor` de novo. Para trocar de versão, mude a versão no `package.json`, rode `npm install` e `npm run vendor`. Suba os arquivos gerados junto: o site carrega deles.

Licenças: GSAP pela [licença padrão gratuita](https://gsap.com/standard-license); Three.js pela [licença MIT](https://github.com/mrdoob/three.js/blob/dev/LICENSE).

## Estrutura

```text
portfolio/
├── index.html            # portfólio
├── 404.html              # página de "não encontrado" (site e painel)
├── dev-server.py         # servidor local sem cache (mostra o 404.html como a hospedagem)
├── assets/
│   ├── site.css          # estilos + efeitos
│   ├── site.js           # renderização, filtros, modal, dock, cursor, órbita, gravidade
│   ├── blackhole.js      # buraco negro/branco do hero, do login e do 404 (canvas 2D)
│   ├── portal.js         # buraco do projeto destaque (carregado sob demanda)
│   ├── spacetime3d.js    # malha do espaço-tempo no contato, em 3D com Three.js (sob demanda)
│   ├── spacetime.js      # a mesma malha em canvas 2D, para quem não tem WebGL
│   ├── skills.js         # habilidades em cards com ícone (carregado sob demanda)
│   ├── easter.js         # easter eggs (carregado só quando ativado)
│   └── vendor/           # GSAP e Three.js prontos para o site (gerados por npm run vendor)
├── admin/
│   ├── index.html        # painel
│   ├── admin.css
│   ├── admin.js
│   ├── github-import.js  # importar/atualizar projeto do GitHub (carregado sob demanda)
│   ├── media-tools.js    # imagens em WebP, vídeo comprimido e capa do vídeo (sob demanda)
│   ├── photo-editor.js   # editor de foto antes do envio (sob demanda)
│   ├── vendor/           # Mediabunny (compressão de vídeo no navegador, licença MPL-2.0)
│   └── demo-login.js     # login de teste do modo demonstração (fora do Git)
├── shared/               # usado pelos dois sites
│   ├── config.js         # ← URL e chave do Supabase
│   ├── tokens.css        # cores, tipografia, botões, campos
│   ├── api.js            # busca de dados (fetch) + utilitários
│   ├── theme.js          # tema claro/escuro e cores do banco
│   ├── gravity.js        # letras puxadas (escuro) ou empurradas (claro) pelo cursor
│   ├── logo.js           # o gato do mkrosz em SVG (normal, com brilho e do buraco branco)
│   ├── placeholder.js    # arte de espera das imagens
│   ├── platforms.js      # Behance, LinkedIn, Instagram, site...
│   ├── brand-paths.js    # ícones SVG das marcas (Simple Icons, CC0)
│   ├── tool-paths.js     # ícones das ferramentas das habilidades
│   ├── notfound.css/.js  # página 404
│   ├── favicon.svg       # ícone da aba (tema escuro); favicon-light.svg no claro
│   ├── brand.js          # logos de Identidade no login e no 404 (e no ícone da aba)
│   └── demo-data.js      # dados de exemplo (usados sem Supabase)
├── idv/                  # identidade visual + logos para baixar (idv/exportar/)
├── scripts/
│   ├── setup-supabase.mjs  # instala o banco inteiro (npm run setup)
│   ├── vendor.mjs          # monta o GSAP e o Three.js em assets/vendor/ (npm run vendor)
│   ├── backup-storage.mjs  # baixa os arquivos do bucket (usado no backup)
│   ├── notify.mjs          # manda uma notificação para o sino do painel
│   ├── check-links.mjs     # confere os links do portfólio
│   ├── lighthouse.mjs      # compara as notas do Lighthouse
│   └── changelog.mjs       # monta o CHANGELOG.md pelo histórico do git
├── api/                  # funções da Vercel: /p/<slug>, /sitemap.xml, /robots.txt
├── .github/workflows/
│   ├── backup.yml        # backup diário do banco e dos arquivos (GitHub Actions)
│   ├── supabase.yml      # atualiza o banco e publica as funções sozinho a cada push
│   ├── links.yml         # links quebrados, toda segunda
│   ├── lighthouse.yml    # notas de desempenho a cada mudança no site
│   ├── versao.yml        # tag, Release e CHANGELOG a cada commit "vX.Y.Z: …"
│   └── verificar.yml     # confere a sintaxe do código a cada push e pull request
└── supabase/
    ├── schema.sql        # tabelas, RLS, triggers, funções e storage
    └── functions/
        └── assistente/   # lê links e escreve descrições com IA (Edge Function)
```

## Rodar localmente

Dentro da pasta `portfolio/`:

```bash
python dev-server.py
```

É um servidor estático simples, sem cache: depois de editar um arquivo, basta recarregar a página. Ele também mostra o `404.html` em endereços que não existem, igual à hospedagem.

Abra `http://localhost:5500` (portfólio), `http://localhost:5500/admin/` (painel) e `http://localhost:5500/idv/` (identidade visual).

Sem Supabase configurado, os dois rodam em **modo demonstração**: o portfólio mostra projetos de exemplo e o painel deixa você testar tudo, mas as alterações não são salvas. O login de teste fica em `admin/demo-login.js` (só o painel baixa esse arquivo, e só nesse modo); sem ele, o painel avisa que não há login de teste.

## Configurar o Supabase (gratuito)

### Jeito rápido: um comando

Precisa do **Node 22.9 ou mais novo**. Crie o projeto em [supabase.com](https://supabase.com) e, na pasta `portfolio/`, rode:

```bash
npm install
```

```bash
npm run setup
```

O script pergunta (ou lê do arquivo `.env`, copiado de `.env.example`) a connection string do banco, a Project URL, a anon key e o seu e-mail, e faz tudo sozinho:

1. roda o `supabase/schema.sql` inteiro: tabelas, regras/policies (RLS), funções, triggers, bucket `media` (com limite de 50 MB e só imagens, vídeos e PDF) e dados iniciais;
2. torna o seu e-mail administrador, e cria o usuário se ele ainda não existir e você informar a `service_role` key e uma senha (8 caracteres ou mais);
3. grava a URL e a anon key em `shared/config.js`.

Pode rodar de novo sempre que o `schema.sql` mudar: ele só cria ou atualiza o que falta, sem apagar conteúdo (a não ser colunas que o projeto deixou de usar).

Onde achar cada dado:

- **Connection string**: Project Settings → Database → Connection string (URI). Se a sua rede for só IPv4 e a conexão direta falhar, use a do **Session pooler**. Se a senha do banco tiver `@`, `#` ou `/`, troque esses caracteres pelo código (`%40`, `%23`, `%2F`).
- **URL e chaves**: Project Settings → API.

Depois do script, faça os passos 6 e 7 abaixo (eles são no painel do Supabase).

### Passo a passo manual

1. Crie um projeto em [supabase.com](https://supabase.com).
2. Em **SQL Editor**, cole e rode o arquivo [`supabase/schema.sql`](supabase/schema.sql) inteiro. Ele cria:
   - **Tabelas**: `settings`, `projects`, `project_media`, `project_links`, `project_tags`, `tags`, `education`, `social_links`, `admins`.
   - **Policies (RLS)**: qualquer pessoa **lê** o conteúdo publicado; só quem está em `admins` **escreve**. Projetos em rascunho ou offline ficam invisíveis no site.
   - **Triggers**: `updated_at` automático e `slug` gerado a partir do título/nome.
   - **Funções**: `get_portfolio()` (site público, uma requisição) e `save_project()` (painel salva projeto + tags + mídias + links numa transação).
   - **Storage**: bucket público `media` para imagens, vídeos e certificados. Os arquivos abrem pela URL, mas só o admin lista, envia e apaga. O painel apaga sozinho os arquivos que deixam de ser usados.
3. Em **Authentication → Users → Add user**, crie seu usuário (e-mail e senha).
4. No **SQL Editor**, torne esse usuário administrador (troque o e-mail):

   ```sql
   insert into public.admins (user_id)
   select id from auth.users where email = 'seu-email@exemplo.com';
   ```

5. Em **Project Settings → API**, copie a **Project URL** e a **anon public key** para `shared/config.js`.
6. Em **Authentication → URL Configuration**:
   - **Site URL**: o endereço do painel (ex.: `https://seu-site.com/admin/`).
   - **Redirect URLs**: `https://seu-site.com/admin/**` e, para testar no computador, `http://localhost:5500/admin/**`. É para lá que voltam os links de e-mail de **"Esqueci minha senha"** e de **troca de e-mail** (o `**` aceita o `?recuperar=1` que o painel coloca no link).
7. Em **Authentication → Sign In / Providers**, desligue **"Allow new users to sign up"**: só você entra, e ninguém cria conta sozinho.

### Ligar o banco no site publicado (Vercel)

O site não tem build nem variáveis de ambiente: ele lê a URL e a chave pública do arquivo `shared/config.js`. Então ligar o banco é preencher esse arquivo e publicar de novo.

1. Faça o **Jeito rápido** acima no seu computador (`npm install` e `npm run setup`). No fim, o `shared/config.js` fica preenchido com a Project URL e a anon key.
2. Envie essa mudança para o GitHub (commit e push). A Vercel publica de novo sozinha em cerca de um minuto. A anon key pode ir para o repositório público: quem protege os dados são as regras (RLS) do banco.
3. No Supabase, em **Authentication → URL Configuration**, use o endereço da Vercel: **Site URL** `https://seu-projeto.vercel.app/admin/` e, em **Redirect URLs**, `https://seu-projeto.vercel.app/admin/**` (e o seu domínio próprio, se tiver).
4. Desligue o cadastro público (passo 7 do passo a passo manual).
5. Abra `https://seu-projeto.vercel.app/admin/`, entre com o e-mail e a senha do admin e preencha o conteúdo. O site passa a mostrar o que estiver no banco.

Na Vercel não precisa configurar nada: o projeto é estático (Framework Preset **Other**, sem comando de build, pasta raiz `./`). A integração "Supabase" da Vercel não é necessária, porque ela só cria variáveis de ambiente, que este site não usa.

### E-mails (recuperar senha e trocar e-mail)

O envio de e-mail padrão do Supabase é só para testes: manda poucos e-mails por hora e, em projetos novos, só para membros da equipe do projeto. Para os links de "Esqueci minha senha" chegarem de verdade, configure um **SMTP próprio** em **Authentication → Emails → SMTP Settings** (Resend, Brevo, Gmail com senha de app…) e, se quiser, traduza os modelos de e-mail para português na mesma tela.

### Login e perfil

- **Entrar**: e-mail e senha do usuário criado no passo 3. Só quem está na tabela `admins` consegue editar: as policies barram qualquer outra conta, mesmo que ela faça login.
- **Esqueci minha senha**: na tela de login. Chega um link por e-mail que abre o painel pedindo a senha nova.
- **Meu perfil**: clique no seu nome, no topo do menu lateral. Dá para trocar o e-mail (confirmado por um link enviado ao novo endereço) e a senha (pede a senha atual).

> A anon key é pública por design: quem protege os dados são as policies do `schema.sql`. Nunca coloque a `service_role` key no front-end.

### Backup diário (GitHub Actions)

O plano gratuito não tem backup que você consiga baixar, e o projeto **pausa depois de 7 dias sem uso**. O arquivo `.github/workflows/backup.yml` resolve os dois: **todo dia às 3h (horário de Brasília)** o GitHub copia o banco e todos os arquivos do bucket `media` e criptografa tudo. Esse acesso diário também mantém o projeto ativo.

**Ciclo de vida:** na segunda-feira, depois do backup do dia, os backups dos outros dias são apagados e fica **só o mais recente**. Assim nunca há mais de 7 backups guardados (cada um some sozinho em 14 dias, por segurança). Para fazer a limpeza na hora: **Run workflow** com **limpar** marcado. Se o backup falhar, aparece um aviso na aba **Alertas** das notificações do painel.

Para ligar, no repositório do portfólio no GitHub, vá em **Settings → Secrets and variables → Actions → New repository secret** e crie:

| Segredo | Onde achar |
| ------- | ---------- |
| `SUPABASE_DB_URL` | Supabase → **Connect** → **Session pooler** (o GitHub só tem IPv4; a conexão direta não funciona lá). Com a senha do banco no lugar de `[YOUR-PASSWORD]`. |
| `SUPABASE_URL` | Project Settings → API → Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Project Settings → API → `service_role` (fica só nos segredos do GitHub) |
| `BACKUP_PASSPHRASE` | Uma senha que você inventa para abrir os backups. **Guarde-a**: sem ela o backup não abre. |

Os segredos `SUPABASE_DB_URL`, `SUPABASE_URL` e `BACKUP_PASSPHRASE` também servem para a [atualização automática](#atualização-automática-github-actions).

Para testar na hora: **Actions → Backup do Supabase → Run workflow**. Os backups ficam na página de cada execução, em **Artifacts** (`backup-AAAA-MM-DD`).

Para abrir um backup baixado (descompacte o `.zip` do GitHub antes):

```bash
gpg --decrypt backup-AAAA-MM-DD.tar.gz.gpg > backup.tar.gz
```

```bash
tar -xzf backup.tar.gz
```

Dentro vêm o `banco.sql` (os dados do portfólio: textos, projetos, tags, trajetória, redes) e a pasta `storage/` com as imagens, vídeos e certificados. Para restaurar num projeto novo:

1. Rode o `npm run setup` (ou o `schema.sql`): ele cria as tabelas e torna você admin.
2. No SQL Editor, apague os dados de exemplo que o setup criou:

   ```sql
   truncate public.settings, public.social_links, public.tags, public.projects, public.education cascade;
   ```

3. Cole e rode o `banco.sql` no SQL Editor.
4. Envie a pasta `storage/` para o bucket `media` mantendo os mesmos caminhos. Se o endereço do projeto mudou, troque o endereço antigo pelo novo dentro do `banco.sql` antes do passo 3 (as imagens guardam o endereço completo).

### Atualização automática (GitHub Actions)

Depois de configurado, você não precisa mais rodar nada no computador quando o banco ou as funções mudam: é só fazer o push.

| Workflow | Quando roda | O que faz |
| -------- | ----------- | --------- |
| **Supabase: banco e funções** (`supabase.yml`) | push na `main` que mexe em `supabase/` | Se o `schema.sql` mudou: **copia os dados primeiro** (backup criptografado, 30 dias, em Artifacts) e depois roda o schema, igual ao `npm run setup`. Se `supabase/functions/` mudou: publica as funções e atualiza a chave da IA. |
| **Verificar** (`verificar.yml`) | todo push e pull request | Confere se todo o JavaScript abre sem erro e se as funções passam na checagem de tipos. Não precisa de segredo. |
| **Backup do Supabase** (`backup.yml`) | todo dia, 3h | Backup completo (banco + arquivos), como explicado acima; na segunda deixa só o mais recente. |
| **Links quebrados** (`links.yml`) | toda segunda, 9h | Confere os links dos projetos, redes, certificados e as mídias do storage. Link que sumiu (404) ou site que não existe mais vira um aviso em **Alertas**. Sites que bloqueiam robôs (LinkedIn) só aparecem no log. |
| **Desempenho** (`lighthouse.yml`) | push que mexe no site (`index.html`, `assets/`, `shared/`) | Roda o Lighthouse 3 vezes (celular) e compara com a última vez. Nota que caiu 5 pontos ou mais, ou ficou abaixo de 80 → **Alertas**; notas que mudaram → **Sistema**. |
| **Rotina diária** (`rotina.yml`) | todo dia, 7h | Lembra dos rascunhos parados (a cada 14 dias) e dos posts esperando aprovação, apaga estatísticas com mais de 12 meses, manda o **resumo da semana** na segunda e renova a conexão com o Instagram. |
| **Otimizar imagens** (`imagens.yml`) | só à mão (Run workflow) | Converte para WebP as imagens antigas e pesadas (PNG/JPG acima de 200 KB) e aponta o banco para elas; os originais ficam no storage. Sem marcar **aplicar**, só lista o que mudaria. |
| **Versão** (`versao.yml`) | commit com título `vX.Y.Z: o que mudou` | Cria a tag e a **Release** no GitHub com o que entrou desde a anterior, atualiza o `CHANGELOG.md` e avisa em **Sistema**. O CHANGELOG é um commit do robô: rode `git pull` antes do próximo push. |

Todas avisam no **sino do painel** (precisam dos segredos `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`; sem eles, só não avisam).

Para rodar na hora: **Actions → Supabase: banco e funções → Run workflow** (faz banco e funções). Sem os segredos, ele não falha: só avisa o que falta e pula.

Segredos (**Settings → Secrets and variables → Actions → New repository secret**), além dos do backup:

| Segredo | Onde achar |
| ------- | ---------- |
| `SUPABASE_ACCESS_TOKEN` | [supabase.com/dashboard/account/tokens](https://supabase.com/dashboard/account/tokens) → **Generate new token**. Serve para publicar as funções. |
| `GEMINI_API_KEY` | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → **Create API key** (grátis). É a chave da descrição com IA; vai só para o Supabase, nunca para o site. |

**Trocar a IA no futuro** (por uma paga, por exemplo): a função usa o formato de chat da OpenAI, que quase todos os serviços aceitam. Em **Settings → Secrets and variables → Actions → Variables**, crie `AI_URL` (endereço de *chat/completions* do serviço) e `AI_MODEL` (nome do modelo), troque o valor do segredo `GEMINI_API_KEY` pela chave do serviço novo e rode o workflow. O código não muda. Sem essas variáveis, usa o Gemini com o modelo `gemini-flash-latest` (sempre o Flash mais novo).

### Conectar o LinkedIn e o Instagram (Divulgação)

Cada rede pede um "app" de desenvolvedor seu (grátis). É feito uma vez só; depois é só clicar em **Conectar** no painel. O endereço de retorno é o mesmo para os dois, trocando o final:

```
https://SEU-PROJETO.supabase.co/functions/v1/social/callback/linkedin
https://SEU-PROJETO.supabase.co/functions/v1/social/callback/instagram
```

**LinkedIn**

1. Em [linkedin.com/developers/apps](https://www.linkedin.com/developers/apps) → **Create app** (pede uma página de empresa no LinkedIn: pode criar uma simples com o seu nome).
2. Na aba **Products**, adicione **Share on LinkedIn** e **Sign In with LinkedIn using OpenID Connect**.
3. Na aba **Auth**, em *Authorized redirect URLs*, cole o endereço `…/callback/linkedin`.
4. Copie o **Client ID** e o **Client Secret** para os segredos do GitHub `LINKEDIN_CLIENT_ID` e `LINKEDIN_CLIENT_SECRET`.

O LinkedIn pede para conectar de novo a cada 60 dias: a rotina diária avisa 7, 3 e 1 dia antes.

**Instagram** (a conta precisa ser **profissional**: Criador de conteúdo ou Empresa — no app, *Configurações → Tipo de conta*; é grátis e não muda nada para quem segue)

1. Em [developers.facebook.com/apps](https://developers.facebook.com/apps) → **Criar app** → tipo **Empresa** (ou "Outro").
2. Adicione o produto **Instagram** → **API com login do Instagram**.
3. Em *Configurar login de empresa do Instagram*, cole o endereço `…/callback/instagram` como URL de redirecionamento.
4. Em **Funções do app → Testadores do Instagram**, adicione a sua conta e aceite o convite no Instagram (*Configurações → Apps e sites*). Assim o app funciona para você sem precisar de revisão da Meta.
5. Copie o **ID do app do Instagram** e a **Chave secreta do app do Instagram** para os segredos `INSTAGRAM_APP_ID` e `INSTAGRAM_APP_SECRET`.

A conexão do Instagram vale 60 dias e a rotina diária renova sozinha.

Depois de criar os segredos, rode **Actions → Supabase: banco e funções → Run workflow** (ou faça qualquer push em `supabase/`): ele manda as chaves para o Supabase e publica a função `social`.

## Usando o painel

| Seção | O que você edita |
| ----- | ---------------- |
| Identidade | Nome, função, e-mail, localização, selo "disponível" e logo (uma para o tema claro e outra para o escuro; vazio = o gato padrão). A logo do tema atual aparece no site (inclusive no hero), no login do painel, no 404 e no ícone da aba do navegador |
| Hero | Texto acima, título (use `*asteriscos*` para destacar palavras), subtítulo, botão |
| Projetos | Nome, data, descrição curta, capa, cor, **tags** (busque uma que já existe ou crie uma nova ali mesmo), **várias imagens e vídeos** (upload ou link do YouTube/Vimeo), **links de publicação** (Behance, LinkedIn, Instagram, site… cada um vira um botão com o ícone da plataforma). Cada projeto pode estar **Publicado**, **Offline** (já foi publicado e saiu do ar) ou em **Rascunho**. A **estrela** escolhe o projeto destaque, que usa o próprio título e descrição do projeto. **Importar do GitHub** cria o projeto a partir de um repositório; **Publicar em** agenda o dia e a hora em que ele aparece no site; **Preencher** traz título, descrição e capa de um link; a **descrição com IA** é escrita sozinha (veja abaixo) |
| Tags | Todas as tags em cards: renomear, trocar a cor, excluir. A busca e o filtro mostram em quais projetos (online, offline, rascunho) cada tag é usada, e as que não são usadas |
| Sobre mim | Título, texto, foto e habilidades |
| Trajetória | Cada tipo pede só o que é dele. **Trabalho**: empresa, cargo, o que o cargo exige, datas, se é o emprego atual e os projetos feitos lá (no site, o botão “Ver N projetos” leva para Projetos já filtrado por esse emprego). **Curso**: nome, instituição, datas, o que apliquei, certificado (imagem/PDF) e link de validação. **Formação**: igual ao curso, com "em andamento" e sem link de validação |
| Redes sociais | Links da navbar e do rodapé (a plataforma é detectada pelo link) |
| Textos & rodapé | Títulos das seções e textos do rodapé |
| Cores & tema | 6 cores (destaque, fundo e texto dos temas claro/escuro) editadas direto na prévia, em HEX, RGB, CMYK, HSV ou HSL, + tema padrão |

Ao enviar uma foto (capa, galeria, sua foto, logo, certificado), abre antes o **editor de foto**: corte numa proporção (Original, 1:1, 4:3, 4:5, 16:9, 9:16 — cada campo já abre na proporção em que a foto aparece no site), arraste e dê zoom para enquadrar, gire, espelhe e ajuste brilho, contraste e saturação. **Enviar sem editar** manda o arquivo como está; na galeria, cancelar pula só aquela foto. PNG e WebP continuam com o fundo transparente; o arquivo final tem no máximo 2560 px no maior lado. GIF e vídeo vão direto, sem editor. Depois de enviada, a foto pode ser editada de novo pelo **lápis** (na galeria do projeto e nos campos de imagem): o editor reabre a foto **original** com os ajustes como você deixou, então dá para mudar ou desfazer tudo (o original fica guardado junto, e o endereço da foto leva os ajustes depois do `#ed=`). Fotos editadas antes dessa versão reabrem a partir da versão editada.

**Mídias mais leves, sem fazer nada:** toda foto JPG ou PNG enviada vira **WebP** com no máximo 2560 px (fica com o original se o WebP não sair menor; GIF e AVIF vão como estão). Ao enviar um **vídeo** para a galeria, abre a janela **Preparar vídeo**: pause no quadro que você quer como **capa** (a imagem que o site mostra até o vídeo carregar), escolha o tamanho (**720p**, **1080p** ou o original) e se quer **tirar o som**. **Comprimir e enviar** recodifica em MP4 no próprio navegador (Chrome, Edge ou Safari atual; usa a placa de vídeo, então é rápido); **Enviar sem comprimir** manda como está, só com a capa. Se o vídeo comprimido não sair menor, vai o original.

**Textos no padrão:** cada tipo de texto tem tamanho e estrutura fixos, para tudo ficar parecido. Embaixo do campo aparece um medidor (verde dentro do padrão). **Padronizar com IA** reescreve o texto que já existe no padrão, mantendo os fatos (dá para desfazer).

| Texto | Tamanho | Estrutura (2 frases) |
| ----- | ------- | -------------------- |
| Descrição do projeto | 220–280 caracteres | o que é e para quem → o que foi feito e o resultado |
| Trabalho | 200–260 | responsabilidades no cargo → conhecimentos e ferramentas do dia a dia |
| Curso | 180–240 | o que o curso ensinou → como aplico nos projetos ou no trabalho |
| Formação | 200–260 | foco da formação → como aparece nos projetos ou no trabalho |

**Certificado preenche a Trajetória:** num curso ou formação, envie o certificado/diploma (imagem ou PDF). A IA lê e preenche o que estiver vazio: tipo (curso ou formação), nome, instituição, datas, link de validação e a descrição já no padrão. Mostra o que preencheu, a carga horária e tem **Desfazer**. **Preencher pelo certificado** faz de novo num item que já tem o arquivo.

**Estatísticas:** visitas por dia (ou por semana em 12 meses), de onde vieram (Google, LinkedIn, direto…), **projetos mais vistos** com cliques nos links e compartilhamentos, e certificados mais vistos, comparando com o período anterior. Sem cookies e sem dados pessoais: o site guarda só contadores por dia. Não contam robôs, o site rodando no seu computador, nem as suas visitas (o navegador onde você entra no painel fica marcado; dá para mudar na própria página). Os números ficam guardados **12 meses** e o mais antigo é apagado sozinho todo dia; **Apagar estatísticas agora** zera tudo.

**Divulgação (LinkedIn e Instagram, com aprovação):** ao publicar um projeto pela primeira vez, a IA escreve o post de cada rede no padrão dela (LinkedIn 700–1200 caracteres com o link do projeto; Instagram 350–800 com "link da bio" e hashtags) e o painel monta o **carrossel** 1080×1350 (capa com o nome, as imagens da galeria e um final "Veja o projeto completo"). Tudo fica em **Divulgação → Para aprovar**: edite o texto se quiser e clique em **Aprovar e publicar**. **Nada vai para as redes sem esse clique.** Publicado, o link do post entra sozinho no projeto (vira um botão no site) e chega uma notificação. Para um projeto que já estava no ar, use **Criar posts de um projeto**. Sem as contas conectadas, dá para usar **Copiar texto** e postar à mão.

**Notificações:** o sino no canto do painel (em todas as telas) abre um painel lateral com duas abas. **Sistema**: o que aconteceu (projeto criado, publicado, agendado que entrou no ar, importado do GitHub, banco atualizado, nova versão, notas do Lighthouse, IA que parou…). **Alertas**: o que pede atenção (backup ou atualização do banco que falhou, links quebrados, desempenho que caiu). O número no sino mostra as não lidas (vermelho quando há alerta); abrir a aba marca como lidas. Notificações lidas somem sozinhas depois de 60 dias.

**IA nas imagens e nas tags (automático):** ao abrir, enviar mídias ou importar, a IA olha as imagens e escreve o **texto alternativo** (para leitor de tela e Google) de cada uma e da capa, e a **legenda** das que estão vazias (nunca troca uma legenda sua). Ela também sugere **tags**: num projeto ainda sem tags, as que já existem entram marcadas; as outras aparecem como **Sugeridas pela IA** (com "(nova)" quando a tag ainda não existe). Se a IA falhar, aparece **Tentar de novo** e uma notificação.

**Cor do projeto automática:** enquanto você não escolher uma cor, ela vem da **capa** (a cor mais marcante, ajustada para aparecer bem nos dois temas). Capa só em preto e branco: usa as imagens da galeria. Escolheu uma cor à mão, ela não muda mais.

**Compartilhar:** no site, o botão de compartilhar no projeto copia o link `/p/slug-do-projeto` (no celular abre o menu de compartilhar). Esse link mostra no WhatsApp, LinkedIn e X uma **imagem com o nome do projeto, a capa e a cor dele**, que o painel gera sozinho ao salvar. O site também tem `/sitemap.xml` (todos os projetos no ar, para o Google) e `/robots.txt`.

**Legenda pelo nome do arquivo:** `2-tela-inicial.png` entra com a legenda "Tela inicial" (só quando o nome começa com número; nomes como `IMG_2034.jpg` ficam sem legenda).

**Rascunho automático:** enquanto você edita um projeto, o painel guarda as alterações neste navegador. Se a aba fechar no meio, ao abrir o projeto de novo aparece **Recuperar / Descartar**. Salvar ou fechar a gaveta apaga o rascunho.

**Agendar publicação:** no campo **Publicar em** (aba Informações), escolha dia e hora e clique em **Publicar no site**. O projeto fica com o selo **Agendado** no painel e só aparece no site a partir dessa hora (quem garante é o banco, não o navegador). Vazio = aparece na hora.

**Capa em vários formatos:** no site, os projetos ficam num mosaico com cards de formatos diferentes (o grande, os do lado, o largo e o quadrado), e o formato de cada um também muda com o tamanho da tela. Uma capa só acabaria recortada de um jeito estranho em algum deles. Por isso, na aba **Capa & tags**, além da **Capa (4:3)**, que é a principal, há **Outros formatos da capa**, todos opcionais:

| Campo | Formato | Onde costuma aparecer |
| ----- | ------- | --------------------- |
| Capa | 4:3 | cards do lado e telas grandes; também é a capa usada fora do mosaico |
| Quadrada | 1:1 | card quadrado da linha de baixo |
| Larga | 16:9 | card grande em telas mais baixas, tablet e celular |
| Panorâmica | 2:1 | card largo da linha de baixo (que fica ~2,1:1 em qualquer tela) e cards do lado em telas baixas |

Cada campo aceita uma imagem própria ou tem **Recortar da capa**, que abre a capa principal no editor já travado naquele formato: você só arrasta para escolher o enquadramento.

**Como o site escolhe a capa de cada card:** ele mede a moldura do card na tela (largura ÷ altura) e usa, entre as capas que o projeto tem, a de formato mais próximo. Por exemplo, uma moldura de 2:1 fica mais perto da 16:9 do que da 4:3. A comparação é feita em escala de proporção, para "o dobro" e "a metade" contarem igual. O formato da capa principal é medido na própria imagem (uma capa 16:9 ou 16:10 conta como tal, não como 4:3); os outros formatos valem pelo nome do campo. Ele refaz a escolha quando a tela muda de tamanho, quando um filtro muda o mosaico e no **Ver todos**. Se o projeto não tem nenhum formato extra, todos os cards usam a capa principal, recortada para caber, como antes. Os formatos ficam no banco na coluna `cover_variants` do projeto (`{ "1x1": …, "16x9": …, "2x1": … }`; projetos que já tinham uma capa `21x9`, do formato antigo, continuam usando-a até ganharem uma 2:1).

**Preencher a partir de um link:** cole o link do site, Dribbble, YouTube… e clique em **Preencher**. Vêm o título, a descrição e a imagem de capa da página, e o link entra na aba Links. Só preenche o que estiver vazio. Alguns sites (como o **Behance**) bloqueiam a leitura automática das páginas; nesse caso aparece um aviso e é só preencher à mão.

**Como o Preencher acha a imagem de um site:** quem lê a página é a função `assistente` do Supabase, porque o navegador não pode ler páginas de outros sites. Ela baixa o HTML (até 3 MB) e procura as etiquetas que os sites colocam para aparecer bonitos quando o link é compartilhado no WhatsApp, LinkedIn etc. Fica valendo a primeira que existir, nesta ordem:

| O quê | Etiquetas procuradas, na ordem |
| ----- | ------------------------------ |
| Imagem de capa | `og:image:secure_url`, `og:image`, `og:image:url`, `twitter:image`, `twitter:image:src` |
| Título | `og:title`, `twitter:title` e, sem elas, o `<title>` da página |
| Descrição | `og:description`, `twitter:description`, `description` |

O endereço da imagem pode ser relativo: ele é completado com o endereço da página. A imagem só é aceita se for **JPG, PNG, WebP, AVIF ou GIF** de até **15 MB**. Ela vai para o storage do portfólio, então o site não depende do site original. Se a página não tiver nenhuma dessas etiquetas, ou a imagem não servir, vêm só o título e a descrição. Por segurança, só são lidos endereços públicos (nada de `localhost` ou rede interna), inclusive depois de redirecionamentos. A imagem entra como **Capa (4:3)**; os outros formatos você recorta dela com **Recortar da capa**.

**Descrição com IA (automática):** assim que o projeto tem nome e a descrição está vazia (ou veio da importação do GitHub ou de um link), a IA escreve a descrição curta sozinha (até ~280 caracteres) com o nome, as tags e o README do GitHub (se o projeto tiver o link), no tom das descrições que você já tem. Se você começar a digitar na descrição, ela não mexe mais. **Gerar outra** pede um novo texto e **Desfazer** volta o anterior. Se a IA falhar, aparece em vermelho **"A IA parou: …"** com o motivo, e a descrição fica como estava. Usa o Google Gemini (grátis).

> Preencher e IA usam a função `assistente` do Supabase (`supabase/functions/assistente`). Ela é publicada sozinha pelo workflow **Supabase: banco e funções** quando os segredos `SUPABASE_ACCESS_TOKEN` e `GEMINI_API_KEY` estão configurados. Só o admin consegue usar.

### Importar projeto do GitHub

Em **Projetos → Importar do GitHub**, abre a gaveta com a **lista dos seus repositórios públicos**. O usuário vem do link do GitHub em **Redes sociais** (sem ele, o painel pergunta uma vez e lembra neste navegador; **Trocar** muda). Forks ficam de fora.

- **Ordem:** Mais recentes (padrão), Mais antigos, A → Z, Z → A, Publicação: mais recentes e Publicação: mais antigos. Em A → Z e Z → A, nomes que começam com número ou símbolo ficam **sempre primeiro**.
- **Selos:** **Pronto** (tem a pasta com mídias), **Sem a pasta** (vêm só as informações) e **Já importado**. O painel confere a pasta só dos repositórios que aparecem na tela e lembra o resultado até o repositório mudar, para gastar poucas consultas.
- **Pesquisa** pelo nome, descrição ou tópicos, e **Mostrar mais** de 10 em 10.
- No fim da gaveta dá para colar o link de **outro repositório público** (de outra pessoa ou de uma organização).

Escolha um e clique em **Importar**. As imagens e vídeos vêm da pasta **`docs/imagens-portfolio`** do repositório:

| Arquivo na pasta | Vira |
| ---------------- | ---- |
| `CAPA.jpg` (ou `.png`, `.webp`…; maiúscula ou minúscula) | a **capa** do projeto (4:3) |
| `CAPA-1x1.jpg`, `CAPA-16x9.jpg`, `CAPA-2x1.jpg` (opcionais) | a capa nos **outros formatos**: no mosaico do site, cada card usa a que combina com o formato dele (sem elas, recorta a capa principal) |
| `1.png`, `2.mp4`, `3.jpg`… | a **galeria**, na ordem dos números (o `10` vem depois do `9`). Pode ter texto depois do número: `2-tela-inicial.png` |
| qualquer outro nome ou formato | fica de fora, com um aviso dizendo qual e por quê |

**Como o painel identifica as imagens no GitHub:**

1. **A pasta:** primeiro pede ao GitHub exatamente `docs/imagens-portfolio`. Se não existir, procura parte por parte sem diferenciar maiúsculas, então `Docs/Imagens-Portfolio` também vale. Sem a pasta, o projeto vem só com as informações (nome, descrição, links e tags).
2. **Cada arquivo pelo nome**, ignorando maiúsculas e minúsculas:
   - nome exatamente `capa` → a capa principal (4:3);
   - `capa` + formato → a capa naquele formato. Entre `capa` e o formato pode haver `-`, `_`, `.` ou espaço, e entre os números `x`, `×`, `-` ou `_`: `CAPA-16x9.png`, `capa_2x1.jpg`, `Capa 1x1.webp` e `capa-16-9.png` valem. Só 1x1, 16x9 e 2x1 são aceitos (o antigo 21x9 também, para repositórios que já o têm); `CAPA-4x5` fica de fora com aviso;
   - começa com um número, sozinho ou seguido de `-`, `_`, `.` ou espaço → galeria, ordenada pelo **valor** do número (o `10` vem depois do `9`). O texto depois do número vira a legenda;
   - qualquer outro nome → fica de fora, e o aviso diz qual arquivo e por quê.
3. **O tipo** vem da extensão. Capa em vídeo, uma segunda `CAPA` (ou uma segunda `CAPA-16x9`), subpastas, arquivos maiores que 50 MB e arquivos no Git LFS também ficam de fora, cada um com o motivo.
4. **O que já veio:** cada arquivo vai para o storage com `gh-<código do arquivo no Git>` no nome. Esse código muda quando o arquivo muda, e é assim que o **Atualizar do GitHub** sabe o que é novo, o que foi trocado e o que saiu, inclusive nos formatos da capa.

Formatos aceitos: JPG, PNG, WebP, AVIF e GIF (imagens) e MP4, WebM e MOV (vídeos), até 50 MB cada. Os arquivos são **copiados para o storage do portfólio**, então o site não depende do GitHub. Imagens viram WebP; vídeos são comprimidos em 1080p e ganham uma capa (o quadro de ~1 s). Do repositório também vêm o nome (`meu-app` vira "Meu App"), a descrição, a data de criação, um link **GitHub**, o link do site (se o repositório tiver *website*) e as tags: os *topics* e as **linguagens** do repositório que já existem como tag entram marcados; os outros aparecem como **Sugeridas pelo GitHub** (um clique cria a tag).

No fim abre o editor do projeto já preenchido: **nada é publicado sozinho**. Revise e clique em **Publicar no site** ou **Salvar como rascunho**; fechar sem salvar apaga os arquivos que foram copiados. Se o repositório já foi importado antes, o painel avisa. Limites: só repositórios públicos, arquivos guardados no Git LFS não vêm, e o GitHub permite 60 consultas por hora sem login (cada importação usa cerca de 3).

**Atualizar do GitHub:** num projeto que tem o link do repositório, a aba **Mídias** mostra **Atualizar do GitHub**. Ele compara a pasta com o projeto e diz o que mudou antes de aplicar: traz as mídias novas ou trocadas, tira as que saíram do repositório, segue a ordem dos números e troca a capa (e os formatos `CAPA-1x1`, `CAPA-16x9`, `CAPA-2x1`) se ela mudou. O que não mudou fica como está (inclusive as legendas que você editou), e as mídias enviadas à mão ficam no fim. Nada vai para o site até você salvar. Funciona para projetos importados a partir desta versão: cada arquivo vai para o storage com `gh-<código do arquivo no Git>` no nome, e é assim que ele sabe o que já veio.

Em listas com mais de um item (projetos, tags, trajetória, redes sociais), **Editar posições** deixa **segurar e arrastar** cada item para o lugar desejado; a nova ordem é salva ao soltar (em Projetos e Trajetória também dá para ordenar pela data). Nas mídias e nos links de um projeto é igual, sem precisar ligar nada. Dá para arrastar pela alça de pontinhos (no celular) ou, com o mouse, pelo item inteiro; com a alça em foco, as setas do teclado também movem. Fechar uma edição ou trocar de seção sem salvar pede confirmação.

Links úteis do portfólio: `/#projeto/slug-do-projeto` abre direto o modal de um projeto, e `/?tag=ux&q=app` abre a lista já filtrada.

## Easter eggs

| Segredo | Como ativar |
| ------- | ----------- |
| 🚀 Nave escondida | Clicar 7 vezes no buraco negro do hero (em até 4 s). Pilote com setas/WASD ou com o mouse e colete as 10 estrelas; `Esc` sai. |
| ⚡ Hiperespaço | Digitar `warp` em qualquer lugar da página (fora da busca). Leva até o fim do site, ou de volta ao topo se você já estiver no fim. |
| 🪐 Gravidade zero | No teclado: ↑ ↓ ↑ ↓ ← → ← → A B (ou o Konami clássico ↑ ↑ ↓ ↓ ← → ← → B A). O que está na tela flutua sem parar, colide entre si e pode ser arrastado/arremessado, inclusive nas seções que aparecem ao rolar; cliques e digitação continuam funcionando. Volta ao normal repetindo o código (ou após 1 min sem interação). |
| 👀 Console | Abrir o console do navegador (`F12`): buraco negro em ASCII, recado com o seu e-mail e dicas dos outros segredos. |

Só um fica ativo por vez: ativar outro desfaz o anterior. O código fica em `assets/easter.js` e só é baixado quando alguém ativa um deles. A lista também aparece no painel, em **Extras → Easter eggs**.

## Publicar

É um site estático, sem comando de build: publique na **Vercel**, **Netlify**, **Cloudflare Pages** ou **GitHub Pages**. O painel fica em `/admin/`.

- **Página 404**: todas essas hospedagens mostram o `/404.html` em qualquer endereço que não existe, inclusive em `/admin/...` (a página troca os botões sozinha). Os caminhos dela começam na raiz do domínio, então publique o site na raiz (`seu-site.com`), e não numa subpasta como `usuario.github.io/repositorio/`.
- **O que não precisa ir para o ar**: `node_modules/`, `scripts/`, `supabase/`, `.github/`, `package.json`, `package-lock.json`, `.env.example`, `dev-server.py` e `README.md` são só para instalar e desenvolver. A pasta `idv/` é pública se for junto. Na Vercel e na Netlify dá para apontar o deploy para a pasta e ignorar esses arquivos; no GitHub Pages, publique a partir de uma pasta só com o site.
- **Login de teste**: `admin/demo-login.js` está no `.gitignore` e não vai junto se você publicar pelo Git. Com o Supabase configurado ele nem é usado.

Dica de leveza: envie imagens em **WebP** ou **AVIF** com no máximo ~2000 px de largura, e vídeos curtos em MP4 (H.264), ou hospede vídeos longos no YouTube/Vimeo e cole o link. O limite por arquivo é 50 MB.
