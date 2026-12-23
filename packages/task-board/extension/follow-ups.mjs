// Only inspect visible text from the final assistant answer. A checklist or an
// explicit action heading is required. Never infer a date, project or priority.
export function followUps(entry) {
  const titles = new Set();
  let remaining = 64 * 1024;
  let fence;
  let actions = false;
  for (const message of entry?.model ?? []) {
    if (message.role !== 'assistant') continue;
    for (const block of message.content ?? []) {
      if (block.type !== 'text' || typeof block.text !== 'string') continue;
      if (block.text.length > remaining) return [...titles];
      remaining -= block.text.length;
      for (const raw of block.text.split(/\r?\n/)) {
        const line = raw.trim();
        const marker = /^(?:`{3,}|~{3,})/.exec(line)?.[0];
        if (fence) {
          if (marker?.startsWith(fence) && line === marker) fence = undefined;
          continue;
        }
        if (marker) { fence = marker; actions = false; continue; }
        if (!line) continue;
        if (/^(?: {4}|\t)/.test(raw) || line.startsWith('>')) { actions = false; continue; }
        const item = /^(?:[-*+]|\d{1,3}[.)、])\s+(.+)$/.exec(line)?.[1];
        if (!item) {
          const heading = line.replace(/^#{1,6}\s+/, '').replace(/\*\*/g, '').replace(/[:：]$/, '').trim();
          actions = /^(?:待办(?:事项|清单)?|待跟进(?:事项)?|行动项|下一步(?:行动|计划)?|action items|next steps|to-?do(?:s)?)$/i.test(heading);
          continue;
        }
        const unchecked = /^\[ \]\s+/.test(item);
        if ((!actions && !unchecked) || /^\[[^\]]*\](?!\()/.test(item) && !unchecked) continue;
        const title = item.replace(/^\[ \]\s+/, '').replace(/\*\*([^*]+)\*\*/g, '$1').trim();
        if (title.length < 2 || title.length > 200 || /^(?:已完成|已取消|✅|~~)/.test(title)) continue;
        titles.add(title);
        if (titles.size >= 25) return [...titles];
      }
    }
  }
  return [...titles];
}

export function followUpHook(store, create) {
  return {
    task: 'pi.generation',
    handlers: {
      async afterRun(run, api, context) {
        try {
          if (run.reason !== 'answer' || context?.abortSignal?.aborted || !store.autoSuggestions()) return;
          const entry = await api.entry(run.answer, context);
          if (context?.abortSignal?.aborted || !store.autoSuggestions()) return;
          const pending = store.listDrafts();
          if (pending.length >= 25) return;
          const seen = new Set(pending.map(item => item.title));
          const tasks = followUps(entry)
            .filter(title => !seen.has(title) && !store.hasActiveTitle(title))
            .slice(0, 25 - pending.length).map(title => ({ title }));
          if (tasks.length) await create.execute({ draft: true, tasks });
        } catch {
          // The user may have closed the extension or filled the queue while
          // the host was returning the answer. Do not disrupt the conversation.
        }
      },
    },
  };
}
