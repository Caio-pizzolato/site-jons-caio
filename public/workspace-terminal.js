import { dom } from './tool-ui.js';

const sources = new Map();
const nativeBase = new URL('./editor-assets/native/',location.href).href;
const isNative = file => /\.(?:java|c|cc|cpp|cxx|C)$/.test(file || '');
const isJavaScript = file => /\.[cm]?js$|\.ts$/.test(file || '');
function fetchWorker(native) {
  const name = native ? 'native-workspace-worker' : 'workspace-worker';
  if (!sources.has(name)) sources.set(name,fetch('./editor-assets/'+name+'.js').then(response => {
    if (!response.ok) throw Error('Executores indisponíveis.');
    return response.text();
  }).catch(error => { sources.delete(name); throw error; }));
  return sources.get(name);
}

// This frame has an opaque origin. Its worker inherits the network-denying CSP.
const frameSource = native => `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' ${native ? nativeBase : ''}; worker-src blob:; connect-src ${native ? nativeBase : "'none'"}; base-uri 'none'; form-action 'none'">
<script>
addEventListener('message', function start(event) {
  if (event.source !== parent || !event.ports[0]) return;
  removeEventListener('message',start);
  const port = event.ports[0];
  const url = URL.createObjectURL(new Blob([event.data.source],{type:'text/javascript'}));
  let worker;
  try {
    worker = new Worker(url);
    worker.onmessage = message => port.postMessage(message.data);
    worker.onerror = message => {
      port.postMessage({type:'output',value:(message.message || 'Erro no executor')+'\\n'});
      port.postMessage({type:'done',failed:true});
    };
    port.onmessage = () => worker.terminate();
    worker.postMessage(event.data.task);
  } catch (error) {
    port.postMessage({type:'output',value:String(error)+'\\n'});
    port.postMessage({type:'done',failed:true});
  } finally {
    URL.revokeObjectURL(url);
  }
});
<\/script>`;

function sandbox(root, task, onMessage, native) {
  const frame = dom('iframe');
  frame.hidden = true;
  frame.title = 'Executor isolado';
  frame.setAttribute('sandbox','allow-scripts');
  const channel = new MessageChannel();
  channel.port1.onmessage = event => onMessage(event.data);
  frame.onload = () => frame.contentWindow.postMessage(task,'*',[channel.port2]);
  frame.srcdoc = frameSource(native);
  root.append(frame);
  return () => {
    channel.port1.postMessage('stop');
    channel.port1.close();
    frame.remove();
  };
}

export function createCompilerDiagnostics(root,snapshot,receive) {
  let timer, active, waiting, closed = false;
  function finish(job) {
    if (job !== active) return;
    clearTimeout(job.timeout);
    job.dispose?.();
    active = undefined;
    if (waiting && !closed) beginSoon();
  }
  function beginSoon() {
    clearTimeout(timer);
    timer = setTimeout(run,2100);
  }
  async function run() {
    if (active || !waiting || closed) return;
    const job = waiting;
    waiting = undefined;
    active = job;
    job.timeout = setTimeout(() => finish(job),90000);
    try {
      const native = !/\.sql$/i.test(job.entry);
      const [files,source] = await Promise.all([snapshot(job),fetchWorker(native)]);
      if (active !== job) return;
      if (!files.has(job.entry)) { finish(job); return; }
      job.dispose = sandbox(root,{source,task:{action:'analyze',base:nativeBase,entry:job.entry,files:[...files],input:''}},message => {
        if (active !== job) return;
        if (message.type === 'diagnostics' && Array.isArray(message.value)) receive(job,files,message.value);
        if (message.type === 'done') finish(job);
      },native);
    } catch { finish(job); }
  }
  return {
    schedule(job) {
      if (closed || !/\.(?:java|c|cc|cpp|cxx|C|h|hpp|sql)$/.test(job.entry)) return;
      waiting = job;
      beginSoon();
    },
    reset() { waiting = undefined; clearTimeout(timer); if (active) finish(active); },
    close() { closed = true; this.reset(); }
  };
}

