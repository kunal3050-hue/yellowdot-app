// Drawings for the Classes redesign. `node build.cjs` writes list.html and
// form.html; render each to PNG at 1440x900. Children's names are invented.
const fs = require('fs');
const col = ['#B45309', '#0E7490', '#4338CA', '#047857', '#9A3412', '#7C3AED'];
const av = (n, s = 34, r = 10) => `<i class="av" style="width:${s}px;height:${s}px;border-radius:${r}px;background:${col[(n.charCodeAt(0) + n.length) % 6]}">${n.split(' ').map(x => x[0]).join('').slice(0, 2)}</i>`;
const css = `*{box-sizing:border-box;margin:0}body{font:14px/1.4 "Plus Jakarta Sans","Segoe UI",sans-serif;color:#0F172A;background:#fff}
b{font-weight:650}small{display:block;color:#64748B;font-size:12.5px}
.av{display:grid;place-items:center;color:#fff;font:700 12px "Segoe UI";flex:none;font-style:normal}
.b{font:650 14px "Plus Jakarta Sans","Segoe UI",sans-serif;height:40px;padding:0 16px;border:1px solid #D5D9E0;border-radius:11px;background:#fff;color:#0F172A;white-space:nowrap;display:inline-flex;align-items:center;gap:7px}.y{background:#F4C400;border-color:#F4C400}.sm{height:34px;padding:0 13px;font-size:13px;border-radius:10px}
.tabs{display:flex;gap:26px;padding:18px 40px 0;border-bottom:1px solid #EEE}.tabs span{padding-bottom:12px;font-weight:600;color:#64748B}.tabs .on{color:#0F172A;border-bottom:2px solid #F4C400}
.head{display:flex;align-items:center;gap:12px;padding:22px 40px 16px}.head h1{font-size:28px;letter-spacing:-.03em}.head .sub{color:#64748B;font-weight:600;flex:1;padding-top:6px}
.card{border:1px solid #E8E8E8;border-radius:18px;background:#fff}
.pill{display:inline-flex;align-items:center;gap:6px;font:700 12px "Segoe UI";border-radius:999px;padding:3px 9px;white-space:nowrap}
.warn{background:#FEF3C7;color:#92400E}.ok{background:#DCFCE7;color:#166534}.grey{background:#F1F5F9;color:#475569}
.sel{height:40px;border:1px solid #D5D9E0;border-radius:11px;padding:0 12px;display:flex;align-items:center;font-weight:600;color:#334155;background:#fff}.sel:after{content:"▾";color:#94A3B8;margin-left:auto}`;
const page = (c, b) => `<!doctype html><meta charset=utf-8><style>${css}${c}</style><body style="width:1440px;height:900px;overflow:hidden;position:relative">${b}`;
const tabs = `<div class="tabs"><span class="on">Classes</span><span>Batches</span><span>Teacher Allocation</span><span>Classroom Allocation</span><span>Student Enrollment</span></div>`;

