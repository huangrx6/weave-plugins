import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  normalizeSpreadsheetXml,
  normalizeRelsXml,
  normalizeXlsxEntries,
  loadWorkbookResilient,
} from '../src/notes-library-ui/viewers/xlsxCompat.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const enc = new TextEncoder();
const dec = new TextDecoder();

test('normalizeSpreadsheetXml strips x:/ns0: prefixes, Strict OOXML URIs, BOM, and AlternateContent', () => {
  const raw = `\uFEFF<?xml version="1.0" encoding="UTF-8"?>
<x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
  <x:sheets>
    <x:sheet name="功能清单" sheetId="1" rel:id="rId1"/>
  </x:sheets>
  <mc:AlternateContent><mc:Choice Requires="x15"><x:weird/></mc:Choice><mc:Fallback><x:definedNames/></mc:Fallback></mc:AlternateContent>
</x:workbook>`;

  const out = normalizeSpreadsheetXml(raw);
  assert.ok(!out.startsWith('\uFEFF'));
  assert.match(out, /<workbook\b[^>]*xmlns="http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main"/);
  assert.match(out, /xmlns:r="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships"/);
  assert.match(out, /<sheets>/);
  assert.match(out, /<sheet name="功能清单" sheetId="1" r:id="rId1"\/>/);
  assert.match(out, /<definedNames\/>/);
  assert.doesNotMatch(out, /<x:|<\/x:|AlternateContent|rel:id=/);

  const strict = `<s:workbook xmlns:s="http://purl.oclc.org/ooxml/spreadsheetml/main" xmlns:r="http://purl.oclc.org/ooxml/officeDocument/2006/relationships"><s:sheets><s:sheet name="Strict" sheetId="1" r:id="rId1"/></s:sheets></s:workbook>`;
  const outStrict = normalizeSpreadsheetXml(strict);
  assert.match(outStrict, /xmlns="http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main"/);
  assert.match(outStrict, /xmlns:r="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships"/);
  assert.match(outStrict, /<sheet name="Strict"/);
});

test('normalizeRelsXml strips package prefixes and converts Strict Open XML relationship types', () => {
  const raw = `\uFEFF<pr:Relationships xmlns:pr="http://schemas.openxmlformats.org/package/2006/relationships">
  <pr:Relationship Id="rId1" Type="http://purl.oclc.org/ooxml/officeDocument/relationships/worksheet" Target="/xl/worksheets/Sheet1.xml"/>
</pr:Relationships>`;
  const out = normalizeRelsXml(raw);
  assert.match(out, /<Relationships\b[^>]*xmlns="http:\/\/schemas\.openxmlformats\.org\/package\/2006\/relationships"/);
  assert.match(out, /Type="http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships\/worksheet"/);
  assert.doesNotMatch(out, /<pr:|<\/pr:/);
});

