import { useEffect, useRef, useState } from 'react';

type Toolbar = { sidebar: boolean } & (
  | { kind: 'assets'; title: string; count: number; mode: string; filters: number; pending: number }
  | { kind: 'notes'; outline: boolean; editable: boolean; focus: boolean }
);
const protocol = 'pi-studio:ext-view:v1';

function publish(state: Toolbar | null) {
  window.parent.postMessage({ protocol, type: 'view:toolbar', state }, '*');
}

// Keep local controls until the floating window acknowledges the handoff.
export function useLibraryToolbar(state: Toolbar | null, onAction: (action: string) => void) {
  const [wide, setWide] = useState(() => innerWidth >= 760);
  const [attached, setAttached] = useState(false);
  const handle = useRef(onAction);
  handle.current = onAction;
  useEffect(() => {
    const media = matchMedia('(min-width: 760px)');
    const resize = () => setWide(media.matches);
    function receive(event: MessageEvent) {
      const msg = event.data;
      if (event.source !== window.parent || msg?.protocol !== protocol || msg.type !== 'host:toolbar') return;
      setAttached(msg.attached === true);
      if (media.matches && msg.attached === true && typeof msg.action === 'string' &&
          !document.querySelector('dialog[open]')) handle.current(msg.action);
    }
    media.addEventListener('change', resize);
    window.addEventListener('message', receive);
    resize();
    return () => {
      media.removeEventListener('change', resize);
      window.removeEventListener('message', receive);
      publish(null);
    };
  }, []);
  const payload = JSON.stringify(wide ? state : null);
  useEffect(() => { publish(JSON.parse(payload)); }, [payload]);
  return wide && !!state && attached;
}
