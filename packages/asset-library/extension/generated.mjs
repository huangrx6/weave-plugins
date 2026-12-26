// Read only committed, typed outputs in the calling conversation. Neither a
// file name, a text/data URL nor a tool argument is evidence of generation.
const generator = /^(?:mcp__[A-Za-z0-9_]+__)?(?:generate_image|image_generation|imagegen|text_to_image)$/;
const types = new Set(['image/png','image/jpeg','image/webp']);

function images(entry,conversationId) {
  if (entry.conversationId !== conversationId || entry.model?.length !== 1) return [];
  const [message] = entry.model;
  const tool = entry.kind === 'pi.tool-result' && message?.role === 'toolResult' &&
    message.isError === false && message.details?.isError !== true && generator.test(message.toolName) &&
    (!message.toolName.startsWith('mcp__') || message.details?.tool === message.toolName.split('__').at(-1));
  const assistant = entry.kind === 'pi.assistant' && message?.role === 'assistant' &&
    ['stop','toolUse'].includes(message.stopReason);
  if ((!tool && !assistant) || !Array.isArray(message.content)) return [];
  let index = 0;
  const results = [];
  for (const block of message.content) {
    if (block?.type !== 'image') continue;
    index++;
    if (!types.has(block.mimeType) || typeof block.data !== 'string' || !block.data) continue;
    results.push({
      ref:'gen:'+conversationId+':'+entry.id+':'+index,
      generator:tool ? message.toolName : 'assistant', timestamp:message.timestamp,
      index, mimeType:block.mimeType, data:block.data,
    });
  }
  return results;
}

async function scan(api,context,bounds,limit) {
  const conversationId = api?.conversationId;
  if (!Number.isSafeInteger(conversationId) || typeof api.commit !== 'function') {
    throw Error('请在生成图片的 Weave 对话中使用此工具。');
  }
  return api.commit(tx => tx.scanEntries({conversationId,order:'descending',...bounds},limit),context);
}

export async function listGenerated(api,context,before) {
  if (before !== undefined && (!Number.isSafeInteger(before) || before <= 0)) throw Error('无效的生图记录位置。');
  const page = await scan(api,context,before ? {maxEntryId:before-1} : {},12);
  return {
    images:page.items.flatMap(entry => images(entry,api.conversationId).map(({data,...info}) => info)),
    nextBefore:page.next ? page.items.at(-1).id : null,
  };
}

export async function readGenerated(api,context,ref) {
  const match = /^gen:(\d+):(\d+):(\d+)$/.exec(ref);
  const id = Number(match?.[2]);
  if (match && Number(match[1]) === api?.conversationId && Number.isSafeInteger(id)) {
    const page = await scan(api,context,{minEntryId:id,maxEntryId:id},1);
    const image = page.items.flatMap(entry => images(entry,api.conversationId)).find(item => item.ref === ref);
    if (image) return image;
  }
  throw Error('找不到当前对话的生成图片，请用 asset_library_generated 核对编号。');
}
