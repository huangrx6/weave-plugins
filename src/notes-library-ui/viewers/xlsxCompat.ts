/**
 * OOXML compatibility normalizer & resilient loader for ExcelJS 4.4.0.
 *
 * Real-world `.xlsx` files exported by WPS, Feishu/DingTalk, Apple Numbers,
 * LibreOffice, openpyxl, Apache POI, Go excelize, C# OpenXML SDK, or Excel
 * Strict Open XML frequently trigger ExcelJS 4.4.0 crashes:
 *   - `Cannot read properties of undefined (reading 'sheets')`
 *     (prefixed `<x:workbook>` / `<ns0:workbook>` or Strict OOXML URI)
 *   - `Cannot read properties of undefined (reading 'columns')`
 *     (prefixed `<x:table>` in `xl/tables/table*.xml` or absolute `/xl/tables/...` rel Target)
 *   - `Cannot read properties of undefined (reading 'comments' / 'anchors' / 'Target')`
 *     (absolute `/xl/comments*.xml`, `/xl/drawings/...` rel Targets, or prefixed XML)
 *   - silently empty workbooks (`worksheets.length === 0`)
 *     (case-mismatched paths, backslashes, `Target="xl/worksheets/..."`, custom sheet names)
 *
 * Strategy (4 layers, zero Node builtins):
 *   1. Fast path: load original bytes directly in ExcelJS (0 overhead for standard files).
 *   2. Full OOXML normalization: strip SpreadsheetML/rels prefixes across ALL `xl/**` XML
 *      (including `workbook`, `worksheets`, `sharedStrings`, `styles`, `tables`, `comments`),
 *      convert Strict OOXML URIs, rewrite relative/absolute Targets in workbook & sheet `.rels`,
 *      canonicalize paths, inject minimal `styles.xml` if missing, and reload preserving styles.
 *   3. Clean-data ExcelJS retry: replace `styles.xml` with valid minimal stylesheet and strip
 *      auxiliary parts (`tables`, `drawings`, `comments`, `conditionalFormatting`, `hyperlinks`,
 *      `extLst`) so corrupt optional metadata never blocks opening data/formulas/merges.
 *   4. Pure-JS direct OOXML fallback reader (`parseXlsxDirectToUniver`) so no valid `.xlsx`
 *      can ever fail to render.
 */

const SML_NS_TRANSITIONAL = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const SML_NS_STRICT = 'http://purl.oclc.org/ooxml/spreadsheetml/main';
const OFFICE_REL_TRANSITIONAL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const OFFICE_REL_STRICT = 'http://purl.oclc.org/ooxml/officeDocument/2006/relationships';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const STRICT_REL_TYPE_PREFIX = 'http://purl.oclc.org/ooxml/officeDocument/relationships/';
const TRANSITIONAL_REL_TYPE_PREFIX = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';

const MINIMAL_STYLES_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${SML_NS_TRANSITIONAL}">
  <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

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
  if (baseDir === 'xl' && cleanedTarget.toLowerCase().startsWith('xl/')) {
    return cleanZipPath(cleanedTarget);
  }
  return cleanZipPath(baseDir ? `${baseDir}/${cleanedTarget}` : cleanedTarget);
}

/**
 * Unwrap `<mc:AlternateContent>` keeping `<mc:Fallback>` inner XML when present
 * so ExcelJS SAX parsers do not stall on unknown extension elements.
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
 * Normalize SpreadsheetML XML (`workbook.xml`, `sheet*.xml`, `sharedStrings.xml`,
 * `styles.xml`, `tables/table*.xml`, `comments*.xml`) so ExcelJS 4.4.0's strict
 * unprefixed tag switch statements always match.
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
      xml = xml.replace(new RegExp(`<(\\/?)${pEsc}:([A-Za-z_][\\w.-]*)`, 'g'), '<$1$2');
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

/**
 * Rewrite Targets inside `xl/worksheets/_rels/sheetN.xml.rels` so ExcelJS's hardcoded
 * relative lookups (`../tables/table1.xml`, `../comments1.xml`, `../drawings/drawing1.xml`,
 * `../drawings/vmlDrawing1.vml`) match even when exporters wrote absolute `/xl/...` paths.
 */
