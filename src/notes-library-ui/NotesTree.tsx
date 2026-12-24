import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type MutableRefObject, type RefObject } from 'react';
import {
  Archive, ChevronRight, ChevronsDownUp, Code2, Compass, FilePlus2, FileSpreadsheet, FileText, FileType2, Folder, FolderKanban,
  FolderOpen, FolderPlus, Image, Inbox, LibraryBig, LocateFixed, MoreHorizontal, Plus, Presentation, Search as SearchIcon, Settings2, X,
} from 'lucide-react';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';
import { draggable, dropTargetForElements, monitorForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { setCustomNativeDragPreview } from '@atlaskit/pragmatic-drag-and-drop/element/set-custom-native-drag-preview';
import { pointerOutsideOfPreview } from '@atlaskit/pragmatic-drag-and-drop/element/pointer-outside-of-preview';
import { dropTargetForExternal } from '@atlaskit/pragmatic-drag-and-drop/adapter/drop-target-for-external';
import { label, setDraggedEntries, type Entry, type Search, type SearchHit, type Section, type Tree } from './bridge';
import { primaryModifier } from './viewState';
import { ResizableSidebar } from './ResizableOutline';
import { IconButton } from './Toolbar';
import { TreeContextMenu, type MenuGroups } from './Menus';

const SECTION_ICONS = {
  inbox: Inbox, projects: FolderKanban, areas: Compass, resources: LibraryBig,
  archive: Archive, assets: Image, system: Settings2,
};
const FILE_ICONS = {
  markdown: FileText,
  html: Code2,
  image: Image,
  pdf: FileText,
  spreadsheet: FileSpreadsheet,
  docx: FileType2,
  pptx: Presentation,
};
const ROW_HEIGHT = 31;

export type CreateKind = 'markdown' | 'html' | 'folder';
type Creating = { parent: string; kind: CreateKind };
type EntryRow = { key: string; path: string; entry: Entry; depth: number };
type CreatingRow = { key: string; path: ''; creating: Creating; depth: number };
type Row = EntryRow | CreatingRow;
const isCreating = (row: Row): row is CreatingRow => 'creating' in row;

type TreeActions = {
  setDragging: (paths: string[]) => void;
  setDropTarget: (path: string | null) => void;
  clearDropTarget: (path: string) => void;
  scheduleExpand: (path: string) => void;
  cancelExpand: () => void;
  dropMove: (paths: string[], folder: string) => void;
  upload: (files: File[], folder: string) => void;
  expand: (path: string) => void;
};
type Shared = {
  selectionRef: MutableRefObject<string[]>;
  entryByPathRef: MutableRefObject<Map<string, Entry>>;
  actionsRef: MutableRefObject<TreeActions>;
};

function Highlighted({ text, hits }: { text: string; hits: SearchHit[] }) {
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const hit of hits) {
    if (hit.start < cursor || hit.end > text.length) continue;
    parts.push(text.slice(cursor, hit.start));
    parts.push(<mark key={`${hit.start}-${hit.end}`}>{text.slice(hit.start, hit.end)}</mark>);
    cursor = hit.end;
  }
  parts.push(text.slice(cursor));
  return <>{parts.map((part, index) => typeof part === 'string'
    ? <span key={index}>{part.replaceAll('\r', '').replaceAll('\n', ' ')}</span> : part)}</>;
}

const parentOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

function canMoveInto(paths: string[], targetFolder: string): boolean {
  if (!paths.length) return false;
  // Block moving a folder into itself or its own descendant
  if (paths.some(item => item === targetFolder || (targetFolder !== '' && targetFolder.startsWith(item + '/')))) {
    return false;
  }
  // Block no-op moves where every dragged item is already a direct child of targetFolder
  if (paths.every(item => parentOf(item) === targetFolder)) return false;
  return true;
}

