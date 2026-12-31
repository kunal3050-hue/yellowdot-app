// Drawings for the Expense & Profit redesign. `node build.cjs` writes the HTML;
// render each to PNG at 1440x960. Every name and amount is invented.
const fs = require('fs');
const inr = n => (n < 0 ? '−' : '') + '₹' + Math.abs(n).toLocaleString('en-IN');
const css = `*{box-sizing:border-box;margin:0}body{font:14px/1.4 "Plus Jakarta Sans","Segoe UI",sans-serif;color:#0F172A;background:#fff;width:1440px;height:960px;overflow:hidden;position:relative}
b{font-weight:650}small{display:block;color:#64748B;font-size:12.5px}.n{font-variant-numeric:tabular-nums}
.b{display:inline-flex;align-items:center;justify-content:center;font:650 14px "Plus Jakarta Sans","Segoe UI",sans-serif;height:40px;padding:0 16px;border:1px solid #D5D9E0;border-radius:11px;background:#fff;color:#0F172A;white-space:nowrap}.y{background:#F4C400;border-color:#F4C400}.sm{height:34px;font-size:13px;padding:0 13px}
.head{display:flex;align-items:center;gap:12px;padding:28px 40px 20px}.head h1{font-size:28px;letter-spacing:-.03em;margin-right:14px}.sp{flex:1}
.mon{display:flex;align-items:center;border:1px solid #D5D9E0;border-radius:11px;height:40px}.mon i{font-style:normal;width:38px;text-align:center;color:#475569;font-size:19px}.mon i.off{color:#CBD5E1}.mon b{padding:0 8px;min-width:130px;text-align:center}
.seg{display:flex;background:#F1F5F9;border-radius:11px;padding:3px}.seg span{padding:7px 15px;border-radius:9px;font-weight:650;font-size:13.5px;color:#64748B}.seg .on{background:#fff;color:#0F172A;box-shadow:0 1px 2px #0002}
.eq{margin:0 40px;border:1px solid #E8E8E8;border-radius:18px;display:flex;align-items:stretch}.f{flex:1;padding:18px 24px}.f span{color:#475569;font-weight:600;font-size:13.5px}.f strong{display:block;font-size:26px;font-weight:700;letter-spacing:-.02em;margin:2px 0}.op{align-self:center;color:#94A3B8;font-size:24px}.f.r{background:#F0FDF4;border-radius:0 17px 17px 0;flex:1.25}.f.r strong{font-size:32px;color:#166534;line-height:1.2}.f.z{background:#F8FAFC}.f.z strong{color:#0F172A}
.wrap{display:grid;grid-template-columns:1fr 380px;gap:36px;padding:20px 40px 0;align-items:start}
.views{display:flex;gap:24px;border-bottom:1px solid #E8E8E8;align-items:center}.views span{padding:10px 0;font-weight:650;color:#64748B;border-bottom:3px solid transparent}.views .on{color:#0F172A;border-color:#F4C400}.views u{text-decoration:none;color:#B45309}.srch{margin-left:auto;border:1px solid #D5D9E0;border-radius:10px;padding:6px 12px;color:#94A3B8;width:190px;font-size:13px}
.row{display:flex;align-items:center;gap:14px;min-height:60px;border-bottom:1px solid #F1F1F1;padding:0 6px}.day{width:44px;text-align:center;font-weight:700;line-height:1.15;flex:none}.day small{font-size:10.5px;font-weight:700}
.g{flex:1;min-width:0}.am{width:92px;text-align:right;font-weight:650;font-size:15px}.rc{width:96px;font-size:12.5px;font-weight:600;color:#475569}.rc.no{color:#B45309}.st{width:172px;display:flex;gap:7px;justify-content:flex-end}.more{color:#94A3B8;font-size:18px;width:18px}
.pill{font:650 12px "Segoe UI";border-radius:999px;padding:3px 10px}.bad{background:#FEE2E2;color:#991B1B}.ok{color:#64748B;font-size:13px;font-weight:600}
.wait{background:#FFFBEB}h4{font-size:15px;margin:8px 0 10px;display:flex;justify-content:space-between}h4 span{color:#64748B;font-weight:600;font-size:13px}
.cat{padding:7px 0}.cat div{display:flex;justify-content:space-between;font-size:13.5px}.bar{height:6px;border-radius:3px;background:#F1F5F9;margin-top:5px}.bar i{display:block;height:6px;border-radius:3px;background:#D9AE00}
.note{font-size:12.5px;color:#64748B;padding-top:12px}
table{border-collapse:collapse;width:100%;font-size:13.5px}th{font-size:12px;color:#64748B;font-weight:600;text-align:right;padding:7px 12px}td{text-align:right;padding:6.5px 12px;border-top:1px solid #F1F1F1;font-variant-numeric:tabular-nums}th:first-child,td:first-child{text-align:left}
.dim{position:absolute;inset:0;background:#0F172A55}.dr{position:absolute;right:0;top:0;width:500px;height:960px;background:#fff;padding:26px 30px;box-shadow:-10px 0 40px #0002}.dr h2{font-size:21px;letter-spacing:-.02em}
label{display:block;font-weight:650;font-size:13px;margin:15px 0 6px}label em{font-style:normal;color:#94A3B8;font-weight:500}.in{height:44px;border:1px solid #D5D9E0;border-radius:11px;display:flex;align-items:center;padding:0 14px;justify-content:space-between}.big{height:62px;font-size:28px;font-weight:700;border:2px solid #D9AE00;justify-content:flex-start;gap:8px}.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}.ph{color:#94A3B8}`;
const page = b => `<!doctype html><meta charset=utf-8><style>${css}</style><body>${b}`;
const head = (m, last) => `<div class="head"><h1>Expense &amp; Profit</h1><div class="mon"><i>‹</i><b>${m}</b><i class="${last ? 'off' : ''}">›</i></div><div class="seg"><span class="on">Month</span><span>12 months</span></div><span class="sp"></span><button class="b">Download</button><button class="b y">＋ Add expense</button></div>`;
const f = (l, v, s, c = '') => `<div class="f ${c}"><span>${l}</span><strong class="n">${v}</strong><small>${s}</small></div>`;
const op = o => `<div class="op">${o}</div>`;
const eq = a => `<div class="eq">${a[0]}${op('−')}${a[1]}${op('−')}${a[2]}${op('=')}&nbsp;&nbsp;&nbsp;${a[3]}</div>`;
const row = (d, to, sub, amt, rc, st, c = '') => `<div class="row ${c}"><div class="day">${d}<small>DEC</small></div><div class="g"><b>${to}</b><small>${sub}</small></div><div class="rc ${rc ? '' : 'no'}">${rc ? 'Receipt' : 'No receipt'}</div><div class="am n">${inr(amt)}</div><div class="st">${st}</div><span class="more">⋯</span></div>`;
const act = '<button class="b sm">Reject</button><button class="b sm y">Approve</button>', ok = '<span class="ok">Approved</span>';
const cats = [['Rent', 45000], ['Events & celebrations', 7600], ['Electricity & water', 6240], ['Food & snacks', 3850], ['Cleaning & housekeeping', 2200], ['Internet & phone', 1179]];
const spent = cats.reduce((a, c) => a + c[1], 0), fees = 248500, sal = 118000, left = fees - spent - sal;
const month = head('December 2026') + eq([f('Fees received', inr(fees), '32 payments'), f('Expenses', inr(spent), '6 approved'), f('Salaries', inr(sal), 'December payroll'), f('Left over', inr(left), `${(left / fees * 100).toFixed(1)}% of fees · ${inr(left - 6125)} if you approve the 2 waiting`, 'r')])
 + `<div class="wrap"><div><div class="views"><span class="on">All 9</span><span>Waiting <u>2</u></span><span>No receipt <u>3</u></span><span>Rejected 1</span><div class="srch">Search</div></div>
${row(22, 'Kids Learning Co.', 'Teaching materials · Card · added by Chandra', 4325, 1, act, 'wait')}
${row(20, 'Ramesh Electricals', 'Repairs · Cash · added by Chandra', 1800, 0, act, 'wait')}
${row(18, 'Party Props', 'Events & celebrations · UPI', 7600, 1, ok)}
${row(14, 'PrintHub', 'Marketing · “Quote not agreed yet”', 12000, 1, '<span class="pill bad">Rejected</span>')}
${row(12, 'Sparkle Services', 'Cleaning & housekeeping · Cash', 2200, 0, ok)}
${row(9, 'Fresh Mart', 'Food & snacks · Cash', 3850, 0, ok)}
${row(6, 'Airtel Broadband', 'Internet & phone · UPI', 1179, 1, ok)}
${row(5, 'MSEDCL', 'Electricity & water · UPI', 6240, 1, ok)}
${row(1, 'Sunrise Estates', 'Rent · Bank transfer', 45000, 1, ok)}</div>
<div><h4>Where it went <span class="n">${inr(spent)}</span></h4>${cats.map(([n, v]) => `<div class="cat"><div><span>${n}</span><b class="n">${inr(v)}</b></div><div class="bar"><i style="width:${v / 450}%"></i></div></div>`).join('')}
<h4 style="margin-top:26px">How fees came in <span class="n">${inr(fees)}</span></h4>${[['UPI', 21, 164500], ['Bank transfer', 7, 63000], ['Cash', 4, 21000]].map(([n, c, v]) => `<div class="cat"><div><span>${n} <span style="color:#64748B">· ${c}</span></span><b class="n">${inr(v)}</b></div></div>`).join('')}</div></div>`;
fs.writeFileSync(__dirname + '/month.html', page(month));

