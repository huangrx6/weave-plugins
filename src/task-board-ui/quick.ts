import type { Priority } from './types.js';

// Only strip explicit, bounded scheduling phrases. Keep the original text for ambiguous cases.
export function parseQuickTask(input: string, now = new Date()) {
  let title = input.trim();
  const priority: Record<string, Priority> = {
    紧急: 'urgent',
    高优: 'high',
    高优先级: 'high',
    普通: 'normal',
    低优: 'low',
    低优先级: 'low',
  };
  const fields: { priority?: Priority; plannedEndAt?: string } = {};
  title = title.replace(/(?:^|\s)(紧急|高优(?:先级)?|普通|低优(?:先级)?)$/, (_, tag: string) => {
    fields.priority = priority[tag];
    return '';
  });
  const match =
    /^(今天|今日|明天|后天)(上午|下午|中午|晚上|早上)?(?:([01]?\d|2[0-3])(?:点半|点|[:：]([0-5]\d)))?(?![\d:：])/.exec(
      title,
    );
  if (match && title.slice(match[0].length).trim()) {
    const [, day, part, rawHour, rawMin] = match;
    const date = new Date(now);
    date.setDate(date.getDate() + (day === '明天' ? 1 : day === '后天' ? 2 : 0));
    const hours: Record<string, number> = { 上午: 11, 中午: 12, 早上: 9, 晚上: 20 };
    let hour = rawHour ? Number(rawHour) : hours[part] || 18;
    if (['下午', '中午', '晚上'].includes(part) && hour < 12) hour += 12;
    date.setHours(hour, match[0].endsWith('半') ? 30 : Number(rawMin || 0), 0, 0);
    fields.plannedEndAt = date.toISOString();
    title = title.slice(match[0].length).trim();
  }
  return title.trim() ? { title: title.trim(), ...fields } : { title: input.trim() };
}

// Relative labels follow local calendar dates even across DST and month changes.
export function deadlineLabel(end: Date, now = new Date()) {
  const diff = end.getTime() - now.getTime();
  if (diff < 0) {
    const minutes = Math.ceil(-diff / 60000);
    if (minutes < 60) return `已逾期 ${minutes} 分钟`;
    if (minutes < 1440) return `已逾期 ${Math.floor(minutes / 60)} 小时`;
    return `已逾期 ${Math.floor(minutes / 1440)} 天`;
  }
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const relative = ['今日', '明天', '后天'][(day(end) - day(now)) / 86400000];
  if (!relative) return '';
  const two = (n: number) => String(n).padStart(2, '0');
  return `${relative} ${two(end.getHours())}:${two(end.getMinutes())} 截止`;
}
