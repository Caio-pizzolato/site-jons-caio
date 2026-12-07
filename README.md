# Estúdio Pessoal

Central de estudos com contas individuais. Materiais e respostas pertencem à conta que os criou. O nome de usuário, a foto voadora, o áudio selecionado e o placar da Arena ficam visíveis a visitantes autenticados.

## Ativar o Supabase

1. Abra um projeto Supabase e execute `supabase.sql` depois `community.sql`, `community-books.sql` e `flight-visibility.sql` `workspace-tools.sql` e `code-live.sql` no SQL Editor, uma vez cada.
2. Em Authentication, habilite novos cadastros e o provedor Email, desabilite **Confirm email** e deixe o login anônimo desabilitado. Defina a senha mínima de oito caracteres no provedor.
3. Em `public/config.js`, preencha a URL HTTPS do projeto e a chave pública **publishable**. A chave secreta ou de serviço fica fora do código.
4. Publique a atualização. Ao criar uma conta, escolha o nome de usuário e a senha. Depois, envie a foto e selecione o áudio padrão ou envie um MP3.

O Supabase Auth usa um endereço interno derivado do nome de usuário. O cadastro atual não coleta e-mail real, por isso não oferece recuperação de senha por e-mail. Use um projeto Supabase dedicado ao site.

Fotos JPG, PNG ou WebP podem ter até 250 KB. Áudios MP3 e arquivos de estudo podem ter até 1 MB cada. Quem já usou o modo local precisa recolocar os materiais na nova conta. Se o esquema compartilhado antigo já foi instalado, o novo SQL preserva as linhas antigas e retira seu acesso pela aplicação. A titularidade dessas linhas só pode ser atribuída por quem conhece sua origem.

## resenhax do clubexxx

Contas com perfil completo podem conversar, enviar fotos de até 512 KB e reagir às mensagens. Mensagens, fotos e reações do chat são visíveis aos demais participantes. Cada pessoa pode excluir as próprias mensagens. Abra um livro da sua biblioteca e clique em **Compartilhar no chat** para publicar uma cópia que os participantes podem ler no chat.

## Estudos e código

O painel de estudos tem agenda, cartões de revisão e timer de foco. A biblioteca permite etiquetar e favoritar os materiais e filtrar por etiqueta, tipo e área.

O Estúdio de código tem projetos privados, arquivos de texto de até 100 KB e convites por nome de usuário. As edições simultâneas no mesmo arquivo são mescladas pelo Yjs e notificadas pelo Supabase Realtime. O banco guarda as operações, com fila local para reconexões. O editor oferece números de linha, formatação JSON, cópia e download. É possível importar um arquivo de texto de um repositório público do GitHub, escolhendo a branch, tag ou commit. A edição fica no Estúdio e pode ser baixada para commit manual.

## Finodromo UFOP

A aba reúne as pastas e os arquivos do Drive em um catálogo pesquisável. O site abre a prévia ou o link original de cada item no Drive. Os arquivos continuam hospedados no Google Drive e seguem as permissões da origem.

## Publicar na Vercel

Importe o repositório no painel da Vercel com a raiz do projeto e o preset **Other**. O arquivo `vercel.json` serve a pasta `public` sem compilação.

Para prévia local, rode `python -m http.server 8000 --directory public` e abra `http://localhost:8000`. Sem o Supabase configurado, a página exibe o aviso de configuração, sem abrir o acervo.
