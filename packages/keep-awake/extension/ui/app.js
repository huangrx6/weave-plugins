import { describeTimer } from './time.js';
import { createTransport } from './transport.js';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

function mountStepper(id, label, unit, max, initial) {
  const box = document.querySelector(`[data-stepper="${id}"]`);
  box.innerHTML = `
    <button type="button" aria-label="减少${label}" data-step="-1">−</button>
    <label><input id="${id}" type="text" inputmode="numeric" maxlength="2"
      aria-label="${label}" autocomplete="off" value="${initial}"><span>${unit}</span></label>
    <button type="button" aria-label="增加${label}" data-step="1">+</button>`;
  const input = box.querySelector('input');
  function step(delta) {
    const next = (Number(input.value) || 0) + delta;
    input.value = String(until ? (next + max + 1) % (max + 1) : Math.max(0, Math.min(max, next)));
    if (until) input.value = input.value.padStart(2, '0');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const until = id.startsWith('until-');
  for (const btn of box.querySelectorAll('button')) btn.onclick = () => step(Number(btn.dataset.step));
  input.onfocus = () => input.select();
  input.onblur = () => {
    if (until && /^\d$/.test(input.value)) input.value = '0' + input.value;
  };
  input.onkeydown = event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    step(event.key === 'ArrowUp' ? 1 : -1);
  };
  return input;
}

const els = {
  hero: $('#hero'),
  heroValue: $('#hero-value'),
  heroTag: $('#hero-tag'),
  heroSub: $('#hero-sub'),
  primaryToggle: $('#btn-primary-toggle'),
  retry: $('#retry'),
  progressWrap: $('#hero-progress-wrap'),
  progressBar: $('#hero-progress-bar'),
  extend15: $('#extend-15'),
  extend60: $('#extend-60'),
  notice: $('#notice'),
  noticeText: $('#notice-text'),
  dismiss: $('#dismiss'),
  customToggle: $('#custom-toggle'),
  custom: $('#custom'),
  wakeForAI: $('#opt-ai'),
  tabDuration: $('#tab-duration'),
  tabUntil: $('#tab-until'),
  formDuration: $('#form-duration'),
  formUntil: $('#form-until'),
  inputHours: mountStepper('input-hours', '小时', '小时', 24, '1'),
  inputMinutes: mountStepper('input-minutes', '分钟', '分钟', 59, '30'),
  untilHours: mountStepper('until-hours', '结束小时', '时', 23, '22'),
  untilMinutes: mountStepper('until-minutes', '结束分钟', '分', 59, '00'),
  displaySleep: $('#opt-display-sleep'),
  displaySleepSub: $('#display-sleep-sub'),
  screenSaverRow: $('#screensaver-row'),
  screenSaver: $('#opt-screensaver'),
  screenSaverMinGroup: $('#screensaver-min-group'),
  lid: $('#lid'),
  lidSwitch: $('#opt-lid'),
  lidStatus: $('#lid-status'),
  guardToggle: $('#guard-toggle'),
  guardSummary: $('#guard-summary'),
  guardBody: $('#guard-body'),
  batteryRow: $('#battery-row'),
  stopLidBatteryRow: $('#stop-lid-battery-row'),
  stopLidBattery: $('#opt-stop-lid-battery'),
  displayRemovedRow: $('#display-removed-row'),
  displayRemoved: $('#opt-display-removed'),
  lowBatteryRow: $('#low-battery-row'),
  screenLock: $('#opt-screen-lock'),
};

const LID_LABELS = {
  off: '需管理员授权，开启防休眠时生效',
  authorizing: '等待 macOS 管理员授权…',
  armed: '已授权，开启防休眠时生效',
  active: '合盖运行已生效，电量 ≤ 20% 自动关闭',
  external: '系统已由其他工具保持唤醒',
  stopping: '正在释放本次合盖请求…',
};

const BATTERY_POLICY_SHORT = {
  stop: '拔电结束',
  pause: '拔电暂停',
  keep: '拔电保持',
};

let readingDiagnosis = false;
let state = null;
let writable = false;
let failure = '';
let busy = false;
let pendingOptions;
let reportedHeight = 0;
let countdownTimer;

function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = value => String(value).padStart(2, '0');
  return hours > 0 ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

