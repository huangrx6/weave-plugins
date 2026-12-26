import { useEffect, useRef, useState } from 'react';
import { applyStudioTheme } from '../shared/view-theme.mjs';
import type { Asset, Snapshot } from './model';

const protocol = 'pi-studio:ext-view:v1';
let sequence = 0;
const pending = new Map<string, (ok: boolean, value: unknown) => void>();

export function post(type: string, payload = {}) {
  window.parent.postMessage({ protocol, type, ...payload }, '*');
}

export function invoke<T>(method: string, params = {}): Promise<T> {
  const requestId = 'assets-' + ++sequence;
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      pending.delete(requestId);
      reject(new Error('操作超时，请重试。'));
    }, method === 'save' ? 180000 : 45000);
    pending.set(requestId, (ok, value) => {
      clearTimeout(timeout);
      if (ok) resolve(value as T);
      else reject(new Error(typeof value === 'string' ? value : '素材操作未完成。'));
    });
    post('view:invoke', { requestId, method, params });
  });
}

type Catalog = { revision:string; rows:Asset[] };
type Page = (Catalog & { next:number | null }) | { revision:string; changes:Array<{id:string;item:Asset|null}> };

function merge(rows:Asset[], changes:Array<{id:string;item:Asset|null}>) {
  const local = new Map(rows.filter(a => a.local).reverse().map(a => [a.id,a]));
  for (const {id,item} of changes) {
    if (item) local.set(id,item); else local.delete(id);
  }
  return [...rows.filter(a => !a.local), ...Array.from(local.values()).reverse()];
}

export function useLibrary() {
  const [state,setState] = useState<Snapshot>();
  const last = useRef<Catalog | undefined>(undefined);
  const [assets,setAssets] = useState<Asset[]>();
  const [indexing,setIndexing] = useState(false);
  const [error,setError] = useState('');
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    function receive(event: MessageEvent) {
      const msg = event.data;
      if (event.source !== window.parent || msg?.protocol !== protocol) return;
      if (msg.type === 'host:context') applyStudioTheme(msg);
      if (msg.type === 'host:snapshot') {
        setError(msg.error || '');
        if (msg.data) setState(msg.data);
      }
      if (msg.type === 'host:response') {
        pending.get(msg.requestId)?.(msg.ok === true, msg.ok ? msg.result : msg.error);
        pending.delete(msg.requestId);
      }
    }
    window.addEventListener('message',receive);
    post('view:ready');
    return () => window.removeEventListener('message',receive);
  }, []);
  useEffect(() => {
    if (!state?.revision) return;
    let live = true;
    async function sync() {
      const current = last.current;
      const first = await invoke<Page>('catalogPage',{since:current?.revision});
      if (!live) return;
      const { revision } = first;
      const rows = 'changes' in first ? merge(current!.rows,first.changes) : first.rows;
      let offset = 'next' in first ? first.next : null;
      // Let the first screen render while the rest of a large index arrives.
      // Deep links need the complete order, including late-page imports.
      if (!current && offset !== null && !new URLSearchParams(location.hash.slice(1)).has('weave-item')) {
        setIndexing(true);
        setAssets(rows.slice());
      }
      while (offset !== null) {
        const page = await invoke<Catalog & {next:number|null}>('catalogPage',{offset});
        if (!live) return;
        if (page.revision !== revision) { setRetry(n => n+1); return; }
        rows.push(...page.rows);
        offset = page.next;
      }
      last.current = {revision,rows};
      setIndexing(false);
      setAssets(rows);
    }
    const timeout = setTimeout(() => {
      void sync().catch(reason => { if (live) setError(reason.message); });
    },last.current ? 50 : 0);
    return () => { live = false; clearTimeout(timeout); };
  }, [state?.revision, retry]);

  async function change(method: string, params = {}) {
    const result = await invoke<{state: Snapshot; duplicate?: boolean; id?: string}>(method, params);
    setState(result.state);
    return result;
  }
  return { state, assets, indexing, change, error, reconnect() { setError(''); setRetry(n => n + 1); post('view:retry'); } };
}
export type Change = ReturnType<typeof useLibrary>['change'];
