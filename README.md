# Estúdio Pessoal

Central de estudos com contas individuais. Materiais e respostas pertencem à conta que os criou. O nome de usuário, a foto voadora, o áudio selecionado e o placar da Arena ficam visíveis a visitantes autenticados.

## Ativar o Supabase

1. Abra um projeto Supabase e execute `supabase.sql` depois `community.sql`, `community-books.sql` e `flight-visibility.sql` `workspace-tools.sql` `code-live.sql`, `github-integration.sql`, `study-public-books.sql`, `code-workspace.sql`, `study-book-drafts.sql`, `code-rename.sql`, `code-assets.sql` e `study-profiles.sql` no SQL Editor, uma vez cada.
2. Em Authentication, habilite novos cadastros e o provedor Email, desabilite **Confirm email** e deixe o login anônimo desabilitado. Defina a senha mínima de oito caracteres no provedor.
3. Em `public/config.js`, preencha a URL HTTPS do projeto e a chave pública **publishable**. A chave secreta ou de serviço fica fora do código.
4. Publique a atualização. Ao criar uma conta, escolha o nome de usuário e a senha. Depois, envie a foto e selecione o áudio padrão ou envie um MP3.

O Supabase Auth usa um endereço interno derivado do nome de usuário. O cadastro atual não coleta e-mail real, por isso não oferece recuperação de senha por e-mail. Use um projeto Supabase dedicado ao site.

Fotos JPG, PNG ou WebP podem ter até 250 KB. Áudios MP3 e arquivos de estudo podem ter até 1 MB cada. Quem já usou o modo local precisa recolocar os materiais na nova conta. Se o esquema compartilhado antigo já foi instalado, o novo SQL preserva as linhas antigas e retira seu acesso pela aplicação. A titularidade dessas linhas só pode ser atribuída por quem conhece sua origem.

## resenhax do clubexxx

Contas com perfil completo podem conversar, enviar fotos de até 512 KB e reagir às mensagens. Mensagens, fotos e reações do chat são visíveis aos demais participantes. Cada pessoa pode excluir as próprias mensagens. Abra um livro da sua biblioteca e clique em **Compartilhar no chat** para publicar uma cópia que os participantes podem ler no chat.

## Estudos e código

O painel de estudos tem agenda, cartões de revisão e timer de foco. A biblioteca permite etiquetar e favoritar os materiais e filtrar por etiqueta, tipo e área.

O Estúdio de código tem projetos privados, árvore de arquivos, convites por nome de usuário e colaboração no mesmo arquivo via Yjs e Supabase Realtime. O editor oferece realce de sintaxe, busca e substituição, autocompletar, formatação, dobramento, seleção múltipla, cópia, download e diagnósticos de sintaxe. Para salvar, pressione Ctrl+S. Para buscar, pressione Ctrl+F. Use Ctrl+V para colar, Ctrl+Z para desfazer suas alterações e Ctrl+Y ou Ctrl+Shift+Z para refazer. Pressione Ctrl+Espaço para abrir as sugestões e Tab ou Enter para aceitar. O editor sugere nomes do arquivo, membros conhecidos, trechos comuns e caminhos de importação em JavaScript e TypeScript.

A importação lê arquivos de texto públicos de até 100 KB. Uma conta GitHub vinculada também pode importar de seus repositórios privados autorizados. A publicação pelo editor prepara um arquivo por pull request. Revise a comparação antes de criar a branch. O merge e as regras de proteção continuam no GitHub. Se o repositório estiver conectado à Vercel, o merge na branch de produção dispara o deploy conforme as configurações do projeto.

### Terminal do projeto

No Explorador, crie arquivos e pastas digitando o nome diretamente na árvore. O menu de uma pasta permite criar itens dentro dela, enviar arquivos ou copiar seu caminho. Arraste arquivos do computador para a árvore ou use **Enviar arquivos**. Arquivos de código e texto compatíveis de até 100 KB ficam editáveis. PDFs, imagens e outros anexos de até 25 MB ficam no armazenamento privado do projeto e podem ser baixados pelos colaboradores. Use o menu de ações ou **F2** para renomear. Use **Excluir** no menu ou pressione Delete e confirme para remover um arquivo ou uma pasta inteira. Renomear uma pasta atualiza os caminhos internos e mantém a edição compartilhada dos arquivos abertos. Para atualizar um banco existente, aplique `code-workspace.sql` antes de publicar a nova versão.

**Executar** roda JavaScript, TypeScript, Python, SQLite, Java e C/C++ no navegador. O terminal usa as versões compartilhadas dos arquivos e a edição atual do arquivo aberto. As execuções são individuais e o código não sai do navegador para ser compilado. Use `help`, `run caminho`, `build caminho`, `check`, `packages`, `ls`, `cat`, `clear` e `stop`.

