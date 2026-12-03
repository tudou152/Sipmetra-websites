/* Native Insights layout/data adapter for the saved prototype only.
 * Source: StatsView.swift, HydrationStatistics, NotchPagesView. No app storage access.
 */
(() => {
  'use strict';
  const M = window.NotchHydroMemory, { drinks } = window.NotchHydroFluid;
  const escapeHTML = text => String(text).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const key = d => d.toISOString().slice(0, 10), parse = d => new Date(d + 'T12:00:00Z');
  const monthShift = (date, n) => { const d = parse(date); return key(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1, 12))); };
  function period(range, anchor, weekStartsOnMonday = true) {
    if (range === 'day') return { start: anchor, end: M.addDays(anchor, 1) };
    if (range === 'week') { const start = M.addDays(anchor, -M.weekdayColumn(anchor, weekStartsOnMonday)); return { start, end: M.addDays(start, 7) }; }
    if (range === 'month') return { start: anchor.slice(0, 7) + '-01', end: monthShift(anchor, 1) };
    return { start: anchor.slice(0, 4) + '-01-01', end: String(Number(anchor.slice(0, 4)) + 1) + '-01-01' };
  }
  function shift(range, anchor, n) {
    return range === 'day' || range === 'week' ? M.addDays(anchor, n * (range === 'week' ? 7 : 1)) : monthShift(anchor, n * (range === 'year' ? 12 : 1));
  }
  function aggregate(days, range, anchor, today = M.today, weekStartsOnMonday = true) {
    const p = period(range, anchor, weekStartsOnMonday), included = days.filter(d => d.date >= p.start && d.date < p.end && d.date <= today);
    const recorded = included.filter(day => day.records.length).length;
    const total = included.reduce((s, d) => s + d.total, 0);
    return { ...p, total, average: recorded ? Math.round(total / recorded) : 0,
      goalDays: included.filter(d => d.total >= d.goal).length, count: Math.round((parse(p.end) - parse(p.start)) / 86400000) };
  }
  function dayColor(day) {
    if (!day?.records.length) return '#b4c7d0';
    // Use the recorded recipe and effective amount for the calendar, as in InsightsDayColors.
    const weights = new Map();
    for (const { drink, effective } of day.records) {
      const weight = effective * (drink.id === 'water' ? 1 : 1.3);
      if (weight > 0) weights.set(drink.dot, (weights.get(drink.dot) || 0) + weight);
    }
    let color, total = 0;
    for (const [next, weight] of weights) {
      total += weight;
      color = color ? `color-mix(in oklab, ${color}, ${next} ${weight / total * 100}%)` : next;
    }
    return color || '#b4c7d0';
  }
  function chartPoints(days, range, anchor, records = [], weekStartsOnMonday = true) {
    const p = period(range, anchor, weekStartsOnMonday), map = new Map(days.map(d => [d.date, d]));
    if (range === 'day') return Array.from({ length: 24 }, (_, hour) => ({ date: p.start, hour,
      amount: records.filter(r => Number(r.time.slice(0, 2)) === hour).reduce((s, r) => s + r.effective, 0), future: p.start === M.today && hour > 14 }));
    if (range === 'year') return Array.from({ length: 12 }, (_, i) => {
      const date = p.start.slice(0, 4) + '-' + String(i + 1).padStart(2, '0') + '-01';
      const v = aggregate(days, 'month', date);
      return { date, amount: v.average, future: date > M.today };
    });
    const result = [];
    for (let date = p.start; date < p.end; date = M.addDays(date, 1)) {
      const day = map.get(date);
      result.push({ date, amount: day?.total || 0, color: day && dayColor(day), goal: day?.goal, future: date > M.today });
    }
    return result;
  }
  function position(i, count, width, range) {
    if (range === 'month') return i / Math.max(1, count - 1) * width;
    if (range === 'day') return (i + .5) / count * width;
    const column = Math.max(0, (width - (count - 1) * 8) / count);
    return column / 2 + i * (column + 8);
  }
  window.NotchHydroInsightsModel = { period, shift, aggregate, chartPoints, position };
  const symbol = name => {
    const s = window.NotchHydroInsightsSymbols[name];
    return `<img src="${s.src}" width="${s.width}" height="${s.height}" alt="" aria-hidden="true">`;
  };
  class Insights {
    constructor(owner) {
      this.owner = owner; this.range = 'week'; this.anchor = M.today; this.selected = M.today; this.overrides = new Map();
      const menuAnchor = document.createElement('div');
      menuAnchor.className = 'ni-menu-anchor';
      menuAnchor.inert = true;
      menuAnchor.innerHTML = `<button class="nh-tool ni-more cursor-interaction" id="ni-more" type="button" aria-label="更多操作" aria-haspopup="menu" aria-controls="ni-actions" aria-expanded="false"><i aria-hidden="true"></i></button>
        <div class="ni-action-menu" id="ni-actions" role="menu" aria-labelledby="ni-more" hidden>
          <button type="button" role="menuitem" tabindex="-1" data-action="add">补录饮水</button>
          <button type="button" role="menuitem" tabindex="-1" data-action="export">导出全部记录</button>
          <div role="separator"></div>
          <button type="button" role="menuitem" tabindex="-1" data-action="preferences">偏好设置</button>
        </div>`;
      owner.el.collapse.before(menuAnchor);
      this.root = document.createElement('section'); this.root.className = 'nh-insights'; this.root.id = 'nh-insights'; this.root.hidden = true;
      this.root.setAttribute('aria-labelledby', 'nh-page-title');
      this.root.innerHTML = `<div class="ni-page"><div class="ni-scroll" role="region" aria-label="洞察内容"><div class="ni-content">
          <div class="ni-header"><div class="ni-period"><button type="button" class="ni-prev cursor-interaction">${symbol('previous')}</button><span class="ni-period-label"></span><button type="button" class="ni-next cursor-interaction">${symbol('next')}</button></div><div class="ni-ranges" role="group" aria-label="洞察时间范围">${['day','week','month','year'].map(r => `<button type="button" class="cursor-interaction" data-stats-range="${r}"></button>`).join('')}</div></div>
          <div class="ni-metrics"></div>
          <section class="ni-calendar" hidden><h2></h2><div class="ni-weekdays" aria-hidden="true"></div><div class="ni-date-grid" role="group"></div></section>
          <section class="ni-year-grid" hidden><h2></h2><div class="ni-heat-scroll"><div class="ni-heat" role="group"></div></div></section>
          <section class="ni-card ni-chart">
            <div class="ni-chart-heading"><h2 class="ni-chart-title"></h2><span class="ni-chart-average" hidden></span></div>
            <div class="ni-chart-body"><div class="ni-plot" role="group"></div><div class="ni-axis" aria-hidden="true"></div></div></section>
          <section class="ni-rhythm" hidden><h2></h2><dl></dl></section><section class="ni-card ni-breakdown"></section><section class="ni-card ni-timeline"></section>
        </div></div><div class="ni-scrollbar" aria-hidden="true"><span></span></div>
        <form class="ni-editor" hidden></form></div>`;
      owner.el.shell.append(this.root); this.q = s => this.root.querySelector(s);
      this.history = [];
      const stylesheet = document.createElement('link');
      stylesheet.rel = 'stylesheet'; stylesheet.href = 'insights.css?v=417becaa99b6';
      owner.shadowRoot.append(stylesheet);
      this.root.addEventListener('click', event => {
        const button = event.target.closest('[data-date]');
        if (button && !button.disabled) this.drillDown('day', button.dataset.date);
      });
      this.q('.ni-prev').addEventListener('click', () => this.move(-1)); this.q('.ni-next').addEventListener('click', () => this.move(1));
      this.q('.ni-ranges').addEventListener('click', e => { const b = e.target.closest('[data-stats-range]'); if (b) this.selectRange(b.dataset.statsRange); });
      this.actions = new window.NotchHydroInsightsMenu(menuAnchor, action => {
        if (action === 'add') this.edit();
        else if (action === 'export') this.export();
        else if (action === 'preferences') owner.openDailySettings();
      });
      this.q('.ni-content').addEventListener('click', event => {
        const row = event.target.closest('[data-record]');
        if (!row) return;
        if (event.target.closest('[data-remove]')) this.remove(row.dataset.record);
        else this.edit(row.dataset.record);
      });
      this.q('.ni-plot').addEventListener('pointermove', e => this.hover(e));
      this.q('.ni-plot').addEventListener('pointerleave', () => this.clearHover());
      this.q('.ni-plot').addEventListener('focusin', e => { const b = e.target.closest('[data-index]'); if (b) this.hoverIndex(Number(b.dataset.index)); });
      this.q('.ni-plot').addEventListener('focusout', () => this.clearHover());
      this.q('.ni-plot').addEventListener('click', event => {
        const mark = event.target.closest('[data-index]');
        if (!mark || mark.disabled) return;
        const point = this.points[Number(mark.dataset.index)];
        if (this.range !== 'day') this.drillDown(this.range === 'year' ? 'month' : 'day', point.date);
        else this.hoverIndex(Number(mark.dataset.index));
      });
      this.q('.ni-scroll').addEventListener('scroll', () => this.scrollbar());
      this.q('.ni-scrollbar').addEventListener('pointerdown', e => {
        const scroll = this.q('.ni-scroll'), start = scroll.scrollTop, y = e.clientY, target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        const move = event => { scroll.scrollTop = start + (event.clientY - y) / this.owner.zoom * scroll.scrollHeight / scroll.clientHeight; };
        const end = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', end); };
        target.addEventListener('pointermove', move); target.addEventListener('pointerup', end);
      });
    }
    get active() { return this.owner.page === 'stats'; }
    text(zh, en) { return this.owner.text(zh, en); }
    drinkLabel(drink) { return this.owner.drinkLabel?.(drink) ?? (this.owner.english ? drink.en : drink.name); }
    get weekStartsOnMonday() { return this.owner.generalOptions?.weekStartsOnMonday !== false; }
    periodAt(date) { return period(this.range, date, this.weekStartsOnMonday); }
    get interval() { return this.periodAt(this.anchor); }
    get days() { return this.owner.memoryDays || []; }
    records(date) {
      const records = date === M.today ? this.owner.records : this.overrides.get(date) || this.days.find(d => d.date === date)?.records || [];
      return records.map((r, i) => ({ ...r, effective: r.effective ?? Math.round(r.raw * r.drink.factor), date,
        time: r.time || ['13:15', '13:45', '14:15'][Math.max(0, 3 - records.length + i)] || '14:15', id: date + ':' + i }));
    }
    get detailDay() { const p = this.interval; return this.range === 'day' ? p.start : this.selected >= p.start && this.selected < p.end ? this.selected : M.addDays(p.end, -1) < M.today ? M.addDays(p.end, -1) : M.today; }
    get detailRecords() {
      const dates = this.range === 'day' ? [this.detailDay] : this.days.filter(d => d.date >= this.interval.start && d.date < this.interval.end).map(d => d.date);
      return dates.flatMap(date => this.records(date)).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    }
    showStats() {
      const o = this.owner;
      if (o.motion?.pouring || o.hold) return;
      const fromSettings = o.page === 'settings';
      if (fromSettings) o.dailySettings.hide();
      if (o.page !== 'stats') this.transition();
      o.goalAt = null;
      o.page = 'stats'; o.memoryVisible = true; this.syncMemory();
      o.setPreview(null); o.el.body.setAttribute('inert', ''); o.el.body.setAttribute('aria-hidden', 'true');
      // A collapse can leave this page faded out if another page is opened next.
      this.root.style.opacity = o.opening ? o.el.body.style.opacity : '';
      this.root.style.filter = o.opening ? o.el.body.style.filter : '';
      this.root.inert = false;
      this.root.hidden = false; o.dataset.page = 'stats'; o.layout(); o.renderMemory(); this.render(); o.dispatch('insights');
      if (fromSettings) this.actions.button.focus({ preventScroll: true });
    }
    showRecord() {
      const o = this.owner;
      const fromSettings = o.page === 'settings';
      if (fromSettings) o.dailySettings.hide();
      this.clearPeriodNavigation();
      if (o.page !== 'record') this.transition(); o.page = 'record'; o.memoryVisible = false;
      this.root.inert = true;
      this.root.hidden = true; o.el.body.removeAttribute('inert'); o.el.body.removeAttribute('aria-hidden');
      o.dataset.page = 'record'; o.layout(); o.renderMemory(); o.dispatch('record-page');
      if (fromSettings) o.el.settings.focus({ preventScroll: true });
    }
    transition() {
      if (this.owner.reduced) return;
      this.owner.setAttribute('data-page-transition', this.owner.page);
      clearTimeout(this.transitionTimer); this.transitionTimer=setTimeout(()=>this.owner.removeAttribute('data-page-transition'),450);
    }
    closeTools() {
      this.actions?.close();
    }
    clearPeriodNavigation() {
      this.closeTools();
      this.history = [];
    }
    drillDown(range, date) {
      this.history.push({ range: this.range, date: this.anchor, scroll: this.q('.ni-scroll').scrollTop, source: { ...this.owner.shadowRoot.activeElement?.dataset } });
      this.selectRange(range, date, true);
      this.owner.el.back.focus({ preventScroll: true });
    }
    returnToParentPeriod() {
      const previous = this.history.pop();
      if (!previous) return false;
      this.selectRange(previous.range, previous.date, true);
      this.q('.ni-scroll').scrollTop = previous.scroll;
      const trigger = previous.source;
      if (trigger?.date) this.q(`[data-date="${trigger.date}"]`)?.focus({ preventScroll: true });
      else if (trigger?.index !== undefined) this.q(`[data-index="${trigger.index}"]`)?.focus({ preventScroll: true });
      return true;
    }
    selectRange(range, cursor = this.anchor, nested = false) {
      if (!['day', 'week', 'month', 'year'].includes(range)) return;
      if (!nested) this.clearPeriodNavigation();
      this.range = range; this.anchor = cursor || M.today; this.selected = this.anchor;
      this.closeEditor(); this.syncMemory(); this.owner.renderMemory(); this.render(); this.q('.ni-scroll').scrollTop = 0; this.owner.dispatch('insights-range');
    }
    move(n) {
      const next = shift(this.range, this.interval.start, n);
      const nextPeriod = this.periodAt(next);
      if (nextPeriod.start > this.periodAt(M.today).start || nextPeriod.end <= M.earliest) return;
      this.clearPeriodNavigation();
      this.anchor = next; this.selected = ''; this.closeEditor(); this.syncMemory(); this.owner.renderMemory(); this.render(); this.owner.dispatch('insights-period');
    }
    selectDay(date) {
      if (!M.validDate(date) || date > M.today || date < M.earliest) return;
      this.selected = date; this.owner.memorySelection = date; this.closeEditor();
      this.owner.renderMemory(); this.render(); this.owner.dispatch('insights-day');
    }
    syncMemory() {
      const o = this.owner, p = this.interval;
      o.memoryRange = this.range; o.memoryCursor = this.range === 'week' ? M.addDays(p.end, -1) : p.start;
      if (this.range !== 'year') o.memorySelection = this.range === 'week' || this.range === 'day' ? this.detailDay : (this.selected.startsWith(p.start.slice(0, 7)) ? this.selected : (M.addDays(p.end, -1) < M.today ? M.addDays(p.end, -1) : M.today));
      if (this.range === 'month') o.memoryMonthSelection = p.start.slice(0, 7);
      if (this.range === 'year' && !o.memoryMonthSelection?.startsWith(p.start.slice(0, 4))) o.memoryMonthSelection = p.start.slice(0, 4) === M.today.slice(0, 4) ? M.today.slice(0, 7) : p.start.slice(0, 4) + '-12';
    }
    renderCalendar(days) {
      const first = this.interval.start;
      this.q('.ni-calendar h2').textContent = this.text('每日目标进度', 'Daily goal progress');
      this.q('.ni-weekdays').innerHTML = M.weekdayHeadings(this.owner.english, this.weekStartsOnMonday).map(name => `<span>${name}</span>`).join('');
      const grid = this.q('.ni-date-grid');
      grid.setAttribute('aria-label', this.periodLabel());
      const empty = '<span aria-hidden="true"></span>'.repeat(M.weekdayColumn(first, this.weekStartsOnMonday));
      const byDate = new Map(days.map(day => [day.date, day]));
      grid.innerHTML = empty + M.monthDates(first).map(date => {
        const day = byDate.get(date);
        const color = dayColor(day);
        const angle = Math.min(1, day?.progress || 0) * 360;
        const future = date > M.today;
        const label = M.dateLabel(date, this.owner.english) + ' · ' + (future ? this.text('尚未到来', 'Upcoming') : (day?.total || 0) + ' ml');
        return `<button type="button" data-date="${date}" aria-label="${label}" title="${label}" style="--day-color:${color};--progress:${angle}deg"${future || date < M.earliest ? ' disabled' : ''}>${Number(date.slice(-2))}</button>`;
      }).join('');
    }
    renderHeatmap(days) {
      const grid = this.q('.ni-heat');
      this.q('.ni-year-grid h2').textContent = this.text('饮水热力图', 'Hydration heatmap');
      grid.setAttribute('aria-label', this.periodLabel());
      const byDate = new Map(days.map(day => [day.date, day]));
      let cells = '<span></span>'.repeat(M.weekdayColumn(this.interval.start, this.weekStartsOnMonday));
      for (let date = this.interval.start; date < this.interval.end; date = M.addDays(date, 1)) {
        const day = byDate.get(date), dateLabel = M.dateLabel(date, this.owner.english);
        if (!day || !day.total) {
          cells += `<span title="${dateLabel}${date <= M.today ? ' · 0 ml' : ''}"></span>`;
          continue;
        }
        const label = `${dateLabel} · ${day.total} ml`;
        const color = dayColor(day);
        cells += `<button type="button" data-date="${date}" title="${label}" aria-label="${label}" style="background:${color};opacity:${.28 + .72 * day.progress}"></button>`;
      }
      grid.innerHTML = cells;
    }
    renderRhythm(days) {
      const hours = Array(24).fill(0);
      let count = 0, amount = 0, gaps = 0, gapMinutes = 0;
      for (const day of days) {
        const minutes = [];
        for (const record of this.records(day.date)) {
          const [hour, minute] = record.time.split(':').map(Number);
          hours[hour] += record.effective;
          minutes.push(hour * 60 + minute); amount += record.effective; count++;
        }
        minutes.sort((a, b) => a - b);
        for (let i = 1; i < minutes.length; i++) {
          const gap = minutes[i] - minutes[i - 1];
          if (gap > 0 && gap < 600) { gapMinutes += gap; gaps++; }
        }
      }
      let peak = null, largest = 0;
      for (let hour = 6; hour < 21; hour++) {
        const amount = hours[hour] + hours[hour + 1];
        if (amount > largest) { largest = amount; peak = hour; }
      }
      const recorded = days.filter(day => day.records.length).length;
      this.q('.ni-rhythm h2').textContent = this.text('饮水节律', 'Drinking rhythm');
      const stats = [
        [this.text('高峰时段', 'Peak hours'), peak !== null ? `${peak}:00–${peak + 2}:00` : '–'],
        [this.text('平均间隔', 'Average interval'), gaps ? `${(gapMinutes / gaps / 60).toFixed(1)} h` : '–'],
        [this.text('日均频次', 'Drinks per day'), recorded ? (count / recorded).toFixed(1) : '–'],
        [this.text('平均单次', 'Average per drink'), count ? `${Math.round(amount / count)} ml` : '–']
      ];
      this.q('.ni-rhythm dl').innerHTML = stats.map(([name, value]) => `<div><dt>${name}</dt><dd>${value}</dd></div>`).join('');
    }
    periodLabel() {
      const p = this.interval, en = this.owner.english;
      if (this.range === 'year') return p.start.slice(0, 4) + (en ? '' : '年');
      if (this.range === 'month') return M.monthLabel(p.start.slice(0, 7), en);
      const last = M.addDays(p.end, -1), year = p.start.slice(0,4);
      const yearLabel = (date,include) => (include ? date.slice(0,4) + (en ? ' ' : '年') : '') + M.dateLabel(date,en);
      const first = yearLabel(p.start,year !== M.today.slice(0,4));
      if (this.range === 'week') return first + ' – ' + yearLabel(last,year !== last.slice(0,4));
      const day = parse(p.start).getUTCDay();
      return first + this.text('周' + ['日','一','二','三','四','五','六'][day], ' ' + ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][day]);
    }
    render() {
      if (!this.active || !this.days.length) return;
      const o = this.owner, t = (a, b) => this.text(a, b), range = this.range;
      this.root.dataset.range = range;
      const parent = this.history.at(-1)?.range;
      const backLabel = { week: t('返回周洞察','Back to week'), month: t('返回月历','Back to calendar'), year: t('返回年洞察','Back to year') }[parent] || t('返回饮水记录','Back to recording');
      o.el.back.setAttribute('aria-label', backLabel);
      o.el.collapse.setAttribute('aria-label', t('收起面板', 'Close panel'));
      this.q('.ni-scroll').setAttribute('aria-label', t('洞察内容', 'Insights'));
      this.q('.ni-ranges').setAttribute('aria-label', t('洞察时间范围', 'Insight period'));
      this.q('.ni-period-label').textContent = this.periodLabel();
      this.q('.ni-prev').setAttribute('aria-label', range === 'day' ? t('查看上一天', 'Previous day') : t('查看上一周期', 'Previous period'));
      this.q('.ni-next').setAttribute('aria-label', range === 'day' ? t('查看下一天', 'Next day') : t('查看下一周期', 'Next period'));
      this.q('.ni-next').disabled = this.interval.start === this.periodAt(M.today).start;
      this.q('.ni-prev').disabled = shift(range, this.interval.start, -1) < this.periodAt(M.earliest).start;
      for (const b of this.root.querySelectorAll('[data-stats-range]')) { b.textContent = (o.english ? { day:'Day',week:'Week',month:'Month',year:'Year' } : { day:'天',week:'周',month:'月',year:'年' })[b.dataset.statsRange]; b.setAttribute('aria-pressed', String(b.dataset.statsRange === range)); }
      const a = aggregate(this.days, range, this.anchor, M.today, this.weekStartsOnMonday);
      const days = this.days.filter(day => day.date >= a.start && day.date < a.end);
      const day = days[0];
      const metrics = range === 'day' ? [
        [t('有效摄入', 'Effective intake'), `${a.total} ml`],
        [t('每日目标', 'Daily goal'), `${day?.goal ?? o.goal} ml`]
      ] : [
        [t('日均补水', 'Daily average'), `${a.average} ml`],
        [t('达标天数', 'Goal days'), String(a.goalDays)]
      ];
      this.q('.ni-metrics').innerHTML = metrics.map(([label, value]) => `<div class="ni-metric"><span>${label}</span><strong>${value}</strong></div>`).join('');
      this.q('.ni-calendar').hidden = range !== 'month';
      this.q('.ni-year-grid').hidden = range !== 'year';
      this.q('.ni-rhythm').hidden = range !== 'week';
      if (range === 'month') this.renderCalendar(days);
      if (range === 'year') this.renderHeatmap(days);
      if (range === 'week') this.renderRhythm(days);
      this.points = chartPoints(this.days, range, this.anchor, range === 'day' ? this.records(this.detailDay) : [], this.weekStartsOnMonday);
      this.renderChart(); this.renderDetail();
      const moreLabel = t('更多操作', 'More actions');
      this.actions.button.setAttribute('aria-label', moreLabel);
      this.actions.button.title = moreLabel;
      const menu = this.actions.menu;
      menu.querySelector('[data-action=add]').textContent = t('补录饮水', 'Add a drink');
      menu.querySelector('[data-action=export]').textContent = t('导出全部记录', 'Export all records');
      menu.querySelector('[data-action=preferences]').textContent = t('偏好设置', 'Preferences');
      o.dataset.statsRange = range; o.dataset.statsPeriod = this.interval.start; o.dataset.statsDay = this.detailDay; o.dataset.statsAverage = a.average; o.dataset.statsTotal = a.total;
      requestAnimationFrame(() => this.scrollbar());
    }
    renderChart() {
      const range = this.range, t = (a,b) => this.text(a,b), pts = this.points, goal = this.owner.goal;
      const title = {
        day: t('每小时饮水趋势', 'Hourly hydration'),
        week: t('七天补水趋势', 'Daily hydration'),
        month: t('每日补水趋势', 'Daily hydration'),
        year: t('各月日均补水', 'Daily average by month')
      }[range];
      this.q('.ni-chart-title').textContent = title; this.q('.ni-plot').setAttribute('aria-label', range === 'year' ? t('各月日均有效摄入量，毫升', 'Average daily intake by month, in milliliters') : title);
      const maximum = Math.max(range === 'day' ? 500 : Math.max(2400,goal * 1.2), ...pts.map(p => p.amount)), plot = this.q('.ni-plot');
      this.maximum = maximum; const goalY = (1 - goal / maximum) * 84;
      const width = (this.owner.insightsWidth || 445) - 36 - 26; this.plotWidth = width;
      let html = range === 'day' ? '' : `<div class="ni-goal-line" style="top:${goalY}px"></div>`;
      if (range === 'month') {
        const positions = pts.flatMap((p,i) => p.future ? [] : [[position(i,pts.length,width,range),(1 - Math.min(1,p.amount / maximum)) * 84]]);
        const path = positions.map(([x,y],i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join(' '), last = positions.at(-1);
        html += `<svg class="ni-month-curve" width="${width}" height="84" viewBox="0 0 ${width} 84" aria-hidden="true"><defs><linearGradient id="ni-area" x2="0" y2="1"><stop stop-color="white" stop-opacity=".28"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient></defs>${last ? `<path d="${path} L${last[0]},84 L${positions[0][0]},84 Z" fill="url(#ni-area)"/><path d="${path}" fill="none" stroke="white" stroke-opacity=".85" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${this.interval.start === this.periodAt(M.today).start ? `<circle cx="${last[0]}" cy="${last[1]}" r="3.5" fill="white" stroke="#0b0d13" stroke-width="1.5"/>` : ''}` : ''}</svg>`;
      }
      const currentHour = range==='day'?Number(this.detailRecords[0]?.time.slice(0,2)):null;
      html += pts.map((p,i) => {
        const current = range === 'week' ? p.date === this.detailDay : range === 'year' ? p.date.slice(0,7) === M.today.slice(0,7) : range === 'day' ? p.hour === currentHour : false;
        const minimum = p.amount ? .04 : 0;
        const fraction = Math.max(minimum, Math.min(1,p.amount / maximum));
        const label = this.pointLabel(p) + '，' + (p.future ? t('尚未到来','Upcoming') : `${Math.round(p.amount)} ml`);
        return `<button type="button" class="ni-mark cursor-interaction${current ? ' current' : ''}${p.amount >= (p.goal || goal) ? ' reached' : ''}${p.future ? ' future' : ''}" data-index="${i}"${p.future || p.date < M.earliest || (range === 'year' && !p.amount) ? ' disabled' : ''} aria-label="${label}" style="left:${position(i,pts.length,width,range)}px;--ni-bar-height:${84 * fraction}px"><span class="ni-bar"${p.color ? ` style="background:${p.color}"` : ''}${range === 'month' ? ' hidden' : ''}></span></button>`;
      }).join('');
      html += `<span class="ni-goal-label" style="top:${range === 'day' ? 0 : goalY - 14}px">${range === 'day' ? Math.round(maximum) : goal}</span><div class="ni-hover" hidden><span class="ni-crosshair"></span><span class="ni-tooltip"><span></span><strong></strong></span><span class="ni-hover-dot"></span></div>`;
      plot.innerHTML = html;
      const axis = this.q('.ni-axis');
      if (range === 'day') {
        axis.innerHTML = ['00:00','06:00','12:00','18:00','24:00'].map(s => `<span>${s}</span>`).join('');
      } else if (range === 'month') {
        axis.innerHTML = [1,15,pts.length].map(n => `<span>${n}${t(' 日','')}</span>`).join('');
      } else {
        const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
        axis.innerHTML = pts.map(point => {
          let current, label;
          if (range === 'year') {
            const month = Number(point.date.slice(5,7));
            current = point.date.slice(0,7) === M.today.slice(0,7);
            label = t(month + '月', monthNames[month - 1]);
          } else {
            const weekday = parse(point.date).getUTCDay();
            current = point.date === this.detailDay;
            label = t('周' + ['日','一','二','三','四','五','六'][weekday], ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][weekday]);
          }
          return `<span${current ? ' class="current"' : ''}>${label}</span>`;
        }).join('');
      }
    }
    pointLabel(p) {
      return this.range === 'day' ? String(p.hour).padStart(2,'0') + ':00 – ' + String(p.hour+1).padStart(2,'0') + ':00' : this.range === 'year' ? M.monthLabel(p.date.slice(0,7),this.owner.english) : M.dateLabel(p.date,this.owner.english) + this.text('周'+['日','一','二','三','四','五','六'][parse(p.date).getUTCDay()],' '+['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][parse(p.date).getUTCDay()]);
    }
    hover(e) {
      const rect = e.currentTarget.getBoundingClientRect(), x = (e.clientX - rect.left) / this.owner.zoom, first = position(0,this.points.length,this.plotWidth,this.range), last = position(this.points.length-1,this.points.length,this.plotWidth,this.range);
      this.hoverIndex(Math.round(Math.min(1,Math.max(0,(x-first)/(last-first))) * (this.points.length-1)));
    }
    hoverIndex(i) {
      const p = this.points[i]; if (!p) return;
      const x = position(i,this.points.length,this.plotWidth,this.range), w = this.owner.english && this.range === 'year' ? 142 : 116;
      const tooltipX = Math.max(0,Math.min(this.plotWidth-w,x+10+w <= this.plotWidth ? x+10 : x-w-10)), overlay = this.q('.ni-hover');
      overlay.hidden = false; overlay.querySelector('.ni-crosshair').style.left = x+'px'; const tip = overlay.querySelector('.ni-tooltip'); tip.style.left = tooltipX+'px'; tip.style.width = w+'px';
      tip.querySelector('span').textContent = this.pointLabel(p); tip.querySelector('strong').textContent = p.future ? this.text('尚未到来','Upcoming') : this.range === 'year' ? this.text('日均 ','Daily avg ') + Math.round(p.amount).toLocaleString() + ' ml' : Math.round(p.amount).toLocaleString()+' ml';
      const dot = overlay.querySelector('.ni-hover-dot'); dot.hidden = this.range !== 'month' || p.future; dot.style.left = x+'px'; dot.style.top = (1-Math.min(1,p.amount/this.maximum))*84+'px';
      for (const b of this.root.querySelectorAll('.ni-mark')) b.classList.toggle('hovered',Number(b.dataset.index)===i);
      this.q('.ni-plot').classList.add('hovering');
    }
    clearHover() { this.q('.ni-hover')?.setAttribute('hidden',''); this.q('.ni-plot').classList.remove('hovering'); }
    renderDetail() {
      const annual = this.range === 'year';
      const combined = this.range === 'day';
      const records = annual ? [] : this.detailRecords;
      const t = (zh, en) => this.text(zh, en);
      const totals = new Map();
      const recordedDrinks = new Map();
      let count = 0, total = 0;
      const add = record => {
        const amount = record.effective ?? Math.round(record.raw * record.drink.factor);
        totals.set(record.drink.id, (totals.get(record.drink.id) || 0) + amount);
        if (!recordedDrinks.has(record.drink.id)) recordedDrinks.set(record.drink.id, record.drink);
        total += amount;
        count++;
      };
      if (annual) {
        const { start, end } = this.interval;
        for (const day of this.days) {
          if (day.date >= start && day.date < end) day.records.forEach(add);
        }
      } else records.forEach(add);

      const order = new Set([...(this.owner.drinkCatalog || drinks).map(d => d.id), ...recordedDrinks.keys()]);
      const groups = Array.from(order).filter(id => totals.get(id) > 0).map(id => recordedDrinks.get(id));
      const date = M.dateLabel(this.detailDay, this.owner.english);
      const prefix = this.range === 'week' ? t('本周', 'Weekly ') : this.range === 'month' ? t('整月', 'Monthly ') : annual ? t('全年', 'Yearly ') :
        this.detailDay === M.today ? t('今日', "Today's ") : date + ' · ';
      const month = this.range === 'month';
      const detailPeriod = month ? this.periodLabel() : date;
      const title = combined ? detailPeriod + ' · ' + t('饮水明细', 'Drink details') : prefix + t('饮品占比', 'drink breakdown');
      const recordCount = t(count + ' 次记录', count + (count === 1 ? ' record' : ' records'));
      const heading = `<div class="ni-section-heading"><h2>${title}</h2>${this.range === 'day' && !combined ? '' : `<span>${recordCount}</span>`}</div>`;
      let composition = '';
      if (groups.length || !combined) {
        const segments = groups.map(drink => `<span style="background:${drink.dot};flex:${totals.get(drink.id)}"></span>`).join('');
        const legend = groups.map(drink => {
          const amount = totals.get(drink.id);
          return `<span><i style="background:${drink.dot}"></i><b>${escapeHTML(this.drinkLabel(drink))}</b><span>${amount} ml (${Math.round(amount / total * 100)}%)</span></span>`;
        }).join('');
        composition = `<div class="ni-composition">${segments}</div><div class="ni-legend">${legend || t('暂无饮水记录', 'No drinks recorded')}</div>`;
      }

      const breakdown = this.q('.ni-breakdown'), timeline = this.q('.ni-timeline');
      timeline.hidden = true;
      if (timeline.hidden) timeline.innerHTML = '';
      if (this.range !== 'day') {
        breakdown.innerHTML = heading + composition;
        return;
      }

      let list;
      if (records.length) {
        const rows = records.map(record => {
          const { id, drink, raw, effective, time } = record;
          const name = escapeHTML(this.drinkLabel(drink));
          const timeLabel = this.range === 'month' ? record.date.slice(5).replace('-', '/') + ' ' + time : time;
          const label = `${name} ${raw} ml`;
          return `<div class="ni-record" data-record="${id}"><button type="button" class="ni-edit cursor-interaction" aria-label="${t('修改记录：', 'Edit entry: ')}${label} ${time}"><time>${timeLabel}</time><i style="background:${drink.dot}"></i><span>${name}</span><strong>+${effective} ml</strong>${effective !== raw ? `<small>(${raw})</small>` : ''}</button><button type="button" class="ni-remove cursor-interaction" data-remove aria-label="${t('撤销此条记录：', 'Undo entry: ')}${label}">×</button></div>`;
        }).join('');
        list = `<div class="ni-records">${rows}</div>`;
      } else {
        const empty = !combined ? t('暂无饮水记录', 'No drinks recorded') : month ?
          t('当月暂无饮水记录', 'No drinks recorded that month') : t('当天暂无饮水记录', 'No drinks recorded that day');
        list = `<p class="ni-empty">${empty}</p>`;
      }
      breakdown.innerHTML = heading + composition + (combined ? list : '');

    }
    scrollbar() {
      const s = this.q('.ni-scroll'), thumb = this.q('.ni-scrollbar span'), height = s.clientHeight;
      this.q('.ni-scrollbar').style.height = height + 'px';
      const h = Math.max(20,height*height/s.scrollHeight); this.q('.ni-scrollbar').hidden = s.scrollHeight <= height;
      thumb.style.height = h+'px'; thumb.style.transform = `translateY(${(height-h)*s.scrollTop/Math.max(1,s.scrollHeight-height)}px)`;
    }
    edit(id = null) {
      this.editing = id ? this.detailRecords.find(r=>r.id===id) : null;
      const r = this.editing, t = (a,b)=>this.text(a,b), form = this.q('.ni-editor');
      const choices = [...(this.owner.enabledDrinks || drinks)];
      if (r) {
        const index = choices.findIndex(drink => drink.id === r.drink.id);
        if (index < 0) choices.push(r.drink);
        else choices[index] = r.drink;
      }
      const selectedID = r?.drink.id || this.owner.currentDrink?.id || choices[0].id;
      const drinkOptions = choices.map(drink => `<option value="${escapeHTML(drink.id)}"${drink.id === selectedID ? ' selected' : ''}>${escapeHTML(this.drinkLabel(drink))}</option>`).join('');
      this.volumeMin=r?Math.min(5,r.raw):10; this.volumeMax=r?Math.max(2000,r.raw):2000;
      form.innerHTML = `<h2>${r?t('修改饮水记录','Edit drink'):t('补录饮水','Add a drink')}</h2><div class="ni-fields"><label>${t('日期','Date')}<input type="date" name="date" aria-label="${t('选择饮水日期','Choose drink date')}" max="${M.today}" min="${M.earliest}" value="${r?.date||this.detailDay}" required></label><label>${t('时间','Time')}<input type="time" name="time" aria-label="${t('饮水时间','Time of drink')}" ${(r?.date||this.detailDay)===M.today?'max="14:15"':''} value="${r?.time||'14:15'}" required></label><label>${t('饮品','Drink')}<select name="drink" aria-label="${t('饮品','Drink')}">${drinkOptions}</select></label><label>${t('饮用量','Volume')}<span class="ni-volume"><input name="volume" type="number" min="${r?Math.min(5,r.raw):10}" max="${r?Math.max(2000,r.raw):2000}" step="1" aria-label="${t('饮用量（毫升）','Volume in milliliters')}" value="${r?.raw||250}" required><span>ml</span></span></label></div><div class="ni-editor-actions"><button type="button" class="ni-cancel cursor-interaction">${t('取消','Cancel')}</button><button type="submit" class="ni-save cursor-interaction">${t('保存','Save')}</button></div>`;
      form.hidden = false;
      this.actions.menu.querySelector('[data-action=add]').disabled = true;
      form.querySelector('[name=date]').focus({ preventScroll: true });
      form.querySelector('.ni-cancel').addEventListener('click',()=>this.closeEditor(true));
      form.oninput = () => { form.querySelector('[name=time]').max=form.querySelector('[name=date]').value===M.today?'14:15':''; const data = new FormData(form), date = data.get('date'), time = data.get('time'), raw = Number(data.get('volume')); form.querySelector('[type=submit]').disabled = !M.validDate(date) || date > M.today || date < M.earliest || !time || date===M.today&&time>'14:15' || raw<this.volumeMin || raw>this.volumeMax; };
      form.querySelector('[name=volume]').addEventListener('keydown',e=>{if(!['ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();const input=e.currentTarget;input.value=String(Math.min(this.volumeMax,Math.max(this.volumeMin,Number(input.value||250)+(e.key==='ArrowUp'?10:-10))));form.oninput();});
      form.onsubmit = e => { e.preventDefault(); this.saveEditor(new FormData(form)); };
      this.scrollbar();
    }
    closeEditor(restoreFocus = false) {
      this.q('.ni-editor').hidden = true;
      this.actions.menu.querySelector('[data-action=add]').disabled = false;
      if (restoreFocus && !this.editing) this.actions?.button.focus({ preventScroll: true });
      this.editing = null;
      requestAnimationFrame(() => this.scrollbar());
    }
    replaceDay(date, records) {
      this.overrides.set(date,records.map(({id,...r})=>r));
      if (date===M.today) { this.owner.records=records.map(({id,...r})=>r); this.owner.visual=this.owner.total; this.owner.feedback=null; this.owner.round=null; this.owner.affirmation=null; this.owner.affirmationsReached={first:records.length>0,half:this.owner.total>=this.owner.goal/2}; if(this.owner.total<this.owner.goal)this.owner.goalAt=null; this.owner.fluid?.cancelEnding(); this.owner.updateGuidance(); this.owner.renderStatus(); }
      const goal = date === M.today ? this.owner.goal : this.days.find(day => day.date === date)?.goal ?? this.owner.goal;
      const snapshot=M.snapshot(date,records,goal); this.owner.memoryDays=this.owner.memoryDays.map(d=>d.date===date?snapshot:d);
    }
    remove(id) { const r=this.detailRecords.find(r=>r.id===id); if(!r)return; this.replaceDay(r.date,this.records(r.date).filter(v=>v.id!==id)); this.closeEditor(); this.owner.renderMemory(); this.render(); this.owner.dispatch('insights-remove'); }
    saveEditor(data) {
      const date=data.get('date'), time=data.get('time'), raw=Number(data.get('volume')), id=data.get('drink');
      const old=this.editing;
      const drink = old?.drink.id === id ? old.drink : (this.owner.enabledDrinks || drinks).find(d => d.id === id);
      if(!M.validDate(date)||date<M.earliest||date>M.today||!time||date===M.today&&time>'14:15'||!drink||!Number.isInteger(raw)||raw<(this.volumeMin||10)||raw>(this.volumeMax||2000))return;
      if(old)this.replaceDay(old.date,this.records(old.date).filter(r=>r.id!==old.id));
      const effective = old && old.drink === drink && old.raw === raw ? old.effective : Math.round(raw * drink.factor);
      this.replaceDay(date,[...this.records(date),{drink,raw,time,effective}]);
      this.closeEditor(true);
      this.range='day'; this.clearPeriodNavigation();
      this.anchor=date; this.selected=date;
      this.syncMemory(); this.owner.renderMemory(); this.render(); this.owner.dispatch('insights-save');
    }
    export() {
      const rows=[['Date','Time','Drink','Raw ml','Effective ml'],...this.days.flatMap(d=>this.records(d.date)).map(r=>{
        const name = this.drinkLabel(r.drink);
        const value = /^[\s]*[=+@-]/.test(name) ? "'" + name : name;
        return [r.date, r.time, '"' + value.replaceAll('"', '""') + '"', r.raw, r.effective];
      })];
      const a=document.createElement('a'), url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(row=>row.join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
      a.href=url; a.download='Sipmetra_Demo_Records.csv'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); this.owner.dispatch('insights-export');
    }
  }
  window.NotchHydroInsights = Insights;
})();
