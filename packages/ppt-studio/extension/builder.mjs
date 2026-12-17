import { prepareNetworks } from './network.mjs';
import { themeAsset } from './theme-assets.mjs';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { reviewCopy } from './copy-review.mjs';
import { writeGradients } from './gradient-export.mjs';
import { compileSlide } from './layout.mjs';
import { normalizeStyle, validateSlideEntry } from './presets.mjs';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS_DIR = path.join(HERE, 'scripts');
const VENDOR_PPTXGEN = path.join(HERE, 'vendor/pptxgen.cjs');

let cachedPptxGen = null;
let cachedEnvInfo = null;
let cachedPythonBin = null;

/**
 * Electron GUI apps on macOS inherit a minimal PATH (/usr/bin:/bin) missing
 * Homebrew, /usr/local/bin, and LibreOffice. Enrich PATH for all child processes.
 */
function buildEnhancedEnv() {
  const extraPaths =
    process.platform === 'darwin'
      ? [
          '/opt/homebrew/bin',
          '/opt/homebrew/sbin',
          '/usr/local/bin',
          '/Applications/LibreOffice.app/Contents/MacOS',
          path.join(os.homedir(), '.local/bin'),
          '/Library/Frameworks/Python.framework/Versions/Current/bin',
        ]
      : ['/usr/local/bin', path.join(os.homedir(), '.local/bin')];

  const existing = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const merged = [...new Set([...extraPaths, ...existing])].join(path.delimiter);
  return { ...process.env, PATH: merged };
}

async function resolvePythonBinary(force = false) {
  if (cachedPythonBin && !force) return cachedPythonBin;
  const env = buildEnhancedEnv();
  const candidates =
    process.platform === 'darwin'
      ? [
          '/opt/homebrew/bin/python3',
          '/usr/local/bin/python3',
          '/Library/Frameworks/Python.framework/Versions/Current/bin/python3',
          'python3',
          '/usr/bin/python3',
        ]
      : ['python3', 'python'];

  let firstWorking = null;
  for (const bin of candidates) {
    if (bin.startsWith('/') && !fs.existsSync(bin)) continue;
    try {
      await execFileAsync(bin, ['-c', 'import pptx, PIL, lxml'], { env, timeout: 6_000 });
      cachedPythonBin = bin;
      return bin;
    } catch {
      if (!firstWorking) {
        try {
          await execFileAsync(bin, ['--version'], { env, timeout: 4_000 });
          firstWorking = bin;
        } catch {
          // ignore
        }
      }
    }
  }
  cachedPythonBin = firstWorking || 'python3';
  return cachedPythonBin;
}

function getPptxGen() {
  if (!cachedPptxGen) {
    cachedPptxGen = require(VENDOR_PPTXGEN);
  }
  return cachedPptxGen;
}

function getImageDimensions(imgPath) {
  const buf = fs.readFileSync(imgPath);
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) break;
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker === 0xc0 || marker === 0xc2) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
  }
  return null;
}

function fitRectPreserveRatio(box, imgPath) {
  const dims = getImageDimensions(imgPath);
  if (!dims || !dims.width || !dims.height) return { x: box.x, y: box.y, w: box.w, h: box.h };
  const origRatio = dims.width / dims.height;
  const boxRatio = box.w / box.h;
  let w = box.w;
  let h = box.h;
  if (origRatio > boxRatio) h = w / origRatio;
  else w = h * origRatio;
  return {
    x: Number((box.x + (box.w - w) / 2).toFixed(4)),
    y: Number((box.y + (box.h - h) / 2).toFixed(4)),
    w: Number(w.toFixed(4)),
    h: Number(h.toFixed(4)),
  };
}