function parseCommand(text) {
  const match = text.trim().match(/^(\S+)(?:\s+([\s\S]*))?$/);
  if (!match) return [];
  const argument = (match[2] || '').trim();
  return [match[1].toLowerCase(),argument.replace(/^"(.*)"$|^'(.*)'$/,'$1$2').replace(/^\.\//,'')];
}

export function mountTerminal(root,{getEntry,getPaths,snapshot,diagnostics,onVisibility = () => {},returnToCode = () => {}}) {
  const output = root.querySelector('pre');
  const form = root.querySelector('form');
  const stopButton = root.querySelector('[data-terminal-stop]');
  const artifactLink = root.querySelector('[data-terminal-artifact]');
  const hideButton = root.querySelector('[data-terminal-hide]');
  let active, artifact, disposed = false;
  function append(text) {
    output.textContent = (output.textContent+text).slice(-100000);
    output.scrollTop = output.scrollHeight;
  }
  function show(focus = false) {
    if (root.hidden) {
      root.hidden = false;
      onVisibility(true);
      output.scrollTop = output.scrollHeight;
    }
    if (focus) form.elements.command.focus();
  }
  function hide(restoreFocus = false) {
    if (root.hidden) return;
    root.hidden = true;
    onVisibility(false);
    if (restoreFocus) returnToCode();
  }
  function resetArtifact() {
    if (artifact) URL.revokeObjectURL(artifact);
    artifact = undefined;
    artifactLink.hidden = true;
    artifactLink.removeAttribute('href');
  }
  function stop(message = '') {
    if (!active) return;
    clearTimeout(active.timer);
    active.close?.();
    active = undefined;
    stopButton.disabled = true;
    if (message) append(message+'\n');
  }
  function accept(job,message) {
    if (active !== job || !message || typeof message !== 'object') return;
    if (message.type === 'output' && typeof message.value === 'string') append(message.value.slice(0,60000));
    if (message.type === 'diagnostics' && Array.isArray(message.value)) diagnostics(job.files,message.value.slice(0,100));
    if (message.type === 'artifact' && (typeof message.value === 'string' || ArrayBuffer.isView(message.value))) {
      resetArtifact();
      artifact = URL.createObjectURL(new Blob([message.value],{type:message.mime || 'text/javascript'}));
      artifactLink.href = artifact;
      artifactLink.download = message.name || job.entry.split('/').at(-1).replace(/\.[^.]+$/,'')+'.cjs';
      artifactLink.hidden = false;
    }
    if (message.type === 'done') stop(message.failed ? 'Execução finalizada com erros.' : 'Concluído.');
  }
  async function run(action, entry) {
    if (disposed) return;
    if (active) { append('Já há uma operação em andamento. Use stop para interromper.\n'); return; }
    const job = {entry};
    active = job;
    stopButton.disabled = false;
    if (action === 'build') resetArtifact();
    const native = action !== 'cat' && isNative(entry);
    job.timer = setTimeout(() => stop('Tempo limite atingido.'),native ? 120000 : 25000);
    try {
      const files = await snapshot();
      if (active !== job) return;
      if (action !== 'check' && !files.has(entry)) throw Error('Abra um arquivo ou informe seu caminho.');
      if (action === 'cat') { append(files.get(entry)+'\n'); stop(); return; }
      if (action === 'build' && !native && !isJavaScript(entry)) {
        throw Error('Compilação disponível para JavaScript, TypeScript, Java e C/C++.');
      }
      if (action === 'run' && !native && !isJavaScript(entry) && !/\.(?:py|sql)$/.test(entry)) {
        throw Error('Execução disponível para JavaScript, TypeScript, Python, SQLite, Java e C/C++.');
      }
      if (native) append('Carregando o compilador. A primeira execução pode demorar.\n');
      const source = await fetchWorker(native);
      if (active !== job) return;
      job.files = files;
      job.close = sandbox(root,{source,task:{action,base:nativeBase,entry,files:[...files],input:root.querySelector('textarea').value}},
      message => accept(job,message),native);
    } catch (error) {
      if (active === job) stop(error.message || 'Falha na operação.');
    }
  }
  function command(text) {
    const [name,path] = parseCommand(text);
    if (!name || disposed) return;
    show();
    if (name === 'clear') { output.textContent = ''; return; }
    append('$ '+text+'\n');
    if (name === 'stop') stop('Operação interrompida.');
    else if (name === 'help') append('run [arquivo] · build [arquivo] · check · ls · cat [arquivo] · pwd · packages · clear · stop\n');
    else if (name === 'packages') append('JavaScript/TypeScript: lodash, dayjs, zod e módulos locais.\nPython: biblioteca padrão compatível do Skulpt e módulos .py do projeto.\nSQL: SQLite em memória.\nJava: biblioteca padrão OpenJDK.\nC/C++: libc, libc++ e cabeçalhos do projeto.\n');
    else if (name === 'ls') append(getPaths().join('\n')+'\n');
    else if (name === 'pwd') append('/\n');
    else if (['run','build','check','cat'].includes(name)) void run(name,path || getEntry());
    else append('Comando desconhecido. Digite help.\n');
  }
  form.onsubmit = event => {
    event.preventDefault();
    const input = form.elements.command;
    command(input.value);
    input.value = '';
  };
  stopButton.onclick = () => stop('Operação interrompida.');
  if (hideButton) hideButton.onclick = () => hide(true);
  root.onkeydown = event => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault();
      hide(true);
    }
  };
  append('Terminal do projeto · digite help para ver os comandos.\n');
  return {
    command,
    toggle() { if (root.hidden) show(true); else hide(true); },
    reset() { stop(); resetArtifact(); hide(); output.textContent = ''; },
    close() { disposed = true; stop(); resetArtifact(); hide(); }
  };
}
