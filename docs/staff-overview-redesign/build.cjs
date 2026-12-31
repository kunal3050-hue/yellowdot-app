// Drawings for the Staff Overview redesign. `node build.cjs` writes the HTML;
// render each to PNG at 1440x900. Names are invented; the numbers in
// overview.html match the shape of a real five-person school.
const fs = require('fs');
const col = ['#B45309', '#0E7490', '#4338CA', '#047857', '#9A3412', '#7C3AED'];
const av = (n, s = 38) => `<i class="av" style="width:${s}px;height:${s}px;border-radius:${s / 3}px;background:${col[(n.charCodeAt(0) + n.length) % 6]}">${n.split(' ').map(x => x[0]).join('').slice(0, 2)}</i>`;
const css = `*{box-sizing:border-box;margin:0}body{font:14px/1.4 "Plus Jakarta Sans","Segoe UI",sans-serif;color:#0F172A;background:#fff;width:1440px;height:900px;overflow:hidden}
b{font-weight:650}small{display:block;color:#64748B;font-size:12.5px}
.av{display:grid;place-items:center;color:#fff;font:700 13px "Segoe UI";flex:none}
.b{font:650 14px "Plus Jakarta Sans","Segoe UI",sans-serif;height:40px;padding:0 16px;border:1px solid #D5D9E0;border-radius:11px;background:#fff;color:#0F172A;white-space:nowrap}.y{background:#F4C400;border-color:#F4C400}.sm{height:34px;font-size:13px;padding:0 13px}
.head{display:flex;align-items:center;gap:14px;padding:30px 40px 18px}.head h1{font-size:28px;letter-spacing:-.03em}.head .sub{color:#64748B;font-weight:600;flex:1;padding-top:6px}
.card{border:1px solid #E8E8E8;border-radius:18px;background:#fff}
.pill{display:inline-block;font:700 12px "Segoe UI";border-radius:999px;padding:3px 10px;white-space:nowrap}
.warn{background:#FEF3C7;color:#92400E}.ok{background:#DCFCE7;color:#166534}.grey{background:#F1F5F9;color:#475569}.blue{background:#E0F2FE;color:#075985}
.views{display:flex;gap:10px;padding:0 40px}.v{width:172px;border:1px solid #E5E7EB;border-radius:14px;padding:12px 17px}.v b{font-size:24px;display:block;line-height:1.1}.v span{font-weight:600;color:#475569;font-size:13px}.v.on{border:2px solid #0F172A;padding:11px 16px}.v.w b{color:#B45309}
.wrap{display:grid;grid-template-columns:1fr 430px;gap:22px;padding:20px 40px 0;align-items:start}
.th,.row{display:flex;align-items:center;gap:14px;padding:0 18px}.th{height:38px;font:700 11.5px "Segoe UI";letter-spacing:.05em;text-transform:uppercase;color:#94A3B8;border-bottom:1px solid #F1F1F1}
.row{min-height:66px;border-bottom:1px solid #F1F1F1}.row:last-child{border:0}.row.on{background:#FFFBEB;box-shadow:inset 3px 0 #F4C400}
.nm{width:210px}.td{width:180px}.ms{flex:1;color:#64748B;font-weight:600;font-size:13px}.ac{width:104px;text-align:right}.more{color:#94A3B8;font-size:18px;width:18px}
.side{display:grid;gap:16px}.box{padding:18px 22px}.box h4{font-size:15px;margin-bottom:6px;display:flex;justify-content:space-between}.box h4 span{color:#64748B;font-weight:600;font-size:13px}
.it{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid #F4F4F4}.box h4+.it{border:0}.g{flex:1;min-width:0}.g b{font-size:13.5px;display:block}
.tick{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font:700 12px "Segoe UI";flex:none}.d{background:#16A34A;color:#fff}.t{border:2px solid #CBD5E1}
.day{width:42px;text-align:center;border-radius:11px;background:#F8FAFC;padding:4px 0;font-weight:700;line-height:1.15;flex:none}.day small{font-size:10.5px;font-weight:700}`;
const page = b => `<!doctype html><meta charset=utf-8><style>${css}</style><body>${b}`;
const head = s => `<div class="head"><h1>Staff</h1><span class="sub">${s}</span><button class="b y">＋ Add employee</button></div>`;
const views = l => `<div class="views">${l.map(([t, n, c = '']) => `<div class="v ${c}"><b>${n}</b><span>${t}</span></div>`).join('')}</div>`;
const row = (n, role, st, ms, btn, on) => `<div class="row ${on ? 'on' : ''}">${av(n)}<div class="nm"><b>${n}</b><small>${role}</small></div><div class="td">${st}</div><div class="ms">${ms}</div><div class="ac">${btn ? `<button class="b sm">${btn}</button>` : ''}</div><span class="more">⋯</span></div>`;
const table = r => `<div class="card"><div class="th"><span style="width:262px">Employee</span><span style="width:180px">Today</span><span>Missing from record</span></div>${r}</div>`;
const it = (l, t, s, btn, y) => `<div class="it">${l}<div class="g"><b>${t}</b><small>${s}</small></div>${btn ? `<button class="b sm ${y ? 'y' : ''}">${btn}</button>` : ''}</div>`;
const inn = t => `<span class="pill ok">In since ${t}</span>`, no = `<span class="pill grey">Not in yet</span>`;
const day = (d, m) => `<div class="day">${d}<small>${m}</small></div>`;

