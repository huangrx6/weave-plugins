import { library } from './asset-library.mjs';
import { prepareNetworks } from './network.mjs';
import { reviewCopy } from './copy-review.mjs';
import { pageGuide, contentSuggestions, outlineGuide } from './page-guide.mjs';
import { roles, reviewDesign } from './rhythm.mjs';
import { blockSchema } from './composition.mjs';
import { canIllustrate, trainingTiming, visualPlan } from './design.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkEnvironment,
  rasterizeSvgToPng,
  readDeckFileBase64,
  runBuildAndQa,
  sanitizeSvgMarkup,
} from './builder.mjs';
import { ICON_CATALOG, PROTOTYPE_LIST, PROTOTYPE_META, STYLE_FAMILIES } from './presets.mjs';
import { createPptSectionProjector } from './section-projector.mjs';
import { openPptStore } from './store.mjs';

const STAGE_LABELS = {
  clarify: '需求澄清',
  outline: '大纲待确认',
  style: '风格待锁定',
  trial: '试做待确认',
  full: '全量制作',
  ready: '已就绪交付',
};

function jsonResult(value) {
  return { output: [{ type: 'text', text: JSON.stringify(value) }] };
}

function resolveConversationId(api, context) {
  const id = api?.conversationId ?? context?.durableSessionId ?? context?.sessionId ?? null;
  if (id === null || id === undefined || String(id).trim() === '') return null;
  return String(id);
}

function safeReveal(revealPanel, conversationId) {
  if (typeof revealPanel !== 'function') return;
  try {
    const num = /^[1-9]\d*$/.test(String(conversationId ?? '')) ? Number(conversationId) : undefined;
    if (num !== undefined) revealPanel('studio', num);
    else revealPanel('studio');
  } catch {
    // ignore host reveal errors in headless/test runs
  }
}

function summarizeSlide(slide, index) {
  const slots = slide?.slots || {};
  const title = slots.title || slots.statement || slots.quote || `第 ${index + 1} 页`;
  return {
    slideIndex: index + 1,
    id: slide.id,
    prototype: slide.prototype,
    title: String(title).slice(0, 80),
    locked: Boolean(slots.locked),
    hasImage: Boolean(slots.image || slots.visuals?.some((v) => v.image)),
    hasImagePrompt: Boolean(slots.imagePrompt || slots.visualSubject || slots.visuals?.length),
  };
}

