const supported = /\.(?:[cm]?[jt]s|[jt]sx|html?|css|jsonc?|py|java|c|cc|cpp|cxx|h|hpp|sql|md)$/i;

export function createLanguageTools(snapshot) {
  let worker, scope, pendingProject, syncedKey, ticket = 0;
  const requests = new Map();
  function release(error) {
    worker?.terminate();
    worker = undefined;
    syncedKey = undefined;
    for (const job of requests.values()) {
      clearTimeout(job.timeout);
      job.reject(error);
    }
    requests.clear();
  }
  function post(data) {
    if (!worker) {
      worker = new Worker(new URL('./editor-assets/language-worker.js',import.meta.url));
      worker.onmessage = ({data:{id,value,error}}) => {
        const job = requests.get(id);
        if (!job) return;
        requests.delete(id);
        clearTimeout(job.timeout);
        if (error) job.reject(Error(error));
        else job.resolve(value);
      };
      worker.onerror = () => release(Error('O analisador de código foi interrompido.'));
    }
    return new Promise((resolve,reject) => {
      const id = ++ticket;
      const timeout = setTimeout(() => release(Error('O analisador demorou para responder.')),12000);
      requests.set(id,{resolve,reject,timeout});
      worker.postMessage({id,...data});
    });
  }
  return {
    async request(room,key,action,path,source,position,extra) {
      if (!supported.test(path)) return null;
      if (scope !== room) {
        if (worker) release(Error('O projeto mudou.'));
        pendingProject = undefined;
        scope = room;
      }
      if (key !== syncedKey) {
        if (pendingProject?.key !== key) {
          const job = {key};
          job.promise = snapshot().catch(() => null).then(async files => {
            if (scope !== room || pendingProject !== job) return;
            await post({action:'sync',path,source,position:0,project:files ? [...files] : []});
            if (scope === room && pendingProject === job) syncedKey = key;
          }).finally(() => { if (pendingProject === job) pendingProject = undefined; });
          pendingProject = job;
        }
        await pendingProject.promise;
      }
      if (scope !== room) return null;
      return post({action,path,source,position,extra});
    },
    close() {
      scope = undefined;
      pendingProject = undefined;
      release(Error('O editor foi fechado.'));
    }
  };
}
