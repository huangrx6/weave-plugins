const STAGE_LABEL = {
  clarify: '需求澄清',
  outline: '大纲待你确认',
  style: '风格待你锁定',
  trial: '试做待你确认',
  full: '全量制作',
  ready: '已就绪交付',
};

const GATE_HINT = {
  outline:
    '当前卡在【大纲确认门禁】：不要继续推送风格或写幻灯片，等待用户在右侧「大纲」点确认或在对话回复确认。',
  style:
    '当前卡在【风格锁定门禁】：不要写幻灯片，先用 ppt_set_style 推送 2–3 套候选并等待用户在「风格」中锁定方案。',
  trial: '当前卡在【试做确认门禁】：大纲超 6 页，须等用户审阅 4–6 页试做并确认后才能补全全量页面。',
};

/**
 * Projects a compact (<= 170 tokens) context block ONLY when the current
 * conversation (regular or temporary) has an attached deck. Unattached chats get null (0 tokens).
 */
export function createPptSectionProjector(store) {
  return {
    renderForConversation(conversationId) {
      if (!conversationId) return null;
      const deckId = store.getAttachedDeckId(conversationId);
      if (!deckId) return null;
      const deck = store.getDeck(deckId);
      if (!deck) return null;

      const stageText = STAGE_LABEL[deck.stage] || deck.stage;
      const styleText = deck.style
        ? `${deck.style.name}${deck.styleLocked ? '（已锁定）' : '（待锁定）'}`
        : '未设定';
      const qaText = deck.qa
        ? `测量错 ${deck.qa.measure?.errorCount ?? '?'} / 结构${deck.qa.structure?.passed ? '通过' : '未过'} / 视觉${deck.qa.visual?.rendered ? '已渲染' : '降级'}`
        : '未构建';
      const gateLine = !deck.outline.length
        ? '- 先用 ppt_set_outline 规划大纲'
        : deck.pendingGate
          ? `- ⚠️ ${GATE_HINT[deck.pendingGate]}`
          : '- 门禁：已全部放行，可继续补全或质检';

      return [
        `[PPT 工坊关联文稿 ${deck.code}「${deck.title}」]`,
        `- 阶段：${stageText} | 大纲：${deck.outline.length}页${deck.outlineConfirmed ? '✓' : '待确认'} | 风格：${styleText} | 幻灯片：${deck.slides.length}页 | 质检：${qaText}`,
        gateLine,
        `- 使用 ppt-studio。按大纲 id 用 merge 补页；大纲 visualSubject 写场景和动作，页面 visuals 补细节，slots.rhythm 选 brief、training 或 story。插件计算尺寸和光影提示词，需要结构参考时在 ppt_get_state 开启 includeDesignLibrary。禁止手绘 SVG。`,
      ].join('\n');
    },
  };
}
