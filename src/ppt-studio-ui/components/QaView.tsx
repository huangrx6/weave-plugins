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
        <div className="row spread">
          <button onClick={() => go(0)}>
            <ArrowLeft />
            编辑
          </button>
          <button className="primary" disabled={busy} onClick={() => run()}>
            {busy ? <RefreshCw className="spin" /> : <Play />}
            {busy ? '正在检查' : qa ? '重新检查' : '构建并检查'}
          </button>
        </div>
        <h1>{!complete ? '阶段预检' : qa?.passed ? '文件检查通过' : qa ? '有项目需要复核' : '检查交付'}</h1>
        <p>
          {deck.slides.length} 页 · 大纲 {deck.outline.length} 页{deck.pendingGate ? ' · 等待阶段确认' : ''}
        </p>
        {missing.length > 0 && (
          <details open>
            <summary>{missing.length} 张配图尚未导入</summary>
            <p>当前将按无图版排版。需要图片时可返回对应页导入。</p>
            <div className="row">
              {missing.map((m) => (
                <button key={m.file} onClick={() => go(m.i)}>
                  {m.file}
                </button>
              ))}
            </div>
          </details>
        )}
        {qa && (
          <>
            <div className="paper">
              <b>排版测量</b>
              <span>
                {qa.measure.available
                  ? qa.measure.errorCount + ' 个错误 · ' + qa.measure.warningCount + ' 个提醒'
                  : '当前环境不能测量'}
              </span>
              <b>文案与文件结构</b>
              <span>
                {qa.structure.passed ? '已通过' : qa.structure.available ? '请复核' : '缺少 Python 依赖'}
              </span>
              {[...qa.structure.textWarnings, ...qa.structure.ooxmlErrors].map((m, i) => (
                <small key={i}>{m}</small>
              ))}
              <b>真实渲染</b>
              <span>{visual?.rendered ? '已生成，需目视复核' : visual?.degradedReason || '未执行'}</span>
            </div>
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
                  <button aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
                    四象限
                  </button>
                  <button onClick={() => go(idx)}>修改此页</button>
                </div>
                {(zoom && visual.quadrants[idx + 1]?.length
                  ? visual.quadrants[idx + 1]
                  : [visual.pages[idx].relPath]
                ).map((p) => (
                  <RenderImage key={p} deck={deck} path={p} />
                ))}
              </>
            )}
            <button
              onClick={() =>
                dispatchToAi(
                  snapshot.conversationId,
                  '请读取 ' +
                    deck.code +
                    ' 当前质检结果和页面详情，针对实际问题逐页 patch 并复检，保留人工修改。',
                )
              }
            >
              <Sparkles />让 AI 复核
            </button>
          </>
        )}
        <div className="actionbar">
          <button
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
    </section>
  );
}