function reportHeight() {
  if (!state && !failure) return;
  const height = Math.ceil(document.body.getBoundingClientRect().height);
  if (height <= 0 || height === reportedHeight) return;
  reportedHeight = height;
  transport.resize(height);
}

function actionable() {
  return writable && !busy && Boolean(state);
}

function buildGuardSummary(snapshot) {
  const opts = snapshot.options || {};
  const parts = [];
  if (snapshot.capabilities.batteryGuardSupported) {
    parts.push(BATTERY_POLICY_SHORT[opts.onBatteryPolicy] || '拔电结束');
    if (opts.lowBatteryThreshold > 0) parts.push(`≤ ${opts.lowBatteryThreshold}%`);
  }
  if (snapshot.capabilities.displayGuardSupported && opts.stopOnExternalDisplayRemoved) {
    parts.push('断屏结束');
  }
  if (snapshot.capabilities.screenSaverSupported && opts.screenSaverEnabled) parts.push('屏保');
  if (snapshot.lid?.enabled) parts.push('合盖运行');
  if (opts.stopOnScreenLock) {
    parts.push('锁屏结束');
  }
  return parts.length ? parts.join(' · ') : '未启用';
}

function hasDeadline() {
  return (state?.mode === 'duration' || state?.mode === 'until') && Boolean(state.endsAt);
}

function syncCountdown() {
  const visible = hasDeadline() && !document.hidden;
  if (visible && countdownTimer === undefined) {
    countdownTimer = setInterval(updateLiveTimer, 1_000);
  } else if (!visible && countdownTimer !== undefined) {
    clearInterval(countdownTimer);
    countdownTimer = undefined;
  }
  if (visible) updateLiveTimer();
}

function updateLiveTimer() {
  const now = Date.now();
  const remaining = Math.max(0, state.endsAt - now);
  els.heroValue.textContent = formatClock(remaining);
  if (state.startedAt && state.endsAt > state.startedAt) {
    const ratio = Math.max(0, Math.min(1, remaining / (state.endsAt - state.startedAt)));
    els.progressBar.style.width = `${(ratio * 100).toFixed(1)}%`;
  } else {
    els.progressBar.style.width = '100%';
  }
}

function renderHero(error) {
  const hasSession = Boolean(state && (state.mode !== 'off' || state.active));
  const isTimed = hasDeadline();
  syncCountdown();

  let heroState = 'off';
  if (error) heroState = 'error';
  else if (state?.paused) heroState = 'paused';
  else if (state?.active) heroState = 'active';
  els.hero.dataset.state = heroState;

  els.heroTag.textContent = error ? '防休眠异常'
    : !state ? '正在读取状态'
    : state.paused ? '防休眠已暂停'
    : state.active ? '防休眠已开启'
    : hasSession ? '防休眠未生效' : '防休眠已关闭';
  els.retry.hidden = !error && !state?.storageWarning;
  els.primaryToggle.hidden = !state;
  els.primaryToggle.textContent = hasSession ? '关闭' : '开启';
  els.progressWrap.hidden = !isTimed;

  if (isTimed && heroState === 'active') {
    const end = new Date(state.endsAt);
    const day = end.toDateString() === new Date().toDateString() ? ' ' : '明天 ';
    const when = end.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
    els.heroTag.textContent = `唤醒至${day}${when}`;
  }
  if (!isTimed) {
    els.heroValue.textContent = !state ? '防休眠' : state.mode === 'off' && state.active ? '等待释放' : state.mode === 'automatic' ? 'AI 任务中' : hasSession ? '持续唤醒' : '正常休眠';
  }
  els.heroSub.textContent = error || state?.storageWarning || (state?.paused ? '电池供电已暂停，插电后自动恢复' : '');
  els.heroSub.hidden = !els.heroSub.textContent;
}

function durationLabel(minutes) {
  if (minutes < 60) return minutes + ' 分钟';
  const hours = Math.floor(minutes / 60);
  return minutes % 60 ? hours + 'h ' + minutes % 60 + 'm' : hours + ' 小时';
}