// 2. The first of the month: nothing recorded yet
const sug = (n, s, v) => `<div class="row"><div class="g"><b>${n}</b><small>${s}</small></div><div class="am n">${inr(v)}</div><button class="b sm">Add for January</button></div>`;
fs.writeFileSync(__dirname + '/empty.html', page(head('January 2027', 1) + eq([f('Fees received', '₹0', 'No payments yet'), f('Expenses', '₹0', 'None added yet'), f('Salaries', '<span style="color:#94A3B8;font-weight:600">Not run yet</span>', '<u>Open Payroll</u>'), f('Left over so far', '₹0', 'Salaries are still to come off this', 'r z')])
 + `<div class="wrap"><div><h4 style="font-size:17px;margin:14px 0 2px">Nothing added for January yet</h4><p style="color:#64748B;margin-bottom:12px">You paid these in December. Add the ones you have paid again. You can change the amount first.</p>
${sug('Sunrise Estates', 'Rent · Bank transfer', 45000)}${sug('MSEDCL', 'Electricity & water · UPI', 6240)}${sug('Airtel Broadband', 'Internet & phone · UPI', 1179)}${sug('Fresh Mart', 'Food & snacks · Cash', 3850)}${sug('Sparkle Services', 'Cleaning & housekeeping · Cash', 2200)}
<div style="margin-top:18px"><button class="b">＋ Add something else</button></div></div>
<div><h4>Last month <span>December 2026</span></h4>${[['Fees received', fees], ['Expenses', spent], ['Salaries', sal], ['Left over', left]].map(([n, v], i) => `<div class="cat" style="${i === 3 ? 'border-top:1px solid #E8E8E8;margin-top:6px;padding-top:12px' : ''}"><div><span>${n}</span><b class="n">${inr(v)}</b></div></div>`).join('')}
<div style="margin-top:16px;background:#FFFBEB;border:1px solid #FDE68A;border-radius:12px;padding:13px 15px"><b>2 December expenses are waiting</b><small style="color:#92400E;margin:2px 0 10px">₹6,125 is not counted until you approve it</small><button class="b sm">Review</button></div></div></div>`));

