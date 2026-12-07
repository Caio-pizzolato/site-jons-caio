import { checked } from './tool-ui.js';

const bucket = 'code-attachments';
export const maxAssetBytes = 25000000;
const editable = new Set('txt md mdx rst log js mjs cjs jsx ts tsx mts cts py pyw java c h cc cpp cxx hpp cs rb go rs php kt kts swift sh bash zsh fish ps1 bat cmd sql html htm css scss sass less xml vue svelte json jsonc yaml yml toml ini cfg conf csv tsv diff patch tex gradle properties gitignore gitattributes dockerfile makefile env'.split(' '));

export async function editableUpload(file) {
  const label = file.name.toLowerCase();
  const name = label.split('.').at(-1);
  if (file.size > 100000 || /^(image|audio|video)\//.test(file.type) ||
      (file.type === 'application/pdf' || label.endsWith('.pdf')) ||
      (!editable.has(name) && !file.type.startsWith('text/'))) return null;
  try {
    const text = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());
    return text.includes(String.fromCharCode(0)) ? null : text;
  } catch {
    return null;
  }
}

export async function uploadAsset(client,{roomId,userId,name,file}) {
  if (file.size > maxAssetBytes) throw Error('O anexo pode ter até 25 MB.');
  const id = crypto.randomUUID();
  const params = {target_room:roomId,target_file:id};
  const path = roomId+'/'+id;
  const assetType = /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type.slice(0,120) : 'application/octet-stream';
  checked(await client.from('code_files').insert({
    id,room_id:roomId,name,asset_size:file.size,asset_type:assetType,
    asset_uploaded_by:userId,asset_ready:false
  }));
  try {
    const uploaded = await client.storage.from(bucket).upload(path,file,{upsert:false,contentType:'application/octet-stream'});
    const finished = await client.rpc('finish_code_asset_upload',params);
    if (finished.error) throw uploaded.error || finished.error;
  } catch (error) {
    // The cancellation only removes unfinished reservations, including after a lost response.
    try { checked(await client.rpc('cancel_code_asset_upload',params)); }
    catch { /* Reservations can be recovered after they expire. */ }
    throw error;
  }
}

export function readAsset(client,path) {
  return client.storage.from(bucket).download(path).then(checked);
}

export async function cleanRemovedAssets(client,{reap = false} = {}) {
  if (reap) checked(await client.rpc('reap_code_asset_uploads'));
  const pending = checked(await client.from('code_asset_cleanup').select('asset_key').order('created_at').limit(200));
  if (!pending.length) return;
  const keys = pending.map(row => row.asset_key);
  checked(await client.storage.from(bucket).remove(keys));
  checked(await client.rpc('finish_code_asset_cleanup',{paths:keys}));
}

export function imagePreviewType(file) {
  const extension = file.name.toLowerCase().split('.').at(-1);
  const types = {png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',avif:'image/avif',bmp:'image/bmp'};
  return Object.hasOwn(types,extension) ? types[extension] : null;
}
