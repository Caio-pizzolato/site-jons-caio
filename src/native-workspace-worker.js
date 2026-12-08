import { WASI, File, OpenFile, ConsoleStdout } from '@bjorn3/browser_wasi_shim';

const send = self.postMessage.bind(self);

function diagnostic(line, language) {
  const match = line.match(/^(?:\/workspace\/|\/str\/workspace\/)?(.+?):(\d+):(?:(\d+):)?\s*(fatal error|error|warning):\s*(.*)$/);
  if (!match) return null;
  return {file:match[1],line:Number(match[2]),column:Number(match[3] || 1),
    severity:match[4] === 'warning' ? 'warning' : 'error',message:match[5],language,
    needsCaret:!match[3]};
}

function compilerReporter(language, output) {
  const issues = [];
  let fragment = '';
  let previous;
  return {
    write(text) {
      output(text);
      const lines = (fragment+text).split('\n');
      fragment = lines.pop();
      for (const line of lines) {
        const issue = diagnostic(line,language);
        if (issue && issues.length < 100) {
          issues.push(issue);
          previous = issue.needsCaret ? issue : undefined;
        } else if (previous && /^\s*\^\s*$/.test(line)) {
          previous.column = line.indexOf('^')+1;
          previous = undefined;
        }
      }
    },
    flush() {
      const issue = diagnostic(fragment,language);
      if (issue && issues.length < 100) issues.push(issue);
      send({type:'diagnostics',value:issues.map(({needsCaret,...issue}) => issue)});
    }
  };
}

async function cpp({base,entry,files,input,action}, output, artifact) {
  const origin = new URL('cpp/',base);
  const {Clang,LLD,setUpSysroot,getCompilerInvocation} = await import(new URL('index.js',origin).href);
  const sysrootResponse = await fetch(new URL('sysroot.tar',origin));
  if (!sysrootResponse.ok) throw Error('A biblioteca padrão do Clang está indisponível.');
  const sysroot = await sysrootResponse.arrayBuffer();
  const report = compilerReporter('Clang',output);
  const print = text => report.write(text+'\n');
  const extraFiles = Object.fromEntries(files.map(([name,text]) => ['/workspace/'+name,text]));
  const background = action === 'analyze';
  const sources = background ? [entry] : [entry,...files.map(([name]) => name).filter(name => name !== entry && /\.(?:c|cc|cpp|cxx|C)$/.test(name))];
  if (sources.length > 20) throw Error('A compilação aceita até 20 arquivos-fonte C/C++.');

  try {
    const artifacts = [];
    let linker;
    for (let index=0; index<sources.length; index++) {
      const path = sources[index];
      const c = path.endsWith('.c') || (/\.h$/i.test(path) && !files.some(([name]) => /\.(?:cc|cpp|cxx|C)$/i.test(name) && !name.endsWith('.c')));
      const virtualName = c ? 'entry.c' : 'entry.cpp';
      const flags = [c ? '--driver-mode=gcc' : '--driver-mode=g++',c ? '-std=c17' : '-std=c++20',
        '-I/workspace','-Wall','-Wextra','-Wuninitialized','-Winit-self'];
      const invocation = await getCompilerInvocation(virtualName,'',flags);
      const compiler = await Clang({thisProgram:c ? 'clang' : 'clang++',print,printErr:print});
      setUpSysroot(compiler,sysroot,extraFiles);
      const object = '/translation-'+index+'.o';
      const args = invocation.compilerArgs.map(arg => arg === virtualName ? '/workspace/'+path :
        arg === invocation.compilerArtifact ? object : arg);
      if (compiler.callMain(args) !== 0) throw Error('Falha na compilação.');
      if (background) return;
      artifacts.push([object,compiler.FS.readFile(object,{encoding:'binary'})]);
      if (!linker || (!c && !linker.cpp)) linker = {...invocation,cpp:!c,primary:object};
    }
    const lld = await LLD({thisProgram:'wasm-ld',print,printErr:print});
    setUpSysroot(lld,sysroot);
    for (const [name,bytes] of artifacts) lld.FS.writeFile(name,bytes);
    const args = linker.linkerArgs.flatMap(arg => arg === linker.compilerArtifact
      ? [linker.primary,...artifacts.map(([name])=>name).filter(name=>name!==linker.primary)] : [arg]);
    if (lld.callMain(args) !== 0) throw Error('Falha ao vincular o programa.');
    const bytes = lld.FS.readFile(linker.linerArtifact,{encoding:'binary'});
    if (action === 'build') {
      artifact(bytes,entry.split('/').at(-1).replace(/\.[^.]+$/,'')+'.wasm','application/wasm');
      output('Compilação concluída. O WebAssembly está disponível para download.\n');
      return;
    }
    if (action === 'check' || action === 'analyze') { output('Verificação concluída.\n'); return; }
    const decoder = new TextDecoder();
    const stdout = new ConsoleStdout(data => output(decoder.decode(data,{stream:true})));
    const errDecoder = new TextDecoder();
    const stderr = new ConsoleStdout(data => output(errDecoder.decode(data,{stream:true})));
    const stdin = new OpenFile(new File(new TextEncoder().encode(input+'\n')));
    const wasi = new WASI([entry],[],[stdin,stdout,stderr]);
    const {instance} = await WebAssembly.instantiate(bytes,{wasi_snapshot_preview1:wasi.wasiImport});
    const exit = wasi.start(instance);
    output(decoder.decode()+errDecoder.decode());
    if (exit) throw Error('Programa encerrado com código '+exit+'.');
  } finally {
    report.flush();
  }
}

