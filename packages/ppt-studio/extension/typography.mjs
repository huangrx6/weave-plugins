// Keep source text untouched for editing. Only the preview and PowerPoint consume
// these soft layout decisions. Never split an identifier, amount or clock time.
const token = /[0-9]+(?:[.:/,-][0-9]+)*[%％]?|[A-Za-z]+(?:[-'][A-Za-z]+)*|./gu;
const closing = /^[，。、；：？！：）》”’】,.!?;:)]/u;
const opening = /[（《“‘【(]$/u;

export function balance(value, box, units) {
  if (
    typeof value !== 'string' ||
    !/[\u3400-\u9fff]/u.test(value) ||
    value.includes('\n') ||
    value.length > 360 ||
    box.rotate ||
    box.charSpacing ||
    box.paraSpaceAfter
  )
    return;
  const { w, h, fontSize } = box;
  if (units(value) * fontSize * 1.09 <= w * 72) return;
  const tokens = value.match(token);
  const n = tokens.length;
  const widths = [0];
  for (const t of tokens) widths.push(widths.at(-1) + units(t));
  const floor = Math.min(fontSize, Math.max(14, Math.floor(fontSize * 0.78)));
  let best,
    bestCost = Infinity;
  for (let pt = fontSize; pt >= floor; pt--) {
    const cap = (w * 72) / (pt * 1.09);
    const rows = Math.min(12, Math.floor((h * 72) / (pt * 1.26)));
    if (!rows || widths[n] > rows * cap) continue;
    if (widths[n] <= cap) {
      const cost = ((fontSize - pt) / fontSize) * 4;
      if (cost < bestCost) best = { text: value, pt };
      break;
    }
    // Dynamic programming balances line lengths and rewards phrase boundaries.
    const state = [{ cost: 0, lines: [] }];
    for (let end = 1; end <= n; end++) {
      if (end < n && (closing.test(tokens[end]) || opening.test(tokens[end - 1]))) continue;
      for (let start = end - 1; start >= 0; start--) {
        const used = widths[end] - widths[start];
        if (used > cap) break;
        const prev = state[start];
        if (!prev || prev.lines.length >= rows) continue;
        const orphan = used < 1.95 && n > 2;
        const sentenceBreak = /[，。、！？；]/u.test(tokens[end - 1]);
        const afterTime = /\d+:\d{2}\s*$/u.test(tokens.slice(Math.max(0,end-2),end).join(''));
        const cost =
          prev.cost +
          (afterTime && end < n ? .72 : 0) -
          (sentenceBreak && end < n ? .32 : 0) +
          0.62 +
          (1 - used / cap) ** 2 +
          (orphan ? 9 : 0) -
          (closing.test(tokens[end - 1]) || tokens[end - 1] === ' ' ? 0.14 : 0);
        if (cost < (state[end]?.cost ?? Infinity))
          state[end] = { cost, lines: [...prev.lines, tokens.slice(start, end).join('').trim()] };
      }
    }
    const result = state[n];
    if (!result) continue;
    const cost = result.cost - 0.62 + ((fontSize - pt) / fontSize) * 4;
    if (cost < bestCost) {
      bestCost = cost;
      best = { text: result.lines.join('\n'), pt };
    }
  }
  return best;
}
