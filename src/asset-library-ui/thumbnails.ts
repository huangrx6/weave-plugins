import { invoke } from './bridge';

// Base64 payloads cross the isolated view bridge. Only retain thumbnails;
// never queue a full-size preview behind speculative work or cache originals.
const maxChars = 8 * 1024 * 1024;
const cache = new Map<string,string>();
let chars = 0;
type Listener = (url?:string) => void;
type Job = { started:boolean; listeners:Set<Listener> };
const jobs = new Map<string,Job>();
let active = 0;

function pump() {
  for (const [id,job] of jobs) {
    if (active >= 4) break;
    if (job.started) continue;
    job.started = true;
    active++;
    void invoke<string>('image',{id,thumb:true}).then(url => {
      cache.set(id,url);
      chars += url.length;
      while (chars > maxChars) {
        const oldest = cache.keys().next().value!;
        chars -= cache.get(oldest)!.length;
        cache.delete(oldest);
      }
      job.listeners.forEach(listener => listener(url));
    },() => job.listeners.forEach(listener => listener())).finally(() => {
      active--;
      jobs.delete(id);
      pump();
    });
  }
}

export function thumbnail(id:string,listener:Listener) {
  const cached = cache.get(id);
  if (cached) {
    cache.delete(id);
    cache.set(id,cached);
    listener(cached);
    return;
  }
  if (!jobs.has(id)) jobs.set(id,{started:false,listeners:new Set()});
  const job = jobs.get(id)!;
  job.listeners.add(listener);
  pump();
  return () => {
    job.listeners.delete(listener);
    if (!job.started && !job.listeners.size) jobs.delete(id);
  };
}