async function java({base,entry,files,input,action}, output, artifact) {
  const runtime = new URL('java/',base);
  const decoder = {1:new TextDecoder(),2:new TextDecoder()};
  const report = compilerReporter('javac',output);
  const javaFiles = files.filter(([name]) => name.endsWith('.java'));
  if (javaFiles.length > 40) throw Error('A compilação aceita até 40 arquivos Java.');
  const source = new Map(javaFiles).get(entry);
  const declared = source.match(/^\s*package\s+([\w$.]+)\s*;/m)?.[1];
  const main = (declared ? declared+'.' : '')+entry.split('/').at(-1).slice(0,-5);
  // Restrict guest HTTP access to static runtime files with fixed request methods.
  const wrapper = `
    const assetRoot = ${JSON.stringify(runtime.href)};
    const readAsset = fetch.bind(self);
    self.fetch = (resource, options) => {
      const url = new URL(typeof resource === 'string' || resource instanceof URL ? resource : resource.url,assetRoot);
      const method = (options?.method || resource?.method || 'GET').toUpperCase();
      if (!url.href.startsWith(assetRoot) || !/^(?:GET|HEAD)$/.test(method) || url.search || url.hash ||
          !/^(?:boot\\.pack|jdk\\/[a-zA-Z0-9_.-]+\\.(?:jar|pack))$/.test(url.href.slice(assetRoot.length))) {
        return Promise.reject(new TypeError('Network access is disabled'));
      }
      const supplied = new Headers(options?.headers || resource?.headers);
      const headers = new Headers();
      const range = supplied.get('Range');
      if (range && /^bytes=\\d+-\\d*$/.test(range)) headers.set('Range',range);
      return readAsset(url,{method,headers,credentials:'omit',redirect:'error',signal:options?.signal});
    };
    importScripts(${JSON.stringify(new URL('java-web-worker.js',runtime).href)});
  `;
  const url = URL.createObjectURL(new Blob([wrapper],{type:'text/javascript'}));
  let jvm;
  try { jvm = new Worker(url); }
  finally { URL.revokeObjectURL(url); }
  let pending;
  let compiling = true;
  const sendJvm = message => jvm.postMessage(message);
  jvm.onmessage = ({data}) => {
    if (data.type === 'out') {
      const text = decoder[data.fd].decode(data.data,{stream:true});
      if (compiling) report.write(text);
      else output(text);
    }
    if (data.type === 'ready' || data.type === 'exit' || data.type === 'reply') pending?.resolve(data);
    if (data.type === 'error') pending?.reject(Error(data.message));
  };
  jvm.onerror = error => pending?.reject(Error(error.message || 'Falha ao iniciar JVM.'));
  const request = message => new Promise((resolve,reject) => {
    pending = {resolve,reject};
    sendJvm(message);
  });
  try {
    await request({type:'init',runtime:runtime.href,app:runtime.href,props:{},env:{},
      localeData:false,warmSnapshot:false,debug:false,maxHeap:128*1024*1024,natives:[],progress:false});
    for (const [name,text] of javaFiles) sendJvm({type:'file',path:'/str/workspace/'+name,data:new TextEncoder().encode(text)});
    const compilation = await request({type:'run',id:1,mode:1,what:'com.sun.tools.javac.Main',classpath:[],
      args:['-proc:none','-Xlint','-d','/files',...javaFiles.map(([name])=>'/str/workspace/'+name)]});
    report.flush();
    compiling = false;
    if (compilation.code) throw Error('Falha na compilação Java.');
    if (action === 'build') {
      const result = await request({type:'readFile',id:3,path:'/files/'+main.replaceAll('.','/')+'.class'});
      if (!result.error && result.value) artifact(result.value,main.split('.').at(-1)+'.class','application/octet-stream');
      output('Compilação Java concluída.\n');
      return;
    }
    if (action === 'check' || action === 'analyze') { output('Verificação concluída.\n'); return; }
    const execution = request({type:'run',id:2,mode:1,what:main,classpath:['/files'],args:[]});
    if (input) sendJvm({type:'stdin',data:new TextEncoder().encode(input+'\n')});
    sendJvm({type:'stdin',data:null});
    const result = await execution;
    if (result.code) throw Error('Programa encerrado com código '+result.code+'.');
  } finally {
    jvm.terminate();
  }
}

self.onmessage = async ({data}) => {
  let remaining = 60000;
  const output = text => {
    if (remaining <= 0 || !text) return;
    send({type:'output',value:text.slice(0,remaining)});
    remaining -= text.length;
  };
  const artifact = (value,name,mime) => send({type:'artifact',value,name,mime});
  try {
    await (data.entry.endsWith('.java') ? java : cpp)(data,output,artifact);
    send({type:'done'});
  } catch (error) {
    output(String(error.message || error)+'\n');
    send({type:'done',failed:true});
  }
};
