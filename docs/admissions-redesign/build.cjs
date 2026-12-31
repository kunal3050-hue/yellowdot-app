// Drawings for the Admissions redesign. `node build.cjs` writes list.html,
// family.html and new.html; render each to PNG at 1440x900.
const fs = require('fs');
const col = ['#B45309', '#0E7490', '#4338CA', '#047857', '#9A3412', '#7C3AED'];
const av = (n, s = 38) => `<i class="av" style="width:${s}px;height:${s}px;background:${col[(n.charCodeAt(0) + n.length) % 6]}">${n.split(' ').map(x => x[0]).join('')}</i>`;
const css = `*{box-sizing:border-box;margin:0}body{font:14px/1.4 "Plus Jakarta Sans","Segoe UI",sans-serif;color:#0F172A;background:#fff}
b{font-weight:650}small{display:block;color:#64748B;font-size:12.5px}.g{flex:1;min-width:0}
.av{border-radius:12px;display:grid;place-items:center;color:#fff;font:700 13px "Segoe UI";flex:none;font-style:normal}
.b{font:650 14px "Plus Jakarta Sans","Segoe UI",sans-serif;height:40px;padding:0 16px;border:1px solid #D5D9E0;border-radius:11px;background:#fff;color:#0F172A;white-space:nowrap;display:inline-flex;align-items:center;gap:7px}.y{background:#F4C400;border-color:#F4C400}.sm{height:34px;padding:0 13px;font-size:13px;border-radius:10px}
.head{display:flex;align-items:center;gap:12px;padding:28px 40px 18px}.head h1{font-size:30px;letter-spacing:-.03em}.head .sub{color:#64748B;font-weight:600;flex:1;padding-top:6px}
.card{border:1px solid #E8E8E8;border-radius:18px;background:#fff}
.sel{height:40px;border:1px solid #D5D9E0;border-radius:11px;padding:0 12px;display:flex;align-items:center;gap:8px;font-weight:600;color:#334155;background:#fff;white-space:nowrap}.sel:after{content:"▾";color:#94A3B8;margin-left:auto}
.late{color:#B91C1C}.due{color:#B45309}.calm{color:#64748B}
.pill{display:inline-flex;align-items:center;gap:6px;font:700 12px "Segoe UI";border-radius:999px;padding:3px 9px;white-space:nowrap}`;
const page = (c, b) => `<!doctype html><meta charset=utf-8><style>${css}${c}</style><body style="width:1440px;height:900px;overflow:hidden;position:relative">${b}`;

const STAGES = ['New', 'Contacted', 'Tour booked', 'Toured', 'Form given'];
const dots = (at) => `<span class="dots">${STAGES.map((s, i) => `<i class="${i < at ? 'on' : i === at ? 'now' : ''}"></i>`).join('')}<em>${STAGES[at]}</em></span>`;