function renderPresets() {
  const favorite = state?.options?.favoriteMinutes || 45;
  const grid = $('.preset-grid');
  const pinned = $('#favorite');
  const fixed = [...grid.querySelectorAll('[data-minutes]:not(#favorite)')];
  const minutes = fixed.some(btn => Number(btn.dataset.minutes) === favorite) ? 45 : favorite;
  pinned.dataset.minutes = String(minutes);
  pinned.textContent = durationLabel(minutes);
  const next = fixed.find(btn => Number(btn.dataset.minutes) > minutes) || null;
  if (pinned.nextElementSibling !== next) grid.insertBefore(pinned, next);
  for (const btn of [...fixed, pinned]) {
    const isFavorite = Number(btn.dataset.minutes) === favorite;
    btn.title = isFavorite ? '常用时长' : '';
  }
  const mode = state?.mode;
  $('#preset-title').textContent = hasDeadline() ? '重新定时' : mode === 'indefinite' ? '定时结束' : '定时唤醒';
  const totalMinutes = state?.startedAt && state?.endsAt
    ? Math.round((state.endsAt - state.startedAt) / 60_000)
    : null;
  for (const button of $$('.preset[data-minutes]')) {
    const selected = mode === 'duration' && Number(button.dataset.minutes) === totalMinutes;
    button.classList.toggle('is-selected', selected);
    button.setAttribute('aria-pressed', String(selected));
  }
  grid.hidden = !els.custom.hidden;
  els.customToggle.textContent = els.custom.hidden ? '自定义' : '返回预设';
}

function render() {
  const error = failure || state?.error || '';
  renderHero(error);
  renderPresets();

  els.notice.hidden = !state?.lastAutoReason;
  if (state?.lastAutoReason) els.noticeText.textContent = state.lastAutoReason;

  if (state) {
    const options = { ...state.options, ...pendingOptions };
    els.wakeForAI.checked = Boolean(options.wakeForAI);
    els.displaySleep.checked = Boolean(options.allowDisplaySleep);
    els.displaySleepSub.textContent = options.allowDisplaySleep
      ? '屏幕熄灭后，电脑仍保持唤醒'
      : '防休眠期间，屏幕保持常亮';

    els.screenSaverRow.hidden = !state.capabilities.screenSaverSupported;
    els.screenSaver.checked = Boolean(options.screenSaverEnabled);
    els.screenSaverMinGroup.classList.toggle('is-dim', !options.screenSaverEnabled);
    for (const pill of $$('[data-ss-min]')) {
      pill.classList.toggle('is-active', Number(pill.dataset.ssMin) === options.screenSaverIdleMinutes);
    }

    els.lid.hidden = !state.lid;
    if (state.lid) {
      els.lidSwitch.checked = Boolean(state.lid.enabled);
      els.lidStatus.textContent = state.lid.message || LID_LABELS[state.lid.phase] || '';
    }

    els.batteryRow.hidden = !state.capabilities.batteryGuardSupported;
    els.lowBatteryRow.hidden = !state.capabilities.batteryGuardSupported;
    els.stopLidBatteryRow.hidden = !state.lid;
    els.stopLidBattery.checked = Boolean(options.stopLidOnBattery);
    els.displayRemovedRow.hidden = !state.capabilities.displayGuardSupported;
    els.displayRemoved.checked = Boolean(options.stopOnExternalDisplayRemoved);
    els.screenLock.checked = Boolean(options.stopOnScreenLock);

    for (const btn of $$('[data-battery-policy]')) {
      const active = btn.dataset.batteryPolicy === options.onBatteryPolicy;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    }
    for (const btn of $$('[data-low-battery]')) {
      const active = Number(btn.dataset.lowBattery) === options.lowBatteryThreshold;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', String(active));
    }

    els.guardSummary.textContent = buildGuardSummary(state);
    els.guardSummary.title = els.guardSummary.textContent;
  }

  const disabled = !actionable();
  for (const control of $$('.cta-btn, .chip-btn, .preset, .custom-toggle, .custom button, .custom input, .mini-pill, .guard-body button, input[type="checkbox"]')) {
    if (control === els.retry) continue;
    control.disabled = disabled;
  }
  if (state?.lid) {
    els.lidSwitch.disabled = disabled || state.lid.phase === 'stopping';
  }
  if (!els.custom.dataset.initialized && state) {
    const minutes = state.options.lastMinutes || 60;
    els.inputHours.value = Math.floor(minutes / 60);
    els.inputMinutes.value = minutes % 60;
    els.custom.dataset.initialized = '1';
  }
  els.dismiss.disabled = disabled;
  $('#diagnose').disabled = !writable || !state;
  $('#diagnosis-refresh').disabled = disabled || readingDiagnosis;
  els.retry.disabled = busy;
  reportHeight();
}

