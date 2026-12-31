// Drawings for joining the nine Staff menu items into five. `node build.cjs`
// writes the HTML; render each at 1440x900. All names are invented.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../staff-overview-redesign/build.cjs', 'utf8');
const base = src.match(/const css = `([\s\S]*?)`;/)[1];
const col = ['#B45309', '#0E7490', '#4338CA', '#047857', '#9A3412', '#7C3AED'];
const av = (n, s = 36) => `<i class="av" style="width:${s}px;height:${s}px;border-radius:${s / 3}px;background:${col[(n.charCodeAt(0) + n.length) % 6]}">${n.split(' ').map(x => x[0]).join('').slice(0, 2)}</i>`;
const css = base + `
.app{display:grid;grid-template-columns:236px 1fr;height:900px}.nav{border-right:1px solid #ECECEC;padding:26px 14px}.nav h5{font:700 11.5px "Segoe UI";letter-spacing:.07em;color:#64748B;padding:16px 12px 8px;display:flex;justify-content:space-between}
.n{height:40px;border-radius:11px;padding:0 12px;display:flex;align-items:center;gap:11px;font-weight:600;color:#475569}.n{white-space:nowrap}.app .n{padding:0 9px;gap:9px;font-size:13.5px}.n::before{content:"";width:15px;height:15px;border:2px solid #94A3B8;border-radius:5px;flex:none}.n.on{background:#FFF8DB;box-shadow:inset 0 0 0 1px #F6E49A;color:#0F172A}.n.on::before{border-color:#D9A900}.n em{margin-left:auto;font:700 12px "Segoe UI";background:#FEF3C7;color:#92400E;border-radius:99px;padding:1px 8px}
.dim{color:#94A3B8;font-weight:600;padding:7px 12px}
.head{padding:28px 32px 14px}.tabs{display:flex;gap:26px;border-bottom:1px solid #E8E8E8;margin:0 32px 18px}.tab{padding:9px 0 11px;font-weight:650;color:#64748B}.tab.on{color:#0F172A;box-shadow:inset 0 -3px #F4C400}.tab em{font:700 12px "Segoe UI";background:#FEF3C7;color:#92400E;border-radius:99px;padding:1px 7px;margin-left:6px}
.views{padding:0 32px}.v{width:150px}.wrap{padding:16px 32px 0;grid-template-columns:1fr 330px;gap:18px}.wrap.one{grid-template-columns:1fr}.row{min-height:58px}
.bar{display:flex;gap:8px;padding:0 32px;margin-top:14px}.find{flex:1;height:40px;border:1px solid #D5D9E0;border-radius:11px;padding:10px 14px;color:#94A3B8}
.cb{width:17px;height:17px;border:2px solid #CBD5E1;border-radius:5px;flex:none}.cb.k{background:#0F172A;border-color:#0F172A}
.c{flex:1;min-width:0}.c.w{flex:1.6}.c small{display:block}`;
const page = b => `<!doctype html><meta charset=utf-8><style>${css}</style><body>${b}`;
const MENU = ['Staff', 'Attendance & Leave', 'Checklists', 'Training & Reviews', 'Payroll'];
const app = (on, b) => page(`<div class="app"><div class="nav"><div style="font-size:17px;font-weight:750;padding:0 12px 10px">KUE BOXS Care</div><div class="dim">Children</div><div class="dim">Academics</div><div class="dim">Communications</div><h5>STAFF <span>⌃</span></h5>${MENU.map(m => `<div class="n ${m === on ? 'on' : ''}">${m}${m === 'Attendance & Leave' && on !== m ? '<em>2</em>' : ''}</div>`).join('')}<div class="dim" style="margin-top:12px">Finance & Store</div><div class="dim">Settings</div></div><div>${b}</div></div>`);
const head = (t, s, btn) => `<div class="head"><h1>${t}</h1><span class="sub">${s}</span>${btn}</div>`;
const tabs = (l, on) => `<div class="tabs">${l.map(t => { const [x, n] = t.split('|'); return `<span class="tab ${x === on ? 'on' : ''}">${x}${n ? `<em>${n}</em>` : ''}</span>`; }).join('')}</div>`;
const views = l => `<div class="views">${l.map(([t, n, c = '']) => `<div class="v ${c}"><b>${n}</b><span>${t}</span></div>`).join('')}</div>`;
const btn = (t, y) => `<button class="b sm ${y ? 'y' : ''}">${t}</button>`;
const p = (c, t) => `<span class="pill ${c}">${t}</span>`;
const who = (n, r) => `${av(n)}<div class="c w"><b>${n}</b><small>${r}</small></div>`;
const it = (t, s, b) => `<div class="it"><div class="g"><b>${t}</b><small>${s}</small></div>${b || ''}</div>`;

