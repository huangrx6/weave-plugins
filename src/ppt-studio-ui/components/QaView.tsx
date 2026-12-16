import { useState, useEffect } from 'react';
import { ArrowLeft, Download, Play, RefreshCw, Sparkles } from 'lucide-react';
import { build, report, remainingPages, type EditorDeck, visualPlan } from '../model';
import { dispatchToAi, downloadBase64File, invoke } from '../bridge';
import type { PptSnapshot } from '../types';
function RenderImage({ deck, path }: { deck: EditorDeck; path: string }) {
  const [src, set] = useState('');
  useEffect(() => {
    let mounted = true;
    invoke<{ dataUrl: string }>('getRenderedImage', { deckId: deck.id, relPath: path })
      .then((r) => {
        if (mounted) set(r.dataUrl);
      })
      .catch(report);
    return () => {
      mounted = false;
    };
  }, [deck.id, deck.qa?.runAt, path]);
  return src ? <img className="render" alt="导出文件渲染" src={src} /> : null;
}
export function QaView({
  deck,
  snapshot,
  go,
}: {
  deck: EditorDeck;
  snapshot: PptSnapshot;
  go: (index: number) => void;
}) {
  const qa = deck.qa?.deckRevision === deck.revision ? deck.qa : null;
  const [page, setPage] = useState(0),
    [zoom, setZoom] = useState(false),
    [working, set] = useState(false);
  const missing = deck.slides.flatMap((s, i) =>
    visualPlan(s, deck.style, i)
      .filter((p) => !p.disabled && !p.path)
      .map((p) => ({ i, file: p.file })),
  );
  const busy = snapshot.building || working;
  const complete = !deck.pendingGate && remainingPages(deck) === 0;
  async function run(format?: string) {
    set(true);
    try {
      if (!format) {
        await build(deck);
        return;
      }
      const res = await invoke<{ base64: string; filename: string; mime: string }>(
        'exportFile',
        { deckId: deck.id, format },
        240000,
      );
      downloadBase64File(res.filename, res.mime, res.base64);
    } catch (e) {
      report(e);
    } finally {
      set(false);
    }
  }
  const visual = qa?.visual,
    idx = Math.min(page, Math.max(0, (visual?.pages.length || 1) - 1));
  return (
    <section className="scroll">
      <div className="flow">
        <div className="page-head">
          <div className="page-head-copy">
            <h1>{!complete ? '阶段预检' : qa?.passed ? '文件检查通过' : qa ? '有项目需要复核' : '检查交付'}</h1>
            <p>
              当前 {deck.slides.length} 页 · 大纲 {deck.outline.length} 页{deck.pendingGate ? ' · 等待阶段确认' : ''}
            </p>
          </div>
          <div className="page-head-actions">
            <button className="secondary" onClick={() => go(0)}>
              <ArrowLeft />
              返回编辑
            </button>
            <button className="primary" disabled={busy || !deck.slides.length} onClick={() => run()}>
              {busy ? <RefreshCw className="spin" /> : <Play />}
              {busy ? '正在检查' : qa ? '重新检查' : '构建并检查'}
            </button>
          </div>
        </div>
        {missing.length > 0 && (
          <section className="section-card">
            <div className="section-card-head is-static">
              <span className="section-card-title">{missing.length} 张配图尚未导入</span>
              <small>当前将按无图版排版，可点击下方页码返回补图</small>
            </div>
            <div className="section-card-body">
              <div className="row">
                {missing.map((m) => (
                  <button className="secondary" key={m.file} onClick={() => go(m.i)}>
                    {m.file}
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}
        <div className="qa-grid">
          <div className="qa-card">
            <div className="qa-card-head">
              <b>排版测量</b>
              <span className={`qa-badge ${!qa ? '' : qa.measure.passed ? 'is-ok' : qa.measure.available ? 'is-warn' : ''}`}>
                {!qa ? '未运行' : qa.measure.passed ? '通过' : qa.measure.available ? `${qa.measure.errorCount} 错误` : '已跳过'}
              </span>
            </div>
            <small>
              {!qa
                ? '校验越界、重叠、间距、对齐、字号与图片比例'
                : qa.measure.available
                  ? `${qa.measure.errorCount} 个错误 · ${qa.measure.warningCount} 个提醒`
                  : '当前环境未安装 python-pptx，跳过定量测量'}
            </small>
          </div>
          <div className="qa-card">
            <div className="qa-card-head">
              <b>文案与文件结构</b>
              <span className={`qa-badge ${!qa ? '' : qa.structure.ooxmlPassed ? 'is-ok' : 'is-warn'}`}>
                {!qa ? '未运行' : qa.structure.passed ? '已通过' : qa.structure.ooxmlPassed ? 'OOXML 通过' : '请复核'}
              </span>
            </div>
            <small>
              {!qa
                ? '扫描占位词并校验 PowerPoint OOXML 结构完整性'
                : qa.structure.passed
                  ? '文案占位词与 OOXML 结构检查均已通过'
                  : qa.structure.ooxmlPassed
                    ? 'OOXML 结构完整（未安装 python-pptx，跳过文本扫描）'
                    : '发现需要复核的结构或文案问题'}
            </small>
          </div>
          <div className="qa-card">
            <div className="qa-card-head">
              <b>视觉渲染</b>
              <span className={`qa-badge ${visual?.rendered ? 'is-ok' : ''}`}>
                {visual?.rendered ? '已生成' : '前端预览'}
              </span>
            </div>
            <small>
              {visual?.rendered
                ? `已生成 ${visual.pages.length} 页整页 PNG 与 2× 四象限放大图`
                : visual?.degradedReason || '本机未检测到 LibreOffice 时使用前端同构预览'}
            </small>
          </div>
        </div>
        {qa && (
          <>
            {[...qa.structure.textWarnings, ...qa.structure.ooxmlErrors].length > 0 && (
              <div className="paper">
                {[...qa.structure.textWarnings, ...qa.structure.ooxmlErrors].map((m, i) => (
                  <small key={i}>{m}</small>
                ))}
              </div>
            )}
            {qa.measure.issues.map((issue, i) => (
              <button className="issue" key={i} onClick={() => go(Math.max(0, issue.slide - 1))}>
                第 {issue.slide} 页 · {issue.shape}　{issue.message}
              </button>
            ))}
            {visual?.rendered && (
              <>
                <div className="row">
                  <select aria-label="检查页码" value={idx} onChange={(e) => setPage(+e.target.value)}>
                    {visual.pages.map((p, i) => (
                      <option key={i} value={i}>
                        第 {i + 1} 页
                      </option>
                    ))}
                  </select>
                  <button className="secondary" aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
                    四象限
                  </button>
                  <button className="secondary" onClick={() => go(idx)}>修改此页</button>
                </div>
                {(zoom && visual.quadrants[idx + 1]?.length
                  ? visual.quadrants[idx + 1]
                  : [visual.pages[idx].relPath]
                ).map((p) => (
                  <RenderImage key={p} deck={deck} path={p} />
                ))}
              </>
            )}
            <div>
              <button
                className="accent-btn"
                onClick={() =>
                  dispatchToAi(
                    snapshot.conversationId,
                    '请读取 ' +
                      deck.code +
                      ' 当前质检结果和页面详情，针对实际问题逐页 patch 并复检，保留人工修改。',
                  )
                }
              >
                <Sparkles />让 AI 复核并修复
              </button>
            </div>
          </>
        )}
        <div className="actionbar spread">
          <small className="actionbar-meta">
            {qa?.passed ? '检查通过，可直接导出交付文件' : '建议先运行「构建并检查」确认版式无误'}
          </small>
          <div className="row">
            <button
              className="secondary"
              disabled={busy || !snapshot.env.sofficeAvailable || !snapshot.env.pdftoppmAvailable}
              onClick={() => run('pdf')}
            >
              导出 PDF
            </button>
            <button className="primary" disabled={busy || !deck.slides.length} onClick={() => run('pptx')}>
              <Download />
              {complete && qa?.passed ? '导出 PowerPoint' : '导出 PPTX 草稿'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
