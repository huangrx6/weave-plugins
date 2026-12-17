import { CanvasHandles, type DirectEdit } from './CanvasHandles';
import { compileSlide } from '../model';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Code2,
  Coins,
  Compass,
  Database,
  Flag,
  Globe,
  Handshake,
  Layers,
  Lightbulb,
  PieChart,
  Rocket,
  Settings,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  TrendingUp,
  Trophy,
  Users,
  Zap,
} from 'lucide-react';
import { invoke } from '../bridge';
import type { MeasureIssue, SlideEntry, StyleSpec } from '../types';

const PPI = 96; // 13.3333 * 96 = 1280, 7.5 * 96 = 720
const BASE_W = 1280;
const BASE_H = 720;

const inPx = (inches: number) => inches * PPI;
const ptPx = (pt: number) => pt * (4 / 3);

function textOnHex(hexColor: string) {
  const clean = String(hexColor || '').replace(/^#/, '');
  const n = parseInt(clean, 16);
  if (Number.isNaN(n)) return '#FFFFFF';
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.32 ? '#0F172A' : '#FFFFFF';
}

function resolveLucideIcon(spec?: string) {
  const key =
    String(spec || '')
      .split('/')
      .pop()
      ?.toLowerCase() || '';
  if (key.includes('chartline') || key.includes('trend')) return TrendingUp;
  if (key.includes('chartbar') || key.includes('bar')) return BarChart3;
  if (key.includes('chartpie') || key.includes('pie')) return PieChart;
  if (key.includes('database') || key.includes('data')) return Database;
  if (key.includes('rocket')) return Rocket;
  if (key.includes('user') || key.includes('team')) return Users;
  if (key.includes('flag')) return Flag;
  if (key.includes('bullseye') || key.includes('target')) return Target;
  if (key.includes('check')) return CheckCircle2;
  if (key.includes('shield')) return ShieldCheck;
  if (key.includes('cog') || key.includes('gear')) return Settings;
  if (key.includes('layer')) return Layers;
  if (key.includes('bolt') || key.includes('zap')) return Zap;
  if (key.includes('clock')) return Clock;
  if (key.includes('bulb')) return Lightbulb;
  if (key.includes('compass')) return Compass;
  if (key.includes('globe')) return Globe;
  if (key.includes('trophy')) return Trophy;
  if (key.includes('code')) return Code2;
  if (key.includes('coin')) return Coins;
  if (key.includes('handshake')) return Handshake;
  if (key.includes('exclamation') || key.includes('warn')) return AlertTriangle;
  if (key.includes('star')) return Star;
  return Sparkles;
}

import { cssBackdrop } from '../../../packages/ppt-studio/extension/backdrop.mjs';
const assetCache = new Map<string, string>();
const pendingAssets = new Map<string, Promise<{ dataUrl: string | null }>>();

function useDeckImage(deckId: string | undefined, assetRef: string | undefined) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!assetRef) {
      setSrc(null);
      return;
    }
    if (assetRef.startsWith('data:image/')) {
      setSrc(assetRef);
      return;
    }
    if (!deckId) {
      setSrc(null);
      return;
    }
    const key = assetRef.startsWith('theme:') ? assetRef : `${deckId}::${assetRef}`;
    if (assetCache.has(key)) {
      setSrc(assetCache.get(key)!);
      return;
    }
    let alive = true;
    let request = pendingAssets.get(key);
    if (!request) {
      request = invoke<{ dataUrl: string | null }>('getAssetDataUrl', {
        deckId,
        assetPath: assetRef,
      }).finally(() => pendingAssets.delete(key));
      pendingAssets.set(key, request);
    }
    request
      .then((res) => {
        if (!alive) return;
        if (res?.dataUrl) {
          if (!assetCache.has(key) && assetCache.size >= 24)
            assetCache.delete(assetCache.keys().next().value!);
          assetCache.set(key, res.dataUrl);
          setSrc(res.dataUrl);
        } else {
          setSrc(null);
        }
      })
      .catch(() => {
        if (alive) setSrc(null);
      });
    return () => {
      alive = false;
    };
  }, [deckId, assetRef]);
  return src;
}

