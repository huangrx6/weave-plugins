import { useEffect, useState } from 'react';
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

export function useLibrary() {
  const [state,setState] = useState<Snapshot>();
  const [assets,setAssets] = useState<Asset[]>();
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
    invoke<Asset[]>('catalog').then(rows => { if (live) setAssets(rows); })
      .catch(reason => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [state?.revision, retry]);

  async function change(method: string, params = {}) {
    const result = await invoke<{state: Snapshot; duplicate?: boolean; id?: string}>(method, params);
    setState(result.state);
    return result;
  }
  return { state, assets, change, error, reconnect() { setError(''); setRetry(n => n + 1); post('view:retry'); } };
}
export type Change = ReturnType<typeof useLibrary>['change'];
