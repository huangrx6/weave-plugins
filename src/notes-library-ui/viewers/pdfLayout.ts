export type PageSize = { width: number; height: number };
export type PageBox = PageSize & { top: number; left: number };
type Point = { top: number; left: number };

const inset = 20;
const gap = 18;
const overscan = 320;

export function fitPdfWidth(containerWidth: number, pageWidth: number) {
  return Math.max(0.35, Math.min(2.4, (containerWidth - inset * 2 - 4) / pageWidth));
}

export function rotatedSize(size: PageSize, degrees: number) {
  return degrees % 180 ? { width: size.height, height: size.width } : size;
}

// Keep geometry for the whole document, but only mount canvases near the viewport.
export function layoutPdf(sizes: PageSize[], scale: number, viewport: PageSize) {
  let top = inset;
  let width = viewport.width;
  const pages = sizes.map(size => {
    const w = size.width * scale;
    const h = size.height * scale;
    const box = { top, left: Math.max(inset, (viewport.width - w) / 2), width: w, height: h };
    top += h + gap;
    width = Math.max(width, w + inset * 2);
    return box;
  });
  return { pages, viewport, width, height: top - gap + inset };
}

type Layout = ReturnType<typeof layoutPdf>;

function pageAt(pages: PageBox[], y: number) {
  let lo = 0, hi = pages.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (pages[mid].top + pages[mid].height + gap / 2 < y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function pdfPageRange({ pages, viewport, height }: Layout, top: number) {
  // At the document edges, short pages can never reach the viewport center.
  const current = top <= 0 ? 1 : top + viewport.height >= height - 1
    ? pages.length : pageAt(pages, top + viewport.height / 2) + 1;
  return {
    start: pageAt(pages, top - overscan),
    end: pageAt(pages, top + viewport.height + overscan) + 1,
    current,
  };
}

// Scale the point being read, not the fixed gaps between the preceding pages.
export function anchoredPdfScroll(previous: Layout, next: Layout, scroll: Point): Point {
  const centerY = scroll.top + previous.viewport.height / 2;
  const centerX = scroll.left + previous.viewport.width / 2;
  const index = pageAt(previous.pages, centerY);
  const from = previous.pages[index];
  const to = next.pages[index];
  if (!from || !to) return { top: 0, left: 0 };
  const y = Math.max(0, Math.min(1, (centerY - from.top) / from.height));
  const x = (centerX - from.left) / from.width;
  return {
    top: scroll.top <= 0 ? 0 : scroll.top + previous.viewport.height >= previous.height - 1
      ? Math.max(0, next.height - next.viewport.height) : to.top + y * to.height - next.viewport.height / 2,
    left: Math.max(0, Math.min(to.left + x * to.width - next.viewport.width / 2,
      to.width + 2 * inset - next.viewport.width)),
  };
}