// 3. Adding an expense, beside the page
fs.writeFileSync(__dirname + '/add.html', page(month + `<div class="dim"></div><div class="dr"><div style="display:flex;justify-content:space-between"><h2>Add expense</h2><span class="more">✕</span></div>
<label>Amount</label><div class="in big n"><span class="ph">₹</span>6,480</div>
<label>Paid to</label><div class="in">MSEDCL</div><small style="margin-top:6px">Same as last time: Electricity &amp; water, UPI. Change below if needed.</small>
<div class="two"><div><label>Category</label><div class="in">Electricity &amp; water <span class="ph">⌄</span></div></div><div><label>Paid by</label><div class="in">UPI <span class="ph">⌄</span></div></div></div>
<label>Date</label><div class="in">Today, 31 December 2026 <span class="ph">⌄</span></div>
<label>Receipt <em>optional</em></label><div style="border:1.5px dashed #CBD5E1;border-radius:12px;height:104px;display:grid;place-content:center;text-align:center"><b>Drop a photo or PDF here</b><small>or choose a file · up to 5 MB</small></div>
<label>Note <em>optional</em></label><div class="in ph">What it was for</div>
<div style="position:absolute;left:30px;right:30px;bottom:26px;display:flex;gap:10px"><button class="b" style="flex:1">Save and add another</button><button class="b y" style="flex:1">Save expense</button></div></div>`));

