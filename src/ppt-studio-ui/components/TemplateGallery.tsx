import { Choice } from '../../shared/Choice';
import { galleryPage, interiorOptions } from '../../../packages/ppt-studio/extension/gallery.mjs';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { buildDefaultStyle } from '../model';
import type { PptSnapshot, SlideEntry } from '../types';
import { SlideCanvas } from './SlideCanvas';

export function TemplateGallery({
  visible,
  setVisible,
  snapshot,
  useTemplate,
  busy,
}: {
  visible: boolean;
  setVisible: (show: boolean) => void;
  snapshot: PptSnapshot;
  useTemplate: (id: string) => void;
  busy: boolean;
}) {
  const [inside, setInside] = useState(false);
  const [expanded, setExpanded] = useState(!snapshot.decks.length);
  const featured = ['business', 'warm-editorial', 'dark-tech', 'anime', 'sketch'];
  const rank = (id: string) => (featured.includes(id) ? featured.indexOf(id) : featured.length);
  const families = [...snapshot.styleFamilies].sort((a, b) => rank(a.id) - rank(b.id));
  const cover: SlideEntry = {
    id: 'cover',
    prototype: 'cover',
    slots: { title: '城市漫游计划', subtitle: '从街区到河岸，重新发现日常', eyebrow: 'CITY WALK   /   01' },
  };
  const [mode, setMode] = useState('featured');
  return (
    <section className="template-picker">
      <div className="row spread">
        <h2>
          <button aria-expanded={visible} onClick={() => setVisible(!visible)}>
            从模板开始 {visible ? <ChevronDown /> : <ChevronRight />}
          </button>
        </h2>
        {visible && (
          <div className="row template-controls">
            {inside && (
              <Choice compact label="内页类型" options={interiorOptions} value={mode} onChange={setMode} />
            )}
            <div className="library-switch" role="group" aria-label="模板预览">
              <button aria-pressed={!inside} onClick={() => setInside(false)}>
                封面
              </button>
              <button aria-pressed={inside} onClick={() => setInside(true)}>
                内页
              </button>
            </div>
            <button className="template-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? '收起' : '全部模板'}
              {expanded ? <ChevronUp /> : <ChevronDown />}
            </button>
          </div>
        )}
      </div>
      {visible && (
        <div className="template-grid" data-expanded={expanded}>
          {families.map((family) => (
            <button
              key={family.id}
              title={'使用' + family.name + '新建文稿'}
              disabled={busy}
              onClick={() => useTemplate(family.id)}
            >
              <SlideCanvas
                deckId="templates"
                style={buildDefaultStyle(snapshot.env.recommendedFont, family.id)}
                slide={inside ? (galleryPage(family.id, mode) as SlideEntry) : family.id==='enterprise'?{
                  ...cover,slots:{...cover.slots,eyebrow:'周末导览',rows:[['09:00','老街集合'],['10:30','沿河漫步'],['12:00','码头午餐']]}
                }:cover}
                pageNum={inside ? 2 : 1}
                totalPages={8}
              />
              <span>{family.name}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