function normalizeSheetRels(rawXml: string, lowerToKey: Map<string, string>): string {
  const norm = normalizeRelsXml(rawXml);
  const rels = parseRels(norm);
  if (!rels.length) return norm;
  const nextRels: ParsedRel[] = [];
  for (const rel of rels) {
    if (rel.targetMode?.toLowerCase() === 'external') {
      nextRels.push(rel);
      continue;
    }
    const resolved = resolveRelativePath('xl/worksheets', rel.target);
    const actualKey = lowerToKey.get(resolved.toLowerCase());
    if (resolved.toLowerCase().startsWith('xl/')) {
      const canonicalRelTarget = `../${(actualKey || resolved).slice(3)}`;
      nextRels.push({ ...rel, target: canonicalRelTarget });
    } else {
      nextRels.push(rel);
    }
  }
  return buildRelsXml(nextRels);
}

export interface NormalizeXlsxOptions {
  /**
   * When true, replaces `styles.xml` with a valid minimal stylesheet and drops auxiliary
   * parts (`drawings`, `comments`, `tables`, `theme`, `media`, `conditionalFormatting`,
   * `hyperlinks`, `extLst`) that can crash ExcelJS on malformed exports, while preserving
   * sheet names, cell values, formulas, shared strings, dimensions, and merged cells.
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

  // Step 3: Normalize `xl/_rels/workbook.xml.rels` and remap worksheets / sharedStrings / styles.
  const wbRelsKey = getKeyCI('xl/_rels/workbook.xml.rels');
  const remappedEntries = new Map<string, Uint8Array>();
  const consumedKeys = new Set<string>();
  let hasStylesRel = false;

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
        hasStylesRel = true;
        if (actualKey) {
          remappedEntries.set('xl/styles.xml', stripOptional ? utf8Encoder.encode(MINIMAL_STYLES_XML) : entries.get(actualKey)!);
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

    if (!hasStylesRel) {
      nextRels.push({
        id: 'rIdCompatStyles',
        type: `${TRANSITIONAL_REL_TYPE_PREFIX}styles`,
        target: 'styles.xml',
      });
    }

    for (const k of consumedKeys) deleteKey(k);
    for (const [k, v] of remappedEntries.entries()) {
      entries.set(k, v);
      lowerToKey.set(k.toLowerCase(), k);
    }
    writeText('xl/_rels/workbook.xml.rels', buildRelsXml(nextRels));
  }

  // Always guarantee a valid `xl/styles.xml` exists so ExcelJS `model.styles` is never undefined.
  if (stripOptional || !entries.has('xl/styles.xml')) {
    writeText('xl/styles.xml', MINIMAL_STYLES_XML);
  }

  // Step 4: Normalize XML contents across ALL XML / `.rels` entries.
  const output: Record<string, Uint8Array> = {};
  for (const [key, data] of entries.entries()) {
    const lower = key.toLowerCase();
    if (stripOptional) {
      if (
        lower.startsWith('xl/drawings/')
        || lower.startsWith('xl/theme/')
        || lower.startsWith('xl/media/')
        || lower.startsWith('xl/tables/')
        || /^xl\/comments\d*\.xml$/.test(lower)
        || /^xl\/worksheets\/_rels\//.test(lower)
      ) {
        continue;
      }
    }

    if (/^xl\/worksheets\/_rels\/sheet\d+\.xml\.rels$/.test(lower)) {
      output[key] = utf8Encoder.encode(normalizeSheetRels(utf8Decoder.decode(data), lowerToKey));
    } else if (lower.endsWith('.rels')) {
      output[key] = utf8Encoder.encode(normalizeRelsXml(utf8Decoder.decode(data)));
    } else if (
      lower === 'xl/workbook.xml'
      || lower === 'xl/sharedstrings.xml'
      || lower === 'xl/styles.xml'
      || /^xl\/worksheets\/sheet\d+\.xml$/.test(lower)
      || /^xl\/tables\/[^/]+\.xml$/.test(lower)
      || /^xl\/comments\d*\.xml$/.test(lower)
    ) {
      let xml = normalizeSpreadsheetXml(utf8Decoder.decode(data));
      if (lower === 'xl/workbook.xml' || /^xl\/tables\/[^/]+\.xml$/.test(lower)) {
        // Extension lists in workbook/table XML can hijack ExcelJS SAX xforms.
        xml = xml.replace(/<extLst\b[^>]*>[\s\S]*?<\/extLst>/g, '');
      }
      if (/^xl\/tables\/[^/]+\.xml$/.test(lower)) {
        // Ensure `<autoFilter>` inside tables won't fail ExcelJS `autoFilter.model.columns` indexing.
        xml = xml.replace(/<autoFilter\b[^>]*>[\s\S]*?<\/autoFilter>|<autoFilter\b[^>]*\/>/g, '');
      }
      if (stripOptional && /^xl\/worksheets\/sheet\d+\.xml$/.test(lower)) {
        // Drop style index references (`s="12"`) when styles.xml is minimal so ExcelJS won't fail style lookup.
        xml = xml.replace(/<c\b([^>]*)>/g, (_m, attrs: string) => `<c${attrs.replace(/\s+s=(["'])\d+\1/g, '')}>`);
        xml = xml
          .replace(/<drawing\b[^>]*>[\s\S]*?<\/drawing>|<drawing\b[^>]*\/>/g, '')
          .replace(/<legacyDrawing\b[^>]*>[\s\S]*?<\/legacyDrawing>|<legacyDrawing\b[^>]*\/>/g, '')
          .replace(/<tableParts\b[^>]*>[\s\S]*?<\/tableParts>|<tableParts\b[^>]*\/>/g, '')
          .replace(/<conditionalFormatting\b[^>]*>[\s\S]*?<\/conditionalFormatting>/g, '')
          .replace(/<hyperlinks\b[^>]*>[\s\S]*?<\/hyperlinks>|<hyperlinks\b[^>]*\/>/g, '')
          .replace(/<extLst\b[^>]*>[\s\S]*?<\/extLst>/g, '');
      }
      output[key] = utf8Encoder.encode(xml);
    } else if (lower.endsWith('.xml')) {
      const txt = utf8Decoder.decode(data);
      output[key] = txt.charCodeAt(0) === 0xfeff ? utf8Encoder.encode(txt.slice(1)) : data;
    } else {
      output[key] = data;
    }
  }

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
 *  2. Compatibility pass: normalize OOXML namespaces, prefixes, paths, tables, comments, and rels.
 *  3. Rescue pass: minimal valid `styles.xml` + strip auxiliary drawings/tables/comments/cf/hyperlinks.
 */
export async function loadWorkbookResilient(ExcelJS: typeof import('exceljs'), bytes: Uint8Array) {
  const tryLoad = async (buf: Uint8Array) => {
    const wb = new ExcelJS.Workbook();
    const ab = buf.byteOffset === 0 && buf.byteLength === buf.buffer.byteLength && buf.buffer instanceof ArrayBuffer
      ? buf.buffer
      : new Uint8Array(buf).buffer;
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

  // Layer 2: Full OOXML normalization (preserves styles, tables, merges, formulas, column widths)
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

  // Layer 3: Clean-data ExcelJS load (minimal valid styles.xml, strips auxiliary parts)
  try {
    const stripped = await normalizeXlsxBytes(bytes, { stripOptionalParts: true });
    const wb = await tryLoad(stripped);
    if (Array.isArray(wb.worksheets) && wb.worksheets.length > 0) {
      return wb;
    }
  } catch (err) {
    throw err ?? secondError ?? firstError;
  }

  if (secondError) throw secondError;
  if (firstError) throw firstError;
  return new ExcelJS.Workbook();
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

function parseCellRefSimple(ref: string): { row: number; col: number } | null {
  const m = /^([A-Z]+)(\d+)$/i.exec(ref.trim());
  if (!m) return null;
  let col = 0;
  for (const ch of m[1].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
  return { row: Number(m[2]) - 1, col: col - 1 };
}

/**
 * Layer 4 pure-JS OOXML fallback parser: directly reads normalized `.xlsx` XML into
 * Univer workbook snapshot data (sheet names, values, shared/inline strings, formulas,
 * column widths, row heights, merged cells) without touching ExcelJS at all.
 */
export async function parseXlsxDirectToUniver(
  bytes: Uint8Array,
  meta: { id: string; name: string; locale: string },
): Promise<Record<string, any>> {
  const { unzipSync } = await import('fflate');
  const files = normalizeXlsxEntries(unzipSync(bytes), { stripOptionalParts: true });

  // 1. Parse sharedStrings.xml
  const sharedStrings: string[] = [];
  if (files['xl/sharedStrings.xml']) {
    const sstXml = utf8Decoder.decode(files['xl/sharedStrings.xml']);
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let siMatch: RegExpExecArray | null;
    while ((siMatch = siRe.exec(sstXml)) !== null) {
      const inner = siMatch[1];
      let text = '';
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tMatch: RegExpExecArray | null;
      while ((tMatch = tRe.exec(inner)) !== null) {
        text += decodeXmlEntities(tMatch[1]);
      }
      sharedStrings.push(text);
    }
  }

  // 2. Parse workbook.xml + workbook.xml.rels for sheet order & names
  const relMap = new Map<string, string>();
  if (files['xl/_rels/workbook.xml.rels']) {
    for (const rel of parseRels(utf8Decoder.decode(files['xl/_rels/workbook.xml.rels']))) {
      relMap.set(rel.id, resolveRelativePath('xl', rel.target));
    }
  }

  const sheetSpecs: Array<{ name: string; path: string }> = [];
  if (files['xl/workbook.xml']) {
    const wbXml = utf8Decoder.decode(files['xl/workbook.xml']);
    const sheetRe = /<sheet\b([^>]*)\/?\s*>/g;
    let sm: RegExpExecArray | null;
    while ((sm = sheetRe.exec(wbXml)) !== null) {
      const attrs = sm[1];
      const name = decodeXmlEntities(/\bname=(["'])([^"']*)\1/.exec(attrs)?.[2] || '');
      const rId = /\br:id=(["'])([^"']*)\1/.exec(attrs)?.[2] || '';
      const targetPath = relMap.get(rId);
      if (targetPath && files[targetPath]) {
        sheetSpecs.push({ name: name || `Sheet${sheetSpecs.length + 1}`, path: targetPath });
      }
    }
  }
  if (!sheetSpecs.length) {
    Object.keys(files)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
      .sort()
      .forEach((p, i) => sheetSpecs.push({ name: `Sheet${i + 1}`, path: p }));
  }

  const sheets: Record<string, any> = {};
  const sheetOrder: string[] = [];

  sheetSpecs.forEach((spec, idx) => {
    const id = `sheet-${idx + 1}`;
    sheetOrder.push(id);
    const xml = utf8Decoder.decode(files[spec.path]);
    const cellData: Record<number, Record<number, any>> = {};
    const columnData: Record<number, any> = {};
    const rowData: Record<number, any> = {};
    const mergeData: Array<{ startRow: number; endRow: number; startColumn: number; endColumn: number }> = [];
    let maxR = 0;
    let maxC = 0;

    // Column widths
    const colRe = /<col\b([^>]*)\/?\s*>/g;
    let cm: RegExpExecArray | null;
    while ((cm = colRe.exec(xml)) !== null) {
      const attrs = cm[1];
      const min = Number(/\bmin=(["'])(\d+)\1/.exec(attrs)?.[2] || 0);
      const max = Number(/\bmax=(["'])(\d+)\1/.exec(attrs)?.[2] || min);
      const width = Number(/\bwidth=(["'])([\d.]+)\1/.exec(attrs)?.[2] || 0);
      if (min > 0 && width > 0) {
        const px = Math.max(48, Math.round(width * 7.5));
        for (let c = min; c <= Math.min(max, min + 256); c += 1) {
          columnData[c - 1] = { w: px };
        }
      }
    }

    // Rows & cells
    const rowRe = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
    let rm: RegExpExecArray | null;
    let fallbackRow = 0;
    while ((rm = rowRe.exec(xml)) !== null) {
      const rAttrs = rm[1];
      const rBody = rm[2];
      const rNum = Number(/\br=(["'])(\d+)\1/.exec(rAttrs)?.[2] || ++fallbackRow);
      fallbackRow = rNum;
      const rIdx = rNum - 1;
      maxR = Math.max(maxR, rNum);
      const ht = Number(/\bht=(["'])([\d.]+)\1/.exec(rAttrs)?.[2] || 0);
      if (ht > 0) rowData[rIdx] = { h: Math.round(ht * 1.33) };

      const cellRe = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cellM: RegExpExecArray | null;
      let fallbackCol = 0;
      while ((cellM = cellRe.exec(rBody)) !== null) {
        const cAttrs = cellM[1];
        const cBody = cellM[2] || '';
        const refAttr = /\br=(["'])([A-Z]+\d+)\1/i.exec(cAttrs)?.[2];
        const parsed = refAttr ? parseCellRefSimple(refAttr) : null;
        const row = parsed ? parsed.row : rIdx;
        const col = parsed ? parsed.col : fallbackCol;
        fallbackCol = col + 1;
        maxC = Math.max(maxC, col + 1);

        const cellType = /\bt=(["'])([^"']+)\1/.exec(cAttrs)?.[2] || '';
        const fMatch = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(cBody);
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cBody);
        const formula = fMatch ? decodeXmlEntities(fMatch[1]).trim() : '';

        let entry: Record<string, any> | null = null;
        if (cellType === 's' && vMatch) {
          const sIdx = Number(vMatch[1].trim());
          entry = { v: sharedStrings[sIdx] ?? '', t: 1 };
        } else if (cellType === 'inlineStr') {
          let txt = '';
          const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
          let tm: RegExpExecArray | null;
          while ((tm = tRe.exec(cBody)) !== null) txt += decodeXmlEntities(tm[1]);
          entry = { v: txt, t: 1 };
        } else if (cellType === 'b' && vMatch) {
          entry = { v: vMatch[1].trim() === '1' ? 1 : 0, t: 3 };
        } else if ((cellType === 'str' || cellType === 'e') && vMatch) {
          entry = { v: decodeXmlEntities(vMatch[1]), t: 1 };
        } else if (vMatch) {
          const rawVal = decodeXmlEntities(vMatch[1]).trim();
          const num = Number(rawVal);
          entry = rawVal !== '' && Number.isFinite(num) ? { v: num, t: 2 } : { v: rawVal, t: 1 };
        } else if (formula) {
          entry = {};
        }

        if (entry) {
          if (formula) entry.f = formula.startsWith('=') ? formula : `=${formula}`;
          if (!cellData[row]) cellData[row] = {};
          cellData[row][col] = entry;
        }
      }
    }

    // Merged cells
    const mergeRe = /<mergeCell\b[^>]*\bref=(["'])([^"']+)\1[^>]*\/?\s*>/g;
    let mm: RegExpExecArray | null;
    while ((mm = mergeRe.exec(xml)) !== null) {
      const [sRef, eRef] = mm[2].split(':');
      const s = sRef ? parseCellRefSimple(sRef) : null;
      const e = eRef ? parseCellRefSimple(eRef) : null;
      if (s && e) {
        mergeData.push({ startRow: s.row, endRow: e.row, startColumn: s.col, endColumn: e.col });
      }
    }

    sheets[id] = {
      id,
      name: spec.name,
      rowCount: Math.max(100, maxR + 30),
      columnCount: Math.max(26, maxC + 6),
      cellData,
      columnData,
      rowData,
      mergeData,
    };
  });

  if (!sheetOrder.length) {
    sheetOrder.push('sheet-1');
    sheets['sheet-1'] = { id: 'sheet-1', name: 'Sheet1', rowCount: 100, columnCount: 26, cellData: {} };
  }

  return {
    id: meta.id,
    name: meta.name,
    appVersion: '3.0.0-alpha',
    locale: meta.locale,
    styles: {},
    sheetOrder,
    sheets,
  };
}
