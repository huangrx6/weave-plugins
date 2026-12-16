/**
 * OOXML compatibility normalizer for ExcelJS 4.4.0.
 *
 * Real-world `.xlsx` files exported by WPS, Feishu/DingTalk, Apple Numbers,
 * LibreOffice, openpyxl, Apache POI, Go excelize, C# OpenXML SDK, or Excel
 * Strict Open XML frequently trigger ExcelJS 4.4.0 errors such as:
 *   - `Cannot read properties of undefined (reading 'sheets')`
 *   - silently empty workbooks (`worksheets.length === 0`)
 *   - crashes in exotic `styles.xml` / `drawings` / `vmlDrawing` / `comments`
 *
 * Root causes fixed here (in pure JS, zero Node builtins):
 *   1. Prefixed SpreadsheetML tags (`<x:workbook>`, `<ns0:sheets>`, `<s:worksheet>`, ...)
 *      and Strict Open XML namespaces (`http://purl.oclc.org/ooxml/...`).
 *   2. Non-`r:` relationship attribute prefixes (`ns1:id` -> `r:id`) and prefixed `.rels` tags.
 *   3. Case-mismatched / backslash / leading-slash ZIP paths (`xl/Workbook.xml`,
 *      `xl\worksheets\Sheet1.xml`) and non-`sheet\d+.xml` worksheet filenames or
 *      malformed `Target` paths (`xl/worksheets/sheet1.xml`, `../worksheets/...`).
 *   4. UTF-8 BOM and `<mc:AlternateContent>` extension blocks.
 *   5. Optional fallback mode stripping non-essential styles/drawings/comments if
 *      ExcelJS still fails on malformed auxiliary XML parts.
 */

const SML_NS_TRANSITIONAL = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const SML_NS_STRICT = 'http://purl.oclc.org/ooxml/spreadsheetml/main';
const OFFICE_REL_TRANSITIONAL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const OFFICE_REL_STRICT = 'http://purl.oclc.org/ooxml/officeDocument/2006/relationships';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const STRICT_REL_TYPE_PREFIX = 'http://purl.oclc.org/ooxml/officeDocument/relationships/';
const TRANSITIONAL_REL_TYPE_PREFIX = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

const CANONICAL_PATHS: Record<string, string> = {
  '_rels/.rels': '_rels/.rels',
  '[content_types].xml': '[Content_Types].xml',
  'xl/workbook.xml': 'xl/workbook.xml',
  'xl/_rels/workbook.xml.rels': 'xl/_rels/workbook.xml.rels',
  'xl/sharedstrings.xml': 'xl/sharedStrings.xml',
  'xl/styles.xml': 'xl/styles.xml',
  'docprops/core.xml': 'docProps/core.xml',
  'docprops/app.xml': 'docProps/app.xml',
};