// ── 1. List with a class open ──────────────────────────────────────────────
const views = [['All classes', 4, 1], ['Need a teacher', 4], ['Inactive', 0]];
const row = (name, age, kids, max, teacher, batches, act, on) => `<div class="row ${on ? 'on' : ''}">
<i class="dot" style="background:${col[(name.charCodeAt(0) + name.length) % 6]}">${name[0]}</i>
<div class="nm"><b>${name}</b><small>${age}</small></div>
<div class="kids"><b>${kids}</b> <span>${kids === 1 ? 'child' : 'children'}</span><i class="bar"><i style="width:${Math.round(kids / max * 100)}%"></i></i></div>
<div class="tch">${teacher}</div><div class="bt">${batches}</div>
<button class="b sm ${act[1] ? 'y' : ''}">${act[0]}</button><span class="more">⋯</span></div>`;
const noT = `<span class="pill warn">No teacher yet</span>`;
const kidsList = ['Aarav Mehta', 'Diya Shah', 'Kabir Rao', 'Anaya Iyer', 'Vihaan Nair', 'Myra Joshi', 'Reyansh Patil', 'Saanvi Desai'];
const listCss = `
.views{display:flex;gap:10px;padding:0 40px}.v{width:190px;border:1px solid #E5E7EB;border-radius:14px;padding:11px 16px}.v b{font-size:24px;display:block;line-height:1.1}.v span{font-weight:600;color:#475569;font-size:13px}.v.on{border:2px solid #0F172A;padding:10px 15px}.v.w b{color:#B45309}
.wrap{display:grid;grid-template-columns:1fr 430px;gap:22px;padding:18px 40px 0}
.tools{display:flex;gap:10px;margin-bottom:12px}.search{flex:1;height:40px;border:1px solid #D5D9E0;border-radius:11px;padding:0 14px;display:flex;align-items:center;color:#94A3B8;font-weight:500}
.th{display:flex;gap:14px;padding:10px 18px;font:700 11.5px "Segoe UI";letter-spacing:.05em;text-transform:uppercase;color:#94A3B8;border-bottom:1px solid #F1F1F1}
.row{display:flex;align-items:center;gap:14px;padding:14px 18px;border-bottom:1px solid #F1F1F1}.row:last-child{border:0}.row.on{background:#FFFBEB;box-shadow:inset 3px 0 #F4C400}
.dot{width:38px;height:38px;border-radius:12px;color:#fff;display:grid;place-items:center;font:700 15px "Segoe UI";font-style:normal;flex:none}
.nm{width:150px}.kids{width:150px}.kids span{color:#64748B;font-weight:600;font-size:13px}.bar{display:block;height:5px;background:#F1F5F9;border-radius:4px;margin-top:6px;width:110px}.bar i{display:block;height:5px;background:#E0A800;border-radius:4px}
.tch{flex:1}.bt{width:120px;color:#64748B;font-weight:600;font-size:13px}.more{color:#94A3B8;font-size:18px;width:18px;text-align:center}
.th .c1{width:202px}.th .c2{width:150px}.th .c3{flex:1}.th .c4{width:120px}
.panel{padding:22px 24px}.ph{display:flex;align-items:center;gap:12px}.ph h2{font-size:22px;letter-spacing:-.02em;flex:1}
.sec{margin-top:20px}.sec h4{font:700 11.5px "Segoe UI";letter-spacing:.06em;text-transform:uppercase;color:#94A3B8;margin-bottom:8px;display:flex;justify-content:space-between}.sec h4 a{color:#0F172A;text-transform:none;letter-spacing:0;font:650 12.5px "Plus Jakarta Sans","Segoe UI"}
.step{display:flex;align-items:center;gap:11px;padding:9px 0;border-top:1px solid #F4F4F4}.step:first-of-type{border:0}.tick{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;font:700 12px "Segoe UI";flex:none}.tick.d{background:#16A34A;color:#fff}.tick.t{border:2px solid #CBD5E1}
.step .g{flex:1}.step .g b{font-size:13.5px}
.faces{display:flex;flex-wrap:wrap;gap:8px}.face{display:flex;align-items:center;gap:7px;border:1px solid #EEE;border-radius:10px;padding:4px 10px 4px 4px;font-weight:600;font-size:12.5px}`;
const listBody = `${tabs}<div class="head"><h1>Classes</h1><span class="sub">4 classes · 21 children · none has a teacher yet</span><button class="b">Export</button><button class="b y">＋ Add class</button></div>
<div class="views">${views.map(v => `<div class="v ${v[2] ? 'on' : v[1] && v[0] !== 'Inactive' ? 'w' : ''}"><b>${v[1]}</b><span>${v[0]}</span></div>`).join('')}</div>
<div class="wrap"><div>
 <div class="tools"><div class="search">🔍&nbsp; Find a class</div></div>
 <div class="card"><div class="th"><span class="c1">Class</span><span class="c2">Children</span><span class="c3">Teachers</span><span class="c4">Batches</span><span style="width:150px"></span></div>
 ${row('Daycare', '6 months – 5 yrs', 16, 16, noT, 'Whole day', ['Assign teacher', 1], 1)}
 ${row('Playgroup', '2 – 3 yrs', 3, 16, noT, 'Whole day', ['Assign teacher', 1])}
 ${row('Nursery', '3 – 4 yrs', 1, 16, noT, 'Whole day', ['Assign teacher', 1])}
 ${row('LKG', '4 – 5 yrs', 1, 16, noT, 'Whole day', ['Assign teacher', 1])}
 </div>
 <p style="color:#94A3B8;font-size:12.5px;margin-top:10px;font-weight:500">Click a class to see its children, teachers and what is left to set up.</p>
</div>
<div class="card panel">
 <div class="ph"><i class="dot" style="background:${col[('D'.charCodeAt(0) + 7) % 6]}">D</i><div style="flex:1"><h2>Daycare</h2><small>6 months – 5 yrs · Active</small></div><button class="b sm">Edit</button><span class="more">⋯</span></div>
 <div class="sec"><h4>Set up Daycare <span style="color:#64748B">1 of 4 done</span></h4>
  <div class="step"><i class="tick d">✓</i><div class="g"><b>Children placed</b><small>16 children</small></div></div>
  <div class="step"><i class="tick t"></i><div class="g"><b>Lead teacher</b><small>Parents' chat messages go to all staff until one is set</small></div><button class="b sm y">Assign</button></div>
  <div class="step"><i class="tick t"></i><div class="g"><b>Room</b><small>Optional</small></div><button class="b sm">Book a room</button></div>
  <div class="step"><i class="tick t"></i><div class="g"><b>Timetable</b><small>Optional · parents see it on their phone</small></div><button class="b sm">Make one</button></div>
 </div>
 <div class="sec"><h4>Batches <a>＋ Add batch</a></h4><small>None. The whole class runs as one group, which is fine for most classes.</small></div>
 <div class="sec"><h4>Children · 16 <a>Move children ›</a></h4><div class="faces">${kidsList.map(k => `<span class="face">${av(k, 24, 7)}${k.split(' ')[0]}</span>`).join('')}<span class="face" style="padding:6px 10px;color:#64748B">+8 more</span></div></div>
</div></div>`;
const list = page(listCss, listBody);