// ── 1. The list ─────────────────────────────────────────────────────────────
const strip = [['All open', 12, 1], ['New', 2], ['Contacted', 3], ['Tour booked', 2], ['Toured', 3], ['Form given', 2]];
const row = (child, prog, parent, phone, at, next, cls, act) => `<div class="row">${av(child)}<div class="who"><b>${child}</b><small>${prog}</small></div>
<div class="par"><b>${parent}</b><small>${phone}</small></div>${dots(at)}
<div class="nx ${cls}"><b>${next[0]}</b><small class="${cls}">${next[1]}</small></div>
<button class="b sm ${act[1] ? 'y' : ''}">${act[0]}</button><span class="more">⋯</span></div>`;
const list = page(`
.strip{display:flex;gap:8px;padding:0 40px}.st{flex:1;border:1px solid #E5E7EB;border-radius:14px;padding:12px 16px;position:relative}
.st b{font-size:24px;letter-spacing:-.02em;display:block;line-height:1.1}.st span{font-weight:600;color:#475569;font-size:13px}
.st.on{border:2px solid #0F172A;padding:11px 15px}.st:not(:first-child):not(.end):before{content:"›";position:absolute;left:-9px;top:50%;transform:translateY(-55%);color:#CBD5E1;font-size:20px}
.st.end{flex:.8;background:#FAFAFA}.st.end b{font-size:20px}.gap{width:14px}
.wrap{display:grid;grid-template-columns:1fr 340px;gap:22px;padding:20px 40px 0}
.tools{display:flex;gap:10px;align-items:center;margin-bottom:12px}.search{flex:1;height:40px;border:1px solid #D5D9E0;border-radius:11px;padding:0 14px;display:flex;align-items:center;color:#94A3B8;font-weight:500}
.seg{display:flex;border:1px solid #D5D9E0;border-radius:11px;overflow:hidden}.seg span{padding:0 14px;height:38px;display:grid;place-items:center;font-weight:650;color:#64748B}.seg .on{background:#0F172A;color:#fff}
.row{display:flex;align-items:center;gap:14px;padding:13px 18px;border-bottom:1px solid #F1F1F1}.row:last-child{border:0}
.who{width:170px}.par{width:170px}.par small{font-variant-numeric:tabular-nums}
.dots{display:flex;align-items:center;gap:4px;width:200px}.dots i{width:18px;height:6px;border-radius:4px;background:#E5E7EB}.dots i.on{background:#0F172A}.dots i.now{background:#F4C400}.dots em{font-style:normal;font-weight:650;font-size:12.5px;margin-left:8px;color:#334155}
.nx{flex:1}.nx b{font-size:13.5px}.more{color:#94A3B8;font-size:18px;width:20px;text-align:center}
.side{display:flex;flex-direction:column;gap:16px}.side h3{font-size:15px;padding:16px 18px 6px;display:flex;gap:8px;align-items:center}
.call{display:flex;gap:11px;align-items:center;padding:10px 18px;border-top:1px solid #F4F4F4}.call .ph{width:34px;height:34px;border-radius:10px;border:1px solid #D5D9E0;display:grid;place-items:center;font-size:15px}
.mon{padding:4px 18px 16px}.fun{display:grid;gap:7px;margin-top:8px}.fun div{display:flex;align-items:center;gap:10px;font-size:13px;font-weight:600;color:#475569}.fun span{width:84px}.fun i{height:14px;border-radius:4px;background:#E0A800}.fun em{font-style:normal;color:#0F172A}`,
`<div class="head"><h1>Admissions</h1><span class="sub">Thu 31 Dec · 12 families asking · 3 to call today</span><button class="b">Numbers</button><button class="b y">＋ New enquiry</button></div>
<div class="strip">${strip.map(([l, n, on]) => `<div class="st ${on ? 'on' : ''}"><b>${n}</b><span>${l}</span></div>`).join('')}<div class="gap"></div>
<div class="st end"><b>4</b><span>Admitted in Dec</span></div><div class="st end"><b>1</b><span>Lost in Dec</span></div></div>
<div class="wrap"><div>
 <div class="tools"><div class="search">🔍&nbsp; Child, parent or phone</div><div class="sel" style="width:170px">Anyone's</div><div class="sel" style="width:150px">Any source</div><div class="seg"><span class="on">List</span><span>Board</span></div></div>
 <div class="card">
  ${row('Aarav Shah', 'Nursery · 3 yrs', 'Meera Shah', '98201 44120', 3, ['Give the admission form', 'Toured 29 Dec · call was due yesterday'], 'late', ['Form given', 1])}
  ${row('Kiara Nair', 'Playgroup · 2 yrs', 'Arjun Nair', '99300 21876', 1, ['Book a school tour', 'Call back today'], 'due', ['Book tour', 1])}
  ${row('Vihaan Rao', 'Daycare · 18 mths', 'Sneha Rao', '98670 55012', 0, ['First call', 'Enquired this morning'], 'due', ['Call', 1])}
  ${row('Anaya Iyer', 'LKG · 4 yrs', 'Priya Iyer', '90040 77231', 4, ['Ready to admit', 'Form back 30 Dec'], 'calm', ['Admit', 0])}
  ${row('Reyansh Gupta', 'Nursery · 3 yrs', 'Rohit Gupta', '98190 33456', 2, ['Tour on Sat 2 Jan, 11:00', 'Booked by Priya'], 'calm', ['Toured', 0])}
  ${row('Myra Kulkarni', 'Playgroup · 2 yrs', 'Neha Kulkarni', '97690 11873', 1, ['Book a school tour', 'Call back Mon 4 Jan'], 'calm', ['Book tour', 0])}
  ${row('Ishaan Mehta', 'Nursery · 3 yrs', 'Kavita Mehta', '98330 90021', 3, ['Give the admission form', 'Call back Tue 5 Jan'], 'calm', ['Form given', 0])}
 </div>
</div>
<div class="side">
 <div class="card"><h3>Call today <span class="pill" style="background:#FEE2E2;color:#991B1B">1 late</span></h3>
  <div class="call">${av('Meera Shah', 34)}<div class="g"><b>Meera Shah</b><small class="late">Aarav · due yesterday</small></div><span class="ph">📞</span></div>
  <div class="call">${av('Arjun Nair', 34)}<div class="g"><b>Arjun Nair</b><small class="due">Kiara · book a tour</small></div><span class="ph">📞</span></div>
  <div class="call">${av('Sneha Rao', 34)}<div class="g"><b>Sneha Rao</b><small class="due">Vihaan · first call</small></div><span class="ph">📞</span></div>
 </div>
 <div class="card"><h3>December</h3><div class="mon"><small>How far families got</small>
  <div class="fun"><div><span>Asked</span><i style="width:150px"></i><em>17</em></div><div><span>Toured</span><i style="width:97px"></i><em>11</em></div><div><span>Form given</span><i style="width:62px"></i><em>7</em></div><div><span>Admitted</span><i style="width:35px"></i><em>4</em></div></div>
  <small style="margin-top:12px">Most came by <b style="color:#0F172A">Walk-in</b> · 1 lost to fees</small></div></div>
</div></div>`);

