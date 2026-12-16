import { useState } from 'react';
import { buildDefaultStyle } from '../model';
import type { PptSnapshot, SlideEntry } from '../types';
import { SlideCanvas } from './SlideCanvas';

export function TemplateGallery({
  snapshot,
  useTemplate,
  busy,
}: {
  snapshot: PptSnapshot;
  useTemplate: (id: string) => void;
  busy: boolean;
}) {
  const [inside, setInside] = useState(false);
  const cover: SlideEntry = {
    id: 'cover',
    prototype: 'cover',
    slots: { title: '城市漫游计划', subtitle: '从街区到河岸，重新发现日常', eyebrow: 'CITY WALK   /   01' },
  };
  const content: SlideEntry = {
    id: 'content',
    prototype: 'stats',
    slots: snapshot.prototypeMeta.stats.defaultSlots,
  };
  return (
    <section className="template-picker">
      <div className="row spread">
        <h2>从模板开始</h2>
        <div className="row">
          <button aria-pressed={!inside} onClick={() => setInside(false)}>
            封面
          </button>
          <button aria-pressed={inside} onClick={() => setInside(true)}>
            内页
          </button>
        </div>
      </div>
      <div className="template-grid">
        {snapshot.styleFamilies.map((family) => (
          <button
            key={family.id}
            title={'使用' + family.name + '新建文稿'}
            disabled={busy}
            onClick={() => useTemplate(family.id)}
          >
            <SlideCanvas
              deckId="templates"
              style={buildDefaultStyle(snapshot.env.recommendedFont, family.id)}
              slide={inside ? content : cover}
              pageNum={inside ? 2 : 1}
              totalPages={8}
            />
            <span>{family.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