test('normalizeXlsxEntries remaps case-mismatched paths, backslashes, arbitrary sheet names, and strips workbook extLst', () => {
  const files = {
    '_rels/.rels': enc.encode(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/xl/Workbook.xml"/></Relationships>`,
    ),
    'xl\\Workbook.xml': enc.encode(
      `<x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><x:sheets><x:sheet name="总览" sheetId="1" r:id="rId1"/></x:sheets><x:extLst><x:ext><x15:workbookPr/></x:ext></x:extLst></x:workbook>`,
    ),
    'xl\\_rels\\Workbook.xml.rels': enc.encode(
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="xl/worksheets/CustomSheet.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="/xl/SharedStrings.xml"/></Relationships>`,
    ),
    'xl/worksheets/CustomSheet.xml': enc.encode(
      `<x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
    ),
    'xl/SharedStrings.xml': enc.encode(
      `<x:sst xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="1" uniqueCount="1"><x:si><x:t>核心模块</x:t></x:si></x:sst>`,
    ),
  };

  const out = normalizeXlsxEntries(files);
  assert.ok(out['xl/workbook.xml']);
  assert.ok(out['xl/_rels/workbook.xml.rels']);
  assert.ok(out['xl/worksheets/sheet1.xml']);
  assert.ok(out['xl/sharedStrings.xml']);
  assert.doesNotMatch(dec.decode(out['xl/workbook.xml']), /extLst|<x:/);
  assert.match(dec.decode(out['xl/_rels/workbook.xml.rels']), /Target="worksheets\/sheet1\.xml"/);
  assert.match(dec.decode(out['xl/_rels/workbook.xml.rels']), /Target="sharedStrings\.xml"/);
  assert.match(dec.decode(out['xl/worksheets/sheet1.xml']), /<worksheet\b/);
  assert.match(dec.decode(out['xl/sharedStrings.xml']), /<sst\b/);
});

// End-to-end verification against real ExcelJS 4.4.0 when sibling dev deps are present locally
const weaveNodeModules = path.resolve(ROOT, '../weave/node_modules');
const localNodeModules = path.join(ROOT, 'node_modules');
const hasLocalExcelAndZip =
  existsSync(path.join(weaveNodeModules, 'exceljs')) && existsSync(path.join(localNodeModules, 'fflate'));

test('loadWorkbookResilient opens prefixed/strict/non-standard .xlsx files that crash raw ExcelJS 4.4.0', { skip: !hasLocalExcelAndZip }, async () => {
  const reqWeave = createRequire(path.join(weaveNodeModules, '_r.cjs'));
  const reqLocal = createRequire(path.join(localNodeModules, '_r.cjs'));
  const ExcelJS = reqWeave('exceljs');
  const { zipSync } = reqLocal('fflate');

  const prefixedWorkbookZip = zipSync({
    '[Content_Types].xml': enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`,
    ),
    '_rels/.rels': enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ),
    'xl/workbook.xml': enc.encode(
      `\uFEFF<?xml version="1.0" encoding="UTF-8"?><x:workbook xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><x:sheets><x:sheet name="功能清单" sheetId="1" r:id="rId1"/></x:sheets></x:workbook>`,
    ),
    'xl/_rels/workbook.xml.rels': enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="xl/worksheets/FeatureList.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="SharedStrings.xml"/></Relationships>`,
    ),
    'xl/worksheets/FeatureList.xml': enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1"><x:v>42</x:v></x:c></x:row></x:sheetData></x:worksheet>`,
    ),
    'xl/SharedStrings.xml': enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><x:sst xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="1" uniqueCount="1"><x:si><x:t>智能语音平台</x:t></x:si></x:sst>`,
    ),
  });

  // Case 1: Raw ExcelJS 4.4.0 throws the exact `Cannot read properties of undefined (reading 'sheets')`
  const rawWb = new ExcelJS.Workbook();
  await assert.rejects(
    () =>
      rawWb.xlsx.load(
        prefixedWorkbookZip.buffer.slice(
          prefixedWorkbookZip.byteOffset,
          prefixedWorkbookZip.byteOffset + prefixedWorkbookZip.byteLength,
        ),
      ),
    /reading 'sheets'/,
  );

  // loadWorkbookResilient opens it seamlessly!
  const wb1 = await loadWorkbookResilient(ExcelJS, prefixedWorkbookZip);
  assert.equal(wb1.worksheets.length, 1);
  assert.equal(wb1.worksheets[0].name, '功能清单');
  assert.equal(wb1.worksheets[0].getCell('A1').value, '智能语音平台');
  assert.equal(wb1.worksheets[0].getCell('B1').value, 42);

  // Case 2: Strict Open XML + prefixed `.rels` + non-`r:` rel attribute prefix
  const strictPrefixedZip = zipSync({
    '[Content_Types].xml': enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/></Types>`,
    ),
    '_rels/.rels': enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><pr:Relationships xmlns:pr="http://schemas.openxmlformats.org/package/2006/relationships"><pr:Relationship Id="rId1" Type="http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument" Target="/xl/Workbook.xml"/></pr:Relationships>`,
    ),
    'xl/Workbook.xml': enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><s:workbook xmlns:s="http://purl.oclc.org/ooxml/spreadsheetml/main" xmlns:rel="http://purl.oclc.org/ooxml/officeDocument/2006/relationships"><s:sheets><s:sheet name="Strict清单" sheetId="1" rel:id="rId1"/></s:sheets></s:workbook>`,
    ),
    'xl/_rels/Workbook.xml.rels': enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><pr:Relationships xmlns:pr="http://schemas.openxmlformats.org/package/2006/relationships"><pr:Relationship Id="rId1" Type="http://purl.oclc.org/ooxml/officeDocument/relationships/worksheet" Target="/xl/worksheets/Sheet1.xml"/></pr:Relationships>`,
    ),
    'xl/worksheets/Sheet1.xml': enc.encode(
      `<?xml version="1.0" encoding="UTF-8"?><s:worksheet xmlns:s="http://purl.oclc.org/ooxml/spreadsheetml/main"><s:sheetData><s:row r="1"><s:c r="A1" t="inlineStr"><s:is><s:t>兼容测试通过</s:t></s:is></s:c></s:row></s:sheetData></s:worksheet>`,
    ),
  });

  const wb2 = await loadWorkbookResilient(ExcelJS, strictPrefixedZip);
  assert.equal(wb2.worksheets.length, 1);
  assert.equal(wb2.worksheets[0].name, 'Strict清单');
  assert.equal(wb2.worksheets[0].getCell('A1').value, '兼容测试通过');
});
