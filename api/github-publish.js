import { createHash, createSign } from 'node:crypto';
import * as Y from 'yjs';
import { shared } from '../public/config.js';
import { githubUserApi, personalGitHubToken, GitHubError } from './_github-user.js';

const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const repoName = /^[a-z\d-]+\/[a-z\d_.-]+$/i;
const byteLimit = 100000;
const headers = {'Cache-Control':'no-store'};

class ActionError extends Error {
  constructor(status,message) { super(message); this.status = status; }
}
function assert(condition,status,message) {
  if (!condition) throw new ActionError(status,message);
}
function digest(value) {
  return createHash('sha256').update(value).digest('hex');
}

function appJwt(appId,key) {
  const now = Math.floor(Date.now()/1000);
  const header = Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT'})).toString('base64url');
  const payload = Buffer.from(JSON.stringify({iat:now-30,exp:now+480,iss:appId})).toString('base64url');
  const data = header+'.'+payload;
  return data+'.'+createSign('RSA-SHA256').update(data).sign(key).toString('base64url');
}

async function http(url,options,allow=[]) {
  const response = await fetch(url,{...options,signal:AbortSignal.timeout(6500)});
  if (allow.includes(response.status)) return null;
  if (!response.ok) throw new ActionError(502,'O serviço externo não aceitou a operação. Confira a instalação e as permissões.');
  return response.json();
}

function supabase(token,path,body) {
  return http(shared.url+path,{
    method:body ? 'POST' : 'GET',
    headers:{apikey:shared.key,Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:body ? JSON.stringify(body) : undefined
  },[401,403]);
}

function github(token,path,body,allow) {
  return http('https://api.github.com'+path,{
    method:body ? 'POST' : 'GET',
    headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json',
      'X-GitHub-Api-Version':'2022-11-28','User-Agent':'estudio-pessoal'},
    body:body ? JSON.stringify(body) : undefined
  },allow);
}

async function installationToken(repo,userId) {
  const {GITHUB_APP_ID:appId,GITHUB_APP_PRIVATE_KEY:key,GITHUB_PUBLISH_GRANTS:grants}=process.env;
  assert(appId && key && grants,503,'A publicação aguarda a instalação da GitHub App e a configuração no servidor.');
  let configured;
  try { configured = JSON.parse(grants); }
  catch { throw new ActionError(503,'A configuração de publicação do GitHub precisa ser revisada.'); }
  const entry = Array.isArray(configured) && configured.find(row =>
    row && row.userId === userId && typeof row.repository === 'string' &&
    row.repository.toLowerCase() === repo.toLowerCase() && /^\d+$/.test(String(row.installationId)));
  assert(entry,403,'Este repositório ainda não foi autorizado para sua conta do Estúdio.');
  const token = appJwt(appId,key.replace(/\\n/g,'\n'));
  const installation = await github(token,'/app/installations/'+entry.installationId+'/access_tokens',{
    repositories:[repo.split('/')[1]],permissions:{contents:'write',pull_requests:'write'}
  });
  return installation.token;
}

async function readFile(token,file) {
  const doc = new Y.Doc();
  try {
    doc.getText('code').insert(0,file.content);
    const initial = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64');
    const seed = await supabase(token,'/rest/v1/rpc/open_live_file',{file:file.id,initial});
    assert(typeof seed==='string',403,'Você não tem acesso ao arquivo.');
    const current = new Y.Doc();
    try {
      Y.applyUpdate(current,Buffer.from(seed,'base64'));
      let seq = 0;
      for (let page=0;page<60;page++) {
        const rows = await supabase(token,'/rest/v1/code_live_updates?select=seq,payload&file_id=eq.'+file.id+'&seq=gt.'+seq+'&order=seq&limit=100');
        assert(rows,403,'Você não tem acesso às revisões.');
        for (const row of rows) {
          Y.applyUpdate(current,Buffer.from(row.payload,'base64'));
          seq = row.seq;
        }
        if (rows.length<100) return current.getText('code').toString();
      }
      throw new ActionError(413,'O histórico desse arquivo é grande demais para publicar pelo Estúdio.');
    } finally { current.destroy(); }
  } finally { doc.destroy(); }
}

function assertPath(path) {
  const segments = typeof path==='string' ? path.split('/') : [];
  assert(segments.length && path.length<=240 && segments.every(fragment =>
    fragment && fragment!=='.' && fragment!=='..' && !/[\\\x00-\x1f\x7f]/.test(fragment)
  ) && !['.github','.git'].includes(segments[0].toLowerCase()),400,'Informe um caminho de arquivo válido no repositório.');
  return segments.map(encodeURIComponent).join('/');
}

async function existingFile(git,path,ref) {
  const result = await git(path+'?ref='+encodeURIComponent(ref),undefined,[404]);
  if (!result) return null;
  assert(result.type==='file' && result.encoding==='base64' && result.size<=byteLimit,422,
    'O destino precisa ser um arquivo de texto de até 100 KB.');
  const buffer = Buffer.from(result.content,'base64');
  assert(!buffer.includes(0),422,'O arquivo de destino é binário.');
  try { return {sha:result.sha,text:new TextDecoder('utf-8',{fatal:true}).decode(buffer)}; }
  catch { throw new ActionError(422,'O arquivo de destino precisa usar UTF-8.'); }
}