// 4. Twelve months
const M = [['Jan', 212000, 61200], ['Feb', 218500, 58900], ['Mar', 231000, 72400], ['Apr', 264000, 98300], ['May', 121000, 57100], ['Jun', 286000, 104600], ['Jul', 239500, 63800], ['Aug', 242000, 69500], ['Sep', 236500, 61900], ['Oct', 251000, 88200], ['Nov', 244500, 60468], ['Dec', fees, spent]];
const S = 118000, H = 210, mx = 300000, W = 1360, cw = (W - 60) / 12;
const bar = (x, v, c) => { const h = v / mx * H; return `<path fill="${c}" d="M${x} ${H + 10}V${H + 14 - h}q0-4 4-4h12q4 0 4 4V${H + 10}z"/>`; };
const chart = `<svg width="${W}" height="282" style="font:12.5px 'Plus Jakarta Sans','Segoe UI'"><text x="0" y="${H + 51}" fill="#64748B">Left over</text>${[0, 1, 2, 3].map(i => `<line x1="52" x2="${W}" y1="${H + 10 - i * H / 3}" y2="${H + 10 - i * H / 3}" stroke="${i ? '#F1F1F1' : '#CBD5E1'}"/><text x="44" y="${H + 14 - i * H / 3}" text-anchor="end" fill="#64748B">${i ? '₹' + i + ' lakh' : '₹0'}</text>`).join('')}
${M.map(([m, a, e], i) => { const x = 60 + i * cw + cw / 2, p = a - e - S; return bar(x - 21, a, '#2563EB') + bar(x + 1, e + S, '#D97706') + `<text x="${x}" y="${H + 30}" text-anchor="middle" fill="#64748B">${m}</text><text x="${x}" y="${H + 51}" text-anchor="middle" font-weight="700" fill="${p < 0 ? '#B91C1C' : '#0F172A'}">${inr(p)}</text>`; }).join('')}</svg>`;
const t = M.reduce((a, r) => [a[0] + r[1], a[1] + r[2]], [0, 0]), tl = t[0] - t[1] - 12 * S;
const tr = (n, a, e, s, st = '') => { const p = a - e - s; return `<tr style="${st}"><td>${n}</td><td>${inr(a)}</td><td>${inr(e)}</td><td>${inr(s)}</td><td style="font-weight:650;${p < 0 ? 'color:#B91C1C' : ''}">${inr(p)}</td><td>${(p / a * 100).toFixed(1).replace('-', '−')}%</td></tr>`; };
const lg = (c, l) => `<span style="display:inline-flex;align-items:center;gap:7px"><i style="width:11px;height:11px;border-radius:3px;background:${c}"></i>${l}</span>`;
fs.writeFileSync(__dirname + '/year.html', page(head('December 2026').replace('<b>December 2026</b>', '<b>Jan – Dec 2026</b>').replace('"on">Month</span><span>', '"">Month</span><span class="on">')
 + `<div style="padding:0 40px"><div style="display:flex;align-items:end;justify-content:space-between;margin-bottom:14px"><div><span style="font-size:20px;letter-spacing:-.01em"><b>${inr(tl)} left over in 12 months.</b></span><small style="font-size:14px">11 months made money. May lost ${inr(-(121000 - 57100 - S))}, when fees were lowest.</small></div><div style="display:flex;gap:20px;font-size:13px;color:#475569;font-weight:600">${lg('#2563EB', 'Fees received')}${lg('#D97706', 'Expenses + salaries')}</div></div>${chart}
<table style="margin-top:4px"><tr><th>Month</th><th>Fees received</th><th>Expenses</th><th>Salaries</th><th>Left over</th><th>Share of fees</th></tr>${tr('12 months', ...t, 12 * S, 'font-weight:700;background:#F8FAFC')}${[...M].reverse().map(([m, a, e]) => tr(m + ' 2026', a, e, S)).join('')}</table></div>`));
console.log({ spent, left, tl, neg: M.filter(r => r[1] - r[2] - S < 0).map(r => r[0]) });
