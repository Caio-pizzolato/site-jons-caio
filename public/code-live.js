import { checked } from './tool-ui.js';

let library;
const yjs = () => library ||= import('https://cdn.jsdelivr.net/npm/yjs@13.6.27/+esm');
const fromBase64 = text => Uint8Array.from(atob(text),character => character.charCodeAt(0));
const toBase64 = bytes => {
  const parts = [];
  for (let offset=0;offset<bytes.length;offset+=8192) {
    parts.push(String.fromCharCode(...bytes.subarray(offset,offset+8192)));
  }
  return btoa(parts.join(''));
};

export function textChange(before,after) {
  let start=0,endBefore=before.length,endAfter=after.length;
  while (start<endBefore && start<endAfter && before[start]===after[start]) start++;
  if (start && start<endBefore && /[\uDC00-\uDFFF]/.test(before[start])) start--;
  while (endBefore>start && endAfter>start && before[endBefore-1]===after[endAfter-1]) {
    endBefore--;
    endAfter--;
  }
  if (endBefore<before.length && /[\uDC00-\uDFFF]/.test(before[endBefore])) {
    endBefore++;
    endAfter++;
  }
  return {start,remove:endBefore-start,insert:after.slice(start,endAfter)};
}

async function readSharedText(client,file,Y) {
  const seed = checked(await client.from('code_live_seed').select('payload').eq('file_id',file.id).maybeSingle());
  if (!seed) return file.content;
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc,fromBase64(seed.payload));
    let sequence = 0;
    for (;;) {
      const edits = checked(await client.from('code_live_updates').select('seq,payload')
        .eq('file_id',file.id).gt('seq',sequence).order('seq').limit(100));
      for (const edit of edits) Y.applyUpdate(doc,fromBase64(edit.payload));
      if (edits.length < 100) return doc.getText('code').toString();
      sequence = edits.at(-1).seq;
    }
  } finally {
    doc.destroy();
  }
}

export async function readWorkspaceFile(client,roomId,fileId) {
  const file = checked(await client.from('code_files').select('id,name,content')
    .eq('room_id',roomId).eq('id',fileId).single());
  return {name:file.name,content:await readSharedText(client,file,await yjs())};
}

export async function readWorkspaceFiles(client,roomId,active) {
  const rows = checked(await client.from('code_files').select('id,name,content')
    .eq('room_id',roomId).is('asset_key',null).order('name').limit(101));
  if (rows.length > 100) throw Error('A execução aceita projetos com até 100 arquivos.');
  const Y = await yjs();
  let total = 0;
  const result = new Map();
  const encoder = new TextEncoder();
  for (let position = 0; position < rows.length; position+=6) {
    const group = await Promise.all(rows.slice(position,position+6).map(async file => {
      if (active?.id === file.id) return [file.name,active.content];
      return [file.name,await readSharedText(client,file,Y)];
    }));
    for (const [name,content] of group) {
      total += encoder.encode(content).length;
      if (total > 6000000) throw Error('A execução aceita até 6 MB de arquivos por projeto.');
      result.set(name,content);
    }
  }
  return result;
}

