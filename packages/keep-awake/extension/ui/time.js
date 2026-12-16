export function describeTimer(hourText, minuteText, until, now = new Date()) {
  const hours = Number(hourText);
  const minutes = Number(minuteText);
  const total = hours * 60 + minutes;
  const valid = [hourText, minuteText].every(text => /^\d{1,2}$/.test(text))
    && minutes < 60 && (until ? hours < 24 : total > 0 && total <= 1440);
  if (!valid) {
    return { valid, message: until ? '请输入 00:00 至 23:59 的时刻' : '时长为 1 分钟至 24 小时，分钟不能超过 59' };
  }
  if (!until) return { valid, message: '' };
  const day = total <= now.getHours() * 60 + now.getMinutes() ? '明天' : '今天';
  return { valid, message: day + ' ' + hourText.padStart(2, '0') + ':' + minuteText.padStart(2, '0') + ' 结束' };
}