function buildAgentTools(
  store,
  { revealPanel, notifyAll, setHint, getBuilding, setBuilding, markGateOpened, getGateOpenedAt },
) {
  const deckRefSchema = {
    type: 'string',
    maxLength: 120,
    description: '演示文稿编号（如 PPT-001）或 ID；若当前对话已关联文稿可省略自动解析。',
  };

  return [
    {
      name: 'ppt_get_state',
      description:
        '读取当前对话关联的演示文稿完整状态（阶段、三道门禁 pendingGate/outlineConfirmed/styleLocked/trialConfirmed、简报、大纲、风格候选与 style.json、幻灯片列表、质检报告）以及本机环境探测结果。',
      replay: 'safe',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          deckRef: deckRefSchema,
          includeDesignLibrary: { type:'boolean', default:false, description:'返回设计结构、选用条件和组件顺序，不含样例数据' },
          includeSlidesDetail: { description:'包含正文核对 copyReview、大纲选图建议 outlineGuide、每页内容与密度建议 guide 和素材规格 imagePlan', type: 'boolean', default: false },
        },
      },
      async execute(args = {}, api) {
        const convId = resolveConversationId(api);
        const env = await checkEnvironment();
        const decks = store.listDecks();
        const activeDeck = args.deckRef
          ? store.getDeck(args.deckRef)
          : convId
            ? store.resolveDeck(null, convId)
            : null;

        return jsonResult({
          conversationId: convId,
          ...(args.includeDesignLibrary ? {designLibrary:library.map(({id,label,when,signature,variant})=>({id,label,when,signature,variant}))} : {}),
          env: {
            recommendedFont: env.recommendedFont,
            pythonOk: env.pythonOk,
            depsOk: env.depsOk,
            sofficeAvailable: env.sofficeAvailable,
            pdftoppmAvailable: env.pdftoppmAvailable,
          },
          totalDecks: decks.length,
          decks,
          attachedDeckId: convId ? store.getAttachedDeckId(convId) : null,
          activeDeck: activeDeck
            ? {
                id: activeDeck.id,
                code: activeDeck.code,
                title: activeDeck.title,
                author: activeDeck.author,
                stage: activeDeck.stage,
                pendingGate: activeDeck.pendingGate,
                outlineConfirmed: activeDeck.outlineConfirmed,
                styleLocked: activeDeck.styleLocked,
                trialConfirmed: activeDeck.trialConfirmed,
                revision: activeDeck.revision,
                brief: activeDeck.brief,
                outline: activeDeck.outline,
                ...(args.includeSlidesDetail ? {
                  outlineGuide:activeDeck.outline.map(outlineGuide),
                  copyReview: (activeDeck.qa?.deckRevision===activeDeck.revision && activeDeck.qa.copyReview)
                    || reviewCopy(activeDeck.slides,activeDeck.outline),
                } : {}),
                style: activeDeck.style,
                styleCandidates: activeDeck.styleCandidates.map((c) => ({
                  id: c.id,
                  label: c.label,
                  tagline: c.tagline,
                })),
                slides: args.includeSlidesDetail
                  ? activeDeck.slides.map((s, i) => ({ ...s, slots:s.slots.blocks?{...s.slots,blocks:s.slots.blocks.map(({geometry,...block})=>block)}:s.slots, guide:pageGuide(s,activeDeck.style), imagePlan: visualPlan(s, activeDeck.style, i) }))
                  : activeDeck.slides.map((s, idx) => summarizeSlide(s, idx)),
                qa: activeDeck.qa
                  ? {
                      passed: activeDeck.qa.passed,
                      measureErrors: activeDeck.qa.measure?.errorCount ?? 0,
                      measureIssues: (activeDeck.qa.measure?.issues || []).slice(0, 20),
                      structurePassed: activeDeck.qa.structure?.passed ?? false,
                      visualRendered: activeDeck.qa.visual?.rendered ?? false,
                      visualChecked: activeDeck.qa.visual?.checked ?? false,
                      visualIssues: activeDeck.qa.visual?.issues?.slice(0,20) || [],
                      visualDegradedReason: activeDeck.qa.visual?.degradedReason || '',
                      renderedPages: (activeDeck.qa.visual?.pages || []).map((p) => p.absPath),
                      quadrants: activeDeck.qa.visual?.quadrants || {},
                    }
                  : null,
                buildMeta: activeDeck.buildMeta,
              }
            : null,
        });
      },
    },

    {
      name: 'ppt_create_or_attach',
      description:
        '新建演示文稿并自动关联到当前对话/临时对话，或挂载已有文稿（deckRef，传 null 卸载），同时打开右侧「PPT 工坊」工作台面板。',
      executionMode: 'sequential',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['create', 'attach', 'detach'], default: 'create' },
          deckRef: { type: ['string', 'null'], maxLength: 120 },
          title: { type: 'string', maxLength: 120 },
          author: { type: 'string', maxLength: 80 },
          brief: {
            type: 'object',
            properties: {
              purpose: { type: 'string', maxLength: 200 },
              audience: { type: 'string', maxLength: 200 },
              occasion: { type: 'string', maxLength: 120 },
              durationOrPages: { type: 'string', maxLength: 80 },
              coreMessage: { type: 'string', maxLength: 300 },
              materialsSummary: { type: 'string', maxLength: 400 },
            },
          },
        },
      },
      async execute(args = {}, api) {
        const convId = resolveConversationId(api);
        const action = args.action || (args.deckRef ? 'attach' : 'create');

        if (action === 'detach') {
          if (convId) store.attachDeck(convId, null);
          setHint(convId, null, true);
          notifyAll();
          return jsonResult({ ok: true, attachedDeckId: null });
        }

        let deck;
        if (action === 'attach') {
          if (!args.deckRef) throw new Error('attach 模式需要提供 deckRef');
          deck = store.getDeck(args.deckRef);
          if (!deck) throw new Error(`未找到演示文稿：${args.deckRef}`);
          if (convId) store.attachDeck(convId, deck.id);
        } else {
          const env = await checkEnvironment();
          deck = store.createDeck({
            title: args.title || '未命名演示文稿',
            author: args.author || '',
            brief: args.brief || {},
            recommendedFont: env.recommendedFont,
            conversationId: convId,
          });
        }

        setHint(convId, { deckId: deck.id, tab: deck.slides.length > 0 ? 'slides' : 'outline', ts: Date.now() }, true);
        safeReveal(revealPanel, convId);
        notifyAll();
        return jsonResult({
          ok: true,
          id: deck.id,
          code: deck.code,
          title: deck.title,
          stage: deck.stage,
          recommendedFont: deck.style?.fonts?.title || 'PingFang SC',
        });
      },
    },

    {
      name: 'ppt_set_outline',
      description:
        '写入或更新需求简报与逐页大纲。按关系组合 compose 组件，中心多维用 hub、条件分支用 decision、交付物流转用 handoff。选型写入 dataNote，需要现场或物件配图的页面另填 visualSubject，避免重复表格。写入后将自动挂起【大纲确认门禁】：模型必须停止调用后续工具，向用户汇报大纲并等待用户在右侧「大纲」点「确认大纲，选择风格」或在对话回复确认。',
      executionMode: 'sequential',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          deckRef: deckRefSchema,
          title: { type: 'string', maxLength: 120 },
          author: { type: 'string', maxLength: 80 },
          brief: {
            type: 'object',
            properties: {
              purpose: { type: 'string', maxLength: 200 },
              audience: { type: 'string', maxLength: 200 },
              occasion: { type: 'string', maxLength: 120 },
              durationOrPages: { type: 'string', maxLength: 80 },
              coreMessage: { type: 'string', maxLength: 300 },
              materialsSummary: { type: 'string', maxLength: 400 },
            },
          },
          outline: {
            type: 'array',
            maxItems: 40,
            items: {
              type: 'object',
              required: ['title', 'prototype'],
              properties: {
                id: { type: 'string', maxLength: 64 },
                title: { type: 'string', maxLength: 120 },
                coreMessage: { type: 'string', maxLength: 400 },
                prototype: { type: 'string', enum: [...PROTOTYPE_LIST] },
                dataNote: { type: 'string', maxLength: 200 },
                keyFacts: {type:'array', items:{type:'string'}, description:'按需逐条摘录页面不可省略的原文，如完整阈值、否定条件、时间或例外。仅使用材料原文，备注不算正文。'},
                visualSubject: {type:'string',maxLength:320,description:'需要配图时写可见的主体、动作、场景。封面、图文、组合、结论和结尾页会自动继承。'},
              },
            },
          },
        },
      },
      async execute(args = {}, api) {
        const convId = resolveConversationId(api);
        const env = await checkEnvironment();
        let targetRef = args.deckRef;
        const newDeck = !targetRef && !store.resolveDeck(null, convId);
        if (newDeck) {
          const created = store.createDeck({
            title: args.title || '未命名演示文稿',
            author: args.author || '',
            recommendedFont: env.recommendedFont,
            conversationId: convId,
          });
          targetRef = created.id;
        }
        const deck = store.setOutline(targetRef, { ...args, byAgent: true }, convId);
        markGateOpened(deck.id, 'outline');
        setHint(convId, { deckId: deck.id, tab: 'outline', ts: Date.now() }, newDeck);
        safeReveal(revealPanel, convId);
        notifyAll();
        return jsonResult({
          ok: true,
          code: deck.code,
          title: deck.title,
          stage: deck.stage,
          outlineCount: deck.outline.length,
          outlineConfirmed: deck.outlineConfirmed,
          gate: {
            status: 'AWAITING_OUTLINE_APPROVAL',
            actionRequired: 'STOP_AND_WAIT_FOR_USER',
            message:
              '大纲已同步至右侧「大纲」，现已进入人工确认门禁。请停止继续调用 ppt_set_style / ppt_upsert_slides，向用户展示大纲并请其在界面点击「确认大纲，选择风格」或直接回复确认。',
          },
        });
      },
    },

    {
      name: 'ppt_set_style',
      description:
        '大纲确认后用 style.familyId 推荐适合文稿的构图，说明主要页面的排法，等待用户选定。',
      executionMode: 'sequential',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          deckRef: deckRefSchema,
          candidates: {
            type: 'array',
            minItems: 1,
            maxItems: 3,
            description: '最多 3 套风格方案，优先选择 familyId。',
            items: {
              type: 'object',
              required: ['label', 'style'],
              properties: {
                id: { type: 'string', maxLength: 64 },
                label: { type: 'string', maxLength: 80 },
                tagline: { type: 'string', maxLength: 140 },
                style: { type: 'object' },
              },
            },
          },
          style: {
            type: 'object',
            description: '可选单套建议方案（仍需用户锁定）。',
          },
        },
      },
      async execute(args = {}, api) {
        const convId = resolveConversationId(api);
        const env = await checkEnvironment();
        const deck = store.setStyle(
          args.deckRef,
          { ...args, byAgent: true, recommendedFont: env.recommendedFont },
          convId,
        );
        markGateOpened(deck.id, 'style');
        setHint(convId, { deckId: deck.id, tab: 'style', ts: Date.now() });
        safeReveal(revealPanel, convId);
        notifyAll();
        return jsonResult({
          ok: true,
          code: deck.code,
          stage: deck.stage,
          styleLocked: deck.styleLocked,
          candidateCount: deck.styleCandidates.length,
          font: deck.style?.fonts?.title,
          gate: {
            status: 'AWAITING_STYLE_LOCK',
            actionRequired: 'STOP_AND_WAIT_FOR_USER',
            message:
              '候选风格已同步至右侧「风格」（代表页可实时切换预览）。请停止继续生成幻灯片，等待用户点击「锁定风格」或在对话中明确选定方案。',
          },
        });
      },
    },

    {
      name: 'ppt_confirm_gate',
      description:
        '【仅限用户明确回复确认后调用】当用户在对话中直接文字回复同意大纲、选定某套风格（或明确说“你定”）或认可试做结果时，引用用户原话解锁对应门禁（outline / style / trial）。严禁在同一轮未经用户回复的情况下擅自调用！',
      executionMode: 'sequential',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['gate', 'userQuote'],
        properties: {
          deckRef: deckRefSchema,
          gate: { type: 'string', enum: ['outline', 'style', 'trial'] },
          userQuote: {
            type: 'string',
            minLength: 2,
            maxLength: 200,
            description: '用户在最新一轮对话中明确确认或授权的原话摘录。',
          },
          candidateId: {
            type: 'string',
            maxLength: 80,
            description: 'gate=style 时用户选定的候选 ID 或标签。',
          },
          style: { type: 'object', description: 'gate=style 且用户自定义风格参数时传入。' },
        },
      },
      async execute(args = {}, api) {
        const convId = resolveConversationId(api);
        const targetDeck = store.resolveDeck(args.deckRef, convId);
        if (targetDeck) {
          const openedAt = getGateOpenedAt(targetDeck.id, args.gate);
          if (openedAt && Date.now() - openedAt < 4_000) {
            throw new Error(
              `门禁拦截：你刚刚才提交 ${args.gate} 阶段内容，严禁在同一轮未经用户查看与回复就自行调用 ppt_confirm_gate 解锁！请立即停止工具调用，等待用户在界面点击确认按钮或在下一轮对话回复。`,
            );
          }
        }
        if (!targetDeck || targetDeck.pendingGate !== args.gate || !args.userQuote?.trim())
          throw new Error('请提供当前待确认阶段的用户原话');
        const env = await checkEnvironment();
        const deck = store.confirmGate(
          args.deckRef,
          {
            gate: args.gate,
            approved: true,
            candidateId: args.candidateId,
            style: args.style,
            recommendedFont: env.recommendedFont,
          },
          convId,
        );
        const nextTab = args.gate === 'outline' ? 'style' : 'slides';
        setHint(convId, { deckId: deck.id, tab: nextTab, ts: Date.now() });
        notifyAll();
        return jsonResult({
          ok: true,
          code: deck.code,
          gateUnlocked: args.gate,
          stage: deck.stage,
          pendingGate: deck.pendingGate,
          outlineConfirmed: deck.outlineConfirmed,
          styleLocked: deck.styleLocked,
          trialConfirmed: deck.trialConfirmed,
        });
      },
    },

    {
      name: 'ppt_upsert_slides',
      description:
        '写出读者离开讲稿也能理解的正文。保留大纲 keyFacts 原文、原因、限制与例外。用 merge 按大纲 id 补缺保留试做页，patch 修改指定页，replace 替换整稿。大纲和风格确认后写入，超过 6 页的文稿先试做 4–6 页。',
      executionMode: 'sequential',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          deckRef: deckRefSchema,
          mode: {
            type: 'string',
            enum: ['merge', 'replace', 'append', 'patch', 'delete', 'reorder'],
            default: 'merge',
          },
          expectedRevision: {
            type: 'integer',
            minimum: 0,
            description: '修改已有页面时填写读取到的文稿版本号，避免覆盖用户刚做的修改。',
          },
          slideIndex: { type: 'integer', minimum: 1 },
          order: { type: 'array', items: { type: 'string' } },
          slides: {
            type: 'array',
            maxItems: 50,
            items: {
              type: 'object',
              properties: {
                id: { type: 'string', maxLength: 64 },
                slideIndex: { type: 'integer', minimum: 1 },
                prototype: { type: 'string', enum: [...PROTOTYPE_LIST] },
                layout: {
                  type: 'object',
                  properties: {
                    variant: {
                      type: 'string',
                      enum: [
                        'auto',
                        'right',
                        'left',
                        'plain',
                        'square',
                        'columns',
                        'grid',
                        'rows',
                        'focus',
                        'center',
                      ],
                    },
                  },
                },
                visuals: {
                  type: 'array',
                  maxItems: 2,
                  items: {
                    type: 'object',
                    properties: {
                      sourceOnly: { type:'boolean', description:'截图、票据、现场证据等只用真实素材，输出采集要求' },
                      focusX: { type: 'number', minimum: 0, maximum: 100 },
                      ...Object.fromEntries(
                        [
                          'id',
                          'subject',
                          'subjectEn',
                          'focus',
                          'scene',
                          'details',
                          'detailsEn',
                          'lighting',
                          'camera',
                          'lightingEn',
                          'cameraEn',
                        ].map((k) => [k, { type: 'string' }]),
                      ),
                    },
                  },
                },
                slots: {
                  type: 'object',
                  description:
                    '标题写在 slots.title；优先 compose 自由组合，slots.blocks 每个组件有 kind，可选 title、primary、wide。network 每行 [起点,终点]，同名节点共用，允许回路。cycle 闭环、pyramid 层级、funnel 筛选各用 3–5 行 [名称,说明]。tree 用 title 写根节点，rows 每行 [分组,子项]，同组自动合并。hub 必填中心 title 和 2–4 行 [维度,说明]，decision 必填问题 title 和 2–3 行 [条件,动作]，handoff 用 1–4 行 [交出方,交付物,接收方]。企业封面 rows 每行 [时间,动作]。企业内页的 eyebrow 为章节名。分层架构用 points.items 每层 heading、nodes 短文本数组、body。分支图用 points 的 heading 和 items。引文批注用 quote 的 items，每项 heading 原文片段、body 批注。交接时间线用 process.steps 每步 heading、step 责任人、when 时间、detail、output 产出。图表数值放 series[].values；布局与坐标由工坊计算。',
                  properties: {
                    backdrop: { type:'string',enum:['auto','solid','gradient','photo'],description:'封面、结论、结尾可选纯色、渐变或单张背景图，章节页可用纯色和渐变' },
                    imageUse: {type:'string',enum:['auto','inset'],description:'单张局部小图用 inset，适用于组合、封面、结论、结尾'},
                    assetId: { type:'string',enum:library.map(a=>a.id),description:'可选。按设计库 signature 提供相同顺序的 blocks 和自己的业务数据。'},
                    roleInDeck: {type:'string',enum:Object.keys(roles),description:'可选，覆盖自动推断的页面任务'},
                    rhythm: {type:'string', enum:['brief','training','story'], description:'全稿统一填汇报、培训或叙事节奏。需要场景图就在每页与 slots 同级写 visuals。'},
                    ...Object.fromEntries(
                      [
                        'title',
                        'source',
                        'subtitle',
                        'body',
                        'heading',
                        'statement',
                        'supporting',
                        'eyebrow',
                        'meta',
                        'quote',
                        'author',
                        'role',
                        'contact',
                        'note',
                        'number',
                        'chartType',
                        'takeawayTitle',
                        'imageSide',
                        'imagePrompt',
                      ].map((k) => [k, { type: 'string' }]),
                    ),
                    ...Object.fromEntries(
                      ['bullets', 'categories', 'headers', 'nextSteps', 'takeaways'].map((k) => [
                        k,
                        { type: 'array', items: { type: 'string' } },
                      ]),
                    ),
                    ...Object.fromEntries(
                      Object.entries({
                        items: ['heading', 'body', 'icon', 'nodes'],
                        metrics: ['value', 'label', 'detail', 'highlight'],
                        steps: ['step', 'heading', 'detail', 'output', 'when'],
                        columns: ['heading', 'tag', 'points', 'highlight'],
                        series: ['name', 'values'],
                      }).map(([k, fields]) => [
                        k,
                        {
                          type: 'array',
                          items: {
                            type: 'object',
                            properties: Object.fromEntries(
                              fields.map((f) => [
                                f,
                                f === 'values' || f === 'points' || f === 'nodes'
                                  ? { type: 'array', items: { type: f === 'values' ? 'number' : 'string' } }
                                  : f === 'highlight'
                                    ? { type: 'boolean' }
                                    : { type: 'string' },
                              ]),
                            ),
                          },
                        },
                      ]),
                    ),
                    blocks: blockSchema,
                    stacked: { type: 'boolean' },
                    rows: { type: 'array', items: { type: 'array', items: { type: 'string' } } },
                  },
                },
                replaceSlots: { type: 'boolean' },
                notes: { type: 'string', maxLength: 1000, description: '有授课时长要求时首行用时 N 秒，下一行写讲师提示。' },
              },
            },
          },
        },
      },
      async execute(args = {}, api) {
        const convId = resolveConversationId(api);
        const mode = args.mode || 'merge';
        const beforeDeck = mode === 'merge' ? store.resolveDeck(args.deckRef, convId) : null;
        const existingIds = new Set((beforeDeck?.slides || []).map((s) => s.id));
        const skippedExistingIds =
          mode === 'merge' && Array.isArray(args.slides)
            ? args.slides.map((s) => s?.id).filter((id) => id && existingIds.has(id))
            : [];
        const prepared=await prepareNetworks(args.slides);
        const deck = store.upsertSlides(args.deckRef, { mode: 'merge', ...args, slides:prepared, byAgent: true }, convId);
        const focusSlide = args.slideIndex || args.slides?.[0]?.slideIndex || 1;
        setHint(convId, {
          deckId: deck.id,
          tab: 'slides',
          slideIndex: Math.min(focusSlide, Math.max(1, deck.slides.length)),
          ts: Date.now(),
        });
        safeReveal(revealPanel, convId);
        notifyAll();
        const awaitingTrial = deck.pendingGate === 'trial';
        if (awaitingTrial) markGateOpened(deck.id, 'trial');
        return jsonResult({
          ok: true,
          code: deck.code,
          revision: deck.revision,
          stage: deck.stage,
          pendingGate: deck.pendingGate,
          slideCount: deck.slides.length,
          slides: deck.slides.map((s, idx) => summarizeSlide(s, idx)),
          ...(skippedExistingIds.length
            ? {
                skippedExistingIds,
                note: 'merge 模式保留了已存在的页面；如需修改已有页请使用 mode="patch"。',
              }
            : {}),
          ...(awaitingTrial
            ? {
                gate: {
                  status: 'AWAITING_TRIAL_APPROVAL',
                  actionRequired: 'BUILD_QA_THEN_STOP_AND_WAIT_FOR_USER',
                  message: `已完成 ${deck.slides.length} 页试做（大纲共 ${deck.outline.length} 页）。请先跑 ppt_build_and_qa 验证试做页，然后停下来等待用户在试做页点击「确认试做并继续」或回复确认后再补全剩余页面。`,
                },
              }
            : {}),
        });
      },
    },

    {
      name: 'ppt_create_visual',
      description:
        '为封面、组合、结论、结尾或图文页补充生图描述 imagePrompt 或导入本地图片 localPath。插件按图框补齐摄影、尺寸和安全区。不要自行绘制 SVG。',
      executionMode: 'sequential',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['slideIndex', 'mode'],
        properties: {
          deckRef: deckRefSchema,
          slideIndex: { type: 'integer', minimum: 1, description: '目标页码（1-based）。' },
          mode: { type: 'string', enum: ['localPath', 'imagePrompt'] },
          name: { type: 'string', maxLength: 60, description: '素材文件名（不含扩展名）。' },
          localPath: { type: 'string', maxLength: 500, description: 'mode=localPath 时的本机绝对图片路径。' },
          imagePrompt: {
            type: 'string',
            maxLength: 4000,
            description: 'mode=imagePrompt 时的中英双语生图提示词（含风格、构图、主色与比例）。',
          },
          visualNote: { type: 'string', maxLength: 120, description: '图片标题或简要图注。' },
        },
      },
      async execute(args = {}, api) {
        const convId = resolveConversationId(api);
        const deck = store.resolveDeck(args.deckRef, convId);
        if (!deck) throw new Error('当前会话尚未关联演示文稿');
        if (deck.slides[args.slideIndex - 1]?.slots?.locked) throw new Error('该页已锁定');
        if (args.slideIndex < 1 || args.slideIndex > deck.slides.length) {
          throw new Error(`页码 ${args.slideIndex} 超出范围（当前共 ${deck.slides.length} 页）`);
        }

        const visualSlide = deck.slides[args.slideIndex - 1];
        if (!canIllustrate(visualSlide)) throw new Error('请选用封面、图文、组合、结论或结尾页');
        if(args.mode!=='localPath' && visualPlan(visualSlide,deck.style)[0]?.sourceOnly)throw new Error('此图框仅用原图，请提供已脱敏的真实素材路径');
        const dir = store.deckDir(deck.id);
        const baseName = args.name || `slide-${args.slideIndex}-visual`;
        let patchSlots = {};
        let rasterInfo = null;

        if (args.mode === 'svg') {
          const cleanSvg = sanitizeSvgMarkup(args.svg);
          const savedSvg = store.saveRawAsset(deck.id, {
            filename: `${baseName}.svg`,
            buffer: Buffer.from(cleanSvg, 'utf8'),
          });
          const pngRel = savedSvg.relPath.replace(/\.svg$/i, '.png');
          const pngFull = path.join(dir, pngRel);
          rasterInfo = await rasterizeSvgToPng(savedSvg.fullPath, pngFull, 1600);
          patchSlots = {
            image: rasterInfo.ok ? pngRel : savedSvg.relPath,
            imageSvg: savedSvg.relPath,
            ...(args.visualNote ? { visualNote: args.visualNote } : {}),
            ...(args.imagePrompt ? { imagePrompt: args.imagePrompt } : {}),
          };
        } else if (args.mode === 'localPath') {
          if (!args.localPath || !fs.existsSync(args.localPath)) {
            throw new Error(`本地图片不存在：${args.localPath}`);
          }
          if (!/\.(png|jpe?g)$/i.test(args.localPath) || fs.statSync(args.localPath).size > 12 * 1024 * 1024)
            throw new Error('请选择 12 MB 以内的 JPG 或 PNG');
          const buf = fs.readFileSync(args.localPath);
          const saved = store.saveRawAsset(deck.id, {
            filename: path.basename(args.localPath),
            buffer: buf,
          });
          patchSlots = {
            image: saved.relPath,
            ...(args.visualNote ? { visualNote: args.visualNote } : {}),
          };
        } else if (args.mode === 'imagePrompt') {
          if (!args.imagePrompt?.trim()) {
            throw new Error('imagePrompt 模式必须提供生图提示词');
          }
          patchSlots = {
            imagePrompt: args.imagePrompt.trim(),
            visualNote: args.visualNote || '已生成 AI 生图提示词，可在界面一键复制并上传成图',
          };
        }

        if (patchSlots.image && visualSlide.slots.variant === 'plain') patchSlots.variant = 'auto';
        if (patchSlots.image && visualSlide.slots.visuals?.length) {
          patchSlots.visuals = visualSlide.slots.visuals.map((v, i) =>
            i ? v : { ...v, image: patchSlots.image },
          );
        }
        const updated = store.upsertSlides(
          deck.id,
          {
            expectedRevision: deck.revision,
            mode: 'patch',
            slideIndex: args.slideIndex,
            slides: [{ slideIndex: args.slideIndex, slots: patchSlots }],
            byAgent: false,
          },
          convId,
        );
        setHint(convId, { deckId: updated.id, tab: 'slides', slideIndex: args.slideIndex, ts: Date.now() });
        safeReveal(revealPanel, convId);
        notifyAll();

        return jsonResult({
          ok: true,
          code: updated.code,
          slideIndex: args.slideIndex,
          mode: args.mode,
          image: patchSlots.image || null,
          rasterized: rasterInfo?.ok ?? false,
          rasterMethod: rasterInfo?.method ?? null,
          imagePrompt: patchSlots.imagePrompt || null,
          imagePlan: visualPlan(updated.slides[args.slideIndex - 1], updated.style, args.slideIndex - 1),
        });
      },
    },

    {
      name: 'ppt_build_and_qa',
      description:
        '在插件私有目录构建 .pptx 并运行三层质检（10.1 测量层、10.5 文案与 OOXML 校验、10.2 LibreOffice PNG 与 2× 四象限图）。renderVisual 默认开启，使用 PDF 核对断行。visual.issues 有问题时按 slide 和 shape 修改后重新构建。关闭渲染仅预检，不能交付。',
      executionMode: 'sequential',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          deckRef: deckRefSchema,
          renderVisual: { type: 'boolean', default: true },
          markReady: { type: 'boolean', default: false },
        },
      },
      async execute(args = {}, api) {
        const convId = resolveConversationId(api);
        const deck = store.resolveDeck(args.deckRef, convId);
        if (!deck) throw new Error('当前会话尚未关联演示文稿');
        if (getBuilding(deck.id)) throw new Error('该文稿正在构建质检中，请稍候');

        setBuilding(deck.id, true);
        safeReveal(revealPanel, convId);
        notifyAll();
        try {
          const deckDir = store.syncDeckFiles(deck);
          const { qa, buildMeta } = await runBuildAndQa(deck, deckDir, {
            renderVisual: args.renderVisual !== false,
          });
          const updated = store.saveBuildAndQa(deck.id, {
            qa,
            buildMeta,
            markReady: Boolean(args.markReady),
          });
          setHint(convId, {
            deckId: updated.id,
            tab: updated.pendingGate === 'trial' ? 'slides' : 'qa',
            ts: Date.now(),
          });
          notifyAll();
          return jsonResult({
            ok: true,
            code: updated.code,
            stage: updated.stage,
            pendingGate: updated.pendingGate,
            timing: trainingTiming(updated),
            designSuggestions: [...reviewDesign(updated.slides), ...contentSuggestions(updated.slides, updated.style)],
            designScores: qa.design,
            copyReview: qa.copyReview,
            pptxPath: buildMeta.pptxAbsPath,
            pptxBytes: buildMeta.pptxBytes,
            pdfPath: buildMeta.pdfAbsPath,
            passed: qa.passed,
            preflightPassed: qa.preflightPassed,
            measure: {
              passed: qa.measure.passed,
              errorCount: qa.measure.errorCount,
              warningCount: qa.measure.warningCount,
              issues: qa.measure.issues.slice(0, 30),
            },
            structure: {
              passed: qa.structure.passed,
              textPassed: qa.structure.textPassed,
              ooxmlPassed: qa.structure.ooxmlPassed,
              textWarnings: qa.structure.textWarnings,
              ooxmlErrors: qa.structure.ooxmlErrors,
            },
            visual: {
              available: qa.visual.available,
              rendered: qa.visual.rendered,
              checked: qa.visual.checked,
              matched: qa.visual.matched,
              total: qa.visual.total,
              issues: qa.visual.issues.slice(0, 30),
              degradedReason: qa.visual.degradedReason,
              pages: qa.visual.pages.map((p) => ({ slide: p.slide, path: p.absPath })),
              quadrantsCount: Object.values(qa.visual.quadrants || {}).reduce(
                (acc, arr) => acc + arr.length,
                0,
              ),
            },
          });
        } finally {
          setBuilding(deck.id, false);
          notifyAll();
        }
      },
    },
  ];
}