export async function openLiveFile(client,file,userId,{onRemote,onStatus,getSelection,onHistory = () => {}}) {
  const Y=await yjs();
  const seedDoc=new Y.Doc();
  seedDoc.getText('code').insert(0,file.content);
  const initial=toBase64(Y.encodeStateAsUpdate(seedDoc));
  seedDoc.destroy();

  const seed=checked(await client.rpc('open_live_file',{file:file.id,initial}));
  const doc=new Y.Doc();
  const text=doc.getText('code');
  const history=new Y.UndoManager(text,{trackedOrigins:new Set(['local'])});
  Y.applyUpdate(doc,fromBase64(seed),'remote');
  let seq=0, channel, subscribed=false, disposed=false, saving=false, pulling=false, timer;
  const storageKey='estudio-live-'+userId+'-'+file.id;
  const stored=(() => {
    try { return JSON.parse(localStorage.getItem(storageKey)) || []; }
    catch { return []; }
  })();
  let pending=stored;
  for (const item of pending) Y.applyUpdate(doc,fromBase64(item.payload),'remote');

  function keep() {
    try {
      if (pending.length) localStorage.setItem(storageKey,JSON.stringify(pending));
      else localStorage.removeItem(storageKey);
    } catch {
      if (!disposed) onStatus('Não foi possível preservar atualizações neste navegador.');
    }
  }

  function displayChange(apply) {
    const before=text.toString();
    const selection=getSelection();
    const anchors=selection?.map(index => Y.createRelativePositionFromTypeIndex(text,index));
    apply();
    const after=text.toString();
    if (before!==after && !disposed) {
      const cursor=anchors?.map(anchor => Y.createAbsolutePositionFromRelativePosition(anchor,doc)?.index);
      onRemote(after,cursor);
    }
  }

  function syncRow(payload) {
    if (typeof payload !== 'string' || payload.length > 180000) return;
    displayChange(() => Y.applyUpdate(doc,fromBase64(payload),'remote'));
  }

  function historyChanged() {
    if (!disposed) onHistory(history.canUndo(),history.canRedo());
  }

  history.on('stack-item-added',historyChanged);
  history.on('stack-item-popped',historyChanged);
  history.on('stack-cleared',historyChanged);

  async function pull(paint=true) {
    if (disposed || pulling) return;
    pulling=true;
    try {
      for (;;) {
        const rows=checked(await client.from('code_live_updates').select('seq,payload').eq('file_id',file.id).gt('seq',seq).order('seq').limit(100));
        if (disposed) return;
        for (const row of rows) {
          if (paint) syncRow(row.payload);
          else Y.applyUpdate(doc,fromBase64(row.payload),'remote');
          seq=row.seq;
        }
        if (rows.length<100) return;
      }
    } finally { pulling=false; }
  }
  await pull(false);

  async function flush() {
    clearTimeout(timer);
    if (saving || !pending.length) return;
    saving=true;
    try {
      while (pending.length) {
        const item=pending[0];
        item.sealed=true;
        keep();
        checked(await client.rpc('append_live_edit',{file:file.id,operation:item.id,edit:item.payload}));
        pending=pending.slice(1);
        keep();
        if (subscribed && !disposed) {
          void channel.send({type:'broadcast',event:'file-edit',payload:{edit:item.payload}});
        }
      }
      if (!disposed) onStatus(subscribed ? 'Ao vivo · alterações salvas' : 'Alterações salvas · reconectando');
    } catch {
      if (!disposed) onStatus('Conexão instável. Suas alterações serão reenviadas.');
    } finally { saving=false; }
  }

  doc.on('update',(update,origin) => {
    if (origin!=='local' && origin!==history) return;
    const last=pending.at(-1);
    if (last && !last.sealed) {
      const merged=toBase64(Y.mergeUpdates([fromBase64(last.payload),update]));
      if (merged.length <= 180000) last.payload=merged;
      else pending.push({id:crypto.randomUUID(),payload:toBase64(update)});
    } else pending.push({id:crypto.randomUUID(),payload:toBase64(update)});
    keep();
    onStatus('Salvando alterações…');
    clearTimeout(timer);
    timer=setTimeout(flush,130);
  });

  await client.realtime.setAuth();
  channel=client.channel('code-file:'+file.id,{config:{private:true}})
    .on('broadcast',{event:'file-edit'},({payload}) => {
      try { syncRow(payload?.edit); }
      catch { /* An invalid broadcast does not replace the editor contents. */ }
    })
    .subscribe(state => {
      if (disposed) return;
      subscribed=state==='SUBSCRIBED';
      onStatus(subscribed ? 'Ao vivo · arquivo compartilhado' : 'Reconectando ao editor ao vivo…');
      if (subscribed) void pull().catch(() => {});
    });
  const interval=setInterval(() => {
    if (!document.hidden) {
      void pull().catch(() => {});
      void flush();
    }
  },1800);
  if (pending.length) void flush();

  let compositionAnchor;
  return {
    value:() => text.toString(),
    undo() {
      if (!disposed && history.canUndo()) displayChange(() => history.undo());
    },
    redo() {
      if (!disposed && history.canRedo()) displayChange(() => history.redo());
    },
    beginComposition(start,end) {
      compositionAnchor = {
        start:Y.createRelativePositionFromTypeIndex(text,start),
        end:Y.createRelativePositionFromTypeIndex(text,end)
      };
    },
    edit(value,{separateUndo = false} = {}) {
      const change=textChange(text.toString(),value);
      if (!change.remove && !change.insert) return;
      if (separateUndo) history.stopCapturing();
      doc.transact(() => {
        if (change.remove) text.delete(change.start,change.remove);
        if (change.insert) text.insert(change.start,change.insert);
      },'local');
      if (separateUndo) history.stopCapturing();
    },
    endComposition(value) {
      if (!compositionAnchor || !value) return;
      const start=Y.createAbsolutePositionFromRelativePosition(compositionAnchor.start,doc)?.index;
      const end=Y.createAbsolutePositionFromRelativePosition(compositionAnchor.end,doc)?.index;
      compositionAnchor=undefined;
      if (start===undefined || end===undefined) return;
      doc.transact(() => {
        if (end>start) text.delete(start,end-start);
        text.insert(start,value);
      },'local');
    },
    flush,
    close({discard = false} = {}) {
      disposed=true;
      clearInterval(interval);
      clearTimeout(timer);
      void client.removeChannel(channel);
      if (discard) { pending = []; keep(); }
      else void flush();
      history.destroy();
      doc.destroy();
    }
  };
}