function TreeRow({ row, shared, className, style, ...rest }: {
  row: EntryRow;
  shared: Shared;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'style'> & { style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  const { path, entry } = row;
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const isFolder = entry.kind === 'folder';
    const targetFolder = isFolder ? path : entry.parent;
    const { selectionRef, entryByPathRef, actionsRef } = shared;
    const draggedPaths = () => (selectionRef.current.includes(path) ? [...selectionRef.current] : [path]);
    const cleanups: Array<() => void> = [];
    // Top-level PARA sections cannot be dragged away, but they MUST still accept dropped items.
    if (!entry.section) {
      cleanups.push(draggable({
        element,
        getInitialData: () => ({ kind: 'tree-entry', paths: draggedPaths() }),
        onGenerateDragPreview: ({ nativeSetDragImage }) => {
          setCustomNativeDragPreview({
            nativeSetDragImage,
            getOffset: pointerOutsideOfPreview({ x: '14px', y: '10px' }),
            render: ({ container }) => {
              const paths = draggedPaths();
              const pill = document.createElement('div');
              pill.className = 'tree-drag-preview';
              const title = label(entry.name);
              pill.textContent = paths.length > 1 ? `${title} 等 ${paths.length} 项` : title;
              container.appendChild(pill);
            },
          });
        },
        onDragStart: () => {
          const paths = draggedPaths();
          actionsRef.current.setDragging(paths);
          setDraggedEntries(paths.map(p => entryByPathRef.current.get(p)).filter((e): e is Entry => Boolean(e)));
        },
        onDrop: () => {
          actionsRef.current.setDragging([]);
          actionsRef.current.setDropTarget(null);
          actionsRef.current.cancelExpand();
          setDraggedEntries([]);
        },
      }));
    }
    // EVERY row captures tree-entry drops so hovering a same-folder row or ancestor NEVER falls through to root!
    cleanups.push(dropTargetForElements({
      element,
      getData: () => ({ kind: 'tree-target', folder: targetFolder, rowPath: path }),
      canDrop: ({ source }) => source.data?.kind === 'tree-entry',
      onDragEnter: ({ source }) => {
        const paths: string[] = Array.isArray(source.data?.paths) ? source.data.paths : [];
        if (canMoveInto(paths, targetFolder)) {
          actionsRef.current.setDropTarget(targetFolder);
        } else {
          actionsRef.current.setDropTarget(null);
        }
        if (isFolder && !paths.some(item => item === path || path.startsWith(item + '/'))) {
          actionsRef.current.scheduleExpand(path);
        } else {
          actionsRef.current.cancelExpand();
        }
      },
      onDragLeave: () => {
        actionsRef.current.clearDropTarget(targetFolder);
        if (isFolder) actionsRef.current.cancelExpand();
      },
      onDrop: ({ source }) => {
        actionsRef.current.cancelExpand();
        actionsRef.current.setDropTarget(null);
        actionsRef.current.setDragging([]);
        setDraggedEntries([]);
        const paths: string[] = Array.isArray(source.data?.paths) ? source.data.paths : [];
        if (canMoveInto(paths, targetFolder)) actionsRef.current.dropMove(paths, targetFolder);
      },
    }));
    return () => { for (const cleanup of cleanups) cleanup(); };
  }, [entry.kind, entry.name, entry.parent, entry.section, path, shared]);
  return <div ref={ref} className={className} style={style} data-path={path} data-parent={entry.parent} data-kind={entry.kind} data-section={entry.section} {...rest} />;
}