export function activate(context) {
  const store = openPptStore(context.dataDirectory);
  const projector = createPptSectionProjector(store);
  const subscribers = new Set();
  const buildingDecks = new Set();
  // Panel navigation is independent from the deck attached to the conversation.
  // An explicit null selection keeps the library open across snapshot refreshes.
  const panels = new Map();
  const gateOpenedAt = new Map();
  let envSnapshot = null;

  const markGateOpened = (deckId, gate) => gateOpenedAt.set(`${deckId}:${gate}`, Date.now());
  const getGateOpenedAt = (deckId, gate) => gateOpenedAt.get(`${deckId}:${gate}`) || 0;

  void checkEnvironment().then((env) => {
    envSnapshot = env;
    notifyAll();
  });

  function notifyAll() {
    for (const refresh of subscribers) {
      try {
        refresh();
      } catch {
        /* ignore */
      }
    }
  }

  function panelKey(ctx, convId) {
    return convId || (ctx.webContentsId ? 'window:' + ctx.webContentsId : '__global__');
  }
  function resolvePanelDeck(convId, key) {
    const attachedId = convId ? store.getAttachedDeckId(convId) : null;
    const panel = panels.get(key) || (!convId ? panels.get('__global__') : undefined);
    const id = panel ? panel.deckId : attachedId;
    const activeDeck = id ? store.getDeck(id) : null;
    const decks = store.listDecks({ includeCovers: !activeDeck });
    return { decks, attachedId, activeDeck, uiHint: panel?.hint || null };
  }

  function buildMainSnapshot(ctx = {}) {
    const convId = resolveConversationId(null, ctx);
    if (ctx.viewParams?.surface === 'control-center') {
      const recent = store.listDecks({ includeCovers: false }).filter(d => !d.archived).sort((a, b) => b.updatedAt - a.updatedAt);
      return { viewData: { heading: '最近演示文稿', summary: recent.length + ' 份文稿',
        items: recent.slice(0, 8).map(({ id, title, slideCount }) => ({ id, title, detail: slideCount + ' 页' })) } };
    }
    const { decks, attachedId, activeDeck, uiHint } = resolvePanelDeck(convId, panelKey(ctx, convId));
    return {
      viewData: {
        conversationId: convId,
        attachedDeckId: attachedId,
        decks,
        activeDeck,
        hasPrevious: !!activeDeck && store.hasPrevious(activeDeck.id),
        building: activeDeck ? buildingDecks.has(activeDeck.id) : false,
        env: envSnapshot || {
          recommendedFont: process.platform === 'darwin' ? 'PingFang SC' : 'Microsoft YaHei',
          pythonOk: false,
          depsOk: false,
          sofficeAvailable: false,
          pdftoppmAvailable: false,
        },
        styleFamilies: STYLE_FAMILIES,
        prototypeMeta: PROTOTYPE_META,
        iconCatalog: ICON_CATALOG,
        uiHint,
      },
    };
  }

  function buildChipSnapshot(ctx = {}) {
    const convId = resolveConversationId(null, ctx);
    if (!convId) return [{ kind: 'text', text: 'PPT：未挂载' }];
    const deckId = store.getAttachedDeckId(convId);
    if (!deckId) return [{ kind: 'text', text: 'PPT：未挂载' }];
    const deck = store.getDeck(deckId);
    if (!deck) return [{ kind: 'text', text: 'PPT：未挂载' }];

    const errCount = deck.qa?.measure?.errorCount;
    const tone = buildingDecks.has(deck.id)
      ? 'info'
      : deck.pendingGate
        ? 'warning'
        : errCount > 0
          ? 'error'
          : deck.qa?.passed
            ? 'success'
            : 'accent';
    const stageText = STAGE_LABELS[deck.stage] || deck.stage;
    const detailText = `${deck.title.slice(0, 18)} · ${deck.slides.length}页 · ${stageText}`;
    return [
      { kind: 'badge', label: deck.code, tone },
      { kind: 'text', text: detailText },
    ];
  }

  const subscribeWith = (builder) => (ctx, publish) => {
    const refresh = () => {
      if (!ctx.signal?.aborted) publish(builder(ctx));
    };
    refresh();
    subscribers.add(refresh);
    return () => {
      subscribers.delete(refresh);
    };
  };

  return {
    durableExtension: {
      name: 'studio.ppt-studio',
      tools: buildAgentTools(store, {
        revealPanel: context.revealPanel,
        notifyAll,
        setHint: (convId, hint, open = false) => {
          const key = convId || '__global__';
          const next = { deckId: hint?.deckId ?? null, hint };
          const panel = panels.get(key);
          if (open || !panel || panel.deckId === next.deckId) panels.set(key, next);
          if (open || panels.get('__global__')?.deckId === next.deckId) panels.set('__global__', next);
        },
        getBuilding: (id) => buildingDecks.has(id),
        setBuilding: (id, flag) => {
          if (flag) buildingDecks.add(id);
          else buildingDecks.delete(id);
        },
        markGateOpened,
        getGateOpenedAt,
      }),
      sections: [
        {
          key: 'ppt-studio-active-deck',
          tag: false,
          render(input) {
            return projector.renderForConversation(input?.conversationId) || undefined;
          },
        },
      ],
    },
    dataSources: {
      'ppt-data': {
        read: buildMainSnapshot,
        subscribe: subscribeWith(buildMainSnapshot),
        async invoke(ctx, method, params = {}) {
          ctx.signal?.throwIfAborted();
          const convId = resolveConversationId(null, ctx);
          const sessionKey = panelKey(ctx, convId);

          switch (method) {
            case 'refreshEnv': {
              envSnapshot = await checkEnvironment(true);
              notifyAll();
              return envSnapshot;
            }
            case 'showHome': {
              panels.set(sessionKey, { deckId: null });
              notifyAll();
              return { ok: true };
            }
            case 'createDeck': {
              const env = await checkEnvironment();
              const deck = store.createDeck({
                title: params.title || '未命名演示文稿',
                author: params.author || '',
                brief: params.brief || {},
                recommendedFont: env.recommendedFont,
                conversationId: convId,
                familyId: params.familyId,
                sample: Boolean(params.sample),
              });
              const hint = {
                deckId: deck.id,
                tab: params.sample ? 'slides' : 'outline',
                slideIndex: params.sample ? 3 : 1,
                ts: Date.now(),
              };
              panels.set(sessionKey, { deckId: deck.id, hint });
              notifyAll();
              return deck;
            }
            case 'selectDeck': {
              const deck = store.getDeck(params.deckId || params.deckRef);
              if (!deck) throw new Error('目标文稿不存在');
              panels.set(sessionKey, { deckId: deck.id });
              if (convId && params.attach !== false) {
                store.attachDeck(convId, deck.id);
              }
              notifyAll();
              return deck;
            }
            case 'attachSession': {
              if (!convId) throw new Error('当前面板未关联活动对话，请先在对话中打开或点击「临时对话」');
              const attached = store.attachDeck(convId, params.deckId ?? null);
              panels.set(sessionKey, { deckId: attached?.id ?? null });
              notifyAll();
              return { attachedDeckId: attached?.id || null };
            }
            case 'renameDeck': {
              const updated = store.renameDeck(params.deckId, params.title, params.author);
              notifyAll();
              return updated;
            }
            case 'deleteDeck': {
              const res = store.deleteDeck(params.deckId);
              for (const [key, panel] of panels) {
                if (panel.deckId === res.deletedId) panels.delete(key);
              }
              notifyAll();
              return res;
            }
            case 'setOutline': {
              const updated = store.setOutline(params.deckId, { ...params, byAgent: false }, convId);
              notifyAll();
              return updated;
            }
            case 'confirmGate': {
              const env = await checkEnvironment();
              const updated = store.confirmGate(
                params.deckId,
                {
                  gate: params.gate,
                  approved: params.approved !== false,
                  candidateId: params.candidateId,
                  style: params.style,
                  recommendedFont: env.recommendedFont,
                },
                convId,
              );
              notifyAll();
              return updated;
            }
            case 'setStyle': {
              const env = await checkEnvironment();
              const updated = store.setStyle(
                params.deckId,
                { ...params, byAgent: false, recommendedFont: env.recommendedFont },
                convId,
              );
              notifyAll();
              return updated;
            }
            case 'previousSlides': return store.previousSlides(params.deckId);
            case 'previewNetwork': {
              const [page] = await prepareNetworks([{slots:{blocks:[{kind:'network',rows:params.rows}]}}]);
              return page.slots.blocks[0].geometry;
            }
            case 'upsertSlides': {
              const updated = store.upsertSlides(params.deckId, { ...params, slides:await prepareNetworks(params.slides), byAgent: false }, convId);
              notifyAll();
              return updated;
            }
            case 'uploadAsset': {
              const saved = store.saveAsset(params.deckId, {
                filename: params.filename,
                dataUrl: params.dataUrl,
              });
              return saved;
            }
            case 'getAssetDataUrl': {
              const dataUrl = store.readAssetDataUrl(params.deckId, params.assetPath);
              return { dataUrl };
            }
            case 'buildAndQa': {
              const deck = store.getDeck(params.deckId) || store.resolveDeck(null, convId);
              if (!deck) throw new Error('请先选择要构建的演示文稿');
              if (buildingDecks.has(deck.id)) throw new Error('正在构建质检中，请稍候');
              buildingDecks.add(deck.id);
              notifyAll();
              try {
                const deckDir = store.syncDeckFiles(deck);
                const { qa, buildMeta } = await runBuildAndQa(deck, deckDir, {
                  renderVisual: params.renderVisual !== false,
                });
                const updated = store.saveBuildAndQa(deck.id, { qa, buildMeta });
                notifyAll();
                return updated;
              } finally {
                buildingDecks.delete(deck.id);
                notifyAll();
              }
            }
            case 'getRenderedImage': {
              const deck = store.getDeck(params.deckId);
              if (!deck) throw new Error('文稿不存在');
              const file = readDeckFileBase64(store.deckDir(deck.id), params.relPath);
              return { dataUrl: file.dataUrl, bytes: file.bytes };
            }
            case 'exportFile': {
              const deck = store.getDeck(params.deckId);
              if (!deck) throw new Error('文稿不存在');
              const format = params.format === 'pdf' ? 'pdf' : 'pptx';
              const deckDir = store.syncDeckFiles(deck);
              const needsBuild =
                format === 'pdf'
                  ? !deck.buildMeta?.pdfRelPath || deck.qa?.deckRevision !== deck.revision
                  : !deck.buildMeta?.pptxRelPath || deck.qa?.deckRevision !== deck.revision;
              if (buildingDecks.has(deck.id)) throw new Error('请等待当前构建完成');
              if (needsBuild) {
                buildingDecks.add(deck.id);
                try {
                  const { qa, buildMeta } = await runBuildAndQa(deck, deckDir, {
                    renderVisual: format === 'pdf',
                  });
                  store.saveBuildAndQa(deck.id, { qa, buildMeta });
                  if (format === 'pdf' && !buildMeta.pdfRelPath)
                    throw new Error(qa.visual.degradedReason || '未生成 PDF');
                } finally {
                  buildingDecks.delete(deck.id);
                  notifyAll();
                }
              }
              const rel = format === 'pdf' ? 'qa/deck.pdf' : 'deck.pptx';
              const file = readDeckFileBase64(deckDir, rel);
              const safeTitle = String(deck.title || deck.code)
                .replace(/[<>:"/\\|?*]/g, '-')
                .slice(0, 80);
              return {
                filename: `${safeTitle}.${format}`,
                mime: file.mime,
                bytes: file.bytes,
                base64: file.base64,
              };
            }
            default:
              throw new Error(`未知操作：${method}`);
          }
        },
      },
      'ppt-chip-data': {
        read: buildChipSnapshot,
        subscribe: subscribeWith(buildChipSnapshot),
      },
    },
    dispose() {
      store.close();
    },
  };
}