// ── 2. One family opened ─────────────────────────────────────────────────────
const step = (i, l, s) => `<div class="sp ${s}"><i>${s === 'done' ? '✓' : i}</i><span>${l}</span></div>`;
const ev = (ic, t, d, s) => `<div class="ev"><span class="ic">${ic}</span><div><b>${t}</b>${d ? `<p>${d}</p>` : ''}<small>${s}</small></div></div>`;
const LC = () => list.match(/<style>([\s\S]*?)<\/style>/)[1];
const family = page(LC() + `
.dim{position:absolute;inset:0;background:rgba(15,23,42,.38)}
.panel{position:absolute;right:0;top:0;bottom:0;width:600px;background:#fff;box-shadow:-20px 0 50px rgba(15,23,42,.18);display:flex;flex-direction:column}
.ph{padding:24px 28px 18px;display:flex;gap:14px;align-items:center;border-bottom:1px solid #F1F1F1}.ph h2{font-size:23px;letter-spacing:-.02em}
.x{font-size:22px;color:#94A3B8;margin-left:6px}
.body{padding:18px 28px;display:flex;flex-direction:column;gap:16px;overflow:hidden}
.pp{display:flex;align-items:center;gap:12px;padding:12px 14px}.pp .g small{font-variant-numeric:tabular-nums}
.steps{display:flex;gap:0;padding:4px 0}.sp{flex:1;display:grid;justify-items:center;gap:6px;position:relative;font-size:12px;font-weight:650;color:#94A3B8;text-align:center}
.sp:not(:first-child):before{content:"";position:absolute;top:13px;right:50%;width:100%;height:2px;background:#E5E7EB;z-index:0}.sp.done:before,.sp.now:before{background:#0F172A}
.sp i{width:28px;height:28px;border-radius:50%;border:2px solid #CBD5E1;background:#fff;display:grid;place-items:center;font:800 12px "Segoe UI";font-style:normal;z-index:1}
.sp.done{color:#334155}.sp.done i{background:#0F172A;border-color:#0F172A;color:#fff}.sp.now{color:#0F172A}.sp.now i{border-color:#F4C400;background:#F4C400;color:#0F172A;box-shadow:0 0 0 5px #FFF4C2}
.next{background:#FFFBEB;border:1px solid #FDE68A;border-radius:16px;padding:16px 18px;display:grid;gap:12px}
.next .top{display:flex;align-items:center;gap:12px}.next .top b{font-size:16px}
.later{display:flex;align-items:center;gap:10px;font-size:13px;color:#475569;font-weight:600}
.facts{display:grid;grid-template-columns:repeat(3,1fr);gap:10px 16px;padding:14px 16px}.facts small{font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;font-weight:700}.facts b{font-size:13.5px}
.log{display:flex;gap:10px;align-items:flex-start}.log .ta{flex:1;height:44px;border:1px solid #D5D9E0;border-radius:11px;padding:11px 14px;color:#94A3B8}
h4{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:#64748B}
.ev{display:flex;gap:12px;padding:8px 0}.ev .ic{width:30px;height:30px;border-radius:10px;background:#F4F4F5;display:grid;place-items:center;flex:none;font-size:14px}.ev p{color:#334155;font-size:13.5px}`,
`${list.replace(/^[\s\S]*?<body[^>]*>/, '')}<div class="dim"></div>
<div class="panel">
 <div class="ph">${av('Aarav Shah', 48)}<div class="g"><h2>Aarav Shah</h2><small>Nursery · 3 yrs 2 mths · wants to start June 2027</small></div><button class="b sm">⋯</button><span class="x">✕</span></div>
 <div class="body">
  <div class="card pp">${av('Meera Shah', 36)}<div class="g"><b>Meera Shah · Mother</b><small>98201 44120 · Seawoods</small></div><button class="b sm">📞 Call</button><button class="b sm">💬 WhatsApp</button></div>
  <div class="steps">${step(1, 'New', 'done')}${step(2, 'Contacted', 'done')}${step(3, 'Tour booked', 'done')}${step(4, 'Toured', 'now')}${step(5, 'Form given', '')}${step('', 'Admitted', '')}</div>
  <div class="next"><div class="top"><div class="g"><small class="late" style="font-weight:700">NEXT · DUE YESTERDAY</small><b>Give Meera the admission form</b></div><button class="b y">Form given</button></div>
   <div class="later">Not yet? Call again on <span class="sel" style="height:34px;width:150px">Sat 2 Jan</span></div></div>
  <div class="card facts"><div><small>Source</small><b>Walk-in</b></div><div><small>Assigned</small><b>Priya Principal</b></div><div><small>Enquired</small><b>18 Dec</b></div><div style="grid-column:span 3"><small>Asked about</small><b>Daycare after 1 pm, fees for June batch, transport from Seawoods</b></div></div>
  <div class="log"><span class="sel" style="width:120px">📞 Call</span><span class="ta">What did they say?</span><button class="b">Save</button></div>
  <h4>History</h4>
  ${ev('🏫', 'Visited the school', 'Signed in at the gate, toured with Priya. Liked the play area.', '29 Dec · 11:20')}
  ${ev('📅', 'Tour booked for 29 Dec', '', '22 Dec · Priya Principal')}
  ${ev('📞', 'Call', 'Asked about daycare timings and fees. Will visit after Christmas.', '19 Dec · Priya Principal')}
 </div>
</div>`);