// 1. The whole page, for a small school with gaps in its records
const people = on => row('Neha Kulkarni', 'Owner', inn('8:42'), 'Birthday, joining date +1', 'Check out')
 + row('Farah Shaikh', 'Teacher', inn('8:55'), '<span class="pill warn">Wrong centre</span>&nbsp; Birthday +1', 'Check out', on)
 + row('Rohan Menon', 'No role set', no, '<span class="pill warn">No role</span>&nbsp; Phone +3', 'Check in')
 + row('Asha Pillai', 'Owner', no, '<span class="pill warn">No centre</span>&nbsp; Birthday +1', 'Check in')
 + row('Tanvi Gokhale', 'Centre admin', '<span class="pill blue">On leave today</span>', 'Birthday, joining date +1', '');
const v = views([['All staff', 5, 'on'], ['In now', 2], ['Not in yet', 2], ['On leave', 1], ['Details missing', 5, 'w']]);
const sub = 'Thursday 31 December · 2 of 5 are in';
fs.writeFileSync(__dirname + '/overview.html', page(head(sub) + v + `<div class="wrap">${table(people())}
<div class="side"><div class="card box"><h4>Needs you <span>4</span></h4>
${it('', 'Tanvi asked for leave', '5 – 6 January · Casual leave', 'Review', 1)}
${it('', '2 staff are not in your centre', 'Farah and Asha are left out of centre totals', 'Fix')}
${it('', 'Rohan has no role', 'Not counted as teaching or non-teaching', 'Set role')}
${it('', 'No birthdays on record', 'Add them and they show up here', 'Add')}</div>
<div class="card box"><h4>Coming up <span>Next 30 days</span></h4>
${it(day(5, 'JAN'), 'Tanvi on leave', 'If approved · 2 days')}
${it(day(18, 'JAN'), 'Farah · 1 year at school', 'Work anniversary')}</div>
<div class="card box"><h4>Latest changes <span>See all ›</span></h4>
${it('', "Farah's profile updated", '10 December')}
${it('', 'Dev Rane marked inactive', '10 December')}</div></div></div>`));

// 2. One employee open beside the list
fs.writeFileSync(__dirname + '/person.html', page(head(sub) + v + `<div class="wrap">${table(people(1))}
<div class="card" style="padding:22px 24px"><div style="display:flex;gap:12px;align-items:center">${av('Farah Shaikh', 46)}<div class="g"><b style="font-size:20px;letter-spacing:-.02em">Farah Shaikh</b><small>Teacher · Nursery</small></div><span class="more">✕</span></div>
<div style="display:flex;gap:8px;margin:16px 0 20px"><button class="b sm">Call</button><button class="b sm">WhatsApp</button><button class="b sm" style="margin-left:auto">Full profile ›</button></div>
<div class="box" style="padding:0 0 16px"><h4>Today</h4>${it('', 'In since 8:55', 'On time', 'Check out')}${it('', 'Leave left this year', '9 casual · 6 sick')}</div>
<div class="box" style="padding:0"><h4>Record <span>3 of 6 done</span></h4>
${['Phone number|98••• ••210', 'Joining date|18 January 2026', 'Login|Active'].map(x => x.split('|')).map(x => it('<i class="tick d">✓</i>', x[0], x[1])).join('')}
${it('<i class="tick t"></i>', 'Centre', 'Saved as “Seawoods”, which is not a centre', 'Fix', 1)}
${it('<i class="tick t"></i>', 'Birthday', 'Not added', 'Add')}
${it('<i class="tick t"></i>', 'Emergency contact', 'Not added', 'Add')}</div></div></div>`));