async function runPython(scriptName, args = [], timeout = 60_000) {
  const scriptPath = path.join(SCRIPTS_DIR, scriptName);
  const pyBin = await resolvePythonBinary();
  const env = buildEnhancedEnv();
  try {
    const { stdout, stderr } = await execFileAsync(pyBin, [scriptPath, ...args], {
      env,
      timeout,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { ok: true, code: 0, stdout: stdout || '', stderr: stderr || '', pyBin };
  } catch (error) {
    return {
      ok: false,
      code: typeof error.code === 'number' ? error.code : 1,
      stdout: error.stdout || '',
      stderr: error.stderr || error.message || '',
      pyBin,
    };
  }
}

export async function checkEnvironment(force = false) {
  if (cachedEnvInfo && !force) return cachedEnvInfo;
  const pyBin = await resolvePythonBinary(force);
  const fallback = {
    checkedAt: Date.now(),
    pythonBin: pyBin,
    pythonOk: false,
    depsOk: false,
    sofficeAvailable: false,
    pdftoppmAvailable: false,
    recommendedFont:
      process.platform === 'darwin'
        ? 'PingFang SC'
        : process.platform === 'win32'
          ? 'Microsoft YaHei'
          : 'Noto Sans CJK SC',
    cjkFonts: [],
    raw: null,
  };
  const res = await runPython('check_env.py', ['--json'], 20_000);
  if (res.stdout) {
    try {
      const parsed = JSON.parse(res.stdout);
      const pyModules = parsed.python_modules || parsed.python?.modules || {};
      const binaries = parsed.binaries || {};
      const sofficeOk = Boolean(
        binaries.soffice?.available ??
        parsed.soffice?.available ??
        (typeof parsed.soffice === 'string' ? parsed.soffice : parsed.libreoffice),
      );
      const pdftoppmOk = Boolean(
        binaries.pdftoppm?.available ??
        parsed.pdftoppm?.available ??
        (typeof parsed.pdftoppm === 'string' ? parsed.pdftoppm : parsed.poppler),
      );
      const depsOk = Boolean(
        (pyModules.pptx ?? pyModules['python-pptx'] ?? parsed.python_deps?.['python-pptx']) !== false &&
        (pyModules.PIL ?? pyModules.Pillow ?? parsed.python_deps?.Pillow) !== false &&
        (pyModules.lxml ?? parsed.python_deps?.lxml) !== false,
      );
      const detectedFont = parsed.recommended_font || parsed.fonts?.recommended_font;
      const recommendedFont =
        detectedFont && detectedFont !== 'Arial' ? detectedFont : fallback.recommendedFont;
      cachedEnvInfo = {
        checkedAt: Date.now(),
        pythonBin: pyBin,
        pythonOk: true,
        depsOk,
        sofficeAvailable: sofficeOk,
        pdftoppmAvailable: pdftoppmOk,
        recommendedFont,
        cjkFonts: parsed.cjk_fonts || parsed.fonts?.cjk_fonts || [],
        raw: parsed,
      };
      return cachedEnvInfo;
    } catch {
      // ignore parse failure
    }
  }
  cachedEnvInfo = fallback;
  return cachedEnvInfo;
}

/**
 * Sanitize model-authored SVG and rasterize it into a crisp high-DPI PNG so
 * PowerPoint embeds a distortion-free bitmap while the UI shows vector clarity.
 */
export function sanitizeSvgMarkup(rawSvg) {
  let svg = String(rawSvg || '').trim();
  if (!svg.includes('<svg')) {
    throw new Error('SVG 内容必须包含 <svg> 根元素');
  }
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
  if (!/xmlns=/.test(svg)) {
    svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return svg;
}

export async function rasterizeSvgToPng(svgPath, outPngPath, sizePx = 1600) {
  const env = buildEnhancedEnv();
  const outDir = path.dirname(outPngPath);
  fs.mkdirSync(outDir, { recursive: true });

  // 1. macOS native WebKit/CoreGraphics qlmanage (fast, full PingFang SC support)
  if (process.platform === 'darwin' && fs.existsSync('/usr/bin/qlmanage')) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppt-svg-ql-'));
    try {
      await execFileAsync('/usr/bin/qlmanage', ['-t', '-s', String(sizePx), '-o', tmpDir, svgPath], {
        env,
        timeout: 25_000,
      });
      const generated = path.join(tmpDir, `${path.basename(svgPath)}.png`);
      if (fs.existsSync(generated)) {
        // qlmanage pads output to a 1:1 square (often with opaque white or transparent margins);
        // auto-crop matching outer corner padding via ImageChops.difference to preserve SVG aspect ratio.
        const pyBin = await resolvePythonBinary();
        try {
          await execFileAsync(
            pyBin,
            [
              '-c',
              'import sys; from PIL import Image, ImageChops; im=Image.open(sys.argv[1]).convert("RGBA"); rgb=im.convert("RGB"); bg=Image.new("RGB", rgb.size, rgb.getpixel((0, rgb.size[1]-1))); bb=ImageChops.difference(rgb, bg).getbbox(); (im.crop(bb) if bb else im).save(sys.argv[2], "PNG")',
              generated,
              outPngPath,
            ],
            { env, timeout: 10_000 },
          );
        } catch {
          fs.copyFileSync(generated, outPngPath);
        }
        return { ok: true, method: 'qlmanage', pngPath: outPngPath };
      }
    } catch {
      // fall through
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  // 2. rsvg-convert (Linux / Homebrew librsvg)
  try {
    await execFileAsync('rsvg-convert', ['-w', String(sizePx), '-o', outPngPath, svgPath], {
      env,
      timeout: 20_000,
    });
    if (fs.existsSync(outPngPath)) {
      return { ok: true, method: 'rsvg-convert', pngPath: outPngPath };
    }
  } catch {
    // fall through
  }

  // 3. LibreOffice headless fallback
  try {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppt-svg-lo-'));
    try {
      await execFileAsync('soffice', ['--headless', '--convert-to', 'png', '--outdir', tmpDir, svgPath], {
        env,
        timeout: 30_000,
      });
      const candidate = path.join(tmpDir, `${path.basename(svgPath, path.extname(svgPath))}.png`);
      if (fs.existsSync(candidate)) {
        fs.copyFileSync(candidate, outPngPath);
        return { ok: true, method: 'soffice', pngPath: outPngPath };
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  } catch {
    // fall through
  }

  return { ok: false, method: 'none', pngPath: null };
}

async function ensureIconPng(iconSpec, colorHex, cacheDir) {
  if (!iconSpec) return null;

  const safeName = `${String(iconSpec).replace(/[^a-zA-Z0-9_-]/g, '_')}_${colorHex}.png`;
  const outPath = path.join(cacheDir, safeName);
  if (fs.existsSync(outPath)) return outPath;
  fs.mkdirSync(cacheDir, { recursive: true });
  const res = await runPython(
    'render_builtin_icon.py',
    ['--icon', String(iconSpec), '--color', colorHex, '--size', '256', '--out', outPath],
    15_000,
  );
  return res.ok && fs.existsSync(outPath) ? outPath : null;
}

function resolveAsset(spec, deckDir) {
  if (!spec) return null;

  if (deckDir) {
    const rel = path.resolve(deckDir, spec);
    if (
      rel.startsWith(path.resolve(deckDir, 'assets') + path.sep) &&
      /\.(png|jpe?g|gif|webp|svg)$/i.test(rel) &&
      fs.existsSync(rel)
    )
      return rel;
  }
  return null;
}

function collectPlanIcons(plans) {
  const specs = new Set();
  for (const plan of plans || []) {
    for (const el of plan.elements || []) {
      if (el.type === 'image' && typeof el.options?.path === 'string' && el.options.path.startsWith('icon:')) {
        specs.add(el.options.path.slice(5));
      }
    }
  }
  return [...specs];
}

export async function buildDeckPptx(deck, deckDir) {
  const slides = Array.isArray(deck.slides) ? deck.slides : [];
  if (slides.length === 0) {
    throw new Error('文稿尚未包含任何幻灯片，请先写入至少 1 页再构建');
  }
  const validationErrors = [];
  slides.forEach((s, idx) => validationErrors.push(...validateSlideEntry(s, idx + 1)));
  if (validationErrors.length > 0) {
    throw new Error(`构建前校验失败：\n- ${validationErrors.join('\n- ')}`);
  }

  fs.mkdirSync(deckDir, { recursive: true });
  const env = await checkEnvironment();
  const style = normalizeStyle(deck.style || {}, env.recommendedFont);
  const plans = (await prepareNetworks(slides)).map((entry, i) => compileSlide(entry, style, i + 1, slides.length));
  plans.forEach((plan,i)=>{
    if(plan.layoutError)throw new Error('第 '+(i+1)+' 页'+plan.layoutError);
  });
  const iconCacheDir = path.join(deckDir, '.icon-cache');
  const iconMap = new Map();

  for (const entry of collectPlanIcons(plans)) {
    const [iconSpec, iconColor] = entry.split('::');
    const pngPath = await ensureIconPng(iconSpec, iconColor || 'FFFFFF', iconCacheDir);
    if (pngPath) iconMap.set(entry, pngPath);
  }

  const PptxGenJS = getPptxGen();
  const pptx = new PptxGenJS();
  pptx.layout = style.size.layout || 'LAYOUT_WIDE';
  if (deck.title) pptx.title = deck.title;
  if (deck.author) pptx.author = deck.author;

  fs.writeFileSync(path.join(deckDir, 'render.json'), JSON.stringify(plans, null, 2));
  for (const [idx, plan] of plans.entries()) {
    const slide = pptx.addSlide();
    const photo=plan.background.photo;
    if (photo) {
      const image=resolveAsset(photo.path,deckDir);
      if (!image) throw Error('第 '+(idx+1)+' 页背景图文件缺失');
      const dim=getImageDimensions(image);
      if (!dim?.width || !dim?.height) throw Error('第 '+(idx+1)+' 页背景图格式无效');
      // Store as an editable back layer. Some readers ignore srcRect on p:bg.
      slide.addImage({path:image,objectName:'photo-background',altText:'场景背景',x:0,y:0,
        w:dim.width/96,h:dim.height/96,sizing:{type:'cover',w:plan.width,h:plan.height}});
      slide.addShape('rect',{objectName:'photo-scrim',x:0,y:0,w:plan.width,h:plan.height,
        fill:{color:plan.background.color},line:{transparency:100}});
    } else slide.background = plan.artwork ? {path:themeAsset(plan.artwork)} : {color:plan.background.color};
    for (const { type, data, displayText, options, kind } of plan.elements) {
      const opt = structuredClone(options);
      switch (type) {
        case 'text':
          slide.addText(displayText ?? data, opt);
          break;
        case 'shape':
          slide.addShape(kind, opt);
          break;
        case 'chart':
          slide.addChart(kind, data, opt);
          break;
        case 'table':
          slide.addTable(data, opt);
          break;
        case 'image': {
          const icon = opt.path.startsWith('icon:');
          const image = opt.path.startsWith('theme:')
            ? themeAsset(opt.path.slice(6))
            : icon ? iconMap.get(opt.path.slice(5)) : resolveAsset(opt.path, deckDir);
          if (!image) {
            if (!icon) throw new Error('第 ' + (idx + 1) + ' 页配图文件缺失，请重新导入或切换无图版');
            if (opt.fallback)
              slide.addText(opt.fallback, {
                x: opt.x,
                y: opt.y,
                w: opt.w,
                h: opt.h,
                margin: 0,
                color: 'FFFFFF',
                align: 'center',
                fontSize: 12,
              });
            break;
          }
          slide.addImage({ ...opt, ...fitRectPreserveRatio(opt, image), path: image });
          break;
        }
      }
    }
    if (slides[idx].notes) slide.addNotes(String(slides[idx].notes));
  }

  const outPath = path.join(deckDir, 'deck.pptx');
  fs.mkdirSync(deckDir, { recursive: true });
  await pptx.writeFile({ fileName: outPath });
  writeGradients(outPath,plans);
  const stat = fs.statSync(outPath);
  return { pptxPath: outPath, bytes: stat.size, slideCount: slides.length, copyReview:reviewCopy(slides,deck.outline,plans), design:plans.map((plan,i)=>({slide:i+1,...plan.design})) };
}

export async function runBuildAndQa(deck, deckDir, { renderVisual = true } = {}) {
  const startedAt = Date.now();
  const env = await checkEnvironment();
  const buildInfo = await buildDeckPptx(deck, deckDir);
  const qaDir = path.join(deckDir, 'qa');
  const pagesDir = path.join(qaDir, 'pages');
  fs.mkdirSync(qaDir, { recursive: true });

  // 10.1 Measurement layer
  const measureJsonPath = path.join(qaDir, 'measure.json');
  let measure = {
    available: false,
    passed: false,
    errorCount: 0,
    warningCount: 0,
    issues: [],
    rawOutput: '',
  };
  if (env.pythonOk) {
    fs.rmSync(measureJsonPath, { force: true });
    const mRes = await runPython('measure_pptx.py', [buildInfo.pptxPath, '--json', measureJsonPath], 45_000);
    if (fs.existsSync(measureJsonPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(measureJsonPath, 'utf8'));
        const issues = [];
        const slideList = Array.isArray(parsed.slides) ? parsed.slides : [];
        for (const s of slideList) {
          const slideNum = s.slide ?? s.page ?? 0;
          for (const err of s.errors || s.issues || []) {
            issues.push({
              slide: err.slide ?? slideNum,
              severity: err.severity || 'error',
              type: err.type || err.kind || 'measure',
              shape: err.shape || err.shape_name || '',
              message: err.message || err.detail || String(err),
              bbox:
                err.bbox ||
                err.box ||
                (Number.isFinite(err.x) ? { x: err.x, y: err.y, w: err.w, h: err.h } : null),
            });
          }
          for (const warn of s.warnings || []) {
            issues.push({
              slide: warn.slide ?? slideNum,
              severity: 'warning',
              type: warn.type || warn.kind || 'warning',
              shape: warn.shape || warn.shape_name || '',
              message: warn.message || warn.detail || String(warn),
              bbox: warn.bbox || warn.box || null,
            });
          }
        }
        if (issues.length === 0 && Array.isArray(parsed.issues)) {
          for (const err of parsed.issues) {
            issues.push({
              slide: err.slide ?? err.page ?? 0,
              severity: err.severity || 'error',
              type: err.type || err.kind || 'measure',
              shape: err.shape || err.shape_name || '',
              message: err.message || err.detail || String(err),
              bbox:
                err.bbox ||
                err.box ||
                (err.coords_in
                  ? { x: err.coords_in[0], y: err.coords_in[1], w: err.coords_in[2], h: err.coords_in[3] }
                  : null),
            });
          }
        }
        const errCount =
          parsed.error_count ??
          parsed.summary?.errors ??
          issues.filter((i) => i.severity !== 'warning').length;
        const warnCount =
          parsed.warning_count ??
          parsed.summary?.warnings ??
          issues.filter((i) => i.severity === 'warning').length;
        measure = {
          available: true,
          passed: errCount === 0,
          errorCount: errCount,
          warningCount: warnCount,
          issues,
          rawOutput: (mRes.stdout || mRes.stderr || '').slice(0, 2000),
        };
      } catch (e) {
        measure = {
          available: true,
          passed: false,
          errorCount: 1,
          warningCount: 0,
          issues: [
            {
              slide: 0,
              severity: 'error',
              type: 'parse',
              shape: '',
              message: `解析测量报告失败: ${e.message}`,
            },
          ],
          rawOutput: mRes.stderr || '',
        };
      }
    } else {
      measure = {
        available: false,
        passed: false,
        errorCount: 1,
        warningCount: 0,
        issues: [
          {
            slide: 0,
            severity: 'error',
            type: 'env',
            shape: '',
            message: (mRes.stderr || 'Python 依赖 python-pptx/Pillow 未就绪').slice(0, 300),
          },
        ],
        rawOutput: mRes.stderr || '',
      };
    }
  }

  // 10.5 Final validation (slide_text + office/validate)
  let structure = {
    available: Boolean(env.pythonOk && env.depsOk),
    passed: false,
    textPassed: false,
    ooxmlPassed: false,
    textWarnings: [],
    ooxmlErrors: [],
    rawText: '',
    rawValidate: '',
  };
  if (env.pythonOk) {
    const [tRes, vRes] = await Promise.all([
      env.depsOk
        ? runPython('slide_text.py', [buildInfo.pptxPath], 30_000)
        : Promise.resolve({ ok: false, stdout: '', stderr: '' }),
      runPython('office/validate.py', [buildInfo.pptxPath], 30_000),
    ]);
    const textWarnings = [];
    if (env.depsOk) {
      const combinedText = `${tRes.stdout}\n${tRes.stderr}`;
      for (const line of combinedText.split('\n')) {
        if (!line.startsWith('✓') && /warn|error|placeholder|todo|tbd|lorem|xxx/i.test(line) && line.trim()) {
          textWarnings.push(line.trim());
        }
      }
    }
    const ooxmlErrors = [];
    if (!vRes.ok) {
      for (const line of `${vRes.stdout}\n${vRes.stderr}`.split('\n')) {
        if (line.trim()) ooxmlErrors.push(line.trim());
      }
    }
    structure = {
      available: Boolean(env.depsOk),
      passed: Boolean(env.depsOk) && tRes.ok && vRes.ok,
      textPassed: Boolean(env.depsOk) && tRes.ok,
      ooxmlPassed: vRes.ok,
      textWarnings: textWarnings.slice(0, 20),
      ooxmlErrors: ooxmlErrors.slice(0, 20),
      rawText: tRes.stdout.slice(0, 2000),
      rawValidate: (vRes.stdout || vRes.stderr).slice(0, 2000),
    };
  }

  // 10.2 Visual rendering (LibreOffice + pdftoppm)
  const pdfPath = path.join(qaDir, 'deck.pdf');
  let visual = {
    available: Boolean(env.sofficeAvailable && env.pdftoppmAvailable),
    rendered: false,
    degradedReason:
      env.sofficeAvailable && env.pdftoppmAvailable
        ? ''
        : '本机未检测到 LibreOffice (soffice) 或 Poppler (pdftoppm)，视觉层降级为前端同构预览 + 测量层/结构校验。',
    pages: [],
    quadrants: {},
    pdfPath: null,
  };

  const linePath = path.join(qaDir, 'lines.json');
  fs.rmSync(linePath, { force: true });
  if (!renderVisual) visual.degradedReason = '本次只做预检，未检查实际渲染断行';
  if (renderVisual && visual.available) {
    fs.rmSync(pdfPath, { force: true });
    fs.rmSync(pagesDir, { recursive: true, force: true });
    fs.mkdirSync(pagesDir, { recursive: true });
    const vRes = await runPython(
      'office/soffice.py',
      [buildInfo.pptxPath, '--out-pdf', pdfPath, '--png-dir', pagesDir, '--dpi', '180', '--quadrants'],
      120_000,
    );
    if (vRes.ok && fs.existsSync(pagesDir)) {
      const files = fs
        .readdirSync(pagesDir)
        .filter((f) => /\.png$/i.test(f))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      const quadDir = path.join(pagesDir, 'quadrants');
      const quadrants = {};
      if (fs.existsSync(quadDir)) {
        const qFiles = fs
          .readdirSync(quadDir)
          .filter((f) => /\.png$/i.test(f))
          .sort();
        for (const qf of qFiles) {
          const m = /(\d+)/.exec(qf);
          const slideNum = m ? Number(m[1]) : 0;
          if (slideNum > 0) {
            if (!quadrants[slideNum]) quadrants[slideNum] = [];
            quadrants[slideNum].push(`qa/pages/quadrants/${qf}`);
          }
        }
      }
      visual = {
        available: true,
        rendered: files.length > 0,
        degradedReason: files.length > 0 ? '' : (vRes.stderr || '未能导出渲染 PNG').slice(0, 300),
        pages: files.map((f, idx) => ({
          slide: idx + 1,
          relPath: `qa/pages/${f}`,
          absPath: path.join(pagesDir, f),
        })),
        quadrants,
        pdfPath: fs.existsSync(pdfPath) ? 'qa/deck.pdf' : null,
      };
    } else {
      visual.degradedReason = (vRes.stderr || vRes.stdout || 'LibreOffice 渲染失败').slice(0, 300);
    }
  }

  visual.checked = false;
  visual.issues = [];
  if (visual.rendered && visual.pdfPath && visual.pages.length === buildInfo.slideCount) {
    const check = await runPython('check_lines.py', [path.join(deckDir,'render.json'), pdfPath, linePath], 32000);
    if (check.ok && fs.existsSync(linePath)) {
      const result = JSON.parse(fs.readFileSync(linePath, 'utf8'));
      Object.assign(visual, result);
    } else {
      visual.degradedReason = '无法读取实际断行，请检查 Poppler 的 pdftotext。' + check.stderr?.slice(-180);
    }
  } else if (visual.rendered) {
    visual.degradedReason = '渲染页数与文稿不一致，请重新构建';
  }
  const measureOk = measure.available ? measure.passed : true;
  const structureOk = structure.available ? structure.passed : (env.pythonOk ? structure.ooxmlPassed : true);
  const qa = {
    design: buildInfo.design,
    copyReview: buildInfo.copyReview,
    runAt: Date.now(),
    durationMs: Date.now() - startedAt,
    deckRevision: deck.revision,
    preflightPassed: measureOk && structureOk,
    passed: measureOk && structureOk && visual.checked && visual.passed,
    measure,
    structure,
    visual,
  };

  const buildMeta = {
    builtAt: Date.now(),
    slideCount: buildInfo.slideCount,
    pptxBytes: buildInfo.bytes,
    pptxRelPath: 'deck.pptx',
    pptxAbsPath: buildInfo.pptxPath,
    pdfRelPath: visual.pdfPath,
    pdfAbsPath: visual.pdfPath ? pdfPath : null,
  };

  return { qa, buildMeta };
}

export function readDeckFileBase64(deckDir, relPath) {
  const normalized = path.normalize(String(relPath || '')).replace(/^(\.\.(\/|\\|$))+/, '');
  const full = path.resolve(deckDir, normalized);
  if (!full.startsWith(path.resolve(deckDir) + path.sep)) {
    throw new Error('拒绝访问文稿目录之外的路径');
  }
  if (!fs.existsSync(full)) {
    throw new Error(`文件不存在：${normalized}`);
  }
  const buf = fs.readFileSync(full);
  const ext = path.extname(full).toLowerCase();
  const mime =
    ext === '.pptx'
      ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
      : ext === '.pdf'
        ? 'application/pdf'
        : ext === '.png'
          ? 'image/png'
          : ext === '.jpg' || ext === '.jpeg'
            ? 'image/jpeg'
            : ext === '.svg'
              ? 'image/svg+xml'
              : 'application/octet-stream';
  return {
    filename: path.basename(full),
    mime,
    bytes: buf.length,
    base64: buf.toString('base64'),
    dataUrl: `data:${mime};base64,${buf.toString('base64')}`,
  };
}
