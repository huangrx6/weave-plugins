import {library,applyRecipe,signatureOf} from './asset-library.mjs';
import { planRhythm } from './rhythm.mjs';
import { themeAsset } from './theme-assets.mjs';
import { canIllustrate, remainingPages, normalizeSlide, promptSheet, paginate } from './design.mjs';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  PROTOTYPE_LIST,
  PROTOTYPE_META,
  STYLE_FAMILIES,
  buildDefaultStyle,
  createSampleDeckPayload,
  normalizeStyle,
  validateSlideEntry,
} from './presets.mjs';

const MAX_ASSET_BYTES = 12 * 1024 * 1024;

function writeAtomic(destination, content) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const staging = `${destination}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(staging, content, {
      encoding: typeof content === 'string' ? 'utf8' : undefined,
      mode: 0o600,
    });
    fs.renameSync(staging, destination);
  } finally {
    fs.rmSync(staging, { force: true });
  }
}

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function sanitizeSlug(value) {
  return String(value ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
}

function normalizeSlideId(raw) {
  const s = String(raw || '').trim();
  return s && /^[a-zA-Z0-9_-]{1,64}$/.test(s) ? s : `s_${randomUUID().slice(0, 8)}`;
}

function normalizeOutlineItem(item, idx) {
  const proto = PROTOTYPE_LIST.includes(item?.prototype) ? item.prototype : 'points';
  return {
    id: normalizeSlideId(item?.id || `o_${idx + 1}`),
    title: String(item?.title || `第 ${idx + 1} 页`)
      .trim()
      .slice(0, 120),
    coreMessage: String(item?.coreMessage || '')
      .trim()
      .slice(0, 400),
    prototype: proto,
    ...(Array.isArray(item?.keyFacts) && {
      keyFacts: [...new Set(item.keyFacts.filter(v=>typeof v==='string'&&v.trim()).map(v=>v.trim()))],
    }),
    ...(item?.visualSubject?.trim?.() ? { visualSubject: item.visualSubject.trim().slice(0, 320) } : {}),
    dataNote: String(item?.dataNote || '')
      .trim()
      .slice(0, 200),
  };
}

function hydrateDeckRow(row) {
  if (!row) return null;
  const outline = safeJsonParse(row.outline_json, []);
  const slides = safeJsonParse(row.slides_json, []).map(normalizeSlide);
  const outlineConfirmed = Boolean(row.outline_confirmed);
  const styleLocked = Boolean(row.style_locked);
  const trialConfirmed = Boolean(row.trial_confirmed);
  const needsTrialGate = outline.length > 6;
  const qa = safeJsonParse(row.qa_json, null);
  // A legacy PNG export did not inspect actual line breaks.
  if (qa?.passed && !qa.visual?.checked) {
    qa.passed = false;
    qa.visual = { ...qa.visual, checked: false, issues: [], degradedReason: '请重新构建，旧报告未检查实际断行' };
  }

  let pendingGate = null;
  if (outline.length > 0 && !outlineConfirmed) {
    pendingGate = 'outline';
  } else if (outlineConfirmed && !styleLocked) {
    pendingGate = 'style';
  } else if (needsTrialGate && !trialConfirmed && slides.length > 0) {
    pendingGate = 'trial';
  }

  return {
    id: row.id,
    code: row.code,
    title: row.title,
    author: row.author || '',
    stage: row.stage === 'ready' && !qa?.passed ? 'full' : row.stage || 'clarify',
    brief: safeJsonParse(row.brief_json, {}),
    outline,
    outlineConfirmed,
    styleCandidates: safeJsonParse(row.style_candidates_json, []),
    style: safeJsonParse(row.style_json, null),
    styleLocked,
    trialConfirmed,
    pendingGate,
    slides,
    qa,
    buildMeta: safeJsonParse(row.build_meta_json, null),
    revision: Number(row.revision) || 1,
    archived: Boolean(row.archived),
    createdAt: Number(row.created_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
  };
}

function summarizeDeckRow(row, includeCover) {
  const deck = hydrateDeckRow(row);
  const first = includeCover && deck.style && deck.slides[0];
  return {
    ...(first && { preview: { style: deck.style, slide: { id: first.id, prototype: first.prototype, slots: first.slots } } }),
    id: deck.id,
    code: deck.code,
    title: deck.title,
    author: deck.author,
    stage: deck.stage,
    styleName: deck.style?.name || '',
    styleLocked: deck.styleLocked,
    outlineConfirmed: deck.outlineConfirmed,
    trialConfirmed: deck.trialConfirmed,
    pendingGate: deck.pendingGate,
    outlineCount: deck.outline.length,
    slideCount: deck.slides.length,
    measureErrors: deck.qa?.measure?.errorCount ?? null,
    qaPassed: deck.qa ? Boolean(deck.qa.passed) : null,
    revision: deck.revision,
    archived: deck.archived,
    updatedAt: deck.updatedAt,
  };
}

export function openPptStore(dataDirectory) {
  fs.mkdirSync(dataDirectory, { recursive: true });
  const decksRoot = path.join(dataDirectory, 'decks');
  fs.mkdirSync(decksRoot, { recursive: true });
  const dbPath = path.join(dataDirectory, 'ppt-studio.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS decks (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      stage TEXT NOT NULL DEFAULT 'clarify',
      brief_json TEXT NOT NULL DEFAULT '{}',
      outline_json TEXT NOT NULL DEFAULT '[]',
      outline_confirmed INTEGER NOT NULL DEFAULT 0,
      style_candidates_json TEXT NOT NULL DEFAULT '[]',
      style_json TEXT NOT NULL DEFAULT 'null',
      style_locked INTEGER NOT NULL DEFAULT 0,
      trial_confirmed INTEGER NOT NULL DEFAULT 0,
      slides_json TEXT NOT NULL DEFAULT '[]',
      qa_json TEXT NOT NULL DEFAULT 'null',
      build_meta_json TEXT NOT NULL DEFAULT 'null',
      revision INTEGER NOT NULL DEFAULT 1,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS previous_slides (
      deck_id TEXT PRIMARY KEY,
      slides_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS session_bindings (
      conversation_id TEXT PRIMARY KEY,
      deck_id TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  // Safe migration for v1.0.0 databases
  const cols = new Set(
    db
      .prepare(`PRAGMA table_info(decks)`)
      .all()
      .map((c) => c.name),
  );
  if (!cols.has('trial_confirmed')) {
    db.exec(`ALTER TABLE decks ADD COLUMN trial_confirmed INTEGER NOT NULL DEFAULT 0;`);
  }

  function deckDir(deckId) {
    const clean = sanitizeSlug(deckId);
    if (!clean) throw new Error('无效的文稿 ID');
    const dir = path.join(decksRoot, clean);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  function nextDeckCode() {
    let maxNum = 0;
    const all = db.prepare(`SELECT code FROM decks`).all();
    for (const item of all) {
      const m = /^PPT-(\d+)$/.exec(item.code || '');
      if (m) maxNum = Math.max(maxNum, Number(m[1]) || 0);
    }
    return `PPT-${String(maxNum + 1).padStart(3, '0')}`;
  }

  function syncDeckFiles(deck) {
    const dir = deckDir(deck.id);
    if (deck.style) {
      writeAtomic(path.join(dir, 'style.json'), `${JSON.stringify(deck.style, null, 2)}\n`);
    }
    const contentDoc = {
      title: deck.title,
      author: deck.author || '',
      slides: (deck.slides || []).map(({ id, prototype, slots, notes }) => ({
        id,
        prototype,
        slots,
        ...(notes ? { notes } : {}),
      })),
    };
    writeAtomic(path.join(dir, 'content.json'), `${JSON.stringify(contentDoc, null, 2)}\n`);
    if (deck.style) writeAtomic(path.join(dir, 'images.md'), promptSheet(deck.slides, deck.style));
    return dir;
  }

  function getAttachedDeckId(conversationId) {
    if (!conversationId) return null;
    const row = db
      .prepare(`SELECT deck_id FROM session_bindings WHERE conversation_id = ?`)
      .get(String(conversationId));
    if (!row?.deck_id) return null;
    const exists = db.prepare(`SELECT id FROM decks WHERE id = ? AND archived = 0`).get(row.deck_id);
    return exists ? row.deck_id : null;
  }

  function attachDeck(conversationId, deckRef) {
    if (!conversationId) return null;
    const convKey = String(conversationId);
    if (deckRef === null || deckRef === '') {
      db.prepare(`DELETE FROM session_bindings WHERE conversation_id = ?`).run(convKey);
      return null;
    }
    const deck = getDeck(deckRef);
    if (!deck) throw new Error(`未找到演示文稿：${deckRef}`);
    db.prepare(
      `
      INSERT INTO session_bindings (conversation_id, deck_id, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(conversation_id) DO UPDATE SET deck_id = excluded.deck_id, updated_at = excluded.updated_at
    `,
    ).run(convKey, deck.id, Date.now());
    return deck;
  }

  function getDeck(ref) {
    if (!ref) return null;
    const key = String(ref).trim();
    const row = db.prepare(`SELECT * FROM decks WHERE id = ? OR UPPER(code) = UPPER(?)`).get(key, key);
    return hydrateDeckRow(row);
  }

  function resolveDeck(ref, conversationId) {
    if (ref) {
      const found = getDeck(ref);
      if (!found) throw new Error(`未找到演示文稿：${ref}`);
      return found;
    }
    if (conversationId) {
      const attachedId = getAttachedDeckId(conversationId);
      if (attachedId) {
        const found = getDeck(attachedId);
        if (found) return found;
      }
    }
    return null;
  }

  function listDecks({ includeArchived = false, includeCovers = false } = {}) {
    const rows = includeArchived
      ? db.prepare(`SELECT * FROM decks ORDER BY updated_at DESC`).all()
      : db.prepare(`SELECT * FROM decks WHERE archived = 0 ORDER BY updated_at DESC`).all();
    return rows.map((row) => summarizeDeckRow(row, includeCovers));
  }

  function createDeck({
    title = '未命名演示文稿',
    author = '',
    brief = {},
    recommendedFont = 'PingFang SC',
    conversationId = null,
    familyId = 'business',
    sample = false,
  } = {}) {
    const now = Date.now();
    const id = `deck_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const code = nextDeckCode();
    if (sample) {
      const payload = createSampleDeckPayload(recommendedFont);
      const assets = path.join(deckDir(id), 'assets');
      fs.mkdirSync(assets, { recursive: true });
      fs.copyFileSync(
        new URL('./examples/cold-brew.png', import.meta.url),
        path.join(assets, 'cold-brew.png'),
      );
      db.prepare(
        `
        INSERT INTO decks (
          id, code, title, author, stage, brief_json, outline_json, outline_confirmed,
          style_candidates_json, style_json, style_locked, trial_confirmed, slides_json, revision, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `,
      ).run(
        id,
        code,
        payload.title,
        payload.author,
        payload.stage,
        JSON.stringify(payload.brief),
        JSON.stringify(payload.outline),
        1,
        JSON.stringify(payload.styleCandidates),
        JSON.stringify(payload.style),
        1,
        1,
        JSON.stringify(payload.slides),
        now,
        now,
      );
    } else {
      const cleanTitle =
        String(title || '未命名演示文稿')
          .trim()
          .slice(0, 120) || '未命名演示文稿';
      const defaultStyle = buildDefaultStyle(recommendedFont, familyId);
      db.prepare(
        `
        INSERT INTO decks (
          id, code, title, author, stage, brief_json, outline_json, outline_confirmed,
          style_candidates_json, style_json, style_locked, trial_confirmed, slides_json, revision, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'clarify', ?, '[]', 0, '[]', ?, 0, 0, '[]', 1, ?, ?)
      `,
      ).run(
        id,
        code,
        cleanTitle,
        String(author || '')
          .trim()
          .slice(0, 80),
        JSON.stringify(brief || {}),
        JSON.stringify(defaultStyle),
        now,
        now,
      );
    }
    const created = getDeck(id);
    syncDeckFiles(created);
    if (conversationId) attachDeck(conversationId, id);
    return created;
  }

  function renameDeck(deckRef, title, author) {
    const deck = getDeck(deckRef);
    if (!deck) throw new Error(`未找到演示文稿：${deckRef}`);
    const nextTitle =
      String(title ?? deck.title)
        .trim()
        .slice(0, 120) || deck.title;
    const nextAuthor = author !== undefined ? String(author).trim().slice(0, 80) : deck.author;
    const now = Date.now();
    db.prepare(
      `UPDATE decks SET title = ?, author = ?, revision = revision + 1, updated_at = ? WHERE id = ?`,
    ).run(nextTitle, nextAuthor, now, deck.id);
    const updated = getDeck(deck.id);
    syncDeckFiles(updated);
    return updated;
  }

  function deleteDeck(deckRef) {
    const deck = getDeck(deckRef);
    if (!deck) throw new Error(`未找到演示文稿：${deckRef}`);
    db.prepare(`DELETE FROM session_bindings WHERE deck_id = ?`).run(deck.id);
    db.prepare(`DELETE FROM previous_slides WHERE deck_id = ?`).run(deck.id);
    db.prepare(`DELETE FROM decks WHERE id = ?`).run(deck.id);
    fs.rmSync(path.join(decksRoot, sanitizeSlug(deck.id)), { recursive: true, force: true });
    return { deletedId: deck.id, code: deck.code };
  }

  function setOutline(
    deckRef,
    { title, author, brief, outline, confirmed, byAgent = false },
    conversationId,
  ) {
    const deck = resolveDeck(deckRef, conversationId);
    if (!deck) throw new Error('当前会话尚未关联演示文稿，请先调用 ppt_create_or_attach 创建或挂载文稿');
    if (
      outline &&
      new Set(outline.map((o) => o.id).filter(Boolean)).size !== outline.filter((o) => o.id).length
    )
      throw new Error('大纲页面 ID 重复');
    const nextBrief = brief ? { ...(deck.brief || {}), ...brief } : deck.brief;
    const nextOutline = Array.isArray(outline)
      ? outline.map((item, idx) => normalizeOutlineItem(item, idx))
      : deck.outline;
    // Physical gate: when agent updates outline, reset outlineConfirmed to false so user MUST review & approve
    const nextConfirmed = byAgent
      ? false
      : confirmed !== undefined
        ? Boolean(confirmed)
        : deck.outlineConfirmed;
    const nextTitle = title ? String(title).trim().slice(0, 120) : deck.title;
    const nextAuthor = author !== undefined ? String(author).trim().slice(0, 80) : deck.author;
    const changed = JSON.stringify(nextOutline) !== JSON.stringify(deck.outline);
    let nextStage = deck.stage;
    if (nextOutline.length > 0 && !nextConfirmed) {
      nextStage = 'outline';
    } else if (nextConfirmed && (nextStage === 'clarify' || nextStage === 'outline')) {
      nextStage = deck.styleLocked ? 'trial' : 'style';
    }

    const now = Date.now();
    const preserveStyle = (!changed || (!byAgent && nextConfirmed)) && deck.styleLocked;
    const preserveTrial = (!changed || (!byAgent && nextConfirmed)) && deck.trialConfirmed;
    db.prepare(
      `
      UPDATE decks
      SET title = ?, author = ?, brief_json = ?, outline_json = ?, outline_confirmed = ?,
          stage = ?, style_locked=?, trial_confirmed=?, qa_json='null',build_meta_json='null', revision = revision + 1, updated_at = ?
      WHERE id = ?
    `,
    ).run(
      nextTitle,
      nextAuthor,
      JSON.stringify(nextBrief),
      JSON.stringify(nextOutline),
      nextConfirmed ? 1 : 0,
      nextStage,
      preserveStyle ? 1 : 0,
      preserveTrial ? 1 : 0,
      now,
      deck.id,
    );
    const updated = getDeck(deck.id);
    syncDeckFiles(updated);
    return updated;
  }

  function confirmGate(
    deckRef,
    { gate, approved = true, candidateId, style, recommendedFont = 'PingFang SC' },
    conversationId,
  ) {
    const deck = resolveDeck(deckRef, conversationId);
    if (!deck) throw new Error('当前会话尚未关联演示文稿');
    const now = Date.now();

    if (gate === 'outline') {
      if (approved && deck.outline.length === 0) {
        throw new Error('当前尚无逐页大纲，无法确认大纲门禁');
      }
      const nextStage = approved ? (deck.styleLocked ? 'trial' : 'style') : 'outline';
      db.prepare(
        `UPDATE decks SET outline_confirmed = ?, stage = ?, revision = revision + 1, updated_at = ? WHERE id = ?`,
      ).run(approved ? 1 : 0, nextStage, now, deck.id);
    } else if (gate === 'style') {
      if (approved && deck.outline.length && !deck.outlineConfirmed) throw new Error('请先确认大纲');
      let chosenStyle = deck.style;
      if (candidateId) {
        const found = deck.styleCandidates.find((c) => c.id === candidateId || c.label === candidateId);
        if (!found) throw new Error(`未找到候选风格方案：${candidateId}`);
        chosenStyle = found.style;
      } else if (style && typeof style === 'object') {
        chosenStyle = normalizeStyle(style, recommendedFont);
      }
      if (approved && !chosenStyle) {
        chosenStyle = buildDefaultStyle(recommendedFont);
      }
      const keepTrial = deck.trialConfirmed && JSON.stringify(chosenStyle) === JSON.stringify(deck.style);
      // Explicit layout choices are page data. Only automatic layouts follow the family.
      const nextStage = approved
        ? deck.slides.length > 0
          ? keepTrial || deck.outline.length <= 6
            ? 'full'
            : 'trial'
          : 'trial'
        : 'style';
      db.prepare(
        `
        UPDATE decks
        SET style_json = ?, style_locked = ?, stage = ?,trial_confirmed=?,qa_json='null',build_meta_json='null', revision = revision + 1, updated_at = ?
        WHERE id = ?
      `,
      ).run(JSON.stringify(chosenStyle), approved ? 1 : 0, nextStage, keepTrial ? 1 : 0, now, deck.id);
    } else if (gate === 'trial') {
      if (
        approved &&
        (!deck.styleLocked ||
          !deck.outlineConfirmed ||
          deck.slides.length < 4 ||
          !(deck.qa?.passed || (!deck.qa?.visual?.available && deck.qa?.preflightPassed)) ||
          deck.qa.deckRevision !== deck.revision)
      )
        throw new Error('请先完成至少 4 页试做，并通过当前版本的构建检查');
      const nextStage = approved ? 'full' : 'trial';
      db.prepare(
        `UPDATE decks SET trial_confirmed = ?, stage = ?, revision = revision + 1, updated_at = ? WHERE id = ?`,
      ).run(approved ? 1 : 0, nextStage, now, deck.id);
    } else {
      throw new Error(`未知门禁类型：${gate}（可选 outline / style / trial）`);
    }

    const updated = getDeck(deck.id);
    syncDeckFiles(updated);
    return updated;
  }

  function setStyle(
    deckRef,
    { candidates, style, lock, unlock, byAgent = false, recommendedFont = 'PingFang SC' },
    conversationId,
  ) {
    const deck = resolveDeck(deckRef, conversationId);
    if (!deck) throw new Error('当前会话尚未关联演示文稿，请先调用 ppt_create_or_attach 创建或挂载文稿');

    // Physical gate: agent cannot push styles before outline is confirmed (when an outline exists)
    if (byAgent && !deck.outlineConfirmed) {
      throw new Error(
        '门禁拦截：大纲尚未经用户确认。请先向用户展示大纲，等待用户在「大纲」点击「确认大纲，选择风格」或在对话中明确确认后再推送风格方案。',
      );
    }

    let nextCandidates = deck.styleCandidates;
    if (Array.isArray(candidates)) {
      if (candidates.length > 3) {
        throw new Error('风格候选每次最多提供 3 套方案（禁止 3×3 堆砌）');
      }
      nextCandidates = candidates.map((cand, idx) => {
        const normalized = normalizeStyle({ name: cand?.label, ...(cand?.style || cand) }, recommendedFont);
        return {
          id: sanitizeSlug(cand?.id || `cand_${idx + 1}`),
          label: String(cand?.label || normalized.name || `方案 ${idx + 1}`)
            .trim()
            .slice(0, 80),
          tagline: String(cand?.tagline || '')
            .trim()
            .slice(0, 140),
          style: normalized,
        };
      });
    }

    let nextStyle = deck.style;
    let nextLocked = deck.styleLocked;

    if (byAgent) {
      // Agent pushes candidates and previews first candidate, NEVER locks unilaterally
      if (lock === true) {
        throw new Error(
          '门禁拦截：style.json 锁定权属于用户。请通过 candidates 推送 2–3 套候选方案，等待用户在「风格」预览对比后点击「锁定风格」，或待用户在对话中明确选定后再调用 ppt_confirm_gate(gate="style")。',
        );
      }
      if (nextCandidates.length > 0) {
        nextStyle = nextCandidates[0].style;
        nextLocked = false;
      } else if (style && typeof style === 'object') {
        const normalized = normalizeStyle(style, recommendedFont);
        nextStyle = normalized;
        nextCandidates = [{ id: 'cand_1', label: normalized.name, tagline: '推荐方案', style: normalized }];
        nextLocked = false;
      }
    } else {
      // Human UI action has full privilege to switch, customize, lock, or unlock
      if (unlock) nextLocked = false;
      if (style && typeof style === 'object') {
        nextStyle = normalizeStyle(style, recommendedFont);
      } else if (!nextStyle && nextCandidates.length > 0) {
        nextStyle = nextCandidates[0].style;
      }
      if (lock === true) {
        if (!nextStyle) nextStyle = buildDefaultStyle(recommendedFont);
        nextLocked = true;
      }
    }

    let nextStage = deck.stage;
    if (nextLocked) {
      if (nextStage === 'clarify' || nextStage === 'outline' || nextStage === 'style') {
        nextStage =
          deck.slides.length > 0
            ? deck.trialConfirmed || deck.outline.length <= 6
              ? 'full'
              : 'trial'
            : 'trial';
      }
    } else if (nextCandidates.length > 0) {
      nextStage = 'style';
    }

    const now = Date.now();
    db.prepare(
      `
      UPDATE decks
      SET style_candidates_json = ?, style_json = ?, style_locked = ?, stage = ?,trial_confirmed=0,build_meta_json='null',
          qa_json = CASE WHEN ? = 1 THEN 'null' ELSE qa_json END,
          revision = revision + 1, updated_at = ?
      WHERE id = ?
    `,
    ).run(
      JSON.stringify(nextCandidates),
      JSON.stringify(nextStyle),
      nextLocked ? 1 : 0,
      nextStage,
      style || lock ? 1 : 0,
      now,
      deck.id,
    );
    const updated = getDeck(deck.id);
    syncDeckFiles(updated);
    return updated;
  }

  function upsertSlides(
    deckRef,
    { mode = 'replace', expectedRevision, slides = [], slideIndex, slide, order, byAgent = false },
    conversationId,
  ) {
    const deck = resolveDeck(deckRef, conversationId);
    if (!deck) throw new Error('当前会话尚未关联演示文稿，请先调用 ppt_create_or_attach 创建或挂载文稿');

    if (expectedRevision !== undefined && deck.revision !== expectedRevision)
      throw new Error('文稿已更新，请重新查看后再保存');
    if (!Array.isArray(slides)) throw new Error('slides 应为页面数组');
    if (!slides.length && slide && ['patch', 'append'].includes(mode)) slides = [slide];
    slides = slides.map((entry, index) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry))
        throw new Error('第 ' + (index + 1) + ' 页结构无效，请提交页面对象');
      const page = normalizeSlide(entry);
      if (byAgent && page.slots.assetId && ['replace','append','merge'].includes(mode)) {
        const asset=library.find(a=>a.id===page.slots.assetId);
        if(!asset || page.prototype!=='compose' || asset.signature!==signatureOf(page.slots))
          throw Error('第 '+(index+1)+' 页与设计结构不匹配，请使用 '+(asset?.signature||'已有结构')+' 或省略 assetId');
        const applied=applyRecipe(page,asset);
        if(page.slots.variant)applied.slots.variant=page.slots.variant;
        return applied;
      }
      return page;
    });
    // Physical gates for agent calls:
    if (byAgent) {
      if (!deck.outlineConfirmed && (deck.outline.length > 0 || !deck.styleLocked)) {
        throw new Error(
          '门禁拦截：大纲尚未经用户确认，禁止跳过大纲确认直接生成幻灯片。请停止调用并请用户在「大纲」点击「确认大纲，选择风格」或在对话中确认。',
        );
      }
      if (!deck.styleLocked) {
        throw new Error(
          '门禁拦截：风格规格 style.json 尚未经用户锁定，禁止在风格未定时生成正式幻灯片。请先调用 ppt_set_style 推送 2–3 套候选方案，并等待用户在「风格」点击「锁定风格」。',
        );
      }
    }

    if (byAgent)
      for (const s of slides) {
        if (Object.hasOwn(s.slots, 'locked')) delete s.slots.locked;
        const references = [
          s.slots.image,
          ...(Array.isArray(s.slots.visuals) ? s.slots.visuals.map((v) => v?.image) : []),
        ];
        if (references.some((ref) => ref && !/^assets\/[a-z0-9_.-]+$/i.test(ref)))
          throw new Error('请用 ppt_create_visual 导入文件后传入素材引用');
      }
    const current = Array.isArray(deck.slides) ? [...deck.slides] : [];
    let nextSlides = current;

    if (byAgent && mode === 'replace' && current.some((s) => s.slots.locked))
      throw new Error('存在锁定页，请使用 merge 补全未完成页面');
    if (mode === 'merge') {
      // Trial pages may be non-contiguous. Keep reviewed slides and fill gaps by outline id.
      const orderIds = deck.outline.map((o) => o.id);
      if (!slides.length) throw new Error('merge 需要至少一页');
      const map = new Map(current.map((s) => [s.id, s]));
      const seen = new Set();
      for (const s of slides) {
        if (!s.id) {
          const matches = deck.outline.filter((o) => o.title === s.slots.title);
          if (matches.length === 1) s.id = matches[0].id;
        }
        if (seen.has(s.id)) throw new Error('本次提交包含重复页面 ' + s.id);
        seen.add(s.id);
        if (!orderIds.includes(s.id)) throw new Error('补全页面须使用大纲 id，收到 ' + s.id);
        if (!map.has(s.id))
          map.set(s.id, { id: s.id, prototype: s.prototype, slots: s.slots, notes: s.notes });
      }
      const rank = (s) => orderIds.indexOf(s.id.split('__part_')[0]);
      // Insert missing outline pages without moving slides reordered by the user.
      nextSlides = [...current];
      for (const id of orderIds) {
        const page = map.get(id);
        if (!page || nextSlides.includes(page)) continue;
        const next = nextSlides.findIndex((existing) => rank(existing) > rank(page));
        nextSlides.splice(next < 0 ? nextSlides.length : next, 0, page);
      }
    } else if (mode === 'replace') {
      if (!Array.isArray(slides) || slides.length === 0) {
        throw new Error('replace 模式必须提供至少 1 页幻灯片');
      }
      nextSlides = slides.map((s) => ({
        id: normalizeSlideId(s.id),
        prototype: s.prototype,
        slots: s.slots && typeof s.slots === 'object' ? s.slots : {},
        ...(s.notes ? { notes: String(s.notes) } : {}),
      }));
    } else if (mode === 'append') {
      const additions = slides.map((s) => ({
        id: normalizeSlideId(s.id),
        prototype: s.prototype,
        slots: s.slots && typeof s.slots === 'object' ? s.slots : {},
        ...(s.notes ? { notes: String(s.notes) } : {}),
      }));
      if (additions.length === 0) throw new Error('append 模式至少需要 1 页幻灯片');
      nextSlides = [...current, ...additions];
    } else if (mode === 'patch') {
      const patches = slides;
      if (patches.length === 0) throw new Error('patch 模式需要提供要修改的页面');
      nextSlides = [...current];
      for (const patch of patches) {
        const page = patch.slideIndex ?? (patches.length === 1 ? slideIndex : undefined);
        const idx =
          page === undefined
            ? nextSlides.findIndex((item) => item.id === patch.id)
            : Number.isInteger(page)
              ? page - 1
              : -1;
        if (!nextSlides[idx])
          throw new Error(`找不到要更新的幻灯片（slideIndex=${page ?? ''}, id=${patch.id ?? ''}）`);
        if (patch.id && nextSlides[idx].id !== patch.id)
          throw new Error('页码和页面 ID 不匹配，请重新读取文稿');
        const prev = nextSlides[idx];
        if (byAgent && prev.slots.locked) throw new Error('该页已锁定，请先由用户解锁');
        const nextProto = patch.prototype || prev.prototype;
        const protoChanged = nextProto !== prev.prototype;
        const baseSlots = protoChanged
          ? { title: prev.slots.title, source: prev.slots.source }
          : { ...(prev.slots || {}) };
        const mergedSlots = patch.replaceSlots ? patch.slots || {} : { ...baseSlots, ...(patch.slots || {}) };
        nextSlides[idx] = {
          id: prev.id,
          prototype: nextProto,
          slots: mergedSlots,
          ...(patch.notes !== undefined
            ? patch.notes
              ? { notes: String(patch.notes) }
              : {}
            : prev.notes
              ? { notes: prev.notes }
              : {}),
        };
      }
    } else if (mode === 'delete') {
      const targetIdx = Number.isInteger(slideIndex) ? slideIndex - 1 : -1;
      if (targetIdx < 0 || targetIdx >= current.length) {
        throw new Error(`无效的删除页码：${slideIndex}`);
      }
      if (byAgent && current[targetIdx].slots.locked) throw new Error('无法删除已锁定页');
      nextSlides = current.filter((_, i) => i !== targetIdx);
    } else if (mode === 'reorder') {
      if (!Array.isArray(order) || order.length !== current.length) {
        throw new Error('reorder 模式需要提供完整的页面 ID 顺序');
      }
      const byId = new Map(current.map((s) => [s.id, s]));
      const reordered = order.map((id) => byId.get(id)).filter(Boolean);
      if (new Set(order).size !== current.length || reordered.length !== current.length) {
        throw new Error('reorder 列表包含未知或重复的页面 ID');
      }
      nextSlides = reordered;
    } else {
      throw new Error(`不支持的页面操作模式：${mode}`);
    }

    if (['replace', 'merge', 'append'].includes(mode)) nextSlides = nextSlides.flatMap(paginate);
    if (byAgent && ['replace','merge','append'].includes(mode)) {
      // Match by outline ID, never by temporary page number during trial/merge.
      const subjects = new Map(deck.outline.map(o => [o.id, o.visualSubject]));
      nextSlides = nextSlides.map(entry => {
        const subject = subjects.get(entry.id);
        const s = entry.slots;
        if (!subject || current.includes(entry) || !canIllustrate(entry) || s.variant === 'plain' ||
            s.image || s.visuals != null || s.imagePrompt || s.visualSubject || s.locked || s.canvasEdits) return entry;
        return {...entry, slots:{...s, visuals:[{subject}]}};
      });
      const plans = new Map();
      nextSlides = nextSlides.map((entry, i) => {
        const rhythm = entry.slots.rhythm;
        if (!['brief', 'training', 'story'].includes(rhythm) || current.includes(entry)) return entry;
        if (!plans.has(rhythm)) plans.set(rhythm, planRhythm(nextSlides, rhythm));
        return plans.get(rhythm)[i];
      });
    }
    // Physical Gate 3: Trial-first enforcement when outline > 6 slides
    if (
      deck.outline.length > 6 &&
      !deck.trialConfirmed &&
      nextSlides.length > 6 &&
      (nextSlides.length > current.length || (byAgent && mode === 'replace'))
    ) {
      throw new Error(
        `门禁拦截：当前大纲共 ${deck.outline.length} 页，严禁跳过试做直接生成全量 ${nextSlides.length} 页。请先只试做 4–6 页核心代表页（封面、要点、数据/图表、最难页、结尾），等用户在试做页点击「确认试做并继续」或回复确认后再补全剩余页面。`,
      );
    }

    if (new Set(nextSlides.map((s) => s.id)).size !== nextSlides.length) throw new Error('页面 ID 重复');
    const allErrors = [];
    nextSlides.forEach((entry, idx) => {
      allErrors.push(...validateSlideEntry(entry, idx + 1));
    });
    if (allErrors.length > 0) {
      throw new Error(`幻灯片校验未通过：\n- ${allErrors.join('\n- ')}`);
    }

    let nextStage = deck.stage;
    if (nextSlides.length > 0) {
      const expected = deck.outline.length;
      if (expected > 6 && !deck.trialConfirmed) {
        nextStage = 'trial';
      } else {
        nextStage = expected > 0 && remainingPages({ ...deck, slides: nextSlides }) === 0 ? 'full' : 'trial';
      }
    }

    if (byAgent && current.length && JSON.stringify(current) !== JSON.stringify(nextSlides)) {
      db.prepare('INSERT OR REPLACE INTO previous_slides(deck_id, slides_json) VALUES (?, ?)').run(deck.id, JSON.stringify(current));
    }
    const now = Date.now();
    db.prepare(
      `
      UPDATE decks
      SET slides_json = ?, stage = ?, qa_json='null',build_meta_json='null',revision = revision + 1, updated_at = ?
      WHERE id = ?
    `,
    ).run(JSON.stringify(nextSlides), nextStage, now, deck.id);
    const updated = getDeck(deck.id);
    syncDeckFiles(updated);
    return updated;
  }

  function saveBuildAndQa(deckRef, { qa, buildMeta, markReady = false }) {
    const deck = getDeck(deckRef);
    if (!deck) throw new Error(`未找到演示文稿：${deckRef}`);
    if (qa.deckRevision !== deck.revision) throw new Error('构建期间文稿发生变化，请重新检查');
    const nextStage =
      markReady && qa?.passed && !deck.pendingGate && remainingPages(deck) === 0 ? 'ready' : deck.stage === 'ready' && !qa?.passed ? 'full' : deck.stage;
    const now = Date.now();
    db.prepare(
      `
      UPDATE decks
      SET qa_json = ?, build_meta_json = ?, stage = ?, updated_at = ?
      WHERE id = ?
    `,
    ).run(JSON.stringify(qa || null), JSON.stringify(buildMeta || null), nextStage, now, deck.id);
    return getDeck(deck.id);
  }

  function saveAsset(deckRef, { filename, dataUrl }) {
    const deck = getDeck(deckRef);
    if (!deck) throw new Error(`未找到演示文稿：${deckRef}`);
    const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=]+)$/.exec(
      String(dataUrl || ''),
    );
    if (!match) throw new Error('仅支持 PNG / JPG / WebP / GIF / SVG 图片上传');
    const ext =
      match[1].includes('jpeg') || match[1].includes('jpg')
        ? '.jpg'
        : match[1].includes('webp')
          ? '.webp'
          : match[1].includes('gif')
            ? '.gif'
            : match[1].includes('svg')
              ? '.svg'
              : '.png';
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length > MAX_ASSET_BYTES) {
      throw new Error('图片超过 12 MB 大小上限');
    }
    const baseName =
      sanitizeSlug(path.basename(filename || 'image', path.extname(filename || ''))) || 'image';
    const relPath = `assets/${baseName}_${randomUUID().slice(0, 6)}${ext}`;
    const fullPath = path.join(deckDir(deck.id), relPath);
    writeAtomic(fullPath, buffer);
    return { relPath, fullPath, bytes: buffer.length };
  }

  function saveRawAsset(deckRef, { filename, buffer }) {
    const deck = getDeck(deckRef);
    if (!deck) throw new Error(`未找到演示文稿：${deckRef}`);
    if (!Buffer.isBuffer(buffer) || buffer.length > MAX_ASSET_BYTES) {
      throw new Error('素材内容无效或超过 12 MB 上限');
    }
    const ext = path.extname(filename || '.png').toLowerCase() || '.png';
    const baseName = sanitizeSlug(path.basename(filename || 'visual', ext)) || 'visual';
    const relPath = `assets/${baseName}_${randomUUID().slice(0, 6)}${ext}`;
    const fullPath = path.join(deckDir(deck.id), relPath);
    writeAtomic(fullPath, buffer);
    return { relPath, fullPath, bytes: buffer.length };
  }

  function readAssetDataUrl(deckId, assetRef) {
    if (!assetRef) return null;
    if (assetRef.startsWith('theme:')) {
      const file = themeAsset(assetRef.slice(6));
      return file ? 'data:image/jpeg;base64,' + fs.readFileSync(file).toString('base64') : null;
    }
    const dir = deckDir(deckId);
    const resolved = path.isAbsolute(assetRef) ? assetRef : path.resolve(dir, assetRef);
    if (!resolved.startsWith(path.resolve(dir, 'assets') + path.sep) || !fs.existsSync(resolved)) return null;
    const stat = fs.statSync(resolved);
    if (!stat.isFile() || stat.size > MAX_ASSET_BYTES) return null;
    const ext = path.extname(resolved).toLowerCase();
    const mime =
      ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.gif'
            ? 'image/gif'
            : ext === '.svg'
              ? 'image/svg+xml'
              : 'image/png';
    return `data:${mime};base64,${fs.readFileSync(resolved).toString('base64')}`;
  }

  function close() {
    db.close();
  }

  return {
    dataDirectory,
    decksRoot,
    deckDir,
    listDecks,
    getDeck,
    getAttachedDeckId,
    attachDeck,
    resolveDeck,
    createDeck,
    renameDeck,
    deleteDeck,
    setOutline,
    confirmGate,
    setStyle,
    previousSlides: id => safeJsonParse(db.prepare('SELECT slides_json FROM previous_slides WHERE deck_id = ?').get(id)?.slides_json, []),
    hasPrevious: id => Boolean(db.prepare('SELECT 1 FROM previous_slides WHERE deck_id = ?').get(id)),
    upsertSlides,
    saveBuildAndQa,
    saveAsset,
    saveRawAsset,
    readAssetDataUrl,
    syncDeckFiles,
    styleFamilies: STYLE_FAMILIES,
    prototypeMeta: PROTOTYPE_META,
    close,
  };
}
