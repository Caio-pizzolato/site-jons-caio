import { AccessToken, ParticipantInfo_State, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { shared } from '../public/config.js';
import { getEstudioUser, GitHubError, noStore, requireValue } from './_github-user.js';

const room = 'estudio-chamadas-privadas';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const json = (body,status=200) => Response.json(body,{headers:noStore,status});
const settings = () => ({
  url:process.env.LIVEKIT_URL, key:process.env.LIVEKIT_API_KEY, secret:process.env.LIVEKIT_API_SECRET
});
const configured = ({url,key,secret}) => Boolean(url && /^wss:\/\//.test(url) && key && secret);
const roomService = config => new RoomServiceClient(config.url.replace(/^wss:/,'https:'),config.key,config.secret,{requestTimeout:5});
const videoId = /^[\w-]{11}$/;

async function searchYoutube(query,token) {
  const key = process.env.YOUTUBE_API_KEY;
  requireValue(key,503,'A busca direta precisa da chave do YouTube. Você pode colar um link de vídeo.');
  requireValue(typeof query === 'string' && query.trim().length >= 2 && query.length <= 120,400,'Digite de 2 a 120 caracteres.');
  requireValue(token === undefined || (typeof token === 'string' && /^[\w=-]{1,160}$/.test(token)),400,'Página inválida.');
  const params = new URLSearchParams({part:'snippet',type:'video',videoEmbeddable:'true',videoSyndicated:'true',
    maxResults:'12',relevanceLanguage:'pt',q:query.trim()});
  if (token) params.set('pageToken',token);
  const response = await fetch('https://youtube.googleapis.com/youtube/v3/search?'+params,{
    headers:{'X-Goog-Api-Key':key},signal:AbortSignal.timeout(8000)
  });
  if (response.status === 403 || response.status === 429) {
    return json({error:'A busca do YouTube está indisponível. Tente mais tarde ou cole um link.'},503);
  }
  requireValue(response.ok,502,'O YouTube não respondeu à busca. Tente novamente.');
  const result = await response.json();
  return json({items:(result.items ?? []).filter(item => videoId.test(item.id?.videoId)).map(item => ({
    id:item.id.videoId,title:item.snippet.title,channel:item.snippet.channelTitle
  })),next:result.nextPageToken || ''});
}

async function database(request,path,method='GET') {
  const response = await fetch(shared.url+'/rest/v1/'+path,{
    method,signal:AbortSignal.timeout(7000),
    headers:{apikey:shared.key,Authorization:request.headers.get('Authorization'),Prefer:'return=representation'}
  });
  requireValue(response.ok,503,'Não foi possível verificar o acesso às chamadas.');
  return response.json();
}

async function handle(request) {
  try {
    requireValue(request.method === 'POST',405,'Método não permitido.');
    const user = await getEstudioUser(request);
    const raw = await request.text();
    requireValue(raw.length <= 500,413,'Solicitação muito grande.');
    let body;
    try { body = JSON.parse(raw); }
    catch { return json({error:'Solicitação inválida.'},400); }
    requireValue(body && typeof body === 'object',400,'Solicitação inválida.');
    const config = settings();
    if (body.action === 'preview') {
      const [profile] = await database(request,'flight_profiles?select=user_id&user_id=eq.'+encodeURIComponent(user.id));
      requireValue(profile,403,'Complete seu perfil para ver as chamadas.');
      if (!configured(config)) return json({configured:false,participants:[]});
      try {
        const online = await roomService(config).listParticipants(room);
        return json({configured:true,participants:online.filter(person => person.state === ParticipantInfo_State.ACTIVE && uuid.test(person.identity))
          .map(person => ({id:person.identity,name:person.name || 'Participante'}))});
      } catch (error) {
        if (Number(error.status) === 404 || error.code === 'not_found') return json({configured:true,participants:[]});
        return json({error:'Não foi possível consultar quem está na chamada.'},503);
      }
    }
    const [permission] = await database(request,'call_access?select=role&user_id=eq.'+encodeURIComponent(user.id));
    requireValue(permission,403,'Seu perfil ainda não recebeu acesso às chamadas.');
    if (body.action === 'youtube-search') return await searchYoutube(body.query,body.pageToken);
    if (body.action === 'revoke') {
      requireValue(permission.role === 'owner',403,'Somente o dono pode revogar convites.');
      requireValue(typeof body.userId === 'string' && uuid.test(body.userId),400,'Perfil inválido.');
      requireValue(body.userId !== user.id,400,'O acesso do dono não pode ser revogado.');
      const revoked = await database(request,'call_access?role=eq.guest&user_id=eq.'+body.userId,'DELETE');
      let disconnected = !configured(config);
      if (!disconnected) {
        try {
          await roomService(config).removeParticipant(room,body.userId,{revokeTokenTs:BigInt(Math.floor(Date.now()/1000))});
          disconnected = true;
        } catch {}
      }
      return json({revoked:Boolean(revoked.length),disconnected});
    }
    if (body.action === 'status') return json({configured:configured(config),youtubeSearch:Boolean(process.env.YOUTUBE_API_KEY)});
    requireValue(body.action === 'join',400,'Ação inválida.');
    requireValue(configured(config),503,'Chamadas aguardam a configuração do LiveKit.');
    const [profile] = await database(request,'flight_profiles?select=username&user_id=eq.'+encodeURIComponent(user.id));
    const ticket = new AccessToken(config.key,config.secret,{identity:user.id,name:profile?.username || 'Participante',ttl:60});
    ticket.addGrant({roomJoin:true,room,canSubscribe:true,canPublish:true,canPublishData:false,
      canPublishSources:[TrackSource.MICROPHONE,TrackSource.SCREEN_SHARE,TrackSource.SCREEN_SHARE_AUDIO]});
    return json({url:config.url,token:await ticket.toJwt()});
  } catch (error) {
    if (error instanceof GitHubError) return json({error:error.message},error.status);
    return json({error:'Não foi possível acessar a sala agora.'},500);
  }
}

export default {fetch:handle};
