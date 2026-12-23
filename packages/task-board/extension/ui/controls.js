const CHEVRON_DOWN_SVG = '<svg class="tb-control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const CHECK_SVG = '<svg class="tb-control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const CALENDAR_SVG = '<svg class="tb-control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>';
const CHEVRON_LEFT_SVG = '<svg class="tb-control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
const CHEVRON_RIGHT_SVG = '<svg class="tb-control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
const CLOCK_SVG = '<svg class="tb-control-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>';
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
let activePopover = null;
function esc(text) {
    return String(text ?? '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');
}
function pad(n, len = 2) {
    return String(n).padStart(len, '0');
}
export function todayIsoDay(now = new Date()) {
    return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
function parseIsoDay(value) {
    const m = ISO_DAY_RE.exec(String(value || ''));
    if (!m)
        return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year
        || date.getMonth() !== month - 1
        || date.getDate() !== day)
        return null;
    return { year, month, day, date };
}
function monthStart(value) {
    const parsed = parseIsoDay(value);
    if (parsed)
        return `${pad(parsed.year, 4)}-${pad(parsed.month)}-01`;
    const now = new Date();
    return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-01`;
}
function addDays(dayStr, delta) {
    const parsed = parseIsoDay(dayStr);
    if (!parsed)
        return '';
    const d = new Date(parsed.year, parsed.month - 1, parsed.day + delta);
    return todayIsoDay(d);
}
function addMonths(monthStr, delta) {
    const parsed = parseIsoDay(monthStr);
    if (!parsed)
        return monthStart('');
    const d = new Date(parsed.year, parsed.month - 1 + delta, 1);
    return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-01`;
}
function monthEnd(monthStr) {
    return addDays(addMonths(monthStr, 1), -1);
}
function calendarDays(monthStr) {
    const parsed = parseIsoDay(monthStr) || parseIsoDay(monthStart(''));
    const first = new Date(parsed.year, parsed.month - 1, 1);
    const mondayOffset = (first.getDay() + 6) % 7;
    const start = new Date(parsed.year, parsed.month - 1, 1 - mondayOffset);
    const cells = [];
    for (let i = 0; i < 42; i += 1) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        cells.push(todayIsoDay(d));
    }
    return cells;
}
function formatDayDisplay(value) {
    const parsed = parseIsoDay(value);
    if (!parsed)
        return '';
    return `${parsed.year}/${pad(parsed.month)}/${pad(parsed.day)}`;
}
function formatMonthTitle(monthStr) {
    const parsed = parseIsoDay(monthStr);
    return parsed ? `${parsed.year}年${parsed.month}月` : '';
}
function isDayDisabled(day, min, max) {
    if (!day)
        return true;
    if (min && day < min)
        return true;
    if (max && day > max)
        return true;
    return false;
}
function normalizeTime(value) {
    const m = /^(\d{2}):(\d{2})/.exec(String(value || '').trim());
    if (!m)
        return '';
    const hh = Number(m[1]);
    const mm = Number(m[2]);
    if (hh > 23 || mm > 59)
        return '';
    return `${pad(hh)}:${pad(mm)}`;
}
function portalTarget(anchor) {
    return anchor.closest('dialog[open]') || document.body;
}
function attachPopover(el, anchor, width, cap, match = false) {
    portalTarget(anchor).appendChild(el);
    const rect = anchor.getBoundingClientRect();
    const available = window.innerWidth - 16;
    width = Math.min(available, Math.max(width, match ? rect.width : 0));
    el.style.width = Math.round(width) + 'px';
    const below = window.innerHeight - rect.bottom - 14;
    const above = rect.top - 14;
    if (el.classList.contains('tb-date-popover') && Math.max(above, below) < el.scrollHeight + 2) {
        el.classList.add('is-compact');
    }
    const flip = below < Math.min(cap, el.scrollHeight + 2) && above > below;
    el.style.left = Math.round(Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))) + 'px';
    // In short panels let a calendar overlap its trigger before clipping the time controls.
    const overlap = el.classList.contains('is-compact') && Math.max(above, below) < el.scrollHeight + 2;
    const edge = flip ? window.innerHeight - rect.top : rect.bottom;
    const offset = overlap ? Math.max(8, window.innerHeight - el.scrollHeight - 10) : edge + 6;
    el.style[flip ? 'bottom' : 'top'] = Math.round(offset) + 'px';
    el.style.maxHeight = Math.floor(Math.max(0, Math.min(cap, window.innerHeight - offset - 8))) + 'px';
    el.style.transformOrigin = flip ? 'bottom' : 'top';
    anchor.classList.add('is-open');
    anchor.setAttribute('aria-expanded', 'true');
    activePopover = { el, anchor };
}
window.addEventListener('resize', () => closeActivePopover());
document.addEventListener('scroll', e => {
    if (activePopover && e.target instanceof Node && !activePopover.el.contains(e.target))
        closeActivePopover();
}, true);
function setupMenuKeys(menu) {
    const choices = () => [...menu.querySelectorAll('button:not(:disabled)')];
    menu.addEventListener('keydown', e => {
        if (e.isComposing || !(e.target instanceof HTMLElement))
            return;
        if (e.key === 'Tab') {
            closeActivePopover(true);
            return;
        }
        const items = choices();
        if (!items.length)
            return;
        const i = items.findIndex(item => item === document.activeElement);
        const input = e.target.tagName === 'INPUT';
        if (input && e.key === 'Enter') {
            e.preventDefault();
            items[0].click();
            return;
        }
        if (!input && ['ArrowLeft', 'ArrowRight'].includes(e.key)) {
            const list = e.target.closest('.tb-options');
            if (list && getComputedStyle(list).display === 'grid') {
                e.preventDefault();
                const neighbor = items[i + (e.key === 'ArrowLeft' ? -1 : 1)];
                if (neighbor?.offsetTop === e.target.offsetTop)
                    neighbor.focus();
            }
            return;
        }
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) || (input && ['Home', 'End'].includes(e.key)))
            return;
        e.preventDefault();
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
            e.key === 'ArrowUp' ? (i <= 0 ? items.length - 1 : i - 1) : (i + 1) % items.length;
        items[next].focus();
    });
}
export function showMenu(anchor, items) {
    const same = activePopover?.anchor === anchor;
    closeActivePopover();
    if (same)
        return;
    const menu = document.createElement('div');
    menu.className = 'tb-menu';
    menu.setAttribute('role', 'menu');
    for (const item of items) {
        if (item.divider) {
            const hr = document.createElement('div');
            hr.className = 'tb-menu-divider';
            hr.setAttribute('role', 'separator');
            menu.appendChild(hr);
            continue;
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('role', 'menuitem');
        if (item.danger)
            btn.className = 'is-danger';
        btn.disabled = Boolean(item.disabled);
        btn.textContent = item.label;
        btn.onclick = () => {
            closeActivePopover(true);
            item.run();
        };
        menu.appendChild(btn);
    }
    setupMenuKeys(menu);
    attachPopover(menu, anchor, 218, 380);
    menu.querySelector('button:enabled')?.focus({ preventScroll: true });
}
export function closeActivePopover(restoreFocus = false) {
    if (!activePopover)
        return false;
    const { el, anchor } = activePopover;
    activePopover = null;
    el.remove();
    anchor?.classList.remove('is-open');
    anchor?.removeAttribute('aria-controls');
    anchor?.setAttribute('aria-expanded', 'false');
    if (restoreFocus && anchor?.isConnected)
        anchor.focus();
    return true;
}
export function isPopoverEventTarget(target) {
    if (!activePopover || !(target instanceof Node))
        return false;
    return Boolean(activePopover.el.contains(target) || activePopover.anchor?.contains(target));
}
export function renderSelectTriggerHtml({ id = '', label, value = '', options = [], placeholder = '请选择', className = '', disabled = false, }) {
    const selected = options.find((opt) => opt.value === value);
    const text = selected ? selected.caption || selected.label : placeholder;
    return `
    <button
      type="button"
      class="tb-select-trigger ${className}"
      ${id ? `id="${esc(id)}"` : ''}
      aria-haspopup="listbox"
      aria-expanded="false"
      aria-label="${esc(label)}"
      ${disabled ? 'disabled' : ''}
    >
      <span class="${selected ? 'tb-select-value' : 'tb-select-placeholder'}">${esc(text)}</span>
      <span class="tb-select-chevron" aria-hidden="true">${CHEVRON_DOWN_SVG}</span>
    </button>
  `;
}
export function mountSelect(triggerEl, { label = '', value = '', options = [], emptyText = '暂无选项', minMenuWidth = 176, onChange, }) {
    if (!triggerEl)
        return;
    const openMenu = () => {
        const same = activePopover?.anchor === triggerEl;
        closeActivePopover();
        if (same)
            return;
        const menu = document.createElement('div');
        menu.className = 'tb-select-menu';
        const list = document.createElement('div');
        list.className = 'tb-options';
        list.id = triggerEl.id + '-options';
        list.setAttribute('role', 'listbox');
        list.setAttribute('aria-label', label);
        const search = options.length > 10 ? document.createElement('input') : null;
        if (search) {
            search.type = 'search';
            search.placeholder = '搜索选项';
            search.setAttribute('aria-label', search.placeholder);
            search.oninput = () => draw(search.value.trim().toLowerCase());
            menu.appendChild(search);
        }
        menu.appendChild(list);
        const draw = (query = '') => {
            list.replaceChildren();
            list.classList.toggle('is-searching', Boolean(query));
            let group;
            for (const opt of options) {
                const full = opt.group ? opt.group + ' · ' + opt.label : opt.label;
                if (!full.toLowerCase().includes(query))
                    continue;
                if (opt.group && opt.group !== group) {
                    group = opt.group;
                    const head = document.createElement('div');
                    head.className = 'tb-option-group';
                    head.setAttribute('aria-hidden', 'true');
                    head.textContent = group;
                    list.appendChild(head);
                }
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'tb-select-option';
                btn.setAttribute('role', 'option');
                btn.setAttribute('aria-label', full);
                btn.setAttribute('aria-selected', String(opt.value === value));
                if (opt.mark)
                    btn.dataset.mark = opt.mark;
                btn.innerHTML = '<span class="tb-select-option-label">' + esc(opt.label) + '</span>' +
                    '<span class="tb-select-check">' + (opt.value === value ? CHECK_SVG : '') + '</span>';
                btn.onclick = () => {
                    closeActivePopover(true);
                    value = opt.value;
                    const caption = triggerEl.querySelector('.tb-select-value,.tb-select-placeholder');
                    if (!caption)
                        return;
                    caption.className = 'tb-select-value';
                    caption.textContent = opt.caption || opt.label;
                    onChange?.(opt.value);
                };
                list.appendChild(btn);
            }
            if (!list.children.length) {
                const empty = document.createElement('div');
                empty.className = 'tb-select-empty';
                empty.textContent = query ? '没有匹配项' : emptyText;
                list.appendChild(empty);
            }
            list.scrollTop = 0;
        };
        draw();
        setupMenuKeys(menu);
        attachPopover(menu, triggerEl, minMenuWidth, 404, true);
        triggerEl.setAttribute('aria-controls', list.id);
        const current = list.querySelector('[aria-selected=true]') || list.querySelector('button');
        (search || current)?.focus({ preventScroll: true });
        if (current) {
            const overflow = current.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom;
            if (overflow > 0)
                list.scrollTop = Math.ceil(overflow);
        }
    };
    triggerEl.onclick = e => { e.stopPropagation(); openMenu(); };
    triggerEl.onkeydown = e => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            openMenu();
        }
    };
}
export function renderDateTriggerHtml({ id = '', label, value = '', placeholder = '选择日期', includeTime = false, className = '', disabled = false, }) {
    const [dayPart, timePart = ''] = includeTime ? String(value || '').split('T') : [value];
    const dayText = formatDayDisplay(dayPart);
    const display = dayText && timePart ? `${dayText} ${timePart}` : dayText;
    return `
    <button
      type="button"
      class="tb-date-trigger ${className}"
      ${id ? `id="${esc(id)}"` : ''}
      aria-haspopup="dialog"
      aria-expanded="false"
      aria-label="${esc(label)}"
      ${disabled ? 'disabled' : ''}
    >
      <span class="tb-date-leading" aria-hidden="true">${CALENDAR_SVG}</span>
      <span class="${display ? 'tb-date-value' : 'tb-date-placeholder'}">${esc(display || placeholder)}</span>
      <span class="tb-date-chevron" aria-hidden="true">${CHEVRON_DOWN_SVG}</span>
    </button>
  `;
}
export function mountDatePicker(triggerEl, { label = '选择日期', value = '', min = '', max = '', includeTime = false, placeholder = '选择日期', onChange, }) {
    if (!triggerEl)
        return;
    const commit = (nextValue) => {
        value = nextValue;
        const [dayPart, timePart = ''] = includeTime ? String(nextValue || '').split('T') : [nextValue];
        const dayText = formatDayDisplay(dayPart);
        const display = dayText && timePart ? `${dayText} ${timePart}` : dayText;
        const textEl = triggerEl.querySelector('.tb-date-value, .tb-date-placeholder');
        if (textEl) {
            textEl.className = display ? 'tb-date-value' : 'tb-date-placeholder';
            textEl.textContent = display || placeholder;
        }
        onChange?.(nextValue);
    };
    const openPopover = () => {
        const wasSameAnchor = activePopover?.anchor === triggerEl;
        closeActivePopover();
        if (wasSameAnchor)
            return;
        const [initDay, initTime = ''] = includeTime ? String(value || '').split('T') : [value];
        const committedDay = parseIsoDay(initDay) ? initDay : '';
        let visibleMonth = monthStart(committedDay || min || max);
        let draftDay = committedDay;
        let [hour, minute] = (normalizeTime(initTime) || '09:00').split(':');
        const time = () => /^\d{1,2}$/.test(hour) && /^\d{1,2}$/.test(minute)
            ? normalizeTime(pad(hour) + ':' + pad(minute)) : '';
        const today = todayIsoDay();
        const popover = document.createElement('div');
        popover.className = 'tb-date-popover';
        popover.setAttribute('role', 'dialog');
        popover.setAttribute('aria-label', label);
        const draw = () => {
            const days = calendarDays(visibleMonth);
            const currentMonthKey = visibleMonth.slice(0, 7);
            const prevMonth = addMonths(visibleMonth, -1);
            const nextMonth = addMonths(visibleMonth, 1);
            const canPrev = Boolean(parseIsoDay(prevMonth)) && (!min || monthEnd(prevMonth) >= min);
            const canNext = Boolean(parseIsoDay(nextMonth)) && (!max || nextMonth <= max);
            const todayDisabled = isDayDisabled(today, min, max);
            const selected = includeTime ? draftDay : committedDay;
            popover.innerHTML = `
        <div class="tb-date-head">
          <button type="button" class="tb-date-nav" data-nav="-1" aria-label="上个月" ${canPrev ? '' : 'disabled'}>${CHEVRON_LEFT_SVG}</button>
          <span class="tb-date-month">${esc(formatMonthTitle(visibleMonth))}</span>
          <button type="button" class="tb-date-nav" data-nav="1" aria-label="下个月" ${canNext ? '' : 'disabled'}>${CHEVRON_RIGHT_SVG}</button>
        </div>
        <div class="tb-date-weekdays" aria-hidden="true">
          ${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}
        </div>
        <div class="tb-date-grid">
          ${days.map((day) => {
                const outside = !day.startsWith(currentMonthKey);
                const disabled = isDayDisabled(day, min, max);
                const classes = [
                    'tb-date-day',
                    outside ? 'is-outside' : '',
                    day === today ? 'is-today' : '',
                    day === selected ? 'is-selected' : '',
                ].filter(Boolean).join(' ');
                return `<button type="button" class="${classes}" data-day="${day}" ${disabled ? 'disabled' : ''}>${Number(day.slice(-2))}</button>`;
            }).join('')}
        </div>
        ${includeTime ? `
          <div class="tb-date-time">
            <span class="tb-date-time-icon" aria-hidden="true">${CLOCK_SVG}</span>
            <span>时间</span>
            <div class="tb-clock" role="group" aria-label="时间">
              <input inputmode="numeric" maxlength="2" value="${esc(hour)}" aria-label="小时" placeholder="时">
              <span aria-hidden="true">:</span>
              <input inputmode="numeric" maxlength="2" value="${esc(minute)}" aria-label="分钟" placeholder="分">
            </div>
            <button type="button" class="tb-date-confirm" ${draftDay && time() ? '' : 'disabled'}>确定</button>
          </div>
        ` : ''}
        <div class="tb-date-footer">
          <button type="button" class="tb-date-footer-btn" data-date-action="clear" ${!(selected || committedDay) ? 'disabled' : ''}>清除</button>
          <button type="button" class="tb-date-footer-btn is-primary" data-date-action="today" ${todayDisabled ? 'disabled' : ''}>今天</button>
        </div>
      `;
            popover.querySelector('[data-nav="-1"]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                visibleMonth = prevMonth;
                draw();
            });
            popover.querySelector('[data-nav="1"]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                visibleMonth = nextMonth;
                draw();
            });
            popover.querySelectorAll('[data-day]').forEach((btn) => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const day = btn.getAttribute('data-day');
                    if (!day)
                        return;
                    if (!includeTime) {
                        closeActivePopover(true);
                        commit(day);
                        return;
                    }
                    draftDay = day;
                    if (!day.startsWith(visibleMonth.slice(0, 7)))
                        visibleMonth = monthStart(day);
                    draw();
                });
            });
            const confirmBtn = popover.querySelector('.tb-date-confirm');
            const fields = popover.querySelectorAll('.tb-clock input');
            if (confirmBtn)
                fields.forEach((input, index) => {
                    const max = index ? 59 : 23;
                    input.onfocus = () => input.select();
                    const update = () => {
                        input.setAttribute('aria-invalid', String(!/^\d{1,2}$/.test(input.value) || Number(input.value) > max));
                        if (index)
                            minute = input.value;
                        else
                            hour = input.value;
                        confirmBtn.disabled = !draftDay || !time();
                    };
                    input.oninput = update;
                    input.onblur = () => {
                        if (/^\d$/.test(input.value))
                            input.value = pad(input.value);
                        update();
                    };
                    input.onkeydown = event => {
                        if (event.isComposing)
                            return;
                        if (event.key === 'Enter') {
                            event.preventDefault();
                            confirmBtn.click();
                        }
                        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
                            return;
                        event.preventDefault();
                        const delta = event.key === 'ArrowUp' ? 1 : -1;
                        input.value = pad(((Number(input.value) || 0) + delta + max + 1) % (max + 1));
                        input.select();
                        update();
                    };
                    update();
                });
            confirmBtn?.addEventListener('click', (e) => {
                e.stopPropagation();
                const t = time();
                if (!draftDay || !t)
                    return;
                closeActivePopover(true);
                commit(`${draftDay}T${t}`);
            });
            popover.querySelector('[data-date-action="clear"]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                closeActivePopover(true);
                commit('');
            });
            popover.querySelector('[data-date-action="today"]')?.addEventListener('click', (e) => {
                e.stopPropagation();
                if (todayDisabled)
                    return;
                if (!includeTime) {
                    closeActivePopover(true);
                    commit(today);
                    return;
                }
                const now = new Date();
                const nowTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
                closeActivePopover(true);
                commit(`${today}T${nowTime}`);
            });
        };
        draw();
        attachPopover(popover, triggerEl, 276, 440);
        if (triggerEl.matches(':focus-visible')) {
            const focusDay = popover.querySelector('.is-selected:enabled, .is-today:enabled') || popover.querySelector('[data-day]:enabled');
            focusDay?.focus({ preventScroll: true });
        }
    };
    triggerEl.addEventListener('click', (e) => {
        e.stopPropagation();
        openPopover();
    });
}