// 1. The menu, before and after
const from = [['Staff', 'Staff Overview · Employees · Hiring'], ['Attendance & Leave', 'Attendance · Leave'], ['Checklists', 'No change, used daily'], ['Training & Reviews', 'Training · Performance'], ['Payroll', 'No change, salaries stay private']];
const colm = (t, s, l, w) => `<div class="card" style="width:${w}px;padding:22px 20px"><b style="font-size:17px">${t}</b><small style="margin-bottom:14px">${s}</small>${l}</div>`;
fs.writeFileSync(__dirname + '/menu.html', page(`<div style="padding:44px 60px"><h1 style="font-size:30px;letter-spacing:-.03em">Staff menu: nine items become five</h1><p style="color:#64748B;font-weight:600;margin:6px 0 28px">Nothing is removed. Joined pages get tabs, and old links still open the right page.</p>
<div style="display:flex;gap:26px;align-items:flex-start">
${colm('Today', '9 items', ['Staff Overview', 'Employees', 'Attendance', 'Leave', 'Checklists', 'Training', 'Hiring', 'Payroll', 'Performance'].map(x => `<div class="n">${x}</div>`).join(''), 270)}
<div style="font-size:30px;color:#94A3B8;padding-top:220px">→</div>
${colm('New, for owners and admins', '5 items, with what is inside each', from.map(([a, b], i) => `<div style="display:flex;align-items:center;height:72px;${i ? 'border-top:1px solid #F1F1F1' : ''}"><div class="n ${i ? '' : 'on'}" style="width:222px">${a}${i === 1 ? "<em>2</em>" : ""}</div><span style="color:#64748B;font-weight:600;padding-left:20px">${b}</span></div>`).join(''), 560)}
${colm('New, for a teacher', '4 items, only their own things', [['Attendance & Leave', 'My days, apply for leave'], ['Checklists', 'Lists to tick today'], ['Training & Reviews', 'My training, reviews, goals'], ['Payroll', 'My payslips']].map(([a, b]) => `<div style="padding:7px 0"><div class="n">${a}</div><small style="padding-left:38px">${b}</small></div>`).join(''), 300)}
</div><p style="margin-top:26px;color:#475569;font-weight:600">The yellow number on Attendance & Leave shows leave requests waiting for an answer.</p></div>`));

// 2. Staff: overview and employees are one list
const e = (n, r, st, ms, b, k) => `<div class="row"><i class="cb ${k ? 'k' : ''}"></i>${who(n, r)}<div class="c">${st}</div><div class="c" style="color:#64748B;font-weight:600;font-size:13px">${ms}</div><div style="width:92px;text-align:right">${b ? btn(b) : ''}</div><span class="more">⋯</span></div>`;
fs.writeFileSync(__dirname + '/staff.html', app('Staff', head('Staff', 'Thursday 31 December · 3 of 6 are in', '<button class="b y">＋ Add employee</button>') + tabs(['People', 'Hiring|1'], 'People')
 + views([['All staff', 6, 'on'], ['In now', 3], ['Not in yet', 2], ['On leave', 1], ['Details missing', 3, 'w'], ['Left', 2]])
 + `<div class="bar"><div class="find">Name, phone, email or employee number</div><button class="b">Role ▾</button><button class="b">Login ▾</button><button class="b">Export ▾</button></div>
<div class="wrap"><div class="card"><div class="th"><i class="cb"></i><span style="flex:1.6;padding-left:50px">Employee</span><span class="c">Today</span><span class="c">Missing</span><span style="width:124px"></span></div>
${e('Neha Kulkarni', 'Owner', p('ok', 'In since 8:42'), '', 'Check out')}${e('Farah Shaikh', 'Teacher · Nursery', p('ok', 'In since 8:55'), 'Birthday', 'Check out')}${e('Rohan Menon', 'Teacher · Playgroup', p('grey', 'Not in yet'), 'Phone +1', 'Check in')}${e('Asha Pillai', 'Reception', p('ok', 'In since 9:16'), '', 'Check out')}${e('Tanvi Gokhale', 'Centre admin', p('blue', 'On leave today'), '', '')}${e('Imran Qureshi', 'Teacher · Junior KG', p('grey', 'Not in yet'), 'Birthday', 'Check in')}</div>
<div class="side"><div class="card box"><h4>Needs you <span>3</span></h4>${it('2 leave requests', 'Farah and Rohan', btn('Review', 1))}${it('3 records have gaps', 'Birthdays and a phone number', btn('Add'))}${it('1 interview today', 'Sana at 11:00', btn('Open'))}</div><div class="card box"><h4>Coming up <span>Next 30 days</span></h4>${it('Farah · 1 year at school', '18 January')}</div></div></div>`));

