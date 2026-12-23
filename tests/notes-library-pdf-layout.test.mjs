import assert from 'node:assert/strict';
import test from 'node:test';
import { anchoredPdfScroll, fitPdfWidth, layoutPdf, pdfPageRange, rotatedSize } from '../src/notes-library-ui/viewers/pdfLayout.ts';

const viewport = { width: 1164, height: 792 };
const slide = { width: 1080, height: 700 };
const slides = Array(60).fill(slide);
const fit = fitPdfWidth(viewport.width, slide.width);

test('PDF paints only the visible range and its neighbours, even deep in a long document', () => {
  for (const count of [60, 1000]) {
    const layout = layoutPdf(Array(count).fill(slide), fit, viewport);
    const top = layout.pages[49].top - 130;
    assert.deepEqual(pdfPageRange(layout, top), { start: 48, end: 51, current: 50 });
    assert.equal(pdfPageRange(layout, 0).start, 0);
    assert.equal(pdfPageRange(layout, layout.height - viewport.height).end, count);
  }
});

test('PDF zoom preserves the point being read across fixed page gaps and sidebar resizing', () => {
  const before = layoutPdf(slides, fit, viewport);
  const scroll = { top: before.pages[49].top - 130, left: 0 };
  const enlarged = layoutPdf(slides, 1.64, viewport);
  const zoomed = anchoredPdfScroll(before, enlarged, scroll);
  assert.equal(pdfPageRange(enlarged, zoomed.top).current, 50);
  assert.equal(zoomed.left + viewport.width / 2, enlarged.pages[49].left + enlarged.pages[49].width / 2);
  const back = anchoredPdfScroll(enlarged, before, zoomed);
  assert.ok(Math.abs(back.top - scroll.top) < 0.01);
  assert.equal(back.left, 0);
  const wide = { ...viewport, width: 1360 };
  const resized = layoutPdf(slides, fitPdfWidth(wide.width, slide.width), wide);
  assert.equal(resized.width, wide.width);
  const updated = anchoredPdfScroll(enlarged, resized, zoomed);
  assert.equal(updated.left, 0);
  assert.equal(pdfPageRange(resized, updated.top).current, 50);
});

test('Measuring a mixed-size PDF or rotating a page preserves the visible page', () => {
  const before = layoutPdf(slides, fit, viewport);
  const mixed = slides.slice();
  mixed[48] = { width: 610, height: 870 };
  mixed[49] = rotatedSize(slide, 90);
  const next = layoutPdf(mixed, fitPdfWidth(viewport.width, mixed[49].width), viewport);
  const point = anchoredPdfScroll(before, next, { top: before.pages[49].top, left: 0 });
  assert.equal(pdfPageRange(next, point.top).current, 50);
  assert.ok(next.pages[49].width < viewport.width);
  assert.ok(next.pages[49].height > next.pages[49].width);
  assert.deepEqual(rotatedSize(slide, 180), slide);
});

test('Zoom and fit respect the first and last page even when several pages fit on screen', () => {
  const before = layoutPdf(slides, 0.35, viewport);
  const next = layoutPdf(slides, 1, viewport);
  const top = before.height - viewport.height;
  assert.equal(pdfPageRange(before, top).current, 60);
  assert.equal(pdfPageRange(before, 0).current, 1);
  assert.equal(anchoredPdfScroll(before, next, { top, left: 0 }).top, next.height - viewport.height);
  assert.equal(anchoredPdfScroll(before, next, { top: 0, left: 0 }).top, 0);
});
