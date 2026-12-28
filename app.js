(function () {
  'use strict';
  const E = Engine, KEY = 'safe-to-spend/v1', DRAFT = KEY + '/setup';
  const $ = (q, el) => (el || document).querySelector(q), $$ = (q, el) => [...(el || document).querySelectorAll(q)];
  const app = $('#app'), sheet = $('#sheet'), toast = $('#toast');
  const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const money = c => (c < 0 ? '\u2212' : '') + '$' + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const plain = c => (c / 100).toFixed(2);
  const cents = v => { const s = String(v).replace(/[$,\s]/g, '').replace('\u2212', '-'); return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Math.round(parseFloat(s) * 100) : NaN; };
  const fmt = (d, o) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', o || { month: 'short', day: 'numeric' });
  const long = { weekday: 'short', month: 'short', day: 'numeric' };
  const monthName = m => fmt(m + '-01', { month: 'long', year: 'numeric' });
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  let st, view = 'today', month = null, table = 'purchases', search = '', ledgerDays = 30, shown = today(), broken = false;

  /* ---------- saving ---------- */
  function load() {
    const raw = localStorage.getItem(KEY);
    if (!raw) return E.empty();
    try { const s = JSON.parse(raw); if (!valid(s)) throw 0; return s; }
    catch (e) { broken = true; return E.empty(); }
  }
  function valid(s) {
    const date = d => /^\d{4}-\d\d-\d\d$/.test(d), num = Number.isInteger;
    const bills = o => o && typeof o === 'object' && Object.keys(o).every(k => /^\d{4}-\d\d$/.test(k));
    return !!s && s.version === 1 && s.settings && date(s.settings.firstPayday) && date(s.settings.startDate) && date(s.settings.waitFrom) &&
      num(s.settings.paycheck) && num(s.settings.startBalance) &&
      ['purchases', 'balances', 'income'].every(t => Array.isArray(s[t]) && s[t].every(x => x && date(x.date) && num(x.amount))) &&
      bills(s.months) && bills(s.future) && Object.values(s.months).every(l => Array.isArray(l) && l.every(b => b && b.id && num(b.amount) && num(b.due)));
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); return true; }
    catch (e) { say('Could not save. Your phone may be out of space.'); return false; }
  }
  // Every change goes through here, so every change can be undone.
  function act(message, change) {
    const old = JSON.stringify(st);
    change();
    if (!save()) { st = JSON.parse(old); render(); return; }
    render();
    if (message) say(message, () => { st = JSON.parse(old); save(); render(); });
  }
  let timer;
  function say(message, undo) {
    clearTimeout(timer);
    (sheet.open ? sheet : document.body).append(toast); // an open sheet covers everything outside it
    toast.innerHTML = '<span>' + h(message) + '</span>' + (undo ? '<button>Undo</button>' : '');
    toast.classList.add('on');
    if (undo) $('button', toast).onclick = () => { toast.classList.remove('on'); undo(); };
    timer = setTimeout(() => toast.classList.remove('on'), 6000);
  }

  /* ---------- sheets ---------- */
  function open(html, wire) {
    document.body.append(toast);
    sheet.innerHTML = html;
    $$('[data-close]', sheet).forEach(b => b.onclick = () => sheet.close());
    if (wire) wire(sheet);
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
  }
  sheet.addEventListener('close', () => document.body.append(toast));
  sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close(); });
  const field = (label, name, attrs, hint) => `<label class="f">${label}<input name="${name}" ${attrs}>${hint ? `<small>${hint}</small>` : ''}</label>`;
  const amountField = (label, name, v, hint) => field(label, name, `inputmode="decimal" autocomplete="off" placeholder="0.00" value="${v == null ? '' : plain(v)}"`, hint);
  const val = (el, name) => { const i = $(`[name=${name}]`, el); return i.type === 'checkbox' ? i.checked : i.value.trim(); };
  function need(el, name, min) { // read a money field, or point at it
    const c = cents(val(el, name)), i = $(`[name=${name}]`, el);
    if (isNaN(c) || c < min) { i.focus(); say(isNaN(c) ? 'Enter an amount, like 34.15' : 'Enter an amount above zero'); return null; }
    return c;
  }
  const buttons = (save, cancel) => `<div class="pair"><button class="btn alt" data-close>${cancel || 'Cancel'}</button><button class="btn" data-ok>${save || 'Save'}</button></div>`;

  /* ---------- today ---------- */
  function viewToday() {
    const t = today(), r = E.compute(st, t);
    if (!r) return `<div class="card"><h2>Check your phone's date</h2><p>It is set to ${h(fmt(t, long))}, before this budget started on ${h(fmt(st.settings.startDate, long))}.</p></div>`;
    const billDays = new Set(E.allBills(st, r.period.end).map(b => b.due));
    let strip = '';
    for (let i = 0; i < 14; i++) {
      const d = E.addDays(r.period.start, i);
      strip += `<span class="${d < t ? 'past' : d === t ? 'now' : ''}${billDays.has(d) ? ' bill' : ''}"></span>`;
    }
    const over = r.leftToday < 0;
    const hero = r.waiting
      ? `<p class="soft">Payday was ${h(fmt(r.waiting, long))}</p><p class="big wait">Waiting for your paycheck</p>
         <p>Your daily number comes back once it has landed. You have ${money(r.tracked)} tracked until then.</p>
         <button class="btn full" data-pay>Paycheck arrived</button>`
      : `<p class="soft">Left to spend today</p><p class="big${over ? ' bad' : ''}">${money(r.leftToday)}</p>
         <p>${r.allowance < 0 ? `You are ${money(-r.leftPeriod)} short of this period's bills.` : `${money(r.allowance)} for today, ${money(r.spent)} spent`}</p>`;
    const buys = st.purchases.filter(p => p.date === t).sort((a, b) => b.at - a.at);
    const since = st.lastBackup || st.settings.startDate;
    return `<div class="top"><span>${h(fmt(t, { weekday: 'long', month: 'long', day: 'numeric' }))}</span></div>
      <section class="hero">${hero}
        <div class="days" role="img" aria-label="Day ${15 - r.days} of 14 in this pay period">${strip}</div>
        <p class="top small"><span>${money(r.leftPeriod)} left this period</span><span class="soft">${plural(r.days, 'day')} to go</span></p></section>
      <section class="card"><h2>Log a purchase</h2>
        <form class="entry" id="buy"><input name="amount" aria-label="Amount" inputmode="decimal" autocomplete="off" placeholder="0.00"><input name="note" aria-label="Note, optional" autocomplete="off" maxlength="80" placeholder="Note (optional)"><button class="btn">Log</button></form>
        ${buys.length ? `<ul class="rows">${buys.map(p => item(p.note || 'Purchase', '', money(p.amount), `data-edit="purchases" data-id="${h(p.id)}"`)).join('')}</ul>` : ''}</section>
      <section class="card">${balanceCard(r, t)}</section>
      <section class="card"><h2>Bills before ${h(fmt(r.period.next, long))}</h2>
        ${r.upcoming.length ? `<ul class="rows">${r.upcoming.map(b => item(b.name, 'Due ' + fmt(b.due, long), money(b.amount), `data-bill="${h(b.id)}" data-month="${b.month}"`)).join('')}</ul><p class="top small"><span>Set aside</span><span>${money(r.reserved)}</span></p>` : '<p class="soft">Nothing else is due this period.</p>'}</section>
      <button class="link" data-income>Add other income</button>
      ${E.diff(since, t) > 14 ? `<div class="note"><p>${st.lastBackup ? 'Your last backup was ' + h(fmt(st.lastBackup)) + '.' : 'You have not saved a backup yet.'} Your budget exists only on this phone.</p><button class="link" data-backup>Save a backup</button></div>` : ''}`;
  }
  const item = (n, sub, a, attrs, off) => `<li${off ? ' class="off"' : ''}><button class="row" ${attrs}><span class="n">${h(n)}${sub ? `<small>${h(sub)}</small>` : ''}</span><span class="a">${a}</span></button></li>`;
  function balanceCard(r, t) {
    const l = r.lastBalance, entry = '<form class="entry" id="bal"><input class="wide" name="amount" aria-label="Bank balance" inputmode="decimal" autocomplete="off" placeholder="From this morning\'s text"><button class="btn">Check</button></form>';
    if (!l || l.date !== t) return `<h2>Morning balance</h2>${entry}<p class="soft small">${l ? 'Last entered ' + h(fmt(l.date, long)) : 'Not entered yet'}. The app expects ${money(r.tracked)}.</p>`;
    const msg = l.change < 0 ? `Lowered your number by ${money(-l.change)}.` : l.change > 0 ? `Raised your number by ${money(l.change)}.`
      : l.gap > 0 ? `${money(l.gap)} higher than expected. Something probably hasn't cleared, so nothing changed.` : 'Matches exactly.';
    return `<div class="row"><span class="n"><b>Morning balance</b><small>${h(msg)}</small></span><span class="a">${money(l.amount)}</span></div><button class="link" data-rebal>Change it</button>`;
  }

  /* ---------- morning balance ---------- */
  function enterBalance(amount) {
    const t = today(), r = E.compute(st, t);
    const without = JSON.parse(JSON.stringify(st)); without.balances = without.balances.filter(b => b.date !== t);
    const base = E.compute(without, t);
    if (r.waiting && amount - (base.tracked + base.spent) > st.settings.paycheck / 2) return paycheckSheet(amount);
    checkDrop(amount);
  }
  function putBalance(amount, message) {
    const t = today();
    act(message, () => {
      st.balances = st.balances.filter(b => b.date !== t);
      st.balances.push({ id: uid(), date: t, amount, at: Date.now() });
    });
    if (E.canRelease(st, t)) releaseSheet();
  }
  function checkDrop(amount) {
    const t = today(), p = E.preview(st, t, amount, Date.now());
    if (!p.drop) { sheet.close(); return putBalance(amount, 'Balance saved'); }
    const first = t === st.settings.startDate;
    open(`<h2>The bank is ${money(p.drop)} lower than expected</h2>
      <p>${p.match ? `That's close to your ${h(p.match.name)} bill (${money(p.match.amount)}, due ${h(fmt(p.match.due))}). Did it clear early?` : 'Usually a purchase was missed or a bill cleared early.'}</p>
      ${p.match ? `<button class="btn full" data-early="${h(p.match.id)}|${p.match.month}">Yes, ${h(p.match.name)} cleared early</button>` : ''}
      ${first ? '' : `<button class="btn full${p.match ? ' alt' : ''}" data-missed>I missed a purchase</button>`}
      ${p.result.upcoming.length ? `<button class="btn full alt" data-other>${p.match ? 'A different bill cleared early' : 'A bill cleared early'}</button>` : ''}
      <button class="btn full alt" data-accept>Accept the drop</button><button class="btn full quiet" data-close>Cancel</button>`, el => {
      const early = v => { const [id, m] = v.split('|'); act(null, () => E.setBill(st, m, id, { paidEarly: t })); checkDrop(amount); };
      const y = $('[data-early]', el); if (y) y.onclick = () => early(y.dataset.early);
      $('[data-accept]', el).onclick = () => { sheet.close(); putBalance(amount, 'Lowered by ' + money(p.drop)); };
      const o = $('[data-other]', el);
      if (o) o.onclick = () => open(`<h2>Which bill cleared early?</h2><ul class="rows">${p.result.upcoming.map(b => item(b.name, 'Due ' + fmt(b.due, long), money(b.amount), `data-v="${h(b.id)}|${b.month}"`)).join('')}</ul><button class="btn full alt" data-back>Back</button>`, e2 => {
        $$('[data-v]', e2).forEach(b => b.onclick = () => early(b.dataset.v)); $('[data-back]', e2).onclick = () => checkDrop(amount);
      });
      const m = $('[data-missed]', el);
      if (m) m.onclick = () => open(`<h2>Missed purchase</h2>${amountField('Amount', 'amount', p.drop)}${field('Note (optional)', 'note', 'maxlength="80" autocomplete="off"')}
        ${field('Date', 'date', `type="date" min="${st.settings.startDate}" max="${E.addDays(t, -1)}" value="${E.addDays(t, -1)}"`)}${buttons('Log it', 'Back')}`, e2 => {
        $('[data-close]', e2).onclick = () => checkDrop(amount);
        $('[data-ok]', e2).onclick = () => {
          const c = need(e2, 'amount', 1), d = $('[name=date]', e2); if (c == null) return;
          if (!d.value || !d.checkValidity()) return say('Pick a date before today');
          act(null, () => st.purchases.push({ id: uid(), date: d.value, amount: c, note: val(e2, 'note'), at: Date.now() }));
          checkDrop(amount);
        };
      });
    });
  }
  function releaseSheet() {
    const l = E.compute(st, today()).lastBalance;
    const mark = k => { sheet.close(); act(k === 'acceptHigher' ? 'Added ' + money(l.gap) : 'Kept as it was', () => { st.balances.find(b => b.id === l.id)[k] = true; }); };
    open(`<h2>The bank has ${money(l.gap)} more than expected</h2><p>If nothing is still pending, you can add it to this pay period. If you're not sure, keep the lower number.</p>
      <button class="btn full" data-keep>Keep the lower number</button><button class="btn full alt" data-add>Nothing is pending, add it</button>`, el => {
      $('[data-keep]', el).onclick = () => mark('declined'); $('[data-add]', el).onclick = () => mark('acceptHigher');
    });
  }
  function paycheckSheet(balance) {
    const t = today(), p = E.waitingFor(st, t);
    open(`<h2>${balance == null ? 'Paycheck arrived' : 'Did your paycheck land?'}</h2><p>For payday ${h(fmt(p, long))}. ${balance == null ? '' : 'Your bank balance looks like it includes it.'}</p>
      ${amountField('Amount', 'amount', st.settings.paycheck, 'Change it if this check was different.')}${buttons('Count it', balance == null ? 'Cancel' : 'Not yet')}
      <button class="btn full del" data-none>No paycheck this time</button>`, el => {
      const count = c => {
        const had = st.balances.find(b => b.date === t), before = E.compute(st, t);
        const included = balance == null && had && before.lastBalance.gap > c / 2;
        sheet.close();
        act(c ? 'Paycheck counted' : 'Payday skipped', () => st.income.push({ id: uid(), date: t, payday: p, amount: c, source: 'Paycheck', at: Date.now() }));
        const b = balance != null ? balance : included ? had.amount : null;
        if (b != null) setTimeout(() => checkDrop(b), 5);
      };
      if (balance != null) $('[data-close]', el).onclick = () => checkDrop(balance);
      $('[data-ok]', el).onclick = () => { const c = need(el, 'amount', 1); if (c != null) count(c); };
      $('[data-none]', el).onclick = () => count(0);
    });
  }

  /* ---------- bills ---------- */
  function viewBills() {
    const t = today(), first = Object.keys(st.months).sort()[0], cur = E.monthOf(t);
    if (!month || month < first) month = cur;
    const list = E.monthBills(st, month).slice().sort((a, b) => a.due - b.due || a.name.localeCompare(b.name));
    const live = list.filter(b => !b.skipped && !b.retired);
    const sub = b => {
      const due = E.dueDate(month, b.due);
      return b.retired ? 'Stopped' : b.skipped ? 'Skipped this month' : b.paidEarly && b.paidEarly < due ? 'Paid early, ' + fmt(b.paidEarly) : 'Due ' + fmt(due, long);
    };
    return `<div class="month"><button data-mon="-1" aria-label="Previous month"${month <= first ? ' disabled' : ''}>\u2039</button><h1>${h(monthName(month))}</h1><button data-mon="1" aria-label="Next month"${month >= E.addMonth(cur, 12) ? ' disabled' : ''}>\u203a</button></div>
      <p class="soft small">${month > cur ? `Follows ${h(monthName(E.addMonth(month, -1)))} until this month starts. Change anything here and only this month onward is affected.` : month < cur ? 'A past month. Changes here stay in this month, but they do affect your current number.' : 'Changes carry into later months, never into earlier ones.'}</p>
      <section class="card"><p class="top"><span>${plural(live.length, 'bill')}</span><span>${money(live.reduce((a, b) => a + b.amount, 0))}</span></p>
      <ul class="rows">${list.map(b => item(b.name, sub(b), money(b.amount), `data-bill="${h(b.id)}" data-month="${month}"`, b.skipped || b.retired)).join('')}</ul></section>
      <button class="btn full" data-addbill>Add a bill</button>`;
  }
  const dayOk = v => /^\d+$/.test(v) && +v >= 1 && +v <= 31;
  function billSheet(id, m) {
    const b = id ? E.monthBills(st, m).find(x => x.id === id) : { name: '', amount: null, due: '' };
    const t = today(), due = id && E.dueDate(m, b.due), s = st.settings.startDate;
    const early = id && !b.uncleared && (b.paidEarly || due > t);
    open(`<h2>${id ? h(b.name) : 'Add a bill'}</h2><p class="soft">${h(monthName(m))}</p>${field('Name', 'name', `maxlength="60" autocomplete="off" value="${h(b.name)}"`)}
      ${amountField('Amount', 'amount', b.amount)}${field('Due day of the month', 'due', `inputmode="numeric" autocomplete="off" value="${h(b.due)}"`, 'For 29 to 31, shorter months use their last day.')}
      ${early ? `<label class="c"><input type="checkbox" name="early"${b.paidEarly ? ' checked' : ''}> Already cleared the bank</label>` : ''}
      ${id ? `<label class="c"><input type="checkbox" name="skip"${b.skipped ? ' checked' : ''}> Skip this month only</label>` : ''}${buttons()}
      ${id ? `<button class="btn full del" data-stop>${b.retired ? 'Bring this bill back' : 'Stop this bill from ' + h(fmt(m + '-01', { month: 'long' })) + ' on'}</button>` : ''}`, el => {
      $('[data-ok]', el).onclick = () => {
        const name = val(el, 'name'), c = need(el, 'amount', 0), d = val(el, 'due');
        if (c == null) return; if (!name) return say('Give the bill a name'); if (!dayOk(d)) return say('Enter a due day from 1 to 31');
        const patch = { name, amount: c, due: +d };
        if (id) patch.skipped = val(el, 'skip');
        if (early) patch.paidEarly = val(el, 'early') ? b.paidEarly || (t < s ? s : t) : null;
        sheet.close(); act(id ? 'Bill updated' : 'Bill added', () => E.setBill(st, m, id || uid(), patch));
      };
      const stop = $('[data-stop]', el);
      if (stop) stop.onclick = () => { sheet.close(); act(b.retired ? 'Bill is back' : 'Bill stopped', () => E.setBill(st, m, id, { retired: !b.retired })); };
    });
  }

  /* ---------- data ---------- */
  const T = {
    purchases: { name: 'Purchases', cols: ['date', 'amount', 'note'], rows: () => st.purchases.map(p => [p.date, p.amount, p.note || '', p.id]) },
    balances: { name: 'Balances', cols: ['date', 'bank_balance', 'accepted_higher'], rows: () => st.balances.map(b => [b.date, b.amount, b.acceptHigher ? 'yes' : 'no', b.id]) },
    bills: { name: 'Bills', cols: ['month', 'amount', 'name', 'due_day', 'paid_early', 'status'], rows: () => [...new Set(Object.keys(st.months).concat(Object.keys(st.future)))].flatMap(m => E.monthBills(st, m).map(b => [m, b.amount, b.name, b.due, b.paidEarly || '', b.retired ? 'stopped' : b.skipped ? 'skipped' : '', b.id])) },
    income: { name: 'Income', cols: ['date', 'amount', 'source', 'payday'], rows: () => st.income.map(i => [i.date, i.amount, i.source || '', i.payday || '', i.id]) },
    ledger: { name: 'Daily ledger' }
  };
  const ledgerRows = () => { const r = E.compute(st, today()); return r ? r.ledger.slice().reverse() : []; };
  function viewData() {
    const s = st.settings;
    return `<h1>Data</h1><div class="tabs">${Object.keys(T).map(k => `<button data-table="${k}" aria-pressed="${k === table}">${T[k].name}</button>`).join('')}</div>
      <section class="card"><input type="search" id="q" aria-label="Search" placeholder="Search ${T[table].name.toLowerCase()}" value="${h(search)}"><div id="list">${listData()}</div></section>
      <button class="link" data-csv>Export ${T[table].name.toLowerCase()} as CSV</button>
      <section class="card"><h2>Backup</h2><p class="soft">${st.lastBackup ? 'Last saved ' + h(fmt(st.lastBackup, long)) : 'Never saved'}. Clearing Chrome's site data or losing this phone erases everything that isn't backed up.</p>
        <button class="btn full" data-backup>Save a backup</button><button class="btn full alt" data-restore>Restore from a backup</button></section>
      <section class="card"><h2>Pay settings</h2><p>${money(s.paycheck)} every 14 days, counted from ${h(fmt(s.firstPayday, { month: 'short', day: 'numeric', year: 'numeric' }))}</p><p class="soft">Started ${h(fmt(s.startDate, { month: 'short', day: 'numeric', year: 'numeric' }))} with ${money(s.startBalance)}${s.startPending ? `, ${money(s.startPending)} of it pending` : ''}</p>
        <button class="link" data-settings>Change</button></section>
      <button class="btn full del" data-erase>Erase everything and start over</button>`;
  }
  function listData() {
    const q = search.toLowerCase(), hit = s => !q || s.toLowerCase().includes(q);
    if (table === 'ledger') {
      const all = ledgerRows().filter(r => hit([r.date, fmt(r.date, long), ...r.changes.map(c => c.label + ' ' + plain(c.amount))].join(' '))), some = all.slice(0, ledgerDays);
      return (some.map(r => `<div class="led"><b>${h(fmt(r.date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }))}</b><dl>
        <dt class="soft">Opening balance</dt><dd class="soft">${money(r.open)}</dd>${r.changes.map(c => `<dt>${h(c.label)}</dt><dd>${c.amount > 0 ? '+' : ''}${money(c.amount)}</dd>`).join('')}
        <dt class="t">Closing balance</dt><dd class="t">${money(r.close)}</dd><dt class="soft">Left this period, before purchases</dt><dd class="soft">${money(r.left)}</dd><dt class="soft">Allowance, ${plural(r.days, 'day')} left</dt><dd class="soft">${money(r.allowance)}</dd></dl></div>`).join('<hr>') || '<p class="soft led">Nothing found.</p>') +
        (all.length > some.length ? '<button class="link" data-more>Show earlier days</button>' : '');
    }
    const rows = T[table].rows().reverse().sort((a, b) => a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0).filter(r => hit(r.slice(0, -1).map((v, i) => i === 1 ? plain(v) : v).join(' ') + (table === 'bills' ? monthName(r[0]) : fmt(r[0], long))));
    if (!rows.length) return `<p class="soft led">${q ? 'Nothing found.' : 'Nothing here yet.'}</p>`;
    return `<ul class="rows">${rows.map(r => {
      const id = r[r.length - 1], when = table === 'bills' ? monthName(r[0]) + ', day ' + r[3] + (r[5] ? ', ' + r[5] : '') : fmt(r[0], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
      const n = table === 'balances' ? 'Bank balance' : r[2] || 'Purchase';
      return item(n, when, money(r[1]), table === 'bills' ? `data-bill="${h(id)}" data-month="${r[0]}"` : `data-edit="${table}" data-id="${h(id)}"`);
    }).join('')}</ul>`;
  }
  function editSheet(kind, id) {
    const x = st[kind].find(r => r.id === id), t = today(), title = { purchases: 'Purchase', balances: 'Bank balance', income: x.payday ? 'Paycheck' : 'Other income' }[kind];
    open(`<h2>${title}</h2>${amountField('Amount', 'amount', x.amount)}
      ${kind === 'purchases' ? field('Note (optional)', 'note', `maxlength="80" autocomplete="off" value="${h(x.note)}"`) : ''}${kind === 'income' && !x.payday ? field('Source', 'source', `maxlength="60" autocomplete="off" value="${h(x.source)}"`) : ''}
      ${x.payday ? `<p class="soft">For payday ${h(fmt(x.payday, long))}</p>` : field('Date', 'date', `type="date" min="${st.settings.startDate}" max="${t}" value="${x.date}"`)}
      ${x.acceptHigher ? `<label class="c"><input type="checkbox" name="hi" checked> Raise my number to match this balance</label>` : ''}${buttons()}<button class="btn full del" data-del>Delete</button>`, el => {
      $('[data-ok]', el).onclick = () => {
        const c = need(el, 'amount', kind === 'balances' ? -1e12 : x.payday ? 0 : 1), d = $('[name=date]', el); if (c == null) return;
        if (d && (!d.value || !d.checkValidity())) return say('Pick a date from ' + fmt(st.settings.startDate) + ' to today');
        if (kind === 'balances' && st.balances.some(b => b.id !== id && b.date === d.value)) return say('That day already has a balance');
        sheet.close();
        act('Saved', () => { x.amount = c; if (d) x.date = d.value; if (kind === 'purchases') x.note = val(el, 'note'); if (kind === 'income' && !x.payday) x.source = val(el, 'source'); if (x.acceptHigher) x.acceptHigher = val(el, 'hi'); });
      };
      $('[data-del]', el).onclick = () => { sheet.close(); act('Deleted', () => { st[kind] = st[kind].filter(r => r.id !== id); }); };
    });
  }
  function incomeSheet() {
    const t = today();
    open(`<h2>Other income</h2><p>Log it once it's in your checking account.</p>${amountField('Amount', 'amount')}${field('Source (optional)', 'source', 'maxlength="60" autocomplete="off"')}${field('Date', 'date', `type="date" min="${st.settings.startDate}" max="${t}" value="${t}"`)}${buttons('Add')}`, el => {
      $('[data-ok]', el).onclick = () => {
        const c = need(el, 'amount', 1), d = $('[name=date]', el); if (c == null) return; if (!d.value || !d.checkValidity()) return say('Pick a date up to today');
        sheet.close(); act('Income added', () => st.income.push({ id: uid(), date: d.value, amount: c, source: val(el, 'source'), at: Date.now() }));
      };
    });
  }
  function settingsSheet() {
    const s = st.settings, t = today();
    open(`<h2>Pay settings</h2>${amountField('Usual paycheck', 'pay', s.paycheck, 'Applies to checks you haven\'t counted yet.')}${field('A payday', 'date', `type="date" value="${s.firstPayday}"`, 'Paydays repeat every 14 days from this date. Moving it also changes how earlier days are shown in the ledger.')}
      ${amountField('Starting balance', 'start', s.startBalance)}${amountField('Pending at the start', 'pend', s.startPending || 0)}${buttons()}`, el => {
      $('[data-ok]', el).onclick = () => {
        const p = need(el, 'pay', 1), a = p == null ? null : need(el, 'start', -1e12), q = a == null ? null : need(el, 'pend', 0), d = val(el, 'date'); if (q == null) return; if (!d) return say('Pick a payday');
        sheet.close(); act('Settings saved', () => { if (d !== s.firstPayday) s.waitFrom = t; Object.assign(s, { paycheck: p, firstPayday: d, startBalance: a, startPending: q }); });
      };
    });
  }
  function download(name, text, type) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function backup() {
    act(null, () => { st.lastBackup = today(); });
    download('safe-to-spend-backup-' + today() + '.json', JSON.stringify(st, null, 1), 'application/json'); say('Backup saved to Downloads');
  }
  function csv() {
    const q = v => { let s = String(v); if (/^[=+@\t]/.test(s) || (/^-/.test(s) && isNaN(s))) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    let rows;
    if (table === 'ledger') {
      rows = [['date', 'type', 'description', 'amount', 'balance', 'left_this_period', 'allowance']];
      for (const r of ledgerRows().reverse()) { let b = r.open; rows.push([r.date, 'opening', '', '', plain(b), plain(r.left), plain(r.allowance)]); for (const c of r.changes) rows.push([r.date, c.kind, c.label, plain(c.amount), plain(b += c.amount), '', '']); }
    } else rows = [T[table].cols].concat(T[table].rows().sort((a, b) => a[0] < b[0] ? -1 : 1).map(r => r.slice(0, -1).map((v, i) => i === 1 ? plain(v) : v)));
    download(table + '-' + today() + '.csv', rows.map(r => r.map(q).join(',')).join('\r\n'), 'text/csv'); say('CSV saved to Downloads');
  }
  $('#file').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    let s; try { s = JSON.parse(await f.text()); } catch (x) { }
    if (!valid(s)) return say("That file isn't a Safe to Spend backup");
    open(`<h2>Restore this backup?</h2><p>${h(plural(s.purchases.length, 'purchase'))}, ${h(plural(s.balances.length, 'balance'))}, started ${h(fmt(s.settings.startDate, { month: 'short', day: 'numeric', year: 'numeric' }))}. It replaces what's on this phone now.</p>${buttons('Replace')}`, el => {
      $('[data-ok]', el).onclick = () => { sheet.close(); broken = false; localStorage.removeItem(DRAFT); view = 'today'; month = null; act('Backup restored', () => { st = s; }); };
    });
  };
  function eraseSheet() {
    open(`<h2>Erase everything?</h2><p>This deletes every purchase, balance and bill on this phone. Without a backup, you can't get them back.</p>${buttons('Erase')}`, el => {
      $('[data-ok]', el).onclick = () => { sheet.close(); localStorage.removeItem(KEY); localStorage.removeItem(DRAFT); st = E.empty(); view = 'today'; month = null; draft = null; render(); };
    });
  }

  /* ---------- first-time setup (kept as a draft, so you can switch apps halfway) ---------- */
  let draft = null;
  const keep = () => { try { localStorage.setItem(DRAFT, JSON.stringify(draft)); } catch (e) { } };
  function getDraft() {
    if (!draft) { try { draft = JSON.parse(localStorage.getItem(DRAFT)); } catch (e) { } if (!draft) draft = { step: 1, bills: [], flags: {} }; }
    if (draft.day !== today()) { draft.day = today(); draft.flags = {}; if (draft.step > 1 && draft.balance != null) draft.step = 1; }
    return draft;
  }
  function near(d) { // bills due from a week ago to the end of this pay period
    const t = today(), end = E.period({ settings: { firstPayday: d.payday } }, t).end, from = E.addDays(t, -7), out = [];
    for (let m = E.monthOf(from); m <= E.monthOf(end); m = E.addMonth(m, 1)) for (const b of d.bills) { const due = E.dueDate(m, b.due); if (due >= from && due <= end) out.push({ key: m + '|' + b.id, m, b, due }); }
    return out.sort((a, b) => a.due < b.due ? -1 : 1);
  }
  function viewSetup() {
    const d = getDraft(), t = today(), head = n => `<p class="soft small">Step ${n} of 4</p>`;
    if (d.step === 1) return `${head(1)}<h1>What's in checking right now?</h1>${amountField('Bank balance', 'bal', d.balance)}
      ${amountField('Purchases that haven\'t cleared yet', 'pend', d.pending || null, 'Leave blank if there are none.')}
      <button class="btn full" data-next>Next</button><button class="link" data-restore>Restore from a backup instead</button><p class="soft small">Everything you type stays on this phone.</p>`;
    if (d.step === 2) return `${head(2)}<h1>When do you get paid?</h1>${field('Most recent payday', 'date', `type="date" max="${t}" value="${h(d.payday)}"`, 'Paydays repeat every 14 days from here.')}
      ${amountField('Usual paycheck', 'pay', d.paycheck)}<label class="c f"><input type="checkbox" name="in"${d.landed === false ? '' : ' checked'}> That paycheck is already in the balance I entered</label>
      <div class="pair"><button class="btn alt" data-prev>Back</button><button class="btn" data-next>Next</button></div>`;
    if (d.step === 3) return `${head(3)}<h1>Add your monthly bills</h1>
      <section class="card"><form id="nb">${field('Name', 'name', 'maxlength="60" autocomplete="off"')}<div class="entry">${amountField('Amount', 'amount')}${field('Due day', 'due', 'inputmode="numeric" autocomplete="off" placeholder="1 to 31"')}</div><button class="btn full alt">Add bill</button></form>
      <button class="link" data-paste>Paste a list instead</button></section>
      ${d.bills.length ? `<section class="card"><p class="top"><span>${plural(d.bills.length, 'bill')}</span><span>${money(d.bills.reduce((a, b) => a + b.amount, 0))}</span></p><ul class="rows">${d.bills.map(b => item(b.name, 'Due day ' + b.due, money(b.amount), `data-draft="${h(b.id)}"`)).join('')}</ul></section>` : ''}
      <div class="pair"><button class="btn alt" data-prev>Back</button><button class="btn" data-next>Next</button></div>`;
    const list = near(d);
    return `${head(4)}<h1>Which bills have already come out?</h1><p>Tick each one that has cleared the bank, so it isn't counted twice.</p>
      ${list.length ? `<section class="card">${list.map(x => `<label class="c"><input type="checkbox" data-flag="${h(x.key)}"${(x.key in d.flags ? d.flags[x.key] : x.due < t) ? ' checked' : ''}><span>${h(x.b.name)} <span class="soft">${h(fmt(x.due))}, ${money(x.b.amount)}</span></span></label>`).join('')}</section>` : '<p class="card">No bills fall near today.</p>'}
      <div class="pair"><button class="btn alt" data-prev>Back</button><button class="btn" data-next>Start</button></div>`;
  }
  function parseBills(text) {
    const out = [], bad = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const m = line.match(/^\s*(.+?)[\t, ]+(\$?\s?[\d,]*\.?\d+)[\t, ]+(\d{1,2})(?:[\t, ].*)?$/), c = m && cents(m[2]);
      if (m && !isNaN(c) && dayOk(m[3])) out.push({ id: uid(), name: m[1].replace(/[\t,]+$/, '').trim().slice(0, 60), amount: c, due: +m[3] });
      else if (!/^name\b/i.test(line.trim())) bad.push(line.trim());
    }
    return { out, bad };
  }
  function wireSetup() {
    const d = getDraft(), go = n => { d.step = n; keep(); render(); scrollTo(0, 0); };
    const prev = $('[data-prev]', app); if (prev) prev.onclick = () => go(d.step - 1);
    $$('[data-flag]', app).forEach(i => i.onchange = () => { d.flags[i.dataset.flag] = i.checked; keep(); });
    $$('[data-draft]', app).forEach(b => b.onclick = () => {
      const x = d.bills.find(q => q.id === b.dataset.draft);
      open(`<h2>${h(x.name)}</h2>${field('Name', 'name', `maxlength="60" autocomplete="off" value="${h(x.name)}"`)}${amountField('Amount', 'amount', x.amount)}${field('Due day', 'due', `inputmode="numeric" value="${x.due}"`)}${buttons()}<button class="btn full del" data-del>Remove</button>`, el => {
        $('[data-ok]', el).onclick = () => { const c = need(el, 'amount', 0), y = val(el, 'due'), n = val(el, 'name'); if (c == null) return; if (!n || !dayOk(y)) return say('Enter a name and a due day from 1 to 31'); Object.assign(x, { name: n, amount: c, due: +y }); sheet.close(); go(3); };
        $('[data-del]', el).onclick = () => { d.bills = d.bills.filter(q => q !== x); sheet.close(); go(3); };
      });
    });
    const nb = $('#nb', app);
    if (nb) nb.onsubmit = e => {
      e.preventDefault(); const n = val(nb, 'name'), y = val(nb, 'due'); if (!n) return say('Give the bill a name'); const c = need(nb, 'amount', 0); if (c == null) return; if (!dayOk(y)) return say('Enter a due day from 1 to 31');
      d.bills.push({ id: uid(), name: n, amount: c, due: +y }); keep(); render(); $('#nb [name=name]').focus();
    };
    const paste = $('[data-paste]', app);
    if (paste) paste.onclick = () => open(`<h2>Paste your bills</h2><p>One bill per line: name, amount, due day. Cells copied from a spreadsheet work too.</p><label class="f">Bills<textarea name="list" rows="8" placeholder="Electric, 120.50, 27"></textarea></label>${buttons('Add them')}`, el => {
      $('[data-ok]', el).onclick = () => {
        const p = parseBills($('textarea', el).value); if (!p.out.length) return say('No bills found in that text');
        d.bills.push(...p.out); sheet.close(); go(3); say(plural(p.out.length, 'bill') + ' added' + (p.bad.length ? `. Couldn't read ${p.bad.length}: ${p.bad.slice(0, 2).join('; ').slice(0, 80)}` : ''));
      };
    });
    $('[data-next]', app).onclick = () => {
      if (d.step === 1) { const c = need(app, 'bal', -1e12); if (c == null) return; const p = val(app, 'pend') ? need(app, 'pend', 0) : 0; if (p == null) return; d.balance = c; d.pending = p; go(2); }
      else if (d.step === 2) { const i = $('[name=date]', app); if (!i.value || i.value > today()) return say('Pick your most recent payday'); const c = need(app, 'pay', 1); if (c == null) return; if (i.value !== d.payday) d.flags = {}; d.payday = i.value; d.paycheck = c; d.landed = val(app, 'in'); go(3); }
      else if (d.step === 3) { if ($('#nb [name=name]').value.trim()) return say('Tap Add bill first, or clear the name'); go(4); }
      else finish(d);
    };
  }
  function finish(d) {
    const t = today(), s = E.empty(), P = E.period({ settings: { firstPayday: d.payday } }, t).start;
    s.settings = { firstPayday: d.payday, paycheck: d.paycheck, startDate: t, startBalance: d.balance, startPending: d.pending, waitFrom: d.landed ? E.addDays(t, 1) : P };
    const first = E.monthOf(E.addDays(t, -7));
    s.months[first] = d.bills.map(b => ({ id: b.id, name: b.name, amount: b.amount, due: b.due }));
    E.startMonths(s, t);
    for (const x of near(d)) {
      const cleared = x.key in d.flags ? d.flags[x.key] : x.due < t;
      if (cleared && x.due >= t) E.setBill(s, x.m, x.b.id, { paidEarly: E.addDays(t, -1) });
      if (!cleared && x.due < t) E.setBill(s, x.m, x.b.id, { uncleared: true });
    }
    st = s; if (!save()) return;
    localStorage.removeItem(DRAFT); draft = null; view = 'today'; render(); scrollTo(0, 0);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
  }

  /* ---------- drawing and taps ---------- */
  function render() {
    shown = today();
    $('#nav').hidden = !st.settings;
    if (broken) { app.innerHTML = `<h1>This phone's copy can't be read</h1><p class="card">Nothing has been deleted. Restore your latest backup to continue.</p><button class="btn full" data-restore>Restore from a backup</button><button class="btn full del" data-raw>Save the unreadable copy to a file</button>`; return; }
    if (!st.settings) { app.innerHTML = viewSetup(); wireSetup(); return; }
    const was = Object.keys(st.months).length; E.startMonths(st, shown); if (Object.keys(st.months).length !== was) save();
    app.innerHTML = view === 'today' ? viewToday() : view === 'bills' ? viewBills() : viewData();
    $$('#nav button').forEach(b => b.dataset.go === view ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  }
  $('#nav').onclick = e => { const b = e.target.closest('[data-go]'); if (!b) return; view = b.dataset.go; search = ''; if (view === 'bills') month = E.monthOf(today()); render(); scrollTo(0, 0); };
  app.addEventListener('submit', e => {
    e.preventDefault(); const f = e.target;
    if (f.id === 'buy') { const c = need(f, 'amount', 1); if (c == null) return; const note = val(f, 'note'); document.activeElement.blur(); act('Logged ' + money(c), () => st.purchases.push({ id: uid(), date: today(), amount: c, note, at: Date.now() })); }
    if (f.id === 'bal') { const c = need(f, 'amount', -1e12); if (c == null) return; document.activeElement.blur(); enterBalance(c); }
  });
  app.addEventListener('input', e => { if (e.target.id === 'q') { search = e.target.value; ledgerDays = 30; $('#list').innerHTML = listData(); } });
  app.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if ('restore' in d) $('#file').click();
    else if ('raw' in d) download('safe-to-spend-unreadable.txt', localStorage.getItem(KEY), 'text/plain');
    else if (!st.settings) return;
    else if ('pay' in d) paycheckSheet();
    else if ('income' in d) incomeSheet();
    else if ('rebal' in d) open(`<h2>Change this morning's balance</h2>${amountField('Bank balance', 'amount', st.balances.find(x => x.date === today()).amount)}${buttons('Check')}`, el => { $('[data-ok]', el).onclick = () => { const c = need(el, 'amount', -1e12); if (c != null) { sheet.close(); enterBalance(c); } }; });
    else if (d.edit) editSheet(d.edit, d.id);
    else if (d.bill) billSheet(d.bill, d.month);
    else if ('addbill' in d) billSheet(null, month);
    else if (d.mon) { month = E.addMonth(month, +d.mon); render(); }
    else if (d.table) { table = d.table; search = ''; ledgerDays = 30; render(); }
    else if ('more' in d) { ledgerDays += 60; $('#list').innerHTML = listData(); }
    else if ('csv' in d) csv();
    else if ('backup' in d) backup();
    else if ('settings' in d) settingsSheet();
    else if ('erase' in d) eraseSheet();
  });
  const fresh = () => { if (document.visibilityState === 'visible' && shown !== today() && !sheet.open) render(); };
  document.addEventListener('visibilitychange', fresh); setInterval(fresh, 60000);
  addEventListener('storage', e => { if (e.key === KEY) { st = load(); render(); } });

  st = load(); render();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => { });
})();