const transport = createTransport({
  onTheme({ theme, tokens }) {
    document.documentElement.style.colorScheme = theme === 'dark' ? 'dark' : 'light';
    for (const [name, value] of Object.entries(tokens)) {
      document.documentElement.style.setProperty(name, value);
    }
  },
  onSnapshot({ invocable, error, data }) {
    writable = invocable;
    failure = error;
    if (data) state = data;
    render();
  },
});

async function run(method, params) {
  if (!writable || busy) return;
  busy = true;
  pendingOptions = method === 'updateOptions' ? params : undefined;
  failure = '';
  render();
  try {
    const next = await transport.invoke(method, params);
    if (next) state = next;
  } catch (error) {
    failure = error?.message || '操作失败';
  } finally {
    busy = false;
    pendingOptions = undefined;
    render();
  }
}

function setCustomOpen(open) {
  els.custom.hidden = !open;
  els.customToggle.setAttribute('aria-expanded', String(open));
  renderPresets();
  if (open) {
    updateTimeFeedback();
    (els.formUntil.hidden ? els.inputHours : els.untilHours).focus({ preventScroll: true });
  }
  reportHeight();
}

function selectTab(until) {
  els.tabDuration.classList.toggle('is-active', !until);
  els.tabUntil.classList.toggle('is-active', until);
  els.tabDuration.setAttribute('aria-selected', String(!until));
  els.tabUntil.setAttribute('aria-selected', String(until));
  els.formDuration.hidden = until;
  els.formUntil.hidden = !until;
  $('#favorite-option').hidden = until;
  updateTimeFeedback();
  (until ? els.untilHours : els.inputHours).focus({ preventScroll: true });
  reportHeight();
}

els.primaryToggle.addEventListener('click', () => {
  setCustomOpen(false);
  if (state && (state.mode !== 'off' || state.active)) void run('stop');
  else void run('startIndefinite');
});
els.extend15.addEventListener('click', () => void run('extend', { minutes: 15 }));
els.extend60.addEventListener('click', () => void run('extend', { minutes: 60 }));
els.dismiss.addEventListener('click', () => void run('dismissNotice'));
els.retry.addEventListener('click', () => (writable ? void run('retry') : transport.retry()));
els.customToggle.addEventListener('click', () => setCustomOpen(els.custom.hidden));
els.tabDuration.addEventListener('click', () => selectTab(false));
els.tabUntil.addEventListener('click', () => selectTab(true));

els.guardToggle.addEventListener('click', () => {
  const nextOpen = els.guardBody.hidden;
  els.guardBody.hidden = !nextOpen;
  els.guardToggle.setAttribute('aria-expanded', String(nextOpen));
  els.guardToggle.setAttribute('aria-label', nextOpen ? '返回防休眠面板' : '电源保护');
  reportHeight();
  window.scrollTo(0, 0);
});

document.addEventListener('click', event => {
  const preset = event.target.closest('.preset[data-minutes]');
  if (preset) {
    setCustomOpen(false);
    void run('startDuration', { minutes: Number(preset.dataset.minutes) });
    return;
  }
  const ssMin = event.target.closest('[data-ss-min]');
  if (ssMin) {
    void run('updateOptions', {
      screenSaverEnabled: true,
      screenSaverIdleMinutes: Number(ssMin.dataset.ssMin),
    });
    return;
  }
  const batteryBtn = event.target.closest('[data-battery-policy]');
  if (batteryBtn) {
    void run('updateOptions', { onBatteryPolicy: batteryBtn.dataset.batteryPolicy });
    return;
  }
  const lowBtn = event.target.closest('[data-low-battery]');
  if (lowBtn) {
    void run('updateOptions', { lowBatteryThreshold: Number(lowBtn.dataset.lowBattery) });
  }
});

// The host sandbox disallows native form submission.
function bindStart(form, start) {
  const activate = () => { if (updateTimeFeedback()) start(); };
  form.querySelector('.submit-btn').addEventListener('click', activate);
  form.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.target.tagName === 'BUTTON') return;
    event.preventDefault();
    activate();
  });
}