// ── 2. Add / edit form ─────────────────────────────────────────────────────
const form = page(listCss + `
.dim{position:absolute;inset:0;background:rgba(15,23,42,.35)}
.ghost{filter:blur(1.5px);opacity:.9}
.drawer{position:absolute;right:0;top:0;bottom:0;width:480px;background:#fff;box-shadow:-20px 0 40px rgba(0,0,0,.12);padding:26px 28px;display:flex;flex-direction:column}
.drawer h2{font-size:22px;letter-spacing:-.02em}.f{margin-top:18px}.f label{display:block;font-weight:650;font-size:13px;margin-bottom:6px}.f label em{font-style:normal;color:#94A3B8;font-weight:600}
.in{height:44px;border:1px solid #D5D9E0;border-radius:11px;padding:0 14px;display:flex;align-items:center;font-weight:600}.in.ph{color:#94A3B8;font-weight:500}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chip{border:1px solid #D5D9E0;border-radius:999px;padding:6px 12px;font-weight:600;font-size:13px;color:#334155}.chip.on{background:#0F172A;color:#fff;border-color:#0F172A}
.note{background:#F8FAFC;border-radius:12px;padding:12px 14px;color:#475569;font-size:13px;font-weight:500;margin-top:18px}
.more2{margin-top:18px;font-weight:650;color:#334155}
.foot{margin-top:auto;display:flex;gap:10px;justify-content:flex-end;border-top:1px solid #EEE;padding-top:16px}`,
`<div class="ghost">${listBody}</div><div class="dim"></div>
<div class="drawer"><h2>Add a class</h2><small>Children, teachers and rooms are added after.</small>
 <div class="f"><label>Class name</label><div class="in">Junior KG</div></div>
 <div class="f"><label>Quick pick <em>· names you may not have yet</em></label><div class="chips"><span class="chip">Senior KG</span><span class="chip on">Junior KG</span><span class="chip">Abacus</span><span class="chip">Handwriting</span></div></div>
 <div class="f"><label>Ages <em>· optional</em></label><div style="display:flex;gap:10px"><div class="sel" style="flex:1">4 yrs</div><span style="align-self:center;color:#94A3B8">to</span><div class="sel" style="flex:1">5 yrs</div></div></div>
 <div class="more2">＋ Code and description</div>
 <div class="note">Children whose record already says “Junior KG” are placed in this class when you save: <b>2 children</b>.</div>
 <div class="foot"><button class="b">Cancel</button><button class="b y">Add class</button></div>
</div>`);

fs.writeFileSync(__dirname + '/list.html', list);
fs.writeFileSync(__dirname + '/form.html', form);