export function NotesTree(props: {
  tree: Tree;
  sections: Section[];
  selected: string;
  folder: string;
  searchRef: RefObject<HTMLInputElement | null>;
  query: string;
  search: Search | null;
  searching: boolean;
  searchPage: number;
  onSearchPage: (offset?: number) => void;
  onQuery: (query: string) => void;
  selection: string[];
  onSelection: (paths: string[]) => void;
  onOpen: (entry: Entry) => void;
  onOpenInNewTab: (entry: Entry) => void;
  onFolder: (folder: string) => void;
  revealTarget?: { path: string; seq: number } | null;
  expanded: string[] | null;
  onExpandedChange: (expanded: string[]) => void;
  creating: Creating | null;
  onCreate: (parent: string, name: string, kind: CreateKind) => void;
  onCancelCreating: () => void;
  renaming: string | null;
  onRename: (entry: Entry, name: string) => void;
  onCancelRenaming: () => void;
  onStartRename: (entry: Entry) => void;
  onTrash: (paths: string[]) => void;
  onDropMove: (paths: string[], folder: string) => void;
  onUpload: (files: File[], folder: string) => void;
  onCopy: (paths: string[]) => void;
  onCut: (paths: string[]) => void;
  onPaste: (folder: string) => void;
  onCollapseAll: () => void;
  menuGroups: (targets: Entry[], blank: boolean) => MenuGroups;
  onMenuAction: (id: string, targets: Entry[]) => void;
  onNew: (parent?: string, kind?: CreateKind) => void;
  onSettings: () => void;
  header?: React.ReactNode;
  libraryName?: string;
  width: number;
  onResize: (width: number) => void;
}) {
  const { tree, sections, selected, folder, searchRef, query, search, searching, selection, creating, renaming } = props;
  const rowId = useId();
  const [searchIndex, setSearchIndex] = useState(0);
  useEffect(() => { setSearchIndex(0); }, [query, props.searchPage]);
  useEffect(() => {
    if (search && searchIndex >= search.matches.length) setSearchIndex(0);
  }, [search, searchIndex]);
  useEffect(() => {
    scrollRef.current?.querySelector('.search-hit[data-active]')?.scrollIntoView({ block: 'nearest' });
  }, [searchIndex, search]);
  const controlled = props.expanded !== null;
  const [localExpanded, setLocalExpanded] = useState<Set<string>>(() => new Set<string>());
  const expanded = useMemo<Set<string>>(() => (props.expanded ? new Set<string>(props.expanded) : localExpanded), [props.expanded, localExpanded]);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const [focusPath, setFocusPath] = useState(selected);
  const anchorRef = useRef(selected);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string[]>([]);
  const [externalOver, setExternalOver] = useState(false);
  const [externalFolder, setExternalFolder] = useState('');
  const externalFolderRef = useRef('');
  const [contextBlank, setContextBlank] = useState(false);
  const expandTimer = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const rootZoneRef = useRef<HTMLDivElement>(null);
  const dragDepth = useRef(0);
  const autoScrollVelRef = useRef(0);
  const autoScrollRafRef = useRef(0);
  const draggingRef = useRef<string[]>([]);
  draggingRef.current = dragging;

  const children = useMemo(() => {
    const grouped = new Map<string, Entry[]>();
    for (const entry of tree.entries) {
      const siblings = grouped.get(entry.parent) ?? [];
      siblings.push(entry);
      grouped.set(entry.parent, siblings);
    }
    const rank = (entry: Entry) => entry.section ? sections.findIndex(section => section.id === entry.section) : sections.length;
    for (const list of grouped.values()) list.sort((a, b) =>
      Number(b.kind === 'folder') - Number(a.kind === 'folder') || rank(a) - rank(b));
    return grouped;
  }, [sections, tree.entries]);
  const inbox = tree.sections.inbox;
  const folderCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of tree.entries) {
      if (item.kind === 'folder') continue;
      const top = item.path.split('/')[0];
      if (top && top !== item.path) counts.set(top, (counts.get(top) ?? 0) + 1);
    }
    return counts;
  }, [tree.entries]);
  const entryByPath = useMemo(() => new Map(tree.entries.map(entry => [entry.path, entry])), [tree.entries]);
  const entryByPathRef = useRef(entryByPath);
  entryByPathRef.current = entryByPath;
  const inlineDoneRef = useRef(false);
  useEffect(() => { inlineDoneRef.current = false; }, [creating, renaming]);

  function commitExpanded(next: Set<string>) {
    setLocalExpanded(next);
    props.onExpandedChange([...next]);
  }
  function expand(path: string) {
    if (expandedRef.current.has(path)) return;
    commitExpanded(new Set([...expandedRef.current, path]));
  }
  function collapse(path: string) {
    if (!expandedRef.current.has(path)) return;
    const next = new Set(expandedRef.current);
    next.delete(path);
    commitExpanded(next);
  }
  function toggle(path: string) {
    if (expandedRef.current.has(path)) collapse(path); else expand(path);
    props.onFolder(path);
  }

  const actionsRef = useRef<TreeActions>({
    setDragging, setDropTarget,
    clearDropTarget: path => setDropTarget(current => (current === path ? null : current)),
    scheduleExpand: () => {},
    cancelExpand: () => {},
    dropMove: () => {},
    upload: () => {},
    expand: () => {},
  });
  actionsRef.current = {
    setDragging,
    setDropTarget,
    clearDropTarget: path => setDropTarget(current => (current === path ? null : current)),
    scheduleExpand: path => {
      window.clearTimeout(expandTimer.current);
      expandTimer.current = window.setTimeout(() => { expand(path); }, 450);
    },
    cancelExpand: () => window.clearTimeout(expandTimer.current),
    dropMove: (paths, target) => props.onDropMove(paths, target),
    upload: (files, target) => props.onUpload(files, target),
    expand,
  };
  const shared = useMemo<Shared>(() => ({ selectionRef, entryByPathRef, actionsRef }), []);

  // First launch: open Inbox by default. Afterwards the persisted list wins, including an empty one.
  const defaulted = useRef(false);
  useEffect(() => {
    if (controlled || defaulted.current || !inbox) return;
    defaulted.current = true;
    commitExpanded(new Set([inbox]));
  }, [controlled, inbox]);
  function expandThrough(path: string) {
    if (!path) return;
    const parts = path.split('/');
    const ancestors = parts.map((_part, i) => parts.slice(0, i + 1).join('/'));
    if (!ancestors.every(path => expandedRef.current.has(path))) {
      commitExpanded(new Set([...expandedRef.current, ...ancestors]));
    }
  }
  // Opening and creating should work even after the user collapsed every folder.
  useEffect(() => { expandThrough(parentOf(selected)); }, [selected]);
  useEffect(() => { if (creating) expandThrough(creating.parent); }, [creating]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const walk = (parent: string, depth: number) => {
      if (creating && creating.parent === parent) out.push({ key: `creating:${parent}`, path: '', creating, depth });
      for (const entry of children.get(parent) ?? []) {
        out.push({ key: entry.path, path: entry.path, entry, depth });
        if (entry.kind === 'folder' && expanded.has(entry.path)) walk(entry.path, depth + 1);
      }
    };
    walk('', 0);
    return out;
  }, [children, expanded, creating]);
  const indexOfPath = useMemo(() => new Map(rows.flatMap((row, index) => (row.path ? [[row.path, index] as const] : []))), [rows]);

  // Pin active dragged source row inside the virtualizer so edge auto-scrolling far away never unmounts it mid-drag
  const pinnedDragIndex = dragging.length ? (indexOfPath.get(dragging[0]) ?? -1) : -1;
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    rangeExtractor: (range) => {
      const next = defaultRangeExtractor(range);
      if (pinnedDragIndex >= 0 && pinnedDragIndex < rows.length && !next.includes(pinnedDragIndex)) {
        next.push(pinnedDragIndex);
      }
      return next;
    },
  });
  // The inline field must mount even when the target row is outside the virtual viewport.
  const creatingIndex = creating ? rows.findIndex(isCreating) : -1;
  useEffect(() => {
    if (creatingIndex >= 0) virtualizer.scrollToIndex(creatingIndex, { align: 'auto' });
  }, [creatingIndex, virtualizer]);
  // Only scroll to the active note when `selected` actually changes — NEVER when expanding/collapsing other folders.
  const lastScrolledSelectedRef = useRef('');
  const indexOfPathRef = useRef(indexOfPath);
  indexOfPathRef.current = indexOfPath;
  const filtering = Boolean(query.trim());
  useEffect(() => {
    if (!selected || filtering || creating) { lastScrolledSelectedRef.current = ''; return; }
    if (selected === lastScrolledSelectedRef.current) return;
    const index = indexOfPath.get(selected);
    if (index !== undefined) {
      lastScrolledSelectedRef.current = selected;
      virtualizer.scrollToIndex(index, { align: 'auto' });
    }
  }, [selected, creating, filtering, indexOfPath, virtualizer]);
  // Explicit folder reveal (e.g. clicking a parent folder segment in the breadcrumb).
  function reveal(path: string, folder: boolean) {
    expandThrough(folder ? path : parentOf(path));
    requestAnimationFrame(() => {
      const idx = indexOfPathRef.current.get(path);
      if (idx !== undefined) {
        setFocusPath(path);
        virtualizer.scrollToIndex(idx, { align: 'center' });
      }
    });
  }
  useEffect(() => {
    if (props.revealTarget?.path) reveal(props.revealTarget.path, true);
  }, [props.revealTarget, virtualizer]);

  function stopAutoScroll() {
    autoScrollVelRef.current = 0;
    if (autoScrollRafRef.current) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = 0;
    }
  }

  function updateAutoScroll(clientY: number) {
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const edge = 52;
    let vel = 0;
    if (clientY < rect.top + edge) {
      const ratio = Math.min(1, Math.max(0, (rect.top + edge - clientY) / edge));
      vel = -(2 + ratio * 12);
    } else if (clientY > rect.bottom - edge) {
      const ratio = Math.min(1, Math.max(0, (clientY - (rect.bottom - edge)) / edge));
      vel = 2 + ratio * 12;
    }
    autoScrollVelRef.current = vel;
    if (vel !== 0 && !autoScrollRafRef.current) {
      const step = () => {
        const node = scrollRef.current;
        if (!node || !autoScrollVelRef.current) {
          autoScrollRafRef.current = 0;
          return;
        }
        node.scrollTop += autoScrollVelRef.current;
        autoScrollRafRef.current = window.requestAnimationFrame(step);
      };
      autoScrollRafRef.current = window.requestAnimationFrame(step);
    } else if (vel === 0) {
      stopAutoScroll();
    }
  }

  // Dedicated bottom blank-space root drop target (prevents row/gutter drags from ever falling through to root!)
  useEffect(() => {
    const zone = rootZoneRef.current;
    if (!zone) return;
    return dropTargetForElements({
      element: zone,
      getData: () => ({ kind: 'tree-root', folder: '' }),
      canDrop: ({ source }) => source.data?.kind === 'tree-entry',
      onDragEnter: ({ source }) => {
        actionsRef.current.cancelExpand();
        const paths: string[] = Array.isArray(source.data?.paths) ? source.data.paths : [];
        setDropTarget(canMoveInto(paths, '') ? '' : null);
      },
      onDragLeave: () => {
        setDropTarget(current => (current === '' ? null : current));
      },
      onDrop: ({ source }) => {
        stopAutoScroll();
        setDropTarget(null);
        setDragging([]);
        setDraggedEntries([]);
        const paths: string[] = Array.isArray(source.data?.paths) ? source.data.paths : [];
        if (canMoveInto(paths, '')) actionsRef.current.dropMove(paths, '');
      },
    });
  }, [query]);

  // Global monitor cleanup + external Finder files dropped in the sidebar.
  useEffect(() => {
    const element = scrollRef.current;
    if (!element) return;
    const monitor = monitorForElements({
      canMonitor: ({ source }) => source.data?.kind === 'tree-entry',
      onDrag: ({ location }) => {
        const y = location.current.input.clientY;
        const rect = element.getBoundingClientRect();
        const x = location.current.input.clientX;
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
          updateAutoScroll(y);
        } else {
          stopAutoScroll();
        }
      },
      onDrop: () => {
        stopAutoScroll();
        actionsRef.current.cancelExpand();
        setDropTarget(null);
        setDragging([]);
        setDraggedEntries([]);
      },
    });
    const external = dropTargetForExternal({
      element,
      onDragEnter: () => { dragDepth.current += 1; setExternalOver(true); },
      onDragLeave: () => {
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (!dragDepth.current) {
          stopAutoScroll();
          actionsRef.current.cancelExpand();
          setExternalOver(false);
          setExternalFolder('');
          externalFolderRef.current = '';
        }
      },
      onDrop: ({ source }) => {
        dragDepth.current = 0;
        stopAutoScroll();
        actionsRef.current.cancelExpand();
        setExternalOver(false);
        const target = externalFolderRef.current;
        setExternalFolder('');
        externalFolderRef.current = '';
        const items: DataTransferItem[] = Array.isArray((source as { items?: DataTransferItem[] }).items) ? (source as { items: DataTransferItem[] }).items : [];
        const files = items.flatMap(item => {
          if (item.kind !== 'file') return [];
          const file = item.getAsFile();
          return file && file.size > 0 ? [file] : [];
        });
        if (files.length) actionsRef.current.upload(files, target);
      },
    });
    return () => { stopAutoScroll(); monitor(); external(); };
  }, []);

  function select(paths: string[], anchor?: string) {
    props.onSelection(paths);
    if (anchor !== undefined) anchorRef.current = anchor;
  }

  function onRowClick(event: ReactMouseEvent, entry: Entry) {
    const path = entry.path;
    setFocusPath(path);
    const anchor = anchorRef.current;
    if (event.shiftKey && anchor && indexOfPath.has(anchor) && indexOfPath.has(path)) {
      const a = indexOfPath.get(anchor)!;
      const b = indexOfPath.get(path)!;
      const [lo, hi] = a < b ? [a, b] : [b, a];
      select(rows.slice(lo, hi + 1).flatMap(row => (row.path ? [row.path] : [])), anchor);
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      select(selection.includes(path) ? selection.filter(item => item !== path) : [...selection, path], path);
      return;
    }
    select([path], path);
    if (entry.kind === 'folder') toggle(path);
    else props.onOpen(entry);
  }

  const menuRequestRef = useRef('');

  function onRowContextMenu(path: string) {
    setContextBlank(false);
    if (!path) return;
    setFocusPath(path);
    if (!selection.includes(path)) select([path], path);
  }

  function pasteFolder(): string {
    const current = entryByPath.get(focusPath);
    if (!current) return folder ?? '';
    return current.kind === 'folder' ? current.path : current.parent;
  }

  function onTreeKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (filtering || (event.target as HTMLElement).closest('button, input, textarea')) return;
    const mod = event.metaKey || event.ctrlKey;
    const index = indexOfPath.get(focusPath) ?? -1;
    const current = index >= 0 ? rows[index] : undefined;
    const entry = current && !isCreating(current) ? current.entry : undefined;
    const moveFocus = (next: number) => {
      while (next >= 0 && next < rows.length && isCreating(rows[next])) next += next > index ? 1 : -1;
      const row = rows[next];
      if (!row || !row.path) return;
      event.preventDefault();
      setFocusPath(row.path);
      select([row.path], row.path);
      virtualizer.scrollToIndex(next, { align: 'auto' });
    };
    switch (event.key) {
      case 'ArrowDown': moveFocus(index + 1); return;
      case 'ArrowUp': moveFocus(index - 1); return;
      case 'Home': moveFocus(0); return;
      case 'End': moveFocus(rows.length - 1); return;
      case 'ArrowRight':
        if (!entry) return;
        event.preventDefault();
        if (entry.kind !== 'folder') return;
        if (!expanded.has(entry.path)) { expand(entry.path); props.onFolder(entry.path); }
        else if (children.get(entry.path)?.length) moveFocus(index + 1);
        return;
      case 'ArrowLeft':
        if (!entry) return;
        event.preventDefault();
        if (entry.kind === 'folder' && expanded.has(entry.path)) collapse(entry.path);
        else if (entry.parent) { setFocusPath(entry.parent); select([entry.parent], entry.parent); virtualizer.scrollToIndex(indexOfPath.get(entry.parent) ?? 0, { align: 'auto' }); }
        return;
      case 'Enter':
        if (!entry) return;
        event.preventDefault();
        if (entry.kind === 'folder') toggle(entry.path); else props.onOpen(entry);
        return;
      case 'F2':
        if (!entry || entry.section) return;
        event.preventDefault();
        props.onStartRename(entry);
        return;
      case 'Delete': case 'Backspace': {
        const targets = selection.length ? selection : entry ? [entry.path] : [];
        if (!targets.length) return;
        event.preventDefault();
        props.onTrash(targets);
        return;
      }
      case 'a': if (mod) { event.preventDefault(); select(rows.flatMap(row => (row.path ? [row.path] : []))); } return;
      case 'c': if (mod && selection.length) { event.preventDefault(); props.onCopy(selection); } return;
      case 'x': if (mod && selection.length) { event.preventDefault(); props.onCut(selection); } return;
      case 'v': if (mod) { event.preventDefault(); props.onPaste(pasteFolder()); } return;
    }
  }

  function finishInline(run: () => void) {
    if (inlineDoneRef.current) return;
    inlineDoneRef.current = true;
    run();
  }

  function onInlineKeyDown(event: ReactKeyboardEvent<HTMLInputElement>, commit: (value: string) => void, cancel: () => void) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === 'Enter') { event.preventDefault(); finishInline(() => commit(event.currentTarget.value)); }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finishInline(cancel); }
  }

  function rowContent(row: Row) {
    if (isCreating(row)) {
      const placeholder = row.creating.kind === 'folder' ? '文件夹名称' : '笔记名称';
      return <input
        className="tree-inline-input"
        autoFocus
        aria-label={placeholder}
        placeholder={placeholder}
        defaultValue=""
        spellCheck={false}
        onClick={event => event.stopPropagation()}
        onKeyDown={event => onInlineKeyDown(event,
          value => { const name = value.trim(); if (name) props.onCreate(row.creating.parent, name, row.creating.kind); else props.onCancelCreating(); },
          props.onCancelCreating)}
        onBlur={event => {
          const name = event.currentTarget.value.trim();
          finishInline(() => { if (name) props.onCreate(row.creating.parent, name, row.creating.kind); else props.onCancelCreating(); });
        }}
      />;
    }
    const { entry } = row;
    const isFolder = entry.kind === 'folder';
    const open = isFolder && expanded.has(entry.path);
    const Icon = isFolder
      ? SECTION_ICONS[entry.section as keyof typeof SECTION_ICONS] || (open ? FolderOpen : Folder)
      : FILE_ICONS[entry.kind as keyof typeof FILE_ICONS];
    const [, prefix, sectionName] = isFolder ? /^(\d+[\s._-]+)(.+)$/.exec(entry.name) ?? [] : [];
    if (renaming === entry.path) {
      const display = label(entry.name);
      const dot = isFolder ? -1 : display.lastIndexOf('.');
      const stemEnd = dot > 0 ? dot : display.length;
      return <input
        className="tree-inline-input"
        autoFocus
        aria-label="重命名"
        defaultValue={display}
        spellCheck={false}
        onFocus={event => event.currentTarget.setSelectionRange(0, stemEnd)}
        onClick={event => event.stopPropagation()}
        onKeyDown={event => onInlineKeyDown(event,
          value => props.onRename(entry, value.trim() || entry.name),
          props.onCancelRenaming)}
        onBlur={event => {
          const val = event.currentTarget.value.trim() || entry.name;
          finishInline(() => props.onRename(entry, val));
        }}
      />;
    }
    const count = isFolder && !entry.parent ? folderCounts.get(entry.path) ?? 0 : 0;
    return <>
      {isFolder && <span className="tree-caret"><ChevronRight size="var(--icon-xs)" /></span>}
      <Icon size="var(--icon-md)" className="tree-icon" aria-hidden="true" data-file-kind={isFolder ? undefined : entry.kind} />
      <span className="entry-name" title={entry.name}>
        {prefix && <span className="section-prefix">{prefix}</span>}
        {sectionName || (isFolder ? entry.name : label(entry.name))}
      </span>
      {count > 0 && <span className="section-count" aria-label={`${tree.partial ? '至少' : ''}${count} 个文件`}>{count}{tree.partial ? '+' : ''}</span>}
      <span className="tree-row-actions">
        {isFolder && <IconButton className="tree-action" label="新建"
          onClick={event => { event.stopPropagation(); props.onNew(entry.path); }}><Plus size="var(--icon-sm)" /></IconButton>}
        <IconButton className="tree-action" label="更多操作"
          onClick={event => {
            event.stopPropagation();
            // Open the same Radix context menu at the button: select the row, then dispatch a contextmenu event.
            menuRequestRef.current = entry.path;
            setContextBlank(false);
            if (!selection.includes(entry.path)) select([entry.path], entry.path);
            setFocusPath(entry.path);
            const rect = event.currentTarget.getBoundingClientRect();
            scrollRef.current?.dispatchEvent(new MouseEvent('contextmenu', {
              bubbles: true, cancelable: true, clientX: rect.right, clientY: rect.bottom, button: 2,
            }));
          }}><MoreHorizontal size="var(--icon-sm)" /></IconButton>
      </span>
    </>;
  }

  const targets = contextBlank ? [] : selection.map(path => entryByPath.get(path)).filter((entry): entry is Entry => Boolean(entry));
  const groups = props.menuGroups(targets, contextBlank);

  const showFolderHighlight = (entry: Entry) => entry.kind === 'folder' && folder === entry.path
    && (!selected || !selected.startsWith(entry.path + '/'));
  const virtualRows = virtualizer.getVirtualItems();
  const focusedRow = !filtering && virtualRows.find(row => row.index === indexOfPath.get(focusPath));
  const paged = props.searchPage > 1 || search?.nextOffset != null || search?.partial;

  return <ResizableSidebar width={props.width} onResize={props.onResize}>
    {props.header}
    <div className="sidebar-search-bar">
      <label className="notes-search">
        <SearchIcon size="var(--icon-sm)" />
        <input ref={searchRef} placeholder="搜索标题和正文" aria-label="搜索标题和正文" value={query}
          role="combobox" aria-expanded={Boolean(query.trim())} aria-controls={query.trim() ? 'notes-search-results' : undefined}
          aria-activedescendant={search?.matches[searchIndex] ? 'search-item-' + searchIndex : undefined}
          onChange={event => props.onQuery(event.target.value)} maxLength={160} onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            const size = search?.matches.length ?? 0;
            if (size && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
              event.preventDefault();
              setSearchIndex(index => (index + size + (event.key === 'ArrowDown' ? 1 : -1)) % size);
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              const hit = search?.matches[searchIndex];
              if (hit) props.onOpen(hit);
            }
            if (event.key === 'Escape' && query) { event.preventDefault(); event.stopPropagation(); props.onQuery(''); }
          }} />
        {query ? <button className="icon-button" type="button" title="清除搜索" aria-label="清除搜索" onClick={() => {
          props.onQuery('');
          searchRef.current?.focus({ preventScroll: true });
        }}><X size="calc(var(--icon-xs) + 1px)" /></button>
          : <kbd>{primaryModifier()} K</kbd>}
      </label>
    </div>
    <div className="tree-tools">
      {filtering ? <>
        <span className="tree-heading">搜索结果</span>
        <span className="tree-summary" role="status">{searching ? '正在搜索…' : search && `${paged ? '本页 ' : ''}${search.matches.length} 项`}</span>
      </> : <>
        <span className="tree-heading">目录</span>
        <IconButton label="在根目录新建笔记" onClick={() => props.onNew('', 'markdown')}><FilePlus2 size="var(--icon-md)" /></IconButton>
        <IconButton label="在根目录新建文件夹" onClick={() => props.onNew('', 'folder')}><FolderPlus size="var(--icon-md)" /></IconButton>
        <IconButton label="定位当前文件" disabled={!selected} onClick={() => {
          select([selected], selected);
          reveal(selected, false);
          scrollRef.current?.focus({ preventScroll: true });
        }}><LocateFixed size="var(--icon-md)" /></IconButton>
        <IconButton label="折叠全部" disabled={!expanded.size} onClick={props.onCollapseAll}><ChevronsDownUp size="var(--icon-md)" /></IconButton>
      </>}
    </div>
    <TreeContextMenu groups={groups} onSelect={id => props.onMenuAction(id, targets)}>
      <nav
        ref={scrollRef}
        className="tree-content"
        aria-label={filtering ? '搜索结果' : '文件目录'}
        role={filtering ? undefined : 'tree'}
        aria-multiselectable={filtering ? undefined : true}
        aria-activedescendant={focusedRow ? rowId + focusedRow.index : undefined}
        tabIndex={0}
        data-drop-root={dropTarget === '' || undefined}
        data-external={externalOver || undefined}
        data-external-folder={externalFolder || undefined}
        onKeyDown={onTreeKeyDown}
        onContextMenu={event => {
          const requested = menuRequestRef.current;
          menuRequestRef.current = '';
          const path = requested || (event.target as HTMLElement).closest('[data-path]')?.getAttribute('data-path') || '';
          if (!path) { setContextBlank(true); if (!selection.length) setFocusPath(''); }
          else onRowContextMenu(path);
        }}
        onDragOver={event => {
          if (!draggingRef.current.length) updateAutoScroll(event.clientY);
          const rowEl = (event.target as HTMLElement).closest('[data-path]') as HTMLElement | null;
          const kind = rowEl?.getAttribute('data-kind');
          const rowPath = rowEl?.getAttribute('data-path') ?? '';
          const hovered = kind === 'folder' ? rowPath : (rowEl?.getAttribute('data-parent') ?? '');
          if (hovered !== externalFolderRef.current) {
            externalFolderRef.current = hovered;
            setExternalFolder(hovered);
            if (externalOver && kind === 'folder' && rowPath) actionsRef.current.scheduleExpand(rowPath);
            else if (externalOver) actionsRef.current.cancelExpand();
          }
        }}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            stopAutoScroll();
            actionsRef.current.cancelExpand();
            externalFolderRef.current = ''; setExternalFolder('');
          }
        }}
      >
        {filtering ? <>
          <div className="search-results" role="listbox" id="notes-search-results" aria-label="匹配的笔记">
            {search?.matches.map((hit, index) => (
              <div
                key={hit.path}
                id={'search-item-' + index}
                role="option"
                aria-selected={index === searchIndex}
                data-active={index === searchIndex || undefined}
                tabIndex={-1}
                className="search-hit"
                data-path={hit.path}
                data-selected={selection.includes(hit.path) || undefined}
                onClick={event => onRowClick(event, hit)}
                onKeyDown={event => { if (event.key === 'Enter') { event.stopPropagation(); props.onOpen(hit); } }}
              >
                <div className="search-hit-header">
                  <span className="search-hit-title" title={hit.name}>{label(hit.name)}</span>
                  {typeof hit.matchCount === 'number' && hit.matchCount > 1 && <small className="search-count">{hit.matchCount}{hit.matchCount >= 1000 ? '+' : ''} 处</small>}
                </div>
                {hit.excerpt && <small className="search-excerpt"><Highlighted text={hit.excerpt} hits={hit.hits ?? []} /></small>}
                {hit.parent && <small className="search-location" title={hit.parent}><Folder size="var(--icon-xs)" aria-hidden="true" /><span>{hit.parent.replaceAll('/', ' / ')}</span></small>}
              </div>
            ))}
          </div>
          {!searching && search?.matches.length === 0 && <p className="quiet-tree-note">{paged ? '本页未找到匹配的笔记' : '没有匹配的笔记'}</p>}
          {search?.incomplete && <p className="quiet-tree-note">部分文件未能读取</p>}
          {(props.searchPage > 1 || search?.nextOffset != null) && <nav className="search-pages" aria-label="搜索结果翻页">
            <button type="button" disabled={searching || props.searchPage === 1} onClick={() => props.onSearchPage()}>上一页</button>
            <span>第 {props.searchPage} 页</span>
            <button type="button" disabled={searching || search?.nextOffset == null} onClick={() => props.onSearchPage(search?.nextOffset ?? undefined)}>下一页</button>
          </nav>}
        </> : <>
          <div className="tree-virtual" style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualRows.map(virtual => {
              const row = rows[virtual.index];
              if (!row) return null;
              const style: React.CSSProperties = {
                position: 'absolute', top: 0, left: 0, width: '100%',
                transform: `translateY(${virtual.start}px)`, height: ROW_HEIGHT,
                ['--tree-depth' as string]: row.depth,
              };
              if (isCreating(row)) {
                return <div key={row.key} className="pane-row tree-row is-inline" style={style}>
                  {rowContent(row)}
                </div>;
              }
              const { entry, depth } = row;
              const path = entry.path;
              const sharedRow = shared;
              const activeDropFolder = externalOver ? externalFolder : dropTarget;
              const inDropScope = Boolean(activeDropFolder && path.startsWith(activeDropFolder + '/'));
              return <TreeRow
                key={row.key}
                id={rowId + virtual.index}
                row={row}
                shared={sharedRow}
                className="pane-row tree-row"
                role="treeitem"
                aria-level={depth + 1}
                aria-selected={selection.includes(path)}
                aria-current={selected === path ? 'page' : undefined}
                aria-expanded={entry.kind === 'folder' ? expanded.has(path) : undefined}
                data-folder={entry.kind === 'folder' || undefined}
                data-section={entry.section}
                data-current={selected === path || undefined}
                data-ancestor={entry.kind === 'folder' && selected.startsWith(path + '/') || undefined}
                data-selected={selection.includes(path) || undefined}
                data-folder-selected={showFolderHighlight(entry) || undefined}
                data-focus={focusPath === path || undefined}
                data-drop={dropTarget === path || undefined}
                data-drop-scope={inDropScope || undefined}
                data-dragging={dragging.includes(path) || undefined}
                data-external-drop={externalOver && externalFolder === path || undefined}
                style={style}
                onClick={event => { scrollRef.current?.focus({ preventScroll: true }); onRowClick(event, entry); }}
                onAuxClick={event => {
                  if (event.button === 1 && entry.kind !== 'folder') {
                    event.preventDefault();
                    props.onOpenInNewTab(entry);
                  }
                }}
              >
                {rowContent(row)}
              </TreeRow>;
            })}
          </div>
          <div ref={rootZoneRef} className="tree-root-dropzone" data-active={dropTarget === '' || undefined} />
          {tree.partial && <p className="quiet-tree-note">已显示部分目录</p>}
        </>}
      </nav>
    </TreeContextMenu>
    <button type="button" className="tree-settings" aria-label="知识库设置" title={props.libraryName ? `知识库设置 · ${props.libraryName}` : '知识库设置'} onClick={props.onSettings}>
      <LibraryBig size="var(--icon-md)" aria-hidden="true" />
      <span>{props.libraryName || '知识库设置'}</span>
      <Settings2 size="var(--icon-md)" aria-hidden="true" />
    </button>
    {(dropTarget !== null || externalOver) && (
      <div className="tree-drop-banner" role="status" aria-live="polite">
        <Folder size={13} aria-hidden="true" />
        <span>
          {externalOver
            ? (externalFolder ? `上传到「${externalFolder.split('/').at(-1)}」` : '上传到默认附件目录')
            : (dropTarget ? `移动到「${dropTarget.split('/').at(-1)}」` : '移动到知识库根目录')}
        </span>
      </div>
    )}
  </ResizableSidebar>;
}
