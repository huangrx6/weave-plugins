import { IDLE_SESSION, MAX_DURATION_MINUTES, normalizeOptions } from './store.mjs';

// A short slice keeps the status label and the wall-clock expiry honest without
// overflowing 32-bit timers for long sessions.
const MAX_TIMER_SLICE_MS = 30_000;
const MINUTE_MS = 60_000;

export function computeUntilTarget(hour, minute, nowMs = Date.now()) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) throw new Error('小时必须在 0–23 之间');
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) throw new Error('分钟必须在 0–59 之间');
  const target = new Date(nowMs);
  target.setHours(hour, minute, 0, 0);
  const tomorrow = target.getTime() <= nowMs;
  if (tomorrow) target.setDate(target.getDate() + 1);
  const label = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { endsAt: target.getTime(), untilLabel: tomorrow ? `明天 ${label}` : label };
}

export function formatShortRemaining(remainingMs) {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '<1m';
  const totalMinutes = Math.ceil(remainingMs / MINUTE_MS);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
}

function chipText(active, status, mode, remainingMs) {
  if (status === '状态异常') return '防休眠 · 异常';
  if (status === '已暂停') return '防休眠 · 暂停';
  if (mode === 'off') return '防休眠';
  if (mode === 'automatic') return active ? '唤醒 · AI' : 'AI 唤醒 · 未生效';
  if (mode === 'indefinite') return active ? '唤醒 · ∞' : '无限期 · 未生效';
  return active ? `唤醒 · ${formatShortRemaining(remainingMs)}` : '定时 · 未生效';
}

function detailText(mode, untilLabel, status) {
  const names = {
    off: '关闭',
    automatic: 'AI 任务运行中',
    indefinite: '无限期',
    duration: '定时唤醒',
    until: untilLabel ? `直到 ${untilLabel}` : '定时唤醒',
  };
  return `${names[mode]} · ${status}`;
}

/**
 * Session state machine plus the system power assertion.
 *
 * Everything here is host-agnostic: the caller injects Electron's
 * `powerSaveBlocker`/`powerMonitor`, a JSON store and the optional guard,
 * screen-saver and lid helpers.
 */
