# Estúdio de Estudos

Biblioteca de Caio e Jons para matérias da faculdade e estudos pessoais. Inclui resumos, livros com capítulos, exercícios comentados, arquivos de até 1 MB e a Arena de recordes.

## Publicação na Vercel

Importe este repositório no painel da Vercel, usando a raiz do projeto e o preset **Other**. O arquivo `vercel.json` serve a pasta `public` sem compilação. O modo local funciona assim que o site é publicado. Seus dados ficam no navegador e estão sujeitos ao limite de armazenamento dele.

Para prévia local, rode `python -m http.server 8000 --directory public` a partir da raiz e abra `http://localhost:8000`.

## Acervo privado e placar compartilhado

1. Crie um projeto Supabase e execute `supabase.sql` no SQL Editor uma vez.
2. Em Authentication, desative cadastros públicos e crie as duas contas em Users. Copie os dois IDs.
3. Adicione as contas à lista de membros no SQL Editor, substituindo os UUIDs pelos IDs reais.

   ```sql
   insert into public.members (user_id, name) values
     ('00000000-0000-0000-0000-000000000001', 'Caio'),
     ('00000000-0000-0000-0000-000000000002', 'Jons');
   ```

4. Em `public/config.js`, informe a URL HTTPS do projeto e a chave **publishable**. Use somente a chave pública do cliente. Faça um novo deploy.
5. Abra as configurações do espaço na barra de navegação e entre. Use **Atualizar acervo e placar** para buscar mudanças feitas pelo outro membro enquanto a página estava aberta.

O acervo e o ranking funcionam apenas para membros cadastrados. Cada conta registra seu próprio recorde. O jogo calcula a pontuação no navegador e o servidor conserva o maior valor declarado pela conta. As respostas individuais ficam no dispositivo, separadas por conta no modo compartilhado. Materiais já criados no modo local precisam ser adicionados novamente ao acervo compartilhado.

Os materiais de demonstração ficam em `public/examples.js`. Para dados privados, use a interface com o modo compartilhado configurado.