// 3. Attendance and leave together
const a = (n, r, st, i, o, h, b) => `<div class="row">${who(n, r)}<div class="c">${st}</div><div style="width:64px;font-weight:600">${i}</div><div style="width:64px;font-weight:600">${o}</div><div style="width:64px;color:#64748B;font-weight:600">${h}</div><div style="width:92px;text-align:right">${b ? btn(b) : ''}</div><span class="more">⋯</span></div>`;
const lr = (n, d, t, l) => `<div class="it" style="display:block"><b style="font-size:13.5px">${n}</b><small>${d} · ${t}</small><small>${l}</small><div style="display:flex;gap:8px;margin-top:9px">${btn('Approve', 1)}${btn('Say no')}</div></div>`;
fs.writeFileSync(__dirname + '/attendance.html', app('Attendance & Leave', head('Attendance & Leave', '', '<button class="b">Apply for leave</button>') + tabs(['Today', 'Leave|2', 'Calendar', 'Reports', 'Setup'], 'Today')
 + views([['All staff', 6, 'on'], ['In now', 3], ['Not in yet', 2], ['On leave', 1], ['Late today', 1, 'w']])
 + `<div class="wrap"><div class="card"><div class="th"><span style="flex:1.6;padding-left:50px">Employee</span><span class="c">Today</span><span style="width:64px">In</span><span style="width:64px">Out</span><span style="width:64px">Hours</span><span style="width:124px"></span></div>
${a('Neha Kulkarni', 'Owner', p('ok', 'In'), '8:42', '–', '2h 10m', 'Check out')}${a('Farah Shaikh', 'Teacher', p('ok', 'In'), '8:55', '–', '1h 57m', 'Check out')}${a('Asha Pillai', 'Reception', p('ok', 'In') + ' ' + p('warn', 'Late 16 min'), '9:16', '–', '1h 36m', 'Check out')}${a('Rohan Menon', 'Teacher', p('grey', 'Not in yet'), '–', '–', '–', 'Check in')}${a('Imran Qureshi', 'Teacher', p('grey', 'Not in yet'), '–', '–', '–', 'Check in')}${a('Tanvi Gokhale', 'Centre admin', p('blue', 'On leave'), '–', '–', '–', '')}</div>
<div class="side"><div class="card box"><h4>Leave to answer <span>2</span></h4>${lr('Farah Shaikh', '5 – 6 January', '2 days casual', '9 casual days left')}${lr('Rohan Menon', '12 January', '1 day sick', '6 sick days left')}</div></div></div>
<div style="padding:18px 32px 0;color:#64748B;font-weight:600;font-size:13px"><b style="color:#0F172A">Calendar</b> shows attendance and leave on one calendar. <b style="color:#0F172A">Reports</b> holds history and both sets of reports. <b style="color:#0F172A">Setup</b> holds shifts and leave types.</div>`));

// 4. Training and reviews together, one row per person
const t = (n, r, tr, rv, g, b) => `<div class="row">${who(n, r)}<div class="c w">${tr}</div><div class="c">${rv}</div><div class="c" style="font-weight:600;color:#475569">${g}</div><div style="width:110px;text-align:right">${b ? btn(b) : ''}</div><span class="more">⋯</span></div>`;
fs.writeFileSync(__dirname + '/training.html', app('Training & Reviews', head('Training & Reviews', '', '<button class="b y">＋ Add ▾</button>') + tabs(['Everyone', 'Courses & sessions', 'Reviews & goals', 'Parent feedback', 'Awards', 'Setup'], 'Everyone')
 + views([['All staff', 6, 'on'], ['Training missing', 2, 'w'], ['Expiring soon', 1], ['Reviews due', 2], ['Goals overdue', 1]])
 + `<div class="wrap one"><div class="card"><div class="th"><span style="flex:1.6;padding-left:50px">Employee</span><span class="c w">Training</span><span class="c">Review</span><span class="c">Goals</span><span style="width:142px"></span></div>
${t('Farah Shaikh', 'Teacher', p('warn', 'First aid missing'), p('grey', 'Due 10 January'), '2 of 3 done', 'Add record')}${t('Rohan Menon', 'Teacher', p('warn', 'Fire safety missing'), p('grey', 'Due 10 January'), '1 overdue', 'Add record')}${t('Imran Qureshi', 'Teacher', p('blue', 'First aid ends 22 January'), p('ok', 'Done in October'), '3 of 3 done', 'Book session')}${t('Asha Pillai', 'Reception', p('ok', 'All done'), p('ok', 'Done in October'), 'None set', '')}${t('Tanvi Gokhale', 'Centre admin', p('ok', 'All done'), p('ok', 'Done in November'), '1 of 2 done', '')}${t('Neha Kulkarni', 'Owner', p('ok', 'All done'), '–', 'None set', '')}</div></div>`));