const utf8Decoder = new TextDecoder('utf-8');
const utf8Encoder = new TextEncoder();

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanZipPath(raw: string): string {
  const normalized = raw.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/{2,}/g, '/');
  const parts: string[] = [];
  for (const seg of normalized.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

function resolveRelativePath(baseDir: string, target: string): string {
  const cleanedTarget = target.trim().replace(/\\/g, '/');
  if (cleanedTarget.startsWith('/')) {
    return cleanZipPath(cleanedTarget);
  }
  // Some broken generators write `xl/worksheets/sheet1.xml` inside `xl/_rels/workbook.xml.rels`.
  if (baseDir === 'xl' && cleanedTarget.toLowerCase().startsWith('xl/')) {
    return cleanZipPath(cleanedTarget);
  }
  return cleanZipPath(baseDir ? `${baseDir}/${cleanedTarget}` : cleanedTarget);
}

/**
 * Unwrap `<mc:AlternateContent>` (or any prefix bound to markup-compatibility)
 * keeping `<mc:Fallback>` inner XML when present so ExcelJS SAX parsers do not stall.
 */
function unwrapAlternateContent(xml: string): string {
  if (!xml.includes('AlternateContent')) return xml;
  return xml.replace(
    /<(?:[A-Za-z_][\w.-]*:)?AlternateContent\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?AlternateContent>/g,
    (_whole, inner: string) => {
      const fb = /<(?:[A-Za-z_][\w.-]*:)?Fallback\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?Fallback>/i.exec(inner);
      return fb ? fb[1] : '';
    },
  );
}

/**
 * Normalize SpreadsheetML XML (`workbook.xml`, `sheet*.xml`, `sharedStrings.xml`, `styles.xml`)
 * so ExcelJS 4.4.0's strict unprefixed tag switch statements (`case 'workbook':`, `case 'sheets':`,
 * `case 'worksheet':`, `case 'sst':`, `case 'styleSheet':`) always match.
 */
export function normalizeSpreadsheetXml(rawXml: string): string {
  let xml = rawXml.replace(/^\uFEFF/, '');
  xml = unwrapAlternateContent(xml);

  // 1. Collect all prefixes bound to SpreadsheetML (transitional or strict).
  const smlPrefixes = new Set<string>();
  const smlNsRe = /xmlns:([A-Za-z_][\w.-]*)\s*=\s*(["'])(?:http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main|http:\/\/purl\.oclc\.org\/ooxml\/spreadsheetml\/main)\2/g;
  let m: RegExpExecArray | null;
  while ((m = smlNsRe.exec(xml)) !== null) {
    smlPrefixes.add(m[1]);
  }

  // Normalize strict default xmlns if present.
  xml = xml.replace(
    new RegExp(`xmlns\\s*=\\s*(["'])${escapeRegExp(SML_NS_STRICT)}\\1`, 'g'),
    `xmlns="${SML_NS_TRANSITIONAL}"`,
  );

  // Strip SpreadsheetML prefixes from open/close tags and promote to default xmlns.
  if (smlPrefixes.size > 0) {
    const rootTag = xml.match(/<(?!\?|!)[A-Za-z_][^>]*>/)?.[0] || '';
    let hasDefaultXmlns = /\sxmlns\s*=/.test(rootTag);
    for (const prefix of smlPrefixes) {
      const pEsc = escapeRegExp(prefix);
      // Replace tag names `<x:workbook` -> `<workbook`, `</x:workbook>` -> `</workbook>`
      xml = xml.replace(new RegExp(`<(\\/?)${pEsc}:([A-Za-z_][\\w.-]*)`, 'g'), '<$1$2');
      // Convert first `xmlns:x="..."` to default `xmlns="..."`, remove duplicates
      xml = xml.replace(
        new RegExp(`\\s+xmlns:${pEsc}\\s*=\\s*(["'])(?:${escapeRegExp(SML_NS_TRANSITIONAL)}|${escapeRegExp(SML_NS_STRICT)})\\1`, 'g'),
        () => {
          if (!hasDefaultXmlns) {
            hasDefaultXmlns = true;
            return ` xmlns="${SML_NS_TRANSITIONAL}"`;
          }
          return '';
        },
      );
    }
  }

  // 2. Normalize OfficeDocument Relationships prefix (`ns1:id` -> `r:id`, strict -> transitional).
  const relPrefixes = new Set<string>();
  const relNsRe = /xmlns:([A-Za-z_][\w.-]*)\s*=\s*(["'])(?:http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships|http:\/\/purl\.oclc\.org\/ooxml\/officeDocument\/2006\/relationships)\2/g;
  while ((m = relNsRe.exec(xml)) !== null) {
    relPrefixes.add(m[1]);
  }
  xml = xml.replace(
    new RegExp(`(xmlns:[A-Za-z_][\\w.-]*\\s*=\\s*["'])${escapeRegExp(OFFICE_REL_STRICT)}(["'])`, 'g'),
    `$1${OFFICE_REL_TRANSITIONAL}$2`,
  );
  const rootTagAfter = xml.match(/<(?!\?|!)[A-Za-z_][^>]*>/)?.[0] || '';
  let hasR = /\sxmlns:r\s*=/.test(rootTagAfter);
  for (const prefix of relPrefixes) {
    if (prefix === 'r') continue;
    const pEsc = escapeRegExp(prefix);
    xml = xml.replace(
      new RegExp(`\\s+xmlns:${pEsc}\\s*=\\s*(["'])${escapeRegExp(OFFICE_REL_TRANSITIONAL)}\\1`, 'g'),
      () => {
        if (!hasR) {
          hasR = true;
          return ` xmlns:r="${OFFICE_REL_TRANSITIONAL}"`;
        }
        return '';
      },
    );
    xml = xml.replace(
      new RegExp(`(\\s)${pEsc}:(id|embed|link|dm|lo|qs|cs|blip)(\\s*=)`, 'g'),
      '$1r:$2$3',
    );
  }

  return xml;
}

/**
 * Normalize `.rels` XML (`_rels/.rels`, `xl/_rels/workbook.xml.rels`, sheet `.rels`):
 * strips package-relationship namespace prefixes and converts Strict Open XML `Type` URIs.
 */
export function normalizeRelsXml(rawXml: string): string {
  let xml = rawXml.replace(/^\uFEFF/, '');
  const pkgPrefixes = new Set<string>();
  const pkgNsRe = /xmlns:([A-Za-z_][\w.-]*)\s*=\s*(["'])http:\/\/schemas\.openxmlformats\.org\/package\/2006\/relationships\2/g;
  let m: RegExpExecArray | null;
  while ((m = pkgNsRe.exec(xml)) !== null) {
    pkgPrefixes.add(m[1]);
  }
  if (pkgPrefixes.size > 0) {
    let hasDefaultXmlns = /\sxmlns\s*=/.test(xml.slice(0, 1000));
    for (const prefix of pkgPrefixes) {
      const pEsc = escapeRegExp(prefix);
      xml = xml.replace(new RegExp(`<(\\/?)${pEsc}:([A-Za-z_][\\w.-]*)`, 'g'), '<$1$2');
      xml = xml.replace(
        new RegExp(`\\s+xmlns:${pEsc}\\s*=\\s*(["'])${escapeRegExp(PKG_REL_NS)}\\1`, 'g'),
        () => {
          if (!hasDefaultXmlns) {
            hasDefaultXmlns = true;
            return ` xmlns="${PKG_REL_NS}"`;
          }
          return '';
        },
      );
    }
  }
  xml = xml.replaceAll(STRICT_REL_TYPE_PREFIX, TRANSITIONAL_REL_TYPE_PREFIX);
  return xml;
}

interface ParsedRel {
  id: string;
  type: string;
  target: string;
  targetMode?: string;
}

function parseRels(xml: string): ParsedRel[] {
  const rels: ParsedRel[] = [];
  const tagRe = /<Relationship\b([^>]*)\/?\s*>/gi;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(xml)) !== null) {
    const attrs = m[1];
    const getAttr = (name: string): string => {
      const am = new RegExp(`\\b${name}\\s*=\\s*(["'])([^"']*)\\1`, 'i').exec(attrs);
      return am ? am[2] : '';
    };
    const id = getAttr('Id');
    const type = getAttr('Type');
    const target = getAttr('Target');
    const targetMode = getAttr('TargetMode') || undefined;
    if (id && target) rels.push({ id, type, target, targetMode });
  }
  return rels;
}

function escapeXmlAttr(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function buildRelsXml(rels: ParsedRel[]): string {
  const items = rels.map((r) => {
    const mode = r.targetMode ? ` TargetMode="${escapeXmlAttr(r.targetMode)}"` : '';
    return `<Relationship Id="${escapeXmlAttr(r.id)}" Type="${escapeXmlAttr(r.type)}" Target="${escapeXmlAttr(r.target)}"${mode}/>`;
  });
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${PKG_REL_NS}">${items.join('')}</Relationships>`;
}

export interface NormalizeXlsxOptions {
  /**
   * When true, drops auxiliary parts (`styles.xml`, `drawings`, `comments`, `tables`,
   * `theme`, `media`) that can crash ExcelJS on malformed exports, preserving pure
   * cell values, formulas, shared strings, sheet names, dimensions, and merges.
   */
  stripOptionalParts?: boolean;
}

/**
 * Pure entry-map normalizer for `.xlsx` archives.
 * Takes `{ [entryPath]: Uint8Array }` and returns a normalized `{ [entryPath]: Uint8Array }`
 * compatible with ExcelJS 4.4.0.
 */
export function normalizeXlsxEntries(
  rawFiles: Record<string, Uint8Array>,
  options: NormalizeXlsxOptions = {},
): Record<string, Uint8Array> {
  const stripOptional = Boolean(options.stripOptionalParts);

  // Step 1: Clean paths and build case-insensitive lookup.
  const entries = new Map<string, Uint8Array>();
  const lowerToKey = new Map<string, string>();
  for (const [rawName, data] of Object.entries(rawFiles)) {
    if (!data || rawName.endsWith('/')) continue;
    const cleaned = cleanZipPath(rawName);
    if (!cleaned) continue;
    const canonical = CANONICAL_PATHS[cleaned.toLowerCase()] || cleaned;
    entries.set(canonical, data);
    lowerToKey.set(canonical.toLowerCase(), canonical);
  }

  const getKeyCI = (targetPath: string): string | undefined => lowerToKey.get(cleanZipPath(targetPath).toLowerCase());
  const readText = (key: string): string => utf8Decoder.decode(entries.get(key)!);
  const writeText = (key: string, text: string) => {
    entries.set(key, utf8Encoder.encode(text));
    lowerToKey.set(key.toLowerCase(), key);
  };
  const deleteKey = (key: string) => {
    entries.delete(key);
    lowerToKey.delete(key.toLowerCase());
  };

  // Step 2: Normalize root `_rels/.rels` and locate the actual workbook path.
  let workbookPath = getKeyCI('xl/workbook.xml');
  const rootRelsKey = getKeyCI('_rels/.rels');
  if (rootRelsKey) {
    const normRootRels = normalizeRelsXml(readText(rootRelsKey));
    const rels = parseRels(normRootRels);
    let rewrittenRoot = false;
    for (const rel of rels) {
      if (rel.type.toLowerCase().endsWith('/officedocument')) {
        const resolved = resolveRelativePath('', rel.target);
        const foundKey = getKeyCI(resolved);
        if (foundKey && foundKey !== 'xl/workbook.xml') {
          const wbData = entries.get(foundKey)!;
          deleteKey(foundKey);
          entries.set('xl/workbook.xml', wbData);
          lowerToKey.set('xl/workbook.xml', 'xl/workbook.xml');
          workbookPath = 'xl/workbook.xml';
          // Also relocate workbook's own `.rels` if it lived alongside the custom workbook path.
          const dir = foundKey.includes('/') ? foundKey.slice(0, foundKey.lastIndexOf('/')) : '';
          const base = foundKey.includes('/') ? foundKey.slice(foundKey.lastIndexOf('/') + 1) : foundKey;
          const oldWbRels = getKeyCI(dir ? `${dir}/_rels/${base}.rels` : `_rels/${base}.rels`);
          if (oldWbRels && oldWbRels !== 'xl/_rels/workbook.xml.rels') {
            const relData = entries.get(oldWbRels)!;
            deleteKey(oldWbRels);
            entries.set('xl/_rels/workbook.xml.rels', relData);
            lowerToKey.set('xl/_rels/workbook.xml.rels', 'xl/_rels/workbook.xml.rels');
          }
        }
        if (rel.target !== 'xl/workbook.xml') {
          rel.target = 'xl/workbook.xml';
          rewrittenRoot = true;
        }
      }
    }
    writeText('_rels/.rels', rewrittenRoot ? buildRelsXml(rels) : normRootRels);
  }

  // Step 3: Normalize `xl/_rels/workbook.xml.rels` and remap worksheets / sharedStrings / styles
  // to the exact canonical paths ExcelJS 4.4.0 expects.
  const wbRelsKey = getKeyCI('xl/_rels/workbook.xml.rels');
  const remappedEntries = new Map<string, Uint8Array>();
  const consumedKeys = new Set<string>();

  if (wbRelsKey) {
    const normWbRels = normalizeRelsXml(readText(wbRelsKey));
    const rels = parseRels(normWbRels);
    const nextRels: ParsedRel[] = [];
    let sheetCounter = 0;

    for (const rel of rels) {
      const lowerType = rel.type.toLowerCase();
      const isExternal = rel.targetMode?.toLowerCase() === 'external';
      if (isExternal) {
        nextRels.push(rel);
        continue;
      }

      const resolved = resolveRelativePath('xl', rel.target);
      const actualKey = getKeyCI(resolved);

      if (lowerType.endsWith('/worksheet')) {
        sheetCounter += 1;
        const canonicalSheet = `xl/worksheets/sheet${sheetCounter}.xml`;
        if (actualKey) {
          remappedEntries.set(canonicalSheet, entries.get(actualKey)!);
          consumedKeys.add(actualKey);
          // Relocate worksheet's own `.rels` if present.
          const dir = actualKey.includes('/') ? actualKey.slice(0, actualKey.lastIndexOf('/')) : '';
          const base = actualKey.includes('/') ? actualKey.slice(actualKey.lastIndexOf('/') + 1) : actualKey;
          const sheetRelsKey = getKeyCI(dir ? `${dir}/_rels/${base}.rels` : `_rels/${base}.rels`);
          if (sheetRelsKey) {
            consumedKeys.add(sheetRelsKey);
            if (!stripOptional) {
              remappedEntries.set(`xl/worksheets/_rels/sheet${sheetCounter}.xml.rels`, entries.get(sheetRelsKey)!);
            }
          }
        }
        nextRels.push({ ...rel, target: `worksheets/sheet${sheetCounter}.xml` });
      } else if (lowerType.endsWith('/sharedstrings')) {
        if (actualKey) {
          remappedEntries.set('xl/sharedStrings.xml', entries.get(actualKey)!);
          consumedKeys.add(actualKey);
        }
        nextRels.push({ ...rel, target: 'sharedStrings.xml' });
      } else if (lowerType.endsWith('/styles')) {
        if (stripOptional) {
          if (actualKey) consumedKeys.add(actualKey);
          continue;
        }
        if (actualKey) {
          remappedEntries.set('xl/styles.xml', entries.get(actualKey)!);
          consumedKeys.add(actualKey);
        }
        nextRels.push({ ...rel, target: 'styles.xml' });
      } else if (
        stripOptional &&
        (lowerType.endsWith('/theme')
          || lowerType.endsWith('/drawing')
          || lowerType.endsWith('/comments')
          || lowerType.endsWith('/vmldrawing')
          || lowerType.endsWith('/table'))
      ) {
        if (actualKey) consumedKeys.add(actualKey);
        continue;
      } else {
        nextRels.push(rel);
      }
    }

    for (const k of consumedKeys) deleteKey(k);
    for (const [k, v] of remappedEntries.entries()) {
      entries.set(k, v);
      lowerToKey.set(k.toLowerCase(), k);
    }
    writeText('xl/_rels/workbook.xml.rels', buildRelsXml(nextRels));
  }

  // Step 4: Normalize XML contents across all XML / `.rels` entries.
  const output: Record<string, Uint8Array> = {};
  for (const [key, data] of entries.entries()) {
    const lower = key.toLowerCase();
    if (stripOptional) {
      if (
        lower === 'xl/styles.xml'
        || lower.startsWith('xl/drawings/')
        || lower.startsWith('xl/theme/')
        || lower.startsWith('xl/media/')
        || lower.startsWith('xl/tables/')
        || /^xl\/comments\d*\.xml$/.test(lower)
        || /^xl\/worksheets\/_rels\//.test(lower)
      ) {
        continue;
      }
    }

    if (lower.endsWith('.rels')) {
      output[key] = utf8Encoder.encode(normalizeRelsXml(utf8Decoder.decode(data)));
    } else if (
      lower === 'xl/workbook.xml'
      || lower === 'xl/sharedstrings.xml'
      || lower === 'xl/styles.xml'
      || /^xl\/worksheets\/sheet\d+\.xml$/.test(lower)
    ) {
      let xml = normalizeSpreadsheetXml(utf8Decoder.decode(data));
      if (lower === 'xl/workbook.xml') {
        // Extension lists in workbook.xml (e.g. x15:workbookPr) can hijack ExcelJS WorkbookXform's parser.
        xml = xml.replace(/<extLst\b[^>]*>[\s\S]*?<\/extLst>/g, '');
      }
      if (stripOptional && /^xl\/worksheets\/sheet\d+\.xml$/.test(lower)) {
        // Drop style index references (`s="12"`) when styles.xml is stripped so ExcelJS won't fail style lookup.
        xml = xml.replace(/<c\b([^>]*)>/g, (_m, attrs: string) => `<c${attrs.replace(/\s+s=(["'])\d+\1/g, '')}>`);
        // Drop auxiliary worksheet tags referencing stripped drawings/tables/comments.
        xml = xml
          .replace(/<drawing\b[^>]*\/>/g, '')
          .replace(/<legacyDrawing\b[^>]*\/>/g, '')
          .replace(/<tableParts\b[^>]*>[\s\S]*?<\/tableParts>/g, '');
      }
      output[key] = utf8Encoder.encode(xml);
    } else if (lower.endsWith('.xml')) {
      // Strip UTF-8 BOM from any remaining XML part (e.g. docProps/core.xml, [Content_Types].xml)
      const txt = utf8Decoder.decode(data);
      output[key] = txt.charCodeAt(0) === 0xfeff ? utf8Encoder.encode(txt.slice(1)) : data;
    } else {
      output[key] = data;
    }
  }

  // Ensure workbook key exists if located under a different casing
  if (workbookPath && !output['xl/workbook.xml'] && output[workbookPath]) {
    output['xl/workbook.xml'] = output[workbookPath];
    delete output[workbookPath];
  }

  return output;
}

/**
 * Unpack, normalize, and repack `.xlsx` ZIP bytes using `fflate` for ExcelJS compatibility.
 */
export async function normalizeXlsxBytes(
  bytes: Uint8Array,
  options: NormalizeXlsxOptions = {},
): Promise<Uint8Array> {
  const { unzipSync, zipSync } = await import('fflate');
  const rawFiles = unzipSync(bytes);
  const normalizedFiles = normalizeXlsxEntries(rawFiles, options);
  return zipSync(normalizedFiles, { level: 0 });
}

/**
 * Resilient ExcelJS workbook loader:
 *  1. Fast path: load original bytes directly.
 *  2. Compatibility pass: normalize OOXML namespaces, prefixes, paths, and rels, then reload.
 *  3. Rescue pass: strip auxiliary styles/drawings/comments and reload cell data & formulas.
 */
export async function loadWorkbookResilient(ExcelJS: any, bytes: Uint8Array): Promise<any> {
  const tryLoad = async (buf: Uint8Array) => {
    const wb = new ExcelJS.Workbook();
    // Slice to exact ArrayBuffer range (Uint8Array may be a view with non-zero byteOffset).
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    await wb.xlsx.load(ab);
    return wb;
  };

  let firstError: unknown = null;
  try {
    const wb = await tryLoad(bytes);
    if (Array.isArray(wb.worksheets) && wb.worksheets.length > 0) {
      return wb;
    }
  } catch (err) {
    firstError = err;
  }

  // Layer 2: Full OOXML normalization (preserves styles, merges, formulas, column widths)
  let secondError: unknown = null;
  try {
    const normalized = await normalizeXlsxBytes(bytes, { stripOptionalParts: false });
    const wb = await tryLoad(normalized);
    if (Array.isArray(wb.worksheets) && wb.worksheets.length > 0) {
      return wb;
    }
  } catch (err) {
    secondError = err;
  }

  // Layer 3: Strip auxiliary styles/drawings/comments so malformed metadata never blocks opening data
  try {
    const stripped = await normalizeXlsxBytes(bytes, { stripOptionalParts: true });
    const wb = await tryLoad(stripped);
    if (Array.isArray(wb.worksheets) && wb.worksheets.length > 0) {
      return wb;
    }
  } catch (err) {
    throw secondError ?? firstError ?? err;
  }

  if (firstError) throw firstError;
  if (secondError) throw secondError;
  return new ExcelJS.Workbook();
}