export function createKeepAwakeEngine({
  blocker,
  powerMonitor,
  store,
  powerGuard,
  screenSaver,
  lidControl,
  clock = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  const initial = store?.load?.() ?? { options: normalizeOptions(), session: { ...IDLE_SESSION } };
  let options = normalizeOptions(initial.options);
  let session = { ...initial.session };
  let powerState = powerGuard?.snapshot
    ? { ...powerGuard.snapshot }
    : { onBattery: false, batteryPercent: null, externalDisplayCount: 0 };
  let pausedByBattery = initial.pausedByBattery === true && options.onBatteryPolicy === 'pause'
    && session.mode !== 'off' && powerState.onBattery;
  let storageWarning = '';
  let lastAutoReason = '';
  // Keep every handle until the system confirms its release, including across mode switches.
  const assertions = new Map();
  let releaseTimer;
  let releaseDelay = 1000;
  let expiryTimer;
  let closed = false;
  let snapshot;
  const listeners = new Set();

  function persist() {
    try {
      store?.save?.(session.mode === 'automatic'
        ? { options, session: IDLE_SESSION, pausedByBattery: false }
        : { options, session, pausedByBattery });
      storageWarning = '';
    } catch {
      storageWarning = '设置未保存，请检查磁盘空间后重试。';
    }
  }

  function clearExpiryTimer() {
    if (expiryTimer === undefined) return;
    clearTimer(expiryTimer);
    expiryTimer = undefined;
  }

  function scheduleExpiry(now) {
    clearExpiryTimer();
    if (closed) return;
    if ((session.mode !== 'duration' && session.mode !== 'until') || !session.endsAt) return;
    const remaining = session.endsAt - now;
    if (remaining <= 0) return;
    expiryTimer = setTimer(() => {
      expiryTimer = undefined;
      reconcile();
    }, Math.min(remaining, MAX_TIMER_SLICE_MS));
    expiryTimer?.unref?.();
  }

  function desiredBlockerType() {
    return options.allowDisplaySleep ? 'prevent-app-suspension' : 'prevent-display-sleep';
  }

  function alignBlocker(wanted) {
    const target = wanted ? desiredBlockerType() : null;
    let keep;
    if (wanted) {
      for (const [id, handle] of assertions) {
        if (handle.type !== target) continue;
        if (blocker.isStarted(id)) {
          handle.confirmed = true;
          keep = id;
          break;
        }
        assertions.delete(id);
      }
      if (keep === undefined) {
        // Start before releasing the old mode to avoid a gap in protection.
        keep = blocker.start(target);
        const handle = { type: target, confirmed: false };
        assertions.set(keep, handle);
        handle.confirmed = blocker.isStarted(keep);
        if (!handle.confirmed) {
          assertions.delete(keep);
          throw new Error('start-failed');
        }
      }
    }
    for (const id of assertions.keys()) {
      if (id === keep) continue;
      try {
        blocker.stop(id);
        if (!blocker.isStarted(id)) assertions.delete(id);
      } catch {
        // A failure on one handle must not block cleanup of the others.
      }
    }
    if (assertions.size > Number(wanted)) throw new Error('stop-failed');
    return wanted;
  }

  function scheduleReleaseRetry(needed) {
    if (closed || !needed) {
      if (releaseTimer !== undefined) clearTimer(releaseTimer);
      releaseTimer = undefined;
      releaseDelay = 1000;
    } else if (releaseTimer === undefined) {
      releaseTimer = setTimer(() => {
        releaseTimer = undefined;
        reconcile();
      }, releaseDelay);
      releaseTimer?.unref?.();
      releaseDelay = Math.min(30000, releaseDelay * 2);
    }
  }

  function reconcile() {
    const now = clock();
    if (!closed
      && (session.mode === 'duration' || session.mode === 'until')
      && session.endsAt
      && now >= session.endsAt) {
      session = { ...IDLE_SESSION };
      if (pausedByBattery) {
        pausedByBattery = false;
        lastAutoReason = '';
      }
      persist();
    }
    if (session.mode === 'off') pausedByBattery = false;

    const wanted = !closed && !pausedByBattery && session.mode !== 'off';
    let active = false;
    let error = '';
    try {
      active = alignBlocker(wanted);
    } catch {
      // A returned handle alone is not confirmation that lid or screen-saver
      // helpers can be enabled. Keep it available for a retry or shutdown.
      active = [...assertions.values()].some(handle => handle.confirmed);
      error = !wanted ? '系统未确认释放防休眠请求'
        : assertions.size > 1 ? '旧的防休眠请求尚未释放' : '系统未确认防休眠请求';
    }
    scheduleReleaseRetry(assertions.size > Number(wanted));

    let status = '未生效';
    if (error) status = '状态异常';
    else if (pausedByBattery) status = '已暂停';
    else if (active) status = '已生效';

    powerGuard?.configure?.({
      sessionActive: !closed && (session.mode !== 'off' || Boolean(lidControl?.snapshot?.enabled)),
      lowBatteryThreshold: options.lowBatteryThreshold,
    });
    screenSaver?.configure?.({
      active: wanted && active && session.mode !== 'automatic',
      enabled: options.screenSaverEnabled,
      idleMinutes: options.screenSaverIdleMinutes,
    });
    lidControl?.setWanted?.(wanted && active && session.mode !== 'automatic');
    scheduleExpiry(now);

    const remainingMs = (session.mode === 'duration' || session.mode === 'until') && session.endsAt
      ? Math.max(0, session.endsAt - now)
      : null;
    const lidState = lidControl?.snapshot;
    const next = {
      mode: session.mode,
      active,
      paused: pausedByBattery,
      status,
      chipLabel: chipText(active, status, session.mode, remainingMs),
      label: detailText(session.mode, session.untilLabel, status),
      lastAutoReason,
      storageWarning,
      error,
      startedAt: session.startedAt,
      endsAt: session.endsAt,
      remainingMs,
      untilLabel: session.untilLabel,
      power: { ...powerState },
      options: { ...options },
      capabilities: {
        screenSaverSupported: Boolean(screenSaver?.supported),
        batteryGuardSupported: Boolean(powerGuard?.capabilities?.battery),
        displayGuardSupported: Boolean(powerGuard?.capabilities?.display),
      },
      ...(lidState ? { lid: { ...lidState } } : {}),
    };

    const changed = !snapshot
      || snapshot.mode !== next.mode
      || snapshot.active !== next.active
      || snapshot.paused !== next.paused
      || snapshot.status !== next.status
      || snapshot.chipLabel !== next.chipLabel
      || snapshot.lastAutoReason !== next.lastAutoReason
      || snapshot.storageWarning !== next.storageWarning
      || snapshot.error !== next.error
      || snapshot.startedAt !== next.startedAt
      || snapshot.endsAt !== next.endsAt
      || snapshot.untilLabel !== next.untilLabel
      || snapshot.power.onBattery !== next.power.onBattery
      || snapshot.power.batteryPercent !== next.power.batteryPercent
      || snapshot.power.externalDisplayCount !== next.power.externalDisplayCount
      || snapshot.capabilities.screenSaverSupported !== next.capabilities.screenSaverSupported
      || snapshot.capabilities.batteryGuardSupported !== next.capabilities.batteryGuardSupported
      || snapshot.capabilities.displayGuardSupported !== next.capabilities.displayGuardSupported
      || JSON.stringify(snapshot.options) !== JSON.stringify(next.options)
      || snapshot.lid?.phase !== next.lid?.phase
      || snapshot.lid?.enabled !== next.lid?.enabled
      || snapshot.lid?.message !== next.lid?.message;

    snapshot = next;
    if (!changed) return snapshot;
    for (const listener of listeners) {
      try {
        listener(snapshot);
      } catch {
        // A broken subscriber must not stop the power reconciliation.
      }
    }
    return snapshot;
  }

  function autoStopSession(reason, { disableLid = true } = {}) {
    if (disableLid && lidControl?.snapshot?.enabled) {
      try { lidControl.setEnabled(false); } catch { /* the lid guard reports its own failure */ }
    }
    if (session.mode === 'off' && !pausedByBattery) {
      if (!disableLid) return;
      lastAutoReason = reason;
      reconcile();
      return;
    }
    session = { ...IDLE_SESSION };
    pausedByBattery = false;
    lastAutoReason = reason;
    persist();
    reconcile();
  }

  function handleGuardEvent(event) {
    if (closed) return;
    if (event.power) powerState = { ...event.power };
    switch (event.type) {
      case 'power-update':
        reconcile();
        return;
      case 'battery-disconnected': {
        const lidWasOn = Boolean(lidControl?.snapshot?.enabled);
        if (options.stopLidOnBattery && lidWasOn) {
          try { lidControl.setEnabled(false); } catch { /* reported by the lid guard */ }
        }
        if (session.mode === 'off') {
          if (options.stopLidOnBattery && lidWasOn) {
            lastAutoReason = '已拔掉充电器，合盖运行已自动关闭。';
          }
          reconcile();
          return;
        }
        if (options.onBatteryPolicy === 'stop') {
          autoStopSession('已拔掉充电器，防休眠已自动结束。', { disableLid: options.stopLidOnBattery });
        } else if (options.onBatteryPolicy === 'pause') {
          pausedByBattery = true;
          persist();
          lastAutoReason = '已拔掉充电器，防休眠已暂停，重新插电后将自动恢复。';
          reconcile();
        } else {
          if (options.stopLidOnBattery && lidWasOn) {
            lastAutoReason = '已拔掉充电器，合盖运行已自动关闭（普通防休眠继续运行）。';
          }
          reconcile();
        }
        return;
      }
      case 'ac-connected':
        if (pausedByBattery) {
          pausedByBattery = false;
          persist();
          lastAutoReason = '';
        }
        reconcile();
        return;
      case 'external-display-removed':
        if (options.stopOnExternalDisplayRemoved
          && (session.mode !== 'off' || lidControl?.snapshot?.enabled)) {
          autoStopSession('已断开外接显示器，防休眠与合盖运行已自动结束。', { disableLid: true });
        } else {
          reconcile();
        }
        return;
      case 'low-battery':
        if (options.lowBatteryThreshold > 0
          && (session.mode !== 'off' || lidControl?.snapshot?.enabled)) {
          autoStopSession(
            `电池电量已降至 ${event.percent}%（≤ ${options.lowBatteryThreshold}%），已自动结束防休眠。`,
            { disableLid: true },
          );
        }
        return;
      case 'screen-locked':
        if (options.stopOnScreenLock && session.mode !== 'off') {
          autoStopSession('屏幕已锁定，防休眠已自动结束。', { disableLid: true });
        }
        return;
      default:
        reconcile();
    }
  }

  function assertOpen() {
    if (closed) throw new Error('防休眠引擎已关闭');
  }

  function startSession(next) {
    assertOpen();
    pausedByBattery = false;
    lastAutoReason = '';
    session = next;
    persist();
    return reconcile();
  }

  function startIndefinite() {
    return startSession({ mode: 'indefinite', startedAt: clock(), endsAt: null, untilLabel: '' });
  }

  function startDuration(minutes, pin) {
    assertOpen();
    const value = Number(minutes);
    if (!Number.isInteger(value) || value < 1 || value > MAX_DURATION_MINUTES) {
      throw new Error(`定时时长必须在 1–${MAX_DURATION_MINUTES} 分钟之间`);
    }
    options = { ...options, lastMinutes: value, ...(pin === true ? { favoriteMinutes: value } : {}) };
    const now = clock();
    return startSession({ mode: 'duration', startedAt: now, endsAt: now + value * MINUTE_MS, untilLabel: '' });
  }

  function startUntil(hour, minute) {
    assertOpen();
    const now = clock();
    const target = computeUntilTarget(hour, minute, now);
    return startSession({ mode: 'until', startedAt: now, ...target });
  }

  function extend(minutes) {
    assertOpen();
    const value = Number(minutes);
    if (!Number.isInteger(value) || value < 1 || value > MAX_DURATION_MINUTES) {
      throw new Error('延长时间无效');
    }
    if ((session.mode !== 'duration' && session.mode !== 'until') || !session.endsAt) {
      throw new Error('仅在定时唤醒时可以续时');
    }
    const now = clock();
    const maximum = now + MAX_DURATION_MINUTES * MINUTE_MS;
    const endsAt = Math.min(Math.max(session.endsAt, now) + value * MINUTE_MS, maximum);
    session = { ...session, mode: 'duration', endsAt, untilLabel: '' };
    persist();
    return reconcile();
  }

  function stop() {
    assertOpen();
    pausedByBattery = false;
    lastAutoReason = '';
    session = { ...IDLE_SESSION };
    persist();
    return reconcile();
  }

  function updateOptions(patch) {
    assertOpen();
    options = normalizeOptions(patch, options);
    if (!options.wakeForAI && session.mode === 'automatic') return stop();
    if (pausedByBattery) {
      if (options.onBatteryPolicy === 'keep') {
        pausedByBattery = false;
        lastAutoReason = '';
      } else if (options.onBatteryPolicy === 'stop') {
        autoStopSession('当前为电池供电，防休眠已按设置结束。', { disableLid: options.stopLidOnBattery });
        return snapshot;
      }
    }
    persist();
    return reconcile();
  }

  function dismissNotice() {
    assertOpen();
    lastAutoReason = '';
    return reconcile();
  }

  function setLidEnabled(enabled) {
    assertOpen();
    if (!lidControl || typeof enabled !== 'boolean') throw new Error('当前设备不支持合盖运行');
    lidControl.setEnabled(enabled);
    return reconcile();
  }

  function invoke(method, params = {}) {
    assertOpen();
    switch (method) {
      case 'startIndefinite': return startIndefinite();
      case 'startDuration': return startDuration(params?.minutes, params?.pin);
      case 'startUntil': return startUntil(params?.hour, params?.minute);
      case 'extend': return extend(params?.minutes);
      case 'stop': return stop();
      case 'updateOptions': return updateOptions(params);
      case 'setLidEnabled': return setLidEnabled(params?.enabled);
      case 'dismissNotice': return dismissNotice();
      case 'retry':
        if (storageWarning) persist();
        return reconcile();
      default: throw new Error(`不支持的防休眠操作：${String(method)}`);
    }
  }

  const offGuard = powerGuard?.subscribe?.(handleGuardEvent);
  const onResume = () => reconcile();
  powerMonitor?.on?.('resume', onResume);
  lidControl?.setOnChange?.(() => reconcile());
  reconcile();

  return {
    get snapshot() { return snapshot; },
    invoke,
    // Internal lifecycle only. The UI and AI tools cannot issue these calls.
    beginAutomatic() {
      if (closed || !options.wakeForAI || session.mode !== 'off') return;
      if (powerState.onBattery && (options.onBatteryPolicy !== 'keep'
        || (options.lowBatteryThreshold && powerState.batteryPercent != null
          && powerState.batteryPercent <= options.lowBatteryThreshold))) return;
      session = { mode: 'automatic', startedAt: clock(), endsAt: null, untilLabel: '' };
      lastAutoReason = '';
      reconcile();
    },
    endAutomatic() {
      if (closed || session.mode !== 'automatic') return;
      session = { ...IDLE_SESSION };
      lastAutoReason = '';
      reconcile();
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot);
      return () => listeners.delete(listener);
    },
    close() {
      if (closed) return;
      closed = true;
      if (storageWarning) persist();
      clearExpiryTimer();
      offGuard?.();
      powerMonitor?.removeListener?.('resume', onResume);
      // Reconcile while the helpers are still alive so the assertion and the lid
      // request are released before their listeners go away.
      reconcile();
      powerGuard?.close?.();
      screenSaver?.close?.();
      lidControl?.close?.();
      listeners.clear();
    },
  };
}
