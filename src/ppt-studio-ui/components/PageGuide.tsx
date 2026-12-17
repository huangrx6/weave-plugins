import {
  allowsBackdrop,
  allowsPhoto,
  allowsInset,
  pageGuide,
} from '../../../packages/ppt-studio/extension/page-guide.mjs';
import type { SlideEntry, StyleSpec } from '../types';

export function PageGuide({
  slide,
  style,
  patch,
  open,
}: {
  slide: SlideEntry;
  style: StyleSpec;
  patch: (next: SlideEntry) => void;
  open: (panel: string) => void;
}) {
  const s = slide.slots;
  const guide = pageGuide(slide, style);
  const one = !(s.visuals?.length > 1);
  const photo = one && allowsPhoto(slide.prototype) && !s.visuals?.[0]?.sourceOnly;
  const inset = one && allowsInset(slide.prototype);
  const art = s.image || s.visuals?.length || s.imagePrompt || s.visualSubject;
  function apply(changes: Record<string, any>) {
    patch({ ...slide, slots: { ...s, ...changes } });
  }
  const background = s.backdrop || 'auto';
  const options = { auto: '主题', solid: '纯色', gradient: '渐变', ...(photo ? { photo: '背景图' } : {}) };
  function prepare() {
    return {
      ...(!art ? { visuals: [{ id: 'image-1', subject: '', sourceOnly: guide.medium === 'proof' }] } : {}),
      ...(s.variant === 'plain' ? { variant: 'auto' } : {}),
    };
  }
  return (
    <section className="page-guide">
      <header>
        <strong>{guide.label}</strong>
        <span>
          {guide.role} · {guide.density}
        </span>
      </header>
      <p>{guide.advice}</p>
      {guide.issues.map((issue) => (
        <p key={issue} className="guide-warning">
          {issue}
        </p>
      ))}
      {allowsBackdrop(slide.prototype) && (
        <>
          <div className="guide-options" role="group" aria-label="本页背景">
            {Object.entries(options).map(([k, name]) => (
              <button
                key={k}
                type="button"
                aria-pressed={background === k}
                onClick={() =>
                  apply({ backdrop: k, ...(k === 'photo' ? { ...prepare(), imageUse: 'auto' } : {}) })
                }
              >
                {name}
              </button>
            ))}
          </div>
          <small>
            {background === 'photo' ? '画面铺满，文字侧自动淡出。请在配图中核对主体位置。' : guide.background}
          </small>
        </>
      )}
      {inset && background !== 'photo' && (
        <div className="guide-options" role="group" aria-label="配图比例">
          {art && (
            <button
              aria-pressed={s.imageUse !== 'inset' && s.variant !== 'plain'}
              onClick={() => apply({ ...prepare(), imageUse: 'auto' })}
            >
              侧图
            </button>
          )}
          <button
            aria-pressed={s.imageUse === 'inset' && s.variant !== 'plain'}
            onClick={() => apply({ ...prepare(), imageUse: 'inset' })}
          >
            {art ? '局部小图' : '添加局部小图'}
          </button>
          {art && (
            <button aria-pressed={s.variant === 'plain'} onClick={() => apply({ variant: 'plain' })}>
              无图
            </button>
          )}
        </div>
      )}
      {allowsInset(slide.prototype) && (
        <button className="guide-link" onClick={() => open('配图')}>
          {art ? '查看素材与构图' : '设置配图'} →
        </button>
      )}
    </section>
  );
}