export async function handlePublication(request) {
  assert(request.method==='POST',405,'Método não permitido.');
  const bearer = request.headers.get('Authorization')?.match(/^Bearer ([\w.-]+)$/);
  assert(bearer,401,'Entre novamente para publicar.');
  const token = bearer[1];
  const raw = await request.text();
  assert(raw.length<=4000,413,'A solicitação é grande demais.');
  let body;
  try { body = JSON.parse(raw); }
  catch { throw new ActionError(400,'Solicitação inválida.'); }
  const {action,roomId,fileId,path,title,reference} = body || {};
  assert(['review','publish'].includes(action) && typeof roomId==='string' && uuid.test(roomId) &&
    typeof fileId==='string' && uuid.test(fileId) && typeof title==='string' &&
    title.trim() && title.length<=120,400,'Confira os dados da publicação.');
  const target = assertPath(path);
  const user = await supabase(token,'/auth/v1/user');
  assert(user?.id,401,'Entre novamente para publicar.');
  const rooms = await supabase(token,'/rest/v1/code_rooms?select=id,owner_id,repo&id=eq.'+roomId);
  const room = rooms?.[0];
  assert(room?.owner_id===user.id && repoName.test(room.repo) && !['.','..'].includes(room.repo.split('/')[1]),403,'Somente o dono de um projeto vinculado pode publicar.');
  const userToken = personalGitHubToken(request,user.id);
  if (userToken) {
    const repository = await githubUserApi(userToken,'/repos/'+room.repo);
    assert(repository.permissions?.push,403,'Sua conta do GitHub precisa ter permissão de escrita neste repositório.');
  }
  const gh = userToken || await installationToken(room.repo,user.id);
  const files = await supabase(token,'/rest/v1/code_files?select=id,content&id=eq.'+fileId+'&room_id=eq.'+roomId);
  const file = files?.[0];
  assert(file,404,'Arquivo não encontrado no projeto.');
  const after = await readFile(token,file);
  assert(Buffer.byteLength(after)<=byteLimit,413,'O arquivo excede o limite de 100 KB.');
  const basePath = '/repos/'+room.repo;
  const git = (path,body,allow) => github(gh,basePath+path,body,allow);
  const {default_branch:base} = await git('');
  const baseRef = await git('/branches/'+encodeURIComponent(base));
  const baseSha = baseRef.commit.sha;
  const contentRoute = '/contents/'+target;
  const before = await existingFile(git,contentRoute,baseSha);
  assert(before?.text!==after,422,'Este arquivo já está igual no GitHub.');
  const expected = digest(JSON.stringify([roomId,fileId,room.repo,path,title,baseSha,digest(after)]));
  if (action==='review') return {before:before?.text ?? null,after,base,reference:expected};

  assert(reference===expected,409,'O código ou a branch mudou após a revisão. Revise as alterações novamente.');
  const branch = 'estudio/'+expected.slice(0,24);
  const prefix = room.repo.split('/')[0];
  const findPull = async () => (await git('/pulls?state=open&head='+encodeURIComponent(prefix+':'+branch)))[0];
  const previous = await findPull();
  if (previous) return {url:previous.html_url};
  await git('/git/refs',{ref:'refs/heads/'+branch,sha:baseSha},[422]);
  const branchFile = await existingFile(git,contentRoute,branch);
  if (branchFile?.text!==after) {
    assert(branchFile?.sha===before?.sha,409,'A branch de publicação já contém outras mudanças.');
    const result = await fetch('https://api.github.com'+basePath+contentRoute,{
      method:'PUT',
      headers:{Authorization:'Bearer '+gh,Accept:'application/vnd.github+json','Content-Type':'application/json',
        'X-GitHub-Api-Version':'2022-11-28','User-Agent':'estudio-pessoal'},
      body:JSON.stringify({branch,message:title,content:Buffer.from(after).toString('base64'),sha:before?.sha}),
      signal:AbortSignal.timeout(6500)
    });
    assert(result.ok,502,'O GitHub não gravou o arquivo na branch de revisão.');
  }
  const pull = await git('/pulls',{
    title,base,head:branch,body:'Alteração preparada no Estúdio Pessoal para revisão antes do merge.'
  },[422]);
  const created = pull || await findPull();
  assert(created,502,'A branch foi preparada, mas o GitHub não abriu o pull request. Tente novamente.');
  return {url:created.html_url};
}

export default {
  async fetch(request) {
    try { return Response.json(await handlePublication(request),{headers}); }
    catch (error) {
      const status = error instanceof ActionError || error instanceof GitHubError ? error.status : 500;
      return Response.json({error:status===500 ? 'Não foi possível concluir a publicação. Tente novamente.' : error.message},{status,headers});
    }
  }
};