function SvgChart({
  slots,
  colors,
  width,
  height,
  fontBody,
  palette,
}: {
  palette: string[];
  slots: Record<string, any>;
  colors: {
    primary: string;
    secondary: string;
    accent: string;
    muted: string;
    text: string;
    border: string;
    bg: string;
  };
  width: number;
  height: number;
  fontBody: string;
}) {
  const chartType = slots.chartType || 'col';
  const categories: string[] = Array.isArray(slots.categories) ? slots.categories : [];
  const series: Array<{ name: string; values: number[] }> = Array.isArray(slots.series) ? slots.series : [];
  const stacked = Boolean(slots.stacked);

  if (categories.length === 0 || series.length === 0) {
    return (
      <div
        style={{
          width,
          height,
          display: 'grid',
          placeItems: 'center',
          color: colors.muted,
          fontFamily: fontBody,
          fontSize: 18,
        }}
      >
        暂无图表数据
      </div>
    );
  }

  const showLegend = series.length > 1 || chartType === 'pie' || chartType === 'doughnut';
  const legendH = showLegend ? 42 : 12;

  if (chartType === 'pie' || chartType === 'doughnut') {
    const vals = (series[0]?.values || []).map((v) => Math.max(0, Number(v) || 0));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const cx = width / 2;
    const cy = (height - legendH) / 2;
    const outerR = Math.min(width, height - legendH) * 0.37;
    const innerR = chartType === 'doughnut' ? outerR * 0.54 : 0;
    let angle = -Math.PI / 2;
    const slices = vals.map((val, idx) => {
      const span = (val / total) * Math.PI * 2;
      const start = angle;
      const end = angle + span;
      angle = end;
      const mid = (start + end) / 2;
      const large = span > Math.PI ? 1 : 0;
      const x1 = cx + Math.cos(start) * outerR;
      const y1 = cy + Math.sin(start) * outerR;
      const x2 = cx + Math.cos(end) * outerR;
      const y2 = cy + Math.sin(end) * outerR;
      const d =
        innerR > 0
          ? [
              `M ${x1} ${y1}`,
              `A ${outerR} ${outerR} 0 ${large} 1 ${x2} ${y2}`,
              `L ${cx + Math.cos(end) * innerR} ${cy + Math.sin(end) * innerR}`,
              `A ${innerR} ${innerR} 0 ${large} 0 ${cx + Math.cos(start) * innerR} ${cy + Math.sin(start) * innerR}`,
              'Z',
            ].join(' ')
          : `M ${cx} ${cy} L ${x1} ${y1} A ${outerR} ${outerR} 0 ${large} 1 ${x2} ${y2} Z`;
      const lx = cx + Math.cos(mid) * (outerR + 22);
      const ly = cy + Math.sin(mid) * (outerR + 22);
      return { d, color: palette[idx % palette.length], val, label: categories[idx] || '', lx, ly };
    });

    return (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ fontFamily: fontBody }}>
        {slices.map((sl, idx) => (
          <g key={idx}>
            <path d={sl.d} fill={sl.color} stroke={colors.bg} strokeWidth={2} />
            <text
              x={sl.lx}
              y={sl.ly}
              textAnchor="middle"
              dominantBaseline="middle"
              fill={colors.text}
              fontSize={14}
              fontWeight={600}
            >
              {sl.val}
            </text>
          </g>
        ))}
        {showLegend && (
          <g transform={`translate(0, ${height - 26})`}>
            {categories.map((cat, idx) => {
              const step = width / Math.max(1, categories.length);
              const x = idx * step + step * 0.2;
              return (
                <g key={idx} transform={`translate(${x}, 0)`}>
                  <rect x={0} y={-8} width={12} height={12} rx={2} fill={palette[idx % palette.length]} />
                  <text x={18} y={2} fill={colors.text} fontSize={14}>
                    {cat}
                  </text>
                </g>
              );
            })}
          </g>
        )}
      </svg>
    );
  }

  const padL = chartType === 'bar' ? 92 : 56;
  const padR = 28;
  const padT = 30;
  const padB = showLegend ? 72 : 42;
  const plotW = Math.max(80, width - padL - padR);
  const plotH = Math.max(80, height - padT - padB);

  let maxVal = 1;
  if (stacked && (chartType === 'col' || chartType === 'bar')) {
    categories.forEach((_, cIdx) => {
      const sum = series.reduce((acc, s) => acc + Math.max(0, Number(s.values?.[cIdx]) || 0), 0);
      maxVal = Math.max(maxVal, sum);
    });
  } else {
    series.forEach((s) =>
      (s.values || []).forEach((v) => {
        maxVal = Math.max(maxVal, Number(v) || 0);
      }),
    );
  }
  maxVal = Math.ceil(maxVal * 1.15 * 10) / 10 || 1;
  const ticks = 4;

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ fontFamily: fontBody }}>
      {/* Grid lines */}
      {chartType !== 'bar' &&
        Array.from({ length: ticks + 1 }, (_, i) => {
          const y = padT + plotH - (plotH * i) / ticks;
          const val = Math.round(((maxVal * i) / ticks) * 10) / 10;
          return (
            <g key={i}>
              <line x1={padL} y1={y} x2={padL + plotW} y2={y} stroke={colors.border} strokeWidth={1} />
              <text x={padL - 10} y={y + 4} textAnchor="end" fill={colors.muted} fontSize={13}>
                {val}
              </text>
            </g>
          );
        })}

      {/* Column chart */}
      {chartType === 'col' &&
        categories.map((cat, cIdx) => {
          const groupW = plotW / categories.length;
          const innerW = groupW * 0.66;
          const groupX = padL + cIdx * groupW + (groupW - innerW) / 2;
          let accY = padT + plotH;
          return (
            <g key={cIdx}>
              {series.map((s, sIdx) => {
                const v = Math.max(0, Number(s.values?.[cIdx]) || 0);
                const h = (v / maxVal) * plotH;
                const bw = stacked ? innerW : (innerW / series.length) * 0.86;
                const x = stacked ? groupX : groupX + sIdx * (innerW / series.length);
                const y = stacked ? accY - h : padT + plotH - h;
                if (stacked) accY = y;
                return (
                  <g key={sIdx}>
                    <rect
                      x={x}
                      y={y}
                      width={bw}
                      height={Math.max(2, h)}
                      rx={3}
                      fill={palette[sIdx % palette.length]}
                    />
                    <text
                      x={x + bw / 2}
                      y={stacked ? y + h / 2 + 5 : y - 7}
                      textAnchor="middle"
                      fill={stacked ? textOnHex(palette[sIdx % palette.length]) : colors.text}
                      fontSize={13}
                      fontWeight={600}
                    >
                      {v}
                    </text>
                  </g>
                );
              })}
              <text
                x={padL + cIdx * groupW + groupW / 2}
                y={padT + plotH + 22}
                textAnchor="middle"
                fill={colors.text}
                fontSize={14}
              >
                {cat}
              </text>
            </g>
          );
        })}

      {/* Horizontal bar chart */}
      {chartType === 'bar' &&
        categories.map((cat, cIdx) => {
          const rowH = plotH / categories.length;
          const innerH = rowH * 0.66;
          const rowY = padT + cIdx * rowH + (rowH - innerH) / 2;
          let accX = padL;
          return (
            <g key={cIdx}>
              <text
                x={padL - 10}
                y={padT + cIdx * rowH + rowH / 2 + 5}
                textAnchor="end"
                fill={colors.text}
                fontSize={14}
              >
                {cat}
              </text>
              {series.map((s, sIdx) => {
                const v = Math.max(0, Number(s.values?.[cIdx]) || 0);
                const w = (v / maxVal) * plotW;
                const bh = stacked ? innerH : (innerH / series.length) * 0.84;
                const y = stacked ? rowY : rowY + sIdx * (innerH / series.length);
                const x = stacked ? accX : padL;
                if (stacked) accX += w;
                return (
                  <g key={sIdx}>
                    <rect
                      x={x}
                      y={y}
                      width={Math.max(2, w)}
                      height={bh}
                      rx={3}
                      fill={palette[sIdx % palette.length]}
                    />
                    <text
                      x={stacked ? x + w / 2 : x + w + 8}
                      y={y + bh / 2 + 5}
                      textAnchor={stacked ? 'middle' : 'start'}
                      fill={stacked ? textOnHex(palette[sIdx % palette.length]) : colors.text}
                      fontSize={13}
                      fontWeight={600}
                    >
                      {v}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        })}

      {/* Line chart */}
      {chartType === 'line' && (
        <g>
          {series.map((s, sIdx) => {
            const pts = categories.map((_, cIdx) => {
              const x = padL + (cIdx + 0.5) * (plotW / categories.length);
              const v = Number(s.values?.[cIdx]) || 0;
              const y = padT + plotH - (v / maxVal) * plotH;
              return { x, y, v };
            });
            const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
            const color = palette[sIdx % palette.length];
            return (
              <g key={sIdx}>
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={3.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {pts.map((p, i) => (
                  <g key={i}>
                    <circle cx={p.x} cy={p.y} r={5} fill={colors.bg} stroke={color} strokeWidth={3} />
                    <text
                      x={p.x}
                      y={p.y - 12}
                      textAnchor="middle"
                      fill={colors.text}
                      fontSize={13}
                      fontWeight={600}
                    >
                      {p.v}
                    </text>
                  </g>
                ))}
              </g>
            );
          })}
          {categories.map((cat, cIdx) => (
            <text
              key={cIdx}
              x={padL + (cIdx + 0.5) * (plotW / categories.length)}
              y={padT + plotH + 22}
              textAnchor="middle"
              fill={colors.text}
              fontSize={14}
            >
              {cat}
            </text>
          ))}
        </g>
      )}

      {/* Legend */}
      {showLegend && (
        <g transform={`translate(${padL}, ${height - 20})`}>
          {series.map((s, idx) => (
            <g key={idx} transform={`translate(${idx * 140}, 0)`}>
              <rect x={0} y={-10} width={14} height={14} rx={3} fill={palette[idx % palette.length]} />
              <text x={20} y={2} fill={colors.text} fontSize={14}>
                {s.name}
              </text>
            </g>
          ))}
        </g>
      )}
    </svg>
  );
}

export function SlideCanvas({
  slide,
  style,
  pageNum,
  totalPages,
  deckId,
  qaIssues,
  showQaOverlay = false,
  onClick,
  previewFrames = false,
  directEdit,
  className = '',
}: {
  slide: SlideEntry;
  style: StyleSpec;
  pageNum: number;
  totalPages: number;
  deckId?: string;
  qaIssues?: MeasureIssue[];
  showQaOverlay?: boolean;
  onClick?: () => void;
  previewFrames?: boolean;
  directEdit?: DirectEdit;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setScale(w / BASE_W);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const networks=(slide.slots.blocks || []).filter((b:any)=>b.kind==='network' && b.geometry?.key!==JSON.stringify(b.rows));
  const pending=JSON.stringify(networks.map((b:any)=>b.rows));
  const [routes,setRoutes]=useState<Record<string,unknown>>({});
  useEffect(()=>{
    if(pending==='[]')return;
    let current=true;
    const timer=window.setTimeout(()=>{
      Promise.all(JSON.parse(pending).map(async(rows:string[][])=>[JSON.stringify(rows),await invoke('previewNetwork',{rows})]))
        .then(entries=>{if(current)setRoutes(Object.fromEntries(entries))})
        .catch(()=>{ /* A partial row remains an editable draft until validation succeeds. */ });
    },200);
    return ()=>{ current=false;window.clearTimeout(timer); };
  },[pending]);
  const plan = useMemo(() => {
    try {
      const page=pending==='[]'?slide:{...slide,slots:{...slide.slots,blocks:slide.slots.blocks.map((b:any)=>
          b.kind==='network'?{...b,geometry:routes[JSON.stringify(b.rows)]||b.geometry}:b)}};
      return compileSlide(page, style, pageNum, totalPages, previewFrames);
    } catch {
      return null;
    }
  }, [slide, style, pageNum, totalPages, previewFrames, pending, routes]);
  return (
    <div className={'slide-canvas ' + className} ref={hostRef} onClick={onClick}>
      {plan ? (
        <div
          className="slide-sheet"
          style={{
            width: BASE_W,
            height: BASE_H,
            transform: 'scale(' + scale + ')',
            background: cssBackdrop(plan.background.stops) || '#' + plan.background.color,
          }}
        >
          {plan.background.photo && <div style={{position:'absolute',inset:0}}>
            {plan.background.photo.path ? <Photo path={plan.background.photo.path} deckId={deckId} cover/> :
              <div style={{background:'#'+style.colors.surface, height:'100%', display:'grid',placeItems:'center',paddingLeft:plan.background.photo.left?0:'52%',paddingRight:plan.background.photo.left?'52%':0,fontSize:24,color:'#'+style.colors.muted}}>16:9 · 背景图</div>}
            <div style={{position:'absolute',inset:0,background:cssBackdrop(plan.background.stops)}}/>
          </div>}
          {plan.artwork && (
            <div style={{ position: 'absolute', inset: 0 }}>
              <Photo key={plan.artwork} path={'theme:' + plan.artwork} deckId={deckId} />
            </div>
          )}
          {plan.elements.map((element: any, k: number) => (
            <Element key={k} element={element} deckId={deckId} slide={slide} style={style} />
          ))}
          {directEdit && <CanvasHandles key={slide.id} elements={plan.elements} layout={plan.layout} scale={scale} slide={slide} edit={directEdit}/>}
          {showQaOverlay &&
            qaIssues?.map(
              (issue, i) =>
                issue.bbox && (
                  <div key={'q' + i} style={{ ...geometry(issue.bbox), outline: '3px solid #ea422d' }} />
                ),
            )}
        </div>
      ) : (
        <small>本页内容需要修正</small>
      )}
    </div>
  );
}
function geometry(b: any) {
  return {
    position: 'absolute' as const,
    left: inPx(b.x),
    top: inPx(b.y),
    width: inPx(b.w),
    height: inPx(b.h),
  };
}
function Photo({ path, deckId, cover }: { path: string; deckId?: string; cover?:boolean }) {
  const src = useDeckImage(deckId, path);
  return src ? (
    <img alt="" src={src} style={{ width: '100%', height: '100%', objectFit: cover?'cover':'contain' }} />
  ) : null;
}
function Element({
  element,
  deckId,
  style,
  slide,
}: {
  element: any;
  deckId?: string;
  style: StyleSpec;
  slide: SlideEntry;
}) {
  const { options: o, data, type, kind } = element,
    b = geometry(o);
  if (type === 'shape')
    return (
      <div
        style={{
          ...b,
          background: '#' + o.fill.color,
          transform: o.rotate ? 'rotate(' + o.rotate + 'deg)' : undefined,
          border: ptPx(o.line.width) + 'px solid #' + o.line.color,
          clipPath: kind === 'custGeom' ? 'polygon(' + o.points.filter((p: any) => !p.close).map((p: any) => (100 * p.x/o.w)+'% '+(100 * p.y/o.h)+'%').join(',') + ')' : kind === 'chevron' ? 'polygon(0 0, calc(100% - min(25%, 0.19in)) 0, 100% 50%, calc(100% - min(25%, 0.19in)) 100%, 0 100%, min(25%, 0.19in) 50%)' : undefined,
          borderRadius: kind === 'ellipse' ? '50%' : inPx(o.rectRadius || 0),
        }}
      />
    );
  if (type === 'image') {
    if (!o.path)
      return (
        <div
          className="empty-frame"
          style={{
            ...b,
            backgroundColor: '#' + style.colors.surface,
            color: '#' + style.colors.muted,
            outlineColor: '#' + style.colors.border,
          }}
        >
          {o.frameLabel}
        </div>
      );
    const [iconSpec, iconHex] = o.path.split('::');
    const Icon = resolveLucideIcon(iconSpec);
    return (
      <div
        style={{
          ...b,
          borderRadius: o.borderRadius ? inPx(o.borderRadius) : undefined,
          overflow: o.borderRadius ? 'hidden' : undefined,
          boxShadow: o.shadow ? '0 18px 42px rgba(0,0,0,0.22), 0 0 0 1px rgba(255,255,255,0.12)' : undefined,
        }}
      >
        {o.path.startsWith('icon:') ? (
          <Icon style={{ width: b.width, height: b.height, color: '#' + (iconHex || 'FFFFFF') }} />
        ) : (
          <Photo key={o.path} path={o.path} deckId={deckId} />
        )}
      </div>
    );
  }
  if (type === 'chart') {
    const colors: any = Object.fromEntries(Object.entries(style.colors).map(([k, v]) => [k, '#' + v]));
    return (
      <div style={b}>
        <SvgChart
          slots={slide.slots}
          palette={o.chartColors.map((hex: string) => '#' + hex)}
          colors={colors}
          width={b.width}
          height={b.height}
          fontBody={style.fonts.body}
        />
      </div>
    );
  }
  if (type === 'table')
    return (
      <table style={{ ...b, tableLayout: 'fixed', borderCollapse: 'collapse' }}>
        {o.colW && <colgroup>{o.colW.map((w: number, i: number) => (
          <col key={i} style={{ width: (100 * w / o.w) + '%' }} />
        ))}</colgroup>}
        <tbody>
          {data.map((row: any[], i: number) => (
            <tr key={i}>
              {row.map(({ text, options: c }, j) => (
                <td
                  key={j}
                  style={{
                    background: '#' + c.fill.color,
                    color: '#' + c.color,
                    fontFamily: c.fontFace,
                    fontSize: ptPx(c.fontSize),
                    fontWeight: c.bold ? 700 : 400,
                    border: '1px solid #' + style.colors.border,
                    padding: o.colW ? '2px 11px' : '5px 9px',
                    height: o.colW ? inPx(o.rowH) : undefined,
                    textAlign: c.align,
                    verticalAlign: 'middle',
                  }}
                >
                  {text}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  return (
    <div
      style={{
        ...b,
        background: o.fill?.color ? '#' + o.fill.color : undefined,
        boxShadow: o.line?.color ? 'inset 0 0 0 ' + ptPx(o.line.width) + 'px #' + o.line.color : undefined,
        fontSize: ptPx(o.fontSize || 15),
        fontFamily:
          o.fontFace === '宋体-简'
            ? '"Songti SC", "宋体-简", serif'
            : o.fontFace === '楷体-简'
              ? '"Kaiti SC", "楷体-简", KaiTi, serif'
              : o.fontFace,
        fontWeight: o.bold ? 700 : 400,
        color: '#' + o.color,
        textAlign: o.align,
        letterSpacing: o.letterSpacing || ptPx(o.charSpacing || 0),
        display: 'flex',
        flexDirection: 'column',
        justifyContent: o.valign === 'middle' ? 'center' : o.valign === 'bottom' ? 'flex-end' : 'flex-start',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
        lineHeight: o.lineHeight || 1.24,
      }}
    >
      {Array.isArray(data)
        ? data.map((r, i) => (
            <div key={i} style={{ marginBottom: ptPx(r.options.paraSpaceAfter || 0) }}>
              {r.options.bullet ? '•  ' : ''}
              {r.text}
            </div>
          ))
        : o.paraSpaceAfter && typeof data === 'string'
          ? data.split('\n').map((line, i) => (
              <div key={i} style={{ marginBottom: ptPx(o.paraSpaceAfter) }}>
                {line}
              </div>
            ))
          : element.displayText ?? data}
    </div>
  );
}