Selecione o arquivo com `main` para executar Java ou C/C++. Em Java, o painel **Problemas** aponta quando o nome de um tipo público de nível superior diverge do nome do arquivo e oferece a renomeação correspondente. Java compila os arquivos do projeto com OpenJDK 25. C e C++ usam Clang com C17 e C++20, cabeçalhos do projeto e a biblioteca padrão WASI. Use a seção de entrada do terminal para informar dados ao programa. **Verificar código** mostra diagnósticos do compilador no terminal e marca o arquivo aberto. **Build** oferece CommonJS, o arquivo `.class` selecionado ou um binário `.wasm`, conforme a linguagem.

Os compiladores nativos são baixados no primeiro uso. A hospedagem deve permitir CORS e requisições por intervalo nos arquivos estáticos em `/editor-assets/native/`. Fontes e licenças dos compiladores acompanham os arquivos estáticos em `java/SOURCE.txt` e `cpp/SOURCE.txt`.

**Novo livro** abre o editor em tela cheia. Salve com ou sem capítulos, use **Detalhes do livro** para definir a capa e confira a leitura em **Prévia**. Cada capítulo aceita textos formatados, exercícios, imagens, código, slides, anexos, checklists e links. Os anexos têm limite individual de 1 MB e contam no limite total do livro. A migração `study-book-drafts.sql` também permite publicar livros vazios no perfil e no chat.

### GitHub por conta

O painel **Meu GitHub** autoriza a conta pelo próprio GitHub. Cada participante instala a GitHub App apenas nos repositórios desejados e usa os repositórios com seus próprios privilégios. A sessão temporária da integração fica em cookie criptografado HttpOnly, vinculado ao UID do Estúdio, e expira em até oito horas. O botão **Desconectar** remove essa sessão do navegador.

Para ativar em produção:

1. Configure a GitHub App com **Contents** e **Pull requests** em leitura e escrita. Para permitir instalações de outras contas, mude a visibilidade da App para pública. Cada pessoa escolhe os seus repositórios durante a instalação.
2. Registre `https://site-jons-caio.vercel.app/api/github-connect` como callback da App, mantendo a correspondência por URL exata.
3. Configure `GITHUB_APP_CLIENT_ID` e `GITHUB_APP_CLIENT_SECRET` na Vercel e faça um novo deploy. O segredo fica nas variáveis privadas do servidor.
4. Entre no Estúdio, abra **Código → Meu GitHub**, autorize o GitHub e vincule o repositório ao projeto. A API exige que o solicitante seja dono do projeto e que sua conta GitHub tenha escrita no destino.

Opcionalmente, a publicação sem conexão individual aceita `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY` e `GITHUB_PUBLISH_GRANTS`. A última variável é uma lista JSON com `userId` do Supabase, `repository` no formato dono/nome e `installationId`. O servidor restringe a operação ao repositório autorizado, e a chave privada fica nas variáveis da Vercel.


## Finodromo UFOP

A aba reúne as pastas e os arquivos do Drive em um catálogo pesquisável. O site abre a prévia ou o link original de cada item no Drive. Os arquivos continuam hospedados no Google Drive e seguem as permissões da origem.

## Publicar na Vercel

O YouTube nas chamadas usa `calls-youtube.sql` no Supabase para sincronizar a fila. Para habilitar a busca interna, ative a YouTube Data API v3 no Google Cloud, crie uma chave restrita a essa API e configure `YOUTUBE_API_KEY` como variável privada de produção na Vercel. A reprodução por link usa o player oficial e funciona sem essa chave.

Importe o repositório no painel da Vercel com a raiz do projeto e o preset **Other**. O arquivo `vercel.json` compila o editor e serve a pasta `public`, além da função de publicação.

Para a prévia estática local, rode `npm ci`, `npm run build` e `python -m http.server 8000 --directory public` e abra `http://localhost:8000`. Sem o Supabase configurado, a página exibe o aviso de configuração, sem abrir o acervo.

Para atualizar uma instala\u00e7\u00e3o existente com livros p\u00fablicos, aplique `study-public-books.sql` antes de publicar a nova vers\u00e3o do site. Os livros come\u00e7am privados. O dono pode publicar cada livro no perfil em **Ferramentas de estudo > Meus livros**.


### Publicar exercícios a partir de um livro

Quando for solicitado lançar exercícios públicos de um livro do perfil, localize o livro e confira os exercícios e gabaritos, inclusive os arquivos anexados. Preserve a autoria, a ordem e os subitens. Confira visualmente as fórmulas de PDFs e conserve uma imagem do enunciado quando a transcrição não mantiver a notação. Publique uma questão por item na aba **Exercícios → Públicos**, com matéria, referência ao livro e **Ver gabarito comentado** em cada questão. Organize as questões importadas na pasta da prova ou do livro em **Meus exercícios** e na coleção correspondente em **Públicos**. Use questão discursiva quando o original não tiver alternativas. Preserve as observações e limitações do gabarito da fonte e evite republicar exercícios iguais ao repetir o pedido. Confira no site a contagem e uma amostra de enunciados e respostas.
