import { appInstallUrl, clearOAuth, getEstudioUser, GitHubError, githubUserApi, installedRepositories, noStore, oauthCallback, oauthStart, personalGitHubToken, requireValue } from './_github-user.js';

export default {
  async fetch(request) {
    try {
      if (request.method==='GET') return oauthCallback(request);
      requireValue(request.method==='POST',405,'Método não permitido.');
      const user=await getEstudioUser(request);
      const raw=await request.text();
      requireValue(raw.length<=1500,413,'Solicitação muito grande.');
      let payload;
      try { payload=JSON.parse(raw); } catch { throw new GitHubError(400,'Solicitação inválida.'); }
      const token=personalGitHubToken(request,user.id);
      if (payload.action==='start') return oauthStart(user);
      if (payload.action==='disconnect') return clearOAuth();
      if (payload.action==='status') {
        if (!token) return Response.json({connected:false,installUrl:appInstallUrl},{headers:noStore});
        const profile=await githubUserApi(token,'/user');
        return Response.json({connected:true,login:profile.login,installUrl:appInstallUrl},{headers:noStore});
      }
      requireValue(token,401,'Conecte seu GitHub para acessar os repositórios.');
      if (payload.action==='repositories') {
        return Response.json({repositories:await installedRepositories(token)},{headers:noStore});
      }
      if (payload.action==='import') {
        const {repo,path,ref}=payload;
        requireValue(typeof repo==='string' && /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo) &&
          !['.','..'].includes(repo.split('/')[1]) && typeof path==='string' &&
          path.length<=240 && path.split('/').every(part=>part && part!=='.' && part!=='..') &&
          typeof ref==='string' && ref.length<=120,400,'Informe o repositório e o caminho do arquivo.');
        const item=await githubUserApi(token,'/repos/'+repo+'/contents/'+path.split('/').map(encodeURIComponent).join('/')+
          (ref?'?ref='+encodeURIComponent(ref):''));
        requireValue(item.type==='file' && item.encoding==='base64' && item.size<=100000,422,'Escolha um arquivo de texto de até 100 KB.');
        const bytes=Buffer.from(item.content,'base64');
        requireValue(!bytes.includes(0),422,'O arquivo precisa ser um texto em UTF-8.');
        let content;
        try { content=new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
        catch { throw new GitHubError(422,'O arquivo precisa ser um texto em UTF-8.'); }
        return Response.json({name:item.path,content},{headers:noStore});
      }
      throw new GitHubError(400,'Ação desconhecida.');
    } catch (error) {
      return Response.json({error:error instanceof GitHubError?error.message:'Não foi possível concluir a conexão com o GitHub.'},
        {status:error instanceof GitHubError?error.status:500,headers:noStore});
    }
  }
};
