import { useRef, useState, type PointerEvent } from 'react';
import type { SlideEntry } from '../types';

type Bounds = { x: number; y: number; w: number; h: number };
type Item = { type: string; data: unknown; options: Bounds & { objectName: string; fontSize?: number } };
const clamp = (x: number, max: number) => Math.max(0, Math.min(x, max));
const width = 1280 / 96,
  height = 720 / 96;
export type DirectEdit = {
  apply: (slide: SlideEntry) => void;
  suggest: (target: string) => void;
};

// Update the source field when a visible string corresponds to exactly one
// editable slot. Computed labels keep their override on this layout only.
function updateText(slots: SlideEntry['slots'], before: string, after: string) {
  const found: Array<() => void> = [];
  function visit(obj: any) {
    for (const [key, value] of Object.entries(obj)) {
      if (
        ['geometry', 'rhythm', 'flow', 'canvasEdits', 'visuals', 'image', 'variant', 'imageSide', 'id', 'icon', 'locked', 'path'].includes(
          key,
        )
      )
        continue;
      if (typeof value === 'string' && value.trim() === before)
        found.push(() => {
          obj[key] = after;
        });
      else if (value && typeof value === 'object') visit(value);
    }
  }
  visit(slots);
  if (found.length !== 1) return false;
  found[0]();
  return true;
}

export function CanvasHandles({
  elements,
  slide,
  layout,
  scale,
  edit,
}: {
  elements: Item[];
  slide: SlideEntry;
  layout: string;
  scale: number;
  edit: DirectEdit;
}) {
  const [selected, select] = useState('');
  const [typing, type] = useState('');
  const [temp, move] = useState<Bounds>();
  const drag = useRef<{ x: number; y: number; resize: boolean; box: Bounds } | undefined>(undefined);
  function commit(item: Item, patch: Partial<Bounds> & { text?: string }) {
    const slots = structuredClone(slide.slots);
    const name = item.options.objectName;
    const overrides = slots.canvasEdits?.layout === layout ? slots.canvasEdits.items : {};
    const changes = { ...overrides[name], ...patch };
    if (patch.text && typeof item.data === 'string') {
      if (updateText(slots, item.data, patch.text)) {
        delete changes.text;
        delete changes.from;
      } else changes.from = overrides[name]?.from ?? item.data;
    }
    slots.canvasEdits = { layout, items: { ...overrides, [name]: changes } };
    edit.apply({ ...slide, slots });
  }
  return (
    <div
      className="handle-layer"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) select('');
      }}
    >
      {elements.map((item, i) => {
        const { objectName: name, x, y, w, h, fontSize } = item.options;
        if (!name || item.type === 'shape' || !(w > 0 && h > 0)) return null;
        const active = selected === name;
        const box = (active && temp) || { x, y, w, h };
        const text = typeof item.data === 'string' ? item.data : '';
        const editing = typing === name;
        function start(e: PointerEvent<HTMLDivElement>) {
          if (e.button !== 0 || editing || typing || (e.target as HTMLElement).closest('button')) return;
          select(name);
          drag.current = {
            x: e.clientX,
            y: e.clientY,
            resize: (e.target as HTMLElement).classList.contains('resize-handle'),
            box: { x, y, w, h },
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }
        return (
          <div
            key={name + i}
            className={'edit-object' + (active ? ' selected' : '')}
            data-object={name}
            title={text ? '双击编辑文字，拖动调整位置' : '拖动调整位置'}
            style={{
              left: box.x * 96,
              top: box.y * 96,
              width: box.w * 96,
              height: box.h * 96,
              outlineWidth: 1.4 / scale,
            }}
            onPointerDown={start}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
              const dx = (e.clientX - d.x) / scale / 96,
                dy = (e.clientY - d.y) / scale / 96;
              if (Math.abs(dx) + Math.abs(dy) < 0.035 && !temp) return;
              move(
                d.resize
                  ? {
                      x,
                      y,
                      w: clamp(Math.max(0.24, d.box.w + dx), width - x),
                      h: clamp(Math.max(0.16, d.box.h + dy), height - y),
                    }
                  : { x: clamp(d.box.x + dx, width - w), y: clamp(d.box.y + dy, height - h), w, h },
              );
            }}
            onPointerCancel={() => {
              drag.current = undefined;
              move(undefined);
            }}
            onPointerUp={() => {
              if (drag.current && temp) commit(item, temp);
              drag.current = undefined;
              move(undefined);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (text) type(name);
            }}
          >
            {active && !editing && (
              <>
                <i className="resize-handle" style={{ transform: 'scale(' + 1 / scale + ')' }} />
                <button
                  className="object-ai"
                  style={{
                    [y > 0.65 ? 'bottom' : 'top']: '100%',
                    [x > width / 2 ? 'right' : 'left']: 0,
                    transformOrigin: (x > width / 2 ? 'right' : 'left') + ' ' + (y > 0.65 ? 'bottom' : 'top'),
                    transform: 'scale(' + 1 / scale + ')',
                  }}
                  onClick={() => edit.suggest(name + (text ? '「' + text.slice(0, 140) + '」' : ''))}
                >
                  AI 修改
                </button>
              </>
            )}
            {editing && (
              <textarea
                autoFocus
                aria-label="直接编辑文字"
                defaultValue={text}
                maxLength={2000}
                style={{ fontSize: Math.max(13 / scale, ((fontSize || 16) * 4) / 3) }}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return;
                  if (e.key === 'Escape') {
                    e.currentTarget.value = text;
                    type('');
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                }}
                onBlur={(e) => {
                  const value = e.currentTarget.value.trim();
                  type('');
                  if (value && value !== text) commit(item, { text: value });
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