// ── 3. New enquiry ───────────────────────────────────────────────────────────
const fld = (l, v, ph, req) => `<label class="f"><span>${l}${req ? ' <i>*</i>' : ''}</span><div class="in ${ph ? 'ph' : ''}">${v}</div></label>`;
const fsel = (l, v) => `<label class="f"><span>${l}</span><div class="sel">${v}</div></label>`;
const nw = page(LC() + `
.dim{position:absolute;inset:0;background:rgba(15,23,42,.38)}
.modal{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:620px;background:#fff;border-radius:22px;box-shadow:0 30px 80px rgba(15,23,42,.3)}
.mh{padding:22px 28px 6px;display:flex;align-items:center}.mh h2{font-size:21px;flex:1}.mh span{font-size:22px;color:#94A3B8}
.mb{padding:12px 28px 20px;display:grid;grid-template-columns:1fr 1fr;gap:14px 16px}
.f{display:grid;gap:6px}.f span{font-size:13px;font-weight:650;color:#334155}.f i{color:#DC2626;font-style:normal}
.in{height:44px;border:1px solid #D5D9E0;border-radius:11px;padding:0 14px;display:flex;align-items:center;font-weight:600}.in.ph{color:#94A3B8;font-weight:500}.in.focus{border:2px solid #0F172A;padding:0 13px}
.f .sel{height:44px}
.match{grid-column:span 2;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:14px;padding:12px 14px;display:flex;gap:12px;align-items:center}
.mo{grid-column:span 2;color:#334155;font-weight:650;font-size:13.5px;padding-top:2px}
.mf{padding:16px 28px;border-top:1px solid #F1F1F1;display:flex;gap:10px;justify-content:flex-end;align-items:center}`,
`${list.replace(/^[\s\S]*?<body[^>]*>/, '')}<div class="dim"></div>
<div class="modal">
 <div class="mh"><h2>New enquiry</h2><span>✕</span></div>
 <div class="mb">
  ${fld("Child's name", 'Kabir', 0, 1)}${fld("Parent's name", 'Sonal Joshi', 0, 1)}
  <label class="f"><span>Phone <i>*</i></span><div class="in focus">98201 44120</div></label>${fsel('Programme', 'Nursery')}
  <div class="match">${av('Aarav Shah', 34)}<div class="g"><b>This number already asked for Aarav Shah</b><small>Toured 29 Dec · Meera Shah</small></div><button class="b sm">Open it</button></div>
  ${fsel('How they heard of us', 'Walk-in')}${fsel('Call back on', 'Fri 1 Jan (tomorrow)')}
  <div class="mo">＋ More details &nbsp;<span style="color:#94A3B8;font-weight:500">date of birth, email, area, what they asked about, assigned to</span></div>
 </div>
 <div class="mf"><button class="b">Cancel</button><button class="b y">Save enquiry</button></div>
</div>`);

for (const [n, h] of [['list', list], ['family', family], ['new', nw]]) fs.writeFileSync(`${__dirname}/${n}.html`, h);
