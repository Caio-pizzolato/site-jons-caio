import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { shared } from '../public/config.js';

export const noStore = {'Cache-Control':'no-store'};
export const appInstallUrl='https://github.com/apps/estudio-pessoal-publicador/installations/new';
const origin='https://site-jons-caio.vercel.app';
const redirectUri=origin+'/api/github-connect';
const stateCookie='__Host-estudio-gh-state';
const accessCookie='__Host-estudio-gh-access';
const oauth = () => ({
  id:process.env.GITHUB_APP_CLIENT_ID,
  secret:process.env.GITHUB_APP_CLIENT_SECRET
});

export class GitHubError extends Error {
  constructor(status,message) { super(message); this.status=status; }
}
export function requireValue(condition,status,message) {
  if (!condition) throw new GitHubError(status,message);
}
export async function getEstudioUser(request) {
  const bearer=request.headers.get('Authorization')?.match(/^Bearer ([\w.-]+)$/);
  requireValue(bearer,401,'Entre novamente no Estúdio.');
  const response=await fetch(shared.url+'/auth/v1/user',{
    headers:{apikey:shared.key,Authorization:'Bearer '+bearer[1]},signal:AbortSignal.timeout(6000)
  });
  requireValue(response.ok,401,'Entre novamente no Estúdio.');
  const user=await response.json();
  requireValue(user.id,401,'Entre novamente no Estúdio.');
  return user;
}

const cookie = (name,value,age) => name+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age='+age;
function readCookie(request,name) {
  return request.headers.get('Cookie')?.split(';').map(value=>value.trim()).find(value=>value.startsWith(name+'='))?.slice(name.length+1);
}
function key(name) {
  const {secret}=oauth();
  requireValue(secret,503,'A conexão individual do GitHub ainda precisa ser ativada.');
  return Buffer.from(hkdfSync('sha256',secret,'estudio-github-oauth',name,32));
}
function seal(name,value) {
  const nonce=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',key(name),nonce);
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
  return Buffer.concat([nonce,cipher.getAuthTag(),encrypted]).toString('base64url');
}
function unseal(request,name) {
  try {
    const raw=readCookie(request,name);
    if (!raw || raw.length>4000) return null;
    const data=Buffer.from(raw,'base64url');
    const cipher=createDecipheriv('aes-256-gcm',key(name),data.subarray(0,12));
    cipher.setAuthTag(data.subarray(12,28));
    const value=JSON.parse(Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString('utf8'));
    return value.expiresAt>Date.now()?value:null;
  } catch { return null; }
}

export function personalGitHubToken(request,userId) {
  const session=unseal(request,accessCookie);
  return session?.userId===userId ? session.token : null;
}
export async function githubUserApi(token,path) {
  const response=await fetch('https://api.github.com'+path,{
    headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json',
      'X-GitHub-Api-Version':'2022-11-28','User-Agent':'estudio-pessoal'},
    signal:AbortSignal.timeout(6500)
  });
  requireValue(response.status!==401,401,'A conexão do GitHub expirou. Conecte novamente.');
  requireValue(response.ok,response.status===404?404:502,'O GitHub não retornou o recurso. Confira o acesso à instalação.');
  return response.json();
}
export async function installedRepositories(token) {
  const repositories=[];
  for (let page=1;page<=5;page++) {
    const {installations}=await githubUserApi(token,'/user/installations?per_page=100&page='+page);
    for (const installation of installations) {
      for (let repoPage=1;repoPage<=5;repoPage++) {
        const result=await githubUserApi(token,'/user/installations/'+installation.id+'/repositories?per_page=100&page='+repoPage);
        repositories.push(...result.repositories.map(repo=>({name:repo.full_name,private:repo.private,push:repo.permissions?.push!==false})));
        if (result.repositories.length<100) break;
      }
    }
    if (installations.length<100) break;
  }
  return [...new Map(repositories.map(repo=>[repo.name,repo])).values()].sort((a,b)=>a.name.localeCompare(b.name));
}

export function oauthStart(user) {
  const {id,secret}=oauth();
  requireValue(id && secret,503,'A conexão individual do GitHub ainda precisa ser ativada.');
  const state=randomBytes(32).toString('base64url');
  const verifier=randomBytes(40).toString('base64url');
  const url=new URL('https://github.com/login/oauth/authorize');
  url.search=new URLSearchParams({
    client_id:id,redirect_uri:redirectUri,state,code_challenge_method:'S256',
    code_challenge:createHash('sha256').update(verifier).digest('base64url'),prompt:'select_account'
  });
  const value=seal(stateCookie,{state,verifier,userId:user.id,expiresAt:Date.now()+600000});
  return Response.json({url:url.href},{headers:{...noStore,'Set-Cookie':cookie(stateCookie,value,600)}});
}

function redirect(result,cookies) {
  const headers=new Headers({...noStore,'Referrer-Policy':'no-referrer',Location:origin+'/?github='+result+'#codigo'});
  for (const value of cookies) headers.append('Set-Cookie',value);
  return new Response(null,{status:303,headers});
}
export async function oauthCallback(request) {
  const pending=unseal(request,stateCookie);
  const reset=cookie(stateCookie,'',0);
  try {
    const {searchParams}=new URL(request.url);
    if (!pending || searchParams.get('state')!==pending.state || !searchParams.get('code')) return redirect('erro',[reset]);
    const {id,secret}=oauth();
    const exchange=await fetch('https://github.com/login/oauth/access_token',{
      method:'POST',headers:{Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({client_id:id,client_secret:secret,code:searchParams.get('code'),
        redirect_uri:redirectUri,code_verifier:pending.verifier}),signal:AbortSignal.timeout(6500)
    });
    const result=await exchange.json();
    if (!exchange.ok || typeof result.access_token!=='string' || !result.access_token.startsWith('ghu_')) return redirect('erro',[reset]);
    const age=Math.min(result.expires_in || 28800,28800);
    const session=seal(accessCookie,{userId:pending.userId,token:result.access_token,expiresAt:Date.now()+age*1000});
    return redirect('conectado',[reset,cookie(accessCookie,session,age)]);
  } catch { return redirect('erro',[reset]); }
}
export const clearOAuth = () => Response.json({connected:false},{headers:{...noStore,'Set-Cookie':cookie(accessCookie,'',0)}});
