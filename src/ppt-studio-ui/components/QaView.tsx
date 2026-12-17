import { Choice } from '../../shared/Choice';
import { useState, useEffect } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  FileCheck2,
  Image,
  Play,
  RefreshCw,
  Ruler,
  Sparkles,
} from 'lucide-react';
import { reviewCopy } from '../../../packages/ppt-studio/extension/copy-review.mjs';
import { contentSuggestions } from '../../../packages/ppt-studio/extension/page-guide.mjs';
import { reviewDesign } from '../../../packages/ppt-studio/extension/rhythm.mjs';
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
  go: (index: number, panel?: string) => void;
}) {
  const qa = deck.qa?.deckRevision === deck.revision ? deck.qa : null;
  const [page, setPage] = useState(0),
    [zoom, setZoom] = useState(false),
    [working, set] = useState(false);
  const review = qa?.copyReview ?? reviewCopy(deck.slides,deck.outline);
  const checked = review.reduce((n,row)=>n+row.checked,0);
  const unmatched = review.reduce((n,row)=>n+row.missing.length,0);
  const suggestions = [...reviewDesign(deck.slides),...contentSuggestions(deck.slides,deck.style)];
  const missing = deck.slides.flatMap((s, i) =>
    visualPlan(s, deck.style, i)
      .filter((p) => !p.disabled && !p.path && !p.optional)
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
  const copyWarnings = review.some(row=>row.issues.length);
  const statusTone = qa?.passed && !copyWarnings ? 'is-ok' : qa ? 'is-warn' : '';
  return (
    <section className="qa-shell">
      <div className="scroll">
        <div className="flow qa-flow">
          <div className={`qa-hero ${statusTone}`}>
            <div className="qa-hero-main">
              <span className={`qa-hero-icon ${statusTone}`}>
                {qa?.passed && !copyWarnings ? <CheckCircle2 /> : qa ? <AlertTriangle /> : <FileCheck2 />}
              </span>
              <div className="page-head-copy">
                <h1>{!complete ? '阶段预检' : qa?.passed ? (copyWarnings?'排版通过，正文待复核':'排版检查已通过') : qa ? '有项目需要复核' : '构建与交付检查'}</h1>
                <p>
                  当前已成稿 {deck.slides.length} 页 · 规划大纲 {deck.outline.length} 页
                  {deck.pendingGate ? ' · 等待阶段确认' : ''}
                  {missing.length > 0 ? ` · ${missing.length} 张配图待补` : ' · 配图完整'}
                </p>
              </div>
            </div>
            <div className="page-head-actions">
              <button className="secondary" onClick={() => go(0)}>
                <ArrowLeft />
                返回幻灯片
              </button>
              <button className="primary" disabled={busy || !deck.slides.length} onClick={() => run()}>
                {busy ? <RefreshCw className="spin" /> : <Play />}
                {busy ? '正在检查' : qa ? '重新检查' : '构建并检查'}
              </button>
            </div>
          </div>

          <div className="qa-grid">
            <div className="qa-card">
              <div className="qa-card-head">
                <span className="qa-card-title">
                  <Ruler />
                  <b>排版测量</b>
                </span>
                <span className={`qa-badge ${!qa ? '' : qa.measure.passed ? 'is-ok' : qa.measure.available ? 'is-warn' : ''}`}>
                  {!qa ? '未运行' : qa.measure.passed ? '通过' : qa.measure.available ? `${qa.measure.errorCount} 错误` : '已跳过'}
                </span>
              </div>
              <small>
                {!qa
                  ? '定量校验越界、重叠、间距、对齐、字号与图片比例'
                  : qa.measure.available
                    ? `${qa.measure.errorCount} 个错误 · ${qa.measure.warningCount} 个提醒`
                    : '当前环境未安装 python-pptx，跳过定量测量'}
              </small>
            </div>
            <div className="qa-card">
              <div className="qa-card-head">
                <span className="qa-card-title">
                  <FileCheck2 />
                  <b>文案与文件结构</b>
                </span>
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
                <span className="qa-card-title">
                  <Eye />
                  <b>实际断行</b>
                </span>
                <span className={`qa-badge ${visual?.passed ? 'is-ok' : 'is-warn'}`}>
                  {visual?.checked ? visual.passed ? '通过' : '需修正' : '未检查'}
                </span>
              </div>
              <small>
                {visual?.checked
                  ? `已核对 ${visual.matched} / ${visual.total} 处文字 · ${visual.issues?.length || 0} 个问题`
                  : visual?.degradedReason || '本机未检测到 LibreOffice 时使用前端同构预览'}
              </small>
            </div>
          </div>

          <section className="section-card">
            <div className="section-card-head is-static">
              <span className="section-card-title">正文核对</span>
              <small>{qa?.copyReview?'导出版面':'当前草稿'}</small>
            </div>
            <div className="section-card-body qa-issue-list">
              <small>{checked ? '大纲原文匹配 '+(checked-unmatched)+' / '+checked+' 条。仍需核实原意和上下文。' : '大纲未指定必留原文，仅检查常见措辞问题。'}</small>
              {review.flatMap(row=>row.issues.map((message,j)=>
                <button className="issue" key={row.slide+'-'+j} onClick={()=>go(row.slide-1,'文字')}>
                  <b>第 {row.slide} 页</b><span>{message}</span>
                </button>))}
            </div>
          </section>
          {suggestions.length > 0 && (
            <section className="section-card">
              <div className="section-card-head is-static">
                <span className="section-card-title">设计建议</span>
                <small>不影响导出</small>
              </div>
              <div className="section-card-body qa-issue-list">
                {suggestions.map(({slide, message, panel}, i) => (
                  <button key={i} className="issue" onClick={() => go(slide - 1, panel)}>
                    <b>第 {slide} 页</b><span>{message}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {missing.length > 0 && (
            <section className="section-card">
              <div className="section-card-head is-static">
                <Image />
                <span className="section-card-title">{missing.length} 张配图尚未导入</span>
                <small>点击页码可直接打开该页配图面板补图</small>
              </div>
              <div className="section-card-body">
                <div className="row">
                  {missing.map((m) => (
                    <button className="secondary" key={m.file} onClick={() => go(m.i, '配图')}>
                      <span className="tool-dot is-warn" />
                      第 {m.i + 1} 页 · {m.file}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}

          {qa && (
            <>
              {[...qa.structure.textWarnings, ...qa.structure.ooxmlErrors].length > 0 && (
                <section className="section-card">
                  <div className="section-card-head is-static">
                    <span className="section-card-title">文案与结构提醒</span>
                  </div>
                  <div className="section-card-body">
                    <div className="qa-issue-list">
                      {[...qa.structure.textWarnings, ...qa.structure.ooxmlErrors].map((m, i) => (
                        <small key={i}>{m}</small>
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {!!visual?.issues?.length && (
              <section className="section-card">
                <div className="section-card-head is-static"><b>渲染断行与文字核对</b></div>
                <div className="qa-issue-list">
                  {visual.issues.map((issue, i) => (
                    <button className="issue" key={i} onClick={() => go(issue.slide - 1)}>
                      <span className="qa-badge is-warn">第 {issue.slide} 页</span>
                      <b>{issue.shape}</b><span>{issue.message}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            {qa.measure.issues.length > 0 && (
                <section className="section-card">
                  <div className="section-card-head is-static">
                    <span className="section-card-title">排版测量问题（{qa.measure.issues.length}）</span>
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
                      <Sparkles />
                      让 AI 复核并修复
                    </button>
                  </div>
                  <div className="section-card-body">
                    <div className="qa-issue-list">
                      {qa.measure.issues.map((issue, i) => (
                        <button className="issue" key={i} onClick={() => go(Math.max(0, issue.slide - 1))}>
                          <span className={`qa-badge ${issue.severity === 'error' ? 'is-warn' : ''}`}>
                            第 {issue.slide} 页
                          </span>
                          <b>{issue.shape}</b>
                          <span>{issue.message}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {visual?.rendered && (
                <section className="section-card">
                  <div className="section-card-head is-static">
                    <span className="section-card-title">PowerPoint 实际渲染对照</span>
                    <div className="row" style={{ marginLeft: 'auto' }}>
                      <Choice label="检查页码" value={String(idx)}
                        options={visual.pages.map((_, i) => ({ value: String(i), label: `第 ${i + 1} 页` }))}
                        onChange={value => setPage(Number(value))}
                      />
                      <div className="modes">
                        <button aria-pressed={!zoom} onClick={() => setZoom(false)}>
                          整页
                        </button>
                        <button aria-pressed={zoom} onClick={() => setZoom(true)}>
                          四象限
                        </button>
                      </div>
                      <button className="secondary" onClick={() => go(idx)}>
                        修改此页
                      </button>
                    </div>
                  </div>
                  <div className="section-card-body qa-render-grid">
                    {(zoom && visual.quadrants[idx + 1]?.length
                      ? visual.quadrants[idx + 1]
                      : [visual.pages[idx].relPath]
                    ).map((p) => (
                      <RenderImage key={p} deck={deck} path={p} />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>

      <footer className="outline-footer">
        <div className="row">
          {qa && (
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
              <Sparkles />
              让 AI 复核并修复
            </button>
          )}
          <small className="actionbar-meta">
            {qa?.passed ? '✓ 文件与排版检查通过，可导出' : '建议先运行「构建并检查」确认版式与结构无误'}
          </small>
        </div>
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
      </footer>
    </section>
  );
}
