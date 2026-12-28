/* Safe-to-spend engine. No screen code, no storage: facts in, numbers out.
   All money is whole cents. Dates are 'YYYY-MM-DD' strings. */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const toN = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / DAY;
  const toD = n => new Date(n * DAY).toISOString().slice(0, 10);
  const addDays = (d, k) => toD(toN(d) + k);
  const diff = (a, b) => toN(b) - toN(a);
  const monthOf = d => d.slice(0, 7);
  const addMonth = (m, k) => {
    const t = +m.slice(0, 4) * 12 + (+m.slice(5, 7) - 1) + k;
    return String(Math.floor(t / 12)).padStart(4, '0') + '-' + String(t % 12 + 1).padStart(2, '0');
  };
  const dueDate = (m, day) => {
    const last = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
    return m + '-' + String(Math.min(day, last)).padStart(2, '0');
  };

  /* ---------- pay periods ---------- */
  function period(st, date) {
    const k = Math.floor(diff(st.settings.firstPayday, date) / 14);
    const start = addDays(st.settings.firstPayday, k * 14);
    return { start, end: addDays(start, 13), next: addDays(start, 14) };
  }
  // Oldest payday that has come but whose paycheck has not been confirmed.
  function waitingFor(st, today) {
    const s = st.settings, got = new Set(st.income.filter(i => i.payday).map(i => i.payday));
    let p = period(st, s.waitFrom).start;
    if (p < s.waitFrom) p = addDays(p, 14);
    for (; p <= today; p = addDays(p, 14)) if (!got.has(p)) return p;
    return null;
  }

  /* ---------- bills by month ----------
     months[m]  = saved list for a month that has started (its own copy, never rewritten)
     future[m]  = only what was changed ahead of time; the rest follows the month before */
  const fresh = b => ({ id: b.id, name: b.name, amount: b.amount, due: b.due });
  function monthBills(st, m) {
    if (st.months[m]) return st.months[m];
    const keys = Object.keys(st.months).sort();
    if (!keys.length || m < keys[0]) return [];
    const list = monthBills(st, addMonth(m, -1)).filter(b => !b.retired).map(fresh);
    const f = st.future[m] || {};
    for (const b of list) if (f[b.id]) Object.assign(b, f[b.id]);
    for (const id in f) if (f[id].added) list.push(Object.assign({ id }, f[id]));
    return list;
  }
  // Give every month that has started its own copy.
  function startMonths(st, today) {
    const keys = Object.keys(st.months).sort();
    if (!keys.length) return;
    for (let m = addMonth(keys[keys.length - 1], 1); m <= monthOf(today); m = addMonth(m, 1)) {
      const list = monthBills(st, m).map(b => { const c = Object.assign({}, b); delete c.added; return c; });
      st.months[m] = list;
      delete st.future[m];
    }
  }
  function setBill(st, m, id, patch) {
    if (st.months[m]) {
      const b = st.months[m].find(x => x.id === id);
      if (b) Object.assign(b, patch); else st.months[m].push(Object.assign({ id }, patch));
    } else {
      const f = st.future[m] || (st.future[m] = {});
      const known = monthBills(st, m).some(x => x.id === id);
      f[id] = Object.assign(f[id] || (known ? {} : { added: true }), patch);
    }
  }
  // The day a bill leaves the tracked balance, or null if it never does.
  function billDay(st, b, due) {
    if (b.skipped || b.retired) return null;
    const s = st.settings.startDate;
    if (b.uncleared) return s;
    const d = b.paidEarly && b.paidEarly < due ? b.paidEarly : due;
    return d < s ? null : d;
  }
  function allBills(st, to) {
    const out = [], first = Object.keys(st.months).sort()[0];
    if (!first) return out;
    // Look past this period too: a later bill marked paid early has already left the account.
    const end = [monthOf(to)].concat(Object.keys(st.future)).sort().pop();
    for (let m = first; m <= end; m = addMonth(m, 1))
      for (const b of monthBills(st, m)) {
        const due = dueDate(m, b.due), day = billDay(st, b, due);
        if (day) out.push({ id: b.id, month: m, name: b.name, amount: b.amount, due, day });
      }
    return out;
  }

  /* ---------- the daily replay ---------- */
  function compute(st, today) {
    const s = st.settings;
    const group = (list, key) => list.reduce((g, x) => ((g[x[key]] = g[x[key]] || []).push(x), g), {});
    const bills = allBills(st, period(st, today).end);
    const billsOn = group(bills, 'day');
    const buys = group(st.purchases, 'date');
    const bals = group(st.balances, 'date');
    // A paycheck that lands early still belongs to its own pay period.
    const income = group(st.income.map(i => Object.assign({}, i, { on: i.payday && i.date < i.payday ? i.payday : i.date })), 'on');
    let t = s.startBalance - (s.startPending || 0), last = null;
    const ledger = [];

    for (let d = s.startDate; d <= today; d = addDays(d, 1)) {
      const row = { date: d, open: t, changes: [] };
      const put = (kind, label, amount) => { t += amount; row.changes.push({ kind, label, amount }); };
      for (const b of billsOn[d] || []) put('bill', b.name, -b.amount);
      const bal = (bals[d] || [])[0];
      const inc = income[d] || [];
      // Income confirmed after the balance was typed wasn't part of that balance.
      const before = i => !bal || bal.acceptHigher || i.at < bal.at;
      const addInc = i => put('income', i.payday ? 'Paycheck' : i.source || 'Other income', i.amount);
      inc.filter(before).forEach(addInc);
      if (bal) {
        const gap = bal.amount - t;
        last = { id: bal.id, date: d, amount: bal.amount, gap, change: 0, acceptHigher: !!bal.acceptHigher, declined: !!bal.declined };
        if (gap < 0 || (gap > 0 && bal.acceptHigher)) { last.change = gap; put('trueup', 'True-up to bank', gap); }
      }
      inc.filter(i => !before(i)).forEach(addInc);
      const per = period(st, d);
      const due = bills.filter(b => b.day > d && b.due <= per.end);
      const reserved = due.reduce((a, b) => a + b.amount, 0);
      row.left = t - reserved;
      row.days = diff(d, per.end) + 1;
      row.allowance = Math.round(row.left / row.days);
      row.spent = 0;
      for (const p of buys[d] || []) { put('purchase', p.note || 'Purchase', -p.amount); row.spent += p.amount; }
      row.close = t;
      ledger.push(row);
      if (d === today) return {
        tracked: t, period: per, days: row.days, reserved, upcoming: due.sort((a, b) => a.due < b.due ? -1 : 1),
        allowance: row.allowance, spent: row.spent, leftToday: row.allowance - row.spent,
        leftPeriod: row.left - row.spent, lastBalance: last, waiting: waitingFor(st, today), ledger
      };
    }
    return null; // today is before the start date
  }

  // What would happen if this balance were saved for today?
  function preview(st, today, amount, at) {
    const c = JSON.parse(JSON.stringify(st));
    c.balances = c.balances.filter(b => b.date !== today);
    c.balances.push({ id: 'preview', date: today, amount, at });
    const r = compute(c, today);
    const drop = r.lastBalance.gap < 0 ? -r.lastBalance.gap : 0;
    return { drop, gap: r.lastBalance.gap, match: drop ? r.upcoming.find(b => Math.abs(b.amount - drop) <= 100) || null : null, result: r };
  }
  // On the first balance after a paycheck, offer to release a bank balance that is still higher.
  function canRelease(st, today) {
    const r = compute(st, today), l = r && r.lastBalance;
    if (!l || l.date !== today || r.waiting || l.gap <= 0 || l.acceptHigher) return false;
    if (!st.income.some(i => i.payday === r.period.start)) return false;
    return !st.balances.some(b => b.date >= r.period.start && b.date <= today && (b.acceptHigher || b.declined));
  }

  function empty() {
    return { version: 1, settings: null, purchases: [], balances: [], income: [], months: {}, future: {}, lastBackup: null };
  }
  const api = { addDays, diff, monthOf, addMonth, dueDate, period, waitingFor, monthBills, startMonths, setBill, allBills, compute, preview, canRelease, empty };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(this);