function updateTimeFeedback() {
  const until = !els.formUntil.hidden;
  const fields = until ? [els.untilHours, els.untilMinutes] : [els.inputHours, els.inputMinutes];
  const { valid, message } = describeTimer(fields[0].value, fields[1].value, until);
  const feedback = $('#time-feedback');
  feedback.hidden = !message;
  feedback.classList.toggle('invalid', !valid);
  feedback.textContent = message;
  for (const field of fields) field.setAttribute('aria-invalid', String(!valid));
  reportHeight();
  return valid;
}
els.custom.addEventListener('input', updateTimeFeedback);
bindStart(els.formDuration, () => {
  const minutes = Number(els.inputHours.value) * 60 + Number(els.inputMinutes.value);
  setCustomOpen(false);
  void run('startDuration', { minutes, pin: $('#pin-duration').checked });
  $('#pin-duration').checked = false;
});

bindStart(els.formUntil, () => {
  setCustomOpen(false);
  void run('startUntil', { hour: Number(els.untilHours.value), minute: Number(els.untilMinutes.value) });
});

const switchBindings = [
  [els.wakeForAI, () => ({ wakeForAI: els.wakeForAI.checked })],
  [els.displaySleep, () => ({ allowDisplaySleep: els.displaySleep.checked })],
  [els.screenSaver, () => ({ screenSaverEnabled: els.screenSaver.checked })],
  [els.stopLidBattery, () => ({ stopLidOnBattery: els.stopLidBattery.checked })],
  [els.displayRemoved, () => ({ stopOnExternalDisplayRemoved: els.displayRemoved.checked })],
  [els.screenLock, () => ({ stopOnScreenLock: els.screenLock.checked })],
];
for (const [control, patch] of switchBindings) {
  control.addEventListener('change', () => void run('updateOptions', patch()));
}

els.lidSwitch.addEventListener('change', () => {
  void run('setLidEnabled', { enabled: els.lidSwitch.checked });
});

async function diagnose() {
  if (readingDiagnosis || !actionable()) return;
  readingDiagnosis = true;
  $('#diagnosis-refresh').disabled = true;
  $('#diagnosis-title').textContent = '正在检查…';
  $('#diagnosis-info').replaceChildren();
  $('#diagnosis-owners').replaceChildren();
  $('#diagnosis-scope').textContent = '';
  try {
    const result = await transport.invoke('diagnose', {});
    $('#diagnosis-title').textContent = result.summary;
    $('#diagnosis-info').textContent = [result.plugin, result.lastAutoReason].filter(Boolean).join('。');
    for (const item of result.owners) {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = item.name;
      const label = document.createElement('span');
      label.textContent = item.system && item.display ? '系统和屏幕' : item.system ? '保持唤醒' : '屏幕常亮';
      row.append(name, label);
      $('#diagnosis-owners').append(row);
    }
    const time = new Date(result.checkedAt).toLocaleTimeString('zh-CN', { hourCycle: 'h23' });
    $('#diagnosis-scope').textContent = time + ' · ' + result.scope;
  } catch {
    $('#diagnosis-title').textContent = '检查失败，请刷新重试';
  } finally {
    readingDiagnosis = false;
    $('#diagnosis-refresh').disabled = !actionable();
    reportHeight();
  }
}

$('#diagnose').onclick = () => {
  const open = $('#diagnosis').hidden;
  $('#diagnosis').hidden = !open;
  $('#diagnose').setAttribute('aria-expanded', String(open));
  if (open) void diagnose();
  reportHeight();
};
$('#diagnosis-refresh').onclick = diagnose;

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (!$('#diagnosis').hidden) {
    $('#diagnose').click();
    $('#diagnose').focus();
  } else if (!els.guardBody.hidden) {
    els.guardToggle.click();
    els.guardToggle.focus();
  } else if (!els.custom.hidden) {
    setCustomOpen(false);
    els.customToggle.focus();
  } else transport.close();
});

const sizeObserver = new ResizeObserver(reportHeight);
sizeObserver.observe(document.body);
document.addEventListener('visibilitychange', syncCountdown);
window.addEventListener('beforeunload', () => {
  sizeObserver.disconnect();
  document.removeEventListener('visibilitychange', syncCountdown);
  clearInterval(countdownTimer);
  transport.destroy();
});
