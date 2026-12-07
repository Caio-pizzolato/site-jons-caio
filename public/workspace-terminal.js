import { dom } from './tool-ui.js';

let workerSource;
const fetchWorker = () => workerSource ||= fetch('./editor-assets/workspace-worker.js').then(response => {
  if (!response.ok) throw Error('Executores indisponíveis.');
  return response.text();
}).catch(error => { workerSource = undefined; throw error; });

// This frame has an opaque origin. Its worker inherits the network-denying CSP.
const frameSource = `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'">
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

function sandbox(root, task, onMessage) {
  const frame = dom('iframe');
  frame.hidden = true;
  frame.title = 'Executor isolado';
  frame.setAttribute('sandbox','allow-scripts');
  const channel = new MessageChannel();
  channel.port1.onmessage = event => onMessage(event.data);
  frame.onload = () => frame.contentWindow.postMessage(task,'*',[channel.port2]);
  frame.srcdoc = frameSource;
  root.append(frame);
  return () => {
    channel.port1.postMessage('stop');
    channel.port1.close();
    frame.remove();
  };
}

function parseCommand(text) {
  const match = text.trim().match(/^(\S+)(?:\s+([\s\S]*))?$/);
  if (!match) return [];
  const argument = (match[2] || '').trim();
  return [match[1].toLowerCase(),argument.replace(/^"(.*)"$|^'(.*)'$/,'$1$2').replace(/^\.\//,'')];
}

export function mountTerminal(root,{getEntry,getPaths,snapshot,diagnostics}) {
  const output = root.querySelector('pre');
  const form = root.querySelector('form');
  const stopButton = root.querySelector('[data-terminal-stop]');
  const artifactLink = root.querySelector('[data-terminal-artifact]');
  let active, artifact, disposed = false;
  function append(text) {
    output.textContent = (output.textContent+text).slice(-100000);
    output.scrollTop = output.scrollHeight;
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
    if (message.type === 'artifact' && typeof message.value === 'string') {
      resetArtifact();
      artifact = URL.createObjectURL(new Blob([message.value],{type:'text/javascript'}));
      artifactLink.href = artifact;
      artifactLink.download = job.entry.split('/').at(-1).replace(/\.[^.]+$/,'')+'.cjs';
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
    job.timer = setTimeout(() => stop('Tempo limite atingido.'),25000);
    try {
      const files = await snapshot();
      if (active !== job) return;
      if (action !== 'check' && !files.has(entry)) throw Error('Abra um arquivo ou informe seu caminho.');
      if (action === 'cat') { append(files.get(entry)+'\n'); stop(); return; }
      if (action === 'build' && !/\.[cm]?js$|\.ts$/.test(entry)) throw Error('A compilação gera CommonJS de arquivos JavaScript ou TypeScript.');
      if (action === 'run' && !/\.[cm]?js$|\.ts$|\.py$|\.sql$/.test(entry)) throw Error('Execução disponível para JavaScript, TypeScript, Python e SQLite.');
      const source = await fetchWorker();
      if (active !== job) return;
      job.files = files;
      job.close = sandbox(root,{source,task:{action,entry,files:[...files],input:root.querySelector('textarea').value}},message => accept(job,message));
    } catch (error) {
      if (active === job) stop(error.message || 'Falha na operação.');
    }
  }
  function command(text) {
    const [name,path] = parseCommand(text);
    if (!name || disposed) return;
    root.hidden = false;
    if (name === 'clear') { output.textContent = ''; return; }
    append('$ '+text+'\n');
    if (name === 'stop') stop('Operação interrompida.');
    else if (name === 'help') append('run [arquivo] · build [arquivo] · check · ls · cat [arquivo] · pwd · packages · clear · stop\n');
    else if (name === 'packages') append('JavaScript/TypeScript: lodash, dayjs, zod e módulos locais.\nPython: biblioteca padrão compatível do Skulpt e módulos .py do projeto.\nSQL: SQLite em memória.\n');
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
  append('Terminal do projeto · digite help para ver os comandos.\n');
  return {
    command,
    focus() { root.hidden = false; form.elements.command.focus(); },
    reset() { stop(); resetArtifact(); root.hidden = true; output.textContent = ''; },
    close() { disposed = true; stop(); resetArtifact(); }
  };
}
