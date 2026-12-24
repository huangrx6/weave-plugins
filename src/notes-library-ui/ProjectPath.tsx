import { useEffect, useId, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { useVirtualizer } from '@tanstack/react-virtual';
import { BookOpen, Check, ChevronDown, Folder } from 'lucide-react';
import { IconButton } from './Toolbar';

type Props = {
  label: string; field: 'home' | 'folder' | 'source'; value: string;
  paths: string[]; change: (path: string) => void;
};

// Keep focus in the editable input so suggestions never prevent a new path.
export function ProjectPath({ label, field, paths, value, change }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, filter] = useState('');
  const [index, highlight] = useState(-1);
  const Icon = field === 'home' ? BookOpen : Folder;
  const matches = useMemo(() => query ? paths.filter(path => path.toLowerCase().includes(query)) : paths, [paths, query]);
  const visible = open && matches.length > 0;
  const virtual = useVirtualizer({
    count: visible ? matches.length : 0, estimateSize: () => 32,
    getScrollElement: () => list, overscan: 5,
  });
  const selected = index >= 0 && index < matches.length ? index : -1;
  useEffect(() => {
    if (!list) return;
    if (selected >= 0) virtual.scrollToIndex(selected, { align: 'auto' });
    else virtual.scrollToOffset(0);
  }, [list, selected, query, virtual]);
  useEffect(() => {
    const el = input.current;
    if (el && document.activeElement !== el) el.scrollLeft = el.scrollWidth;
  }, [value]);
  function show(next: boolean) {
    setOpen(next); filter(''); highlight(-1);
  }
  function choose(path: string) {
    change(path); show(false); input.current?.focus();
  }
  return <div className="ps-path-field">
    {field !== 'source' && <label htmlFor={id}>{label}</label>}
    <Popover.Root open={visible} onOpenChange={show}>
      <Popover.Anchor asChild>
        <div className="notes-search ps-input">
          <Icon aria-hidden />
          <input ref={input} id={id} name={field} spellCheck={false} autoComplete="off" title={value}
            aria-label={field === 'home' ? '主页（相对目录）' : label} placeholder={field === 'home' ? '主页.md' : '知识库根目录'}
            role="combobox" aria-autocomplete="list" aria-expanded={visible} aria-controls={visible ? id + '-list' : undefined}
            aria-activedescendant={visible && selected >= 0 ? id + '-' + selected : undefined}
            value={value} onBlur={event => { event.target.scrollLeft = event.target.scrollWidth; }}
            onChange={event => {
              const next = event.target.value;
              change(next); filter(next.trim().toLowerCase()); highlight(-1); setOpen(paths.length > 0);
            }}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === 'Tab' || event.key === 'Escape') show(false);
              if (visible && event.key === 'Enter' && selected >= 0) { event.preventDefault(); choose(matches[selected]); }
              if (paths.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
                event.preventDefault();
                const count = visible ? matches.length : paths.length;
                if (!visible) show(true);
                if (count) highlight(event.key === 'ArrowDown' ? (selected + 1) % count : selected < 1 ? count - 1 : selected - 1);
              }
            }} />
          {!!paths.length && <Popover.Trigger asChild>
            <IconButton label={'选择' + label}><ChevronDown aria-hidden /></IconButton>
          </Popover.Trigger>}
        </div>
      </Popover.Anchor>
      <Popover.Portal container={document.querySelector('.knowledge-app')}>
        <Popover.Content className="notes-context-menu ps-path-menu" ref={setList} role="presentation" align="start" sideOffset={5} collisionPadding={8}
          onOpenAutoFocus={event => { event.preventDefault(); input.current?.focus(); }}
          onCloseAutoFocus={event => event.preventDefault()}
          onInteractOutside={event => { if (event.target === input.current) event.preventDefault(); }}>
          <div role="listbox" aria-label={label + '候选'} id={id + '-list'} style={{ height: virtual.getTotalSize() }}>
            {virtual.getVirtualItems().map(({ index: i, start, size }) => {
              const path = matches[i];
              return <button type="button" key={path} className="context-menu-item" role="option"
                aria-setsize={matches.length} aria-posinset={i + 1} style={{ transform: 'translateY(' + start + 'px)', height: size }}
                tabIndex={-1} aria-selected={value === path} data-highlighted={i === selected || undefined}
                id={id + '-' + i} title={path} onPointerMove={e => { if (e.movementX || e.movementY) highlight(i); }}
                onMouseDown={event => event.preventDefault()} onClick={() => choose(path)}>
                <Icon size="var(--icon-sm)" aria-hidden /><span className="context-menu-label">{path || '知识库根目录'}</span>
                {path === value && <Check size="var(--icon-sm)" aria-hidden />}
              </button>;
            })}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  </div>;
}
