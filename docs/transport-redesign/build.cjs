// Drawings for the Transport redesign. `node build.cjs` writes board.html,
// empty.html and setup.html; render each to PNG at 1440x900.
const fs = require('fs');
const col = ['#B45309', '#0E7490', '#4338CA', '#047857', '#9A3412', '#7C3AED'];
const av = (n) => `<i class="av" style="background:${col[(n.charCodeAt(0) + n.length) % 6]}">${n.split(' ').map(x => x[0]).join('')}</i>`;
const css = `*{box-sizing:border-box;margin:0}body{font:14px/1.4 "Plus Jakarta Sans","Segoe UI",sans-serif;color:#0F172A;background:#fff}
b{font-weight:650}small{display:block;color:#64748B;font-size:12.5px}.g{flex:1;min-width:0}
.av{width:30px;height:30px;border-radius:10px;display:grid;place-items:center;color:#fff;font:700 11.5px "Segoe UI";flex:none;font-style:normal}
.b{font:650 14px "Plus Jakarta Sans","Segoe UI",sans-serif;height:40px;padding:0 16px;border:1px solid #D5D9E0;border-radius:11px;background:#fff;color:#0F172A;white-space:nowrap}.y{background:#F4C400;border-color:#F4C400}
.head{display:flex;align-items:center;gap:12px;padding:28px 40px 20px}.head h1{font-size:30px;letter-spacing:-.03em}.head .sub{color:#64748B;font-weight:600;flex:1;padding-top:6px}
.pill{display:inline-flex;align-items:center;gap:6px;font:700 12px "Segoe UI";border-radius:999px;padding:3px 9px;white-space:nowrap}
.live{background:#DCFCE7;color:#166534}.live:before{content:"";width:7px;height:7px;border-radius:50%;background:#16A34A}
.warn{background:#FEF3C7;color:#92400E}.done{background:#F1F5F9;color:#475569}.wait{background:#F1F5F9;color:#475569}
.map{position:relative;border-radius:20px;overflow:hidden;background:#EEF2E6;border:1px solid #E2E5EA}
.map svg{position:absolute;inset:0}
.card{border:1px solid #E8E8E8;border-radius:18px;background:#fff}
.lk{font-weight:650;font-size:13.5px;text-decoration:underline;text-underline-offset:3px}`;
const page = (c, b) => `<!doctype html><meta charset=utf-8><style>${css}${c}</style><body style="width:1440px;height:900px;overflow:hidden;position:relative">${b}`;

// A made-up street map: blocks, two main roads, a creek.
const streets = (w, h) => `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<path d="M${w * .62} 0 C ${w * .58} ${h * .3}, ${w * .74} ${h * .55}, ${w * .7} ${h}" stroke="#C9DDF0" stroke-width="38" fill="none"/>
${Array.from({ length: 14 }, (_, i) => `<line x1="0" y1="${i * 70 + 20}" x2="${w}" y2="${i * 70 - 40}" stroke="#fff" stroke-width="${i % 4 ? 6 : 12}"/>`).join('')}
${Array.from({ length: 16 }, (_, i) => `<line x1="${i * 90 - 30}" y1="0" x2="${i * 90 + 40}" y2="${h}" stroke="#fff" stroke-width="${i % 5 ? 6 : 13}"/>`).join('')}
<rect x="${w * .08}" y="${h * .62}" width="120" height="80" rx="10" fill="#D7E8C8"/><rect x="${w * .42}" y="${h * .12}" width="90" height="60" rx="10" fill="#D7E8C8"/></svg>`;
const pin = (x, y, n, c) => `<span style="position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;background:#fff;border:3px solid ${c};display:grid;place-items:center;font:800 12px 'Segoe UI';color:${c}">${n}</span>`;
const school = (x, y) => `<span style="position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-50%);background:#0F172A;color:#fff;border-radius:12px;padding:6px 10px;font:700 12.5px 'Segoe UI';white-space:nowrap">🏫 School</span>`;
const van = (x, y, c, label) => `<span style="position:absolute;left:${x}px;top:${y}px;transform:translate(-50%,-100%);display:grid;justify-items:center;gap:3px"><span style="background:#fff;border-radius:10px;padding:4px 9px;font:700 12px 'Segoe UI';box-shadow:0 4px 14px rgba(15,23,42,.18);white-space:nowrap">${label}</span><span style="width:40px;height:40px;border-radius:50%;background:#F4C400;border:4px solid ${c};display:grid;place-items:center;font-size:19px;box-shadow:0 4px 14px rgba(15,23,42,.25)">🚌</span></span>`;
const path = (pts, c, dash) => `<svg style="position:absolute;inset:0;pointer-events:none" width="100%" height="100%"><polyline points="${pts}" fill="none" stroke="${c}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" ${dash ? 'stroke-dasharray="2 10" opacity=".55"' : ''}/></svg>`;

// ── 1. Live board ──────────────────────────────────────────────────────────
const A = '#2563EB', B = '#DB2777', C = '#059669';
const kid = (n, s) => {
  const st = { on: ['On van 7:42', '#166534'], wait: ['Waiting', '#64748B'], abs: ['Not travelling', '#B45309'] }[s];
  return `<span class="kid">${av(n)}<span><b>${n}</b><small style="color:${st[1]}">${st[0]}</small></span></span>`;
};
const stop = (i, name, time, kids, state) => `<div class="stop ${state}"><span class="dot">${state === 'past' ? '✓' : i}</span><div class="g"><div class="sl"><b>${name}</b><small>${time}</small>${state === 'next' ? '<span class="pill live" style="margin-left:auto">Van is near · 1.2 km</span>' : ''}</div><div class="kids">${kids}</div></div></div>`;
const board = page(`
.wrap{display:grid;grid-template-columns:1fr 470px;gap:20px;padding:0 40px;height:790px}
.side{display:flex;flex-direction:column;gap:14px;overflow:hidden}
.grp{font:700 12px "Segoe UI";letter-spacing:.06em;text-transform:uppercase;color:#64748B;display:flex;gap:6px}
.r{display:flex;gap:12px;align-items:center;padding:14px 16px}.bar{width:5px;align-self:stretch;border-radius:4px}
.r .meter{height:6px;border-radius:4px;background:#EEF0F3;margin-top:8px;overflow:hidden}.r .meter i{display:block;height:100%;background:#16A34A;border-radius:4px}
.open{border:2px solid #F4C400;box-shadow:0 10px 30px rgba(15,23,42,.08)}
.trip{border-top:1px solid #F1F1F1;padding:12px 16px 14px}
.stop{display:flex;gap:12px;position:relative;padding-bottom:12px}.stop:not(:last-child):before{content:"";position:absolute;left:12px;top:26px;bottom:0;width:2px;background:#E2E5EA}
.stop .dot{width:26px;height:26px;border-radius:50%;border:2px solid #CBD5E1;background:#fff;display:grid;place-items:center;font:800 12px "Segoe UI";color:#475569;flex:none;z-index:1}
.stop.past .dot{background:#2563EB;border-color:#2563EB;color:#fff}.stop.next .dot{border-color:#2563EB;color:#2563EB;box-shadow:0 0 0 5px #DBEAFE}
.sl{display:flex;align-items:center;gap:8px}.sl small{font-weight:600}
.kids{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:6px}.kid{display:flex;gap:7px;align-items:center}.kid b{display:block;font-size:13px}.kid small{font-size:11.5px;font-weight:600}
.legend{position:absolute;left:16px;top:16px;background:#fff;border-radius:14px;padding:10px 14px;box-shadow:0 6px 20px rgba(15,23,42,.12);font-weight:600;display:grid;gap:4px}
.legend span{display:flex;align-items:center;gap:8px;font-size:13px}.legend i{width:14px;height:4px;border-radius:3px}
.zoom{position:absolute;right:16px;bottom:16px;display:grid;background:#fff;border-radius:12px;box-shadow:0 6px 20px rgba(15,23,42,.12)}.zoom span{width:38px;height:38px;display:grid;place-items:center;font-size:20px;font-weight:600}.zoom span+span{border-top:1px solid #EEE}`,
`<div class="head"><h1>Transport</h1><span class="sub">Wed 30 Dec · 3 routes · 21 children</span><button class="b">Routes & stops</button></div>
<div class="wrap">
 <div class="map">${streets(930, 790)}
  ${path('110,640 200,560 330,520 450,430', A)}${path('450,430 560,330 650,250 760,170', A, 1)}
  ${path('820,690 760,600 700,540', B)}${path('700,540 620,470 560,330', B, 1)}
  ${pin(110, 640, 1, A)}${pin(330, 520, 2, A)}${pin(560, 330, 3, A)}
  ${pin(820, 690, 1, B)}${pin(640, 480, 2, B)}
  ${pin(240, 200, 1, C)}${pin(420, 150, 2, C)}
  ${school(770, 160)}
  ${van(450, 430, A, 'Nerul – Seawoods · 12 s ago')}${van(700, 540, B, 'Belapur – Karave · 4 min ago ⚠')}
  <div class="legend"><b style="font-size:13.5px">2 vans out now</b><span><i style="background:${A}"></i>Nerul – Seawoods</span><span><i style="background:${B}"></i>Belapur – Karave</span><span><i style="background:${C}"></i>Kharghar (not out yet)</span></div>
  <div class="zoom"><span>+</span><span>−</span></div>
 </div>
 <div class="side">
  <div class="grp">Out now <span style="color:#0F172A">2</span></div>
  <div class="card open">
   <div class="r"><span class="bar" style="background:${A}"></span><div class="g"><div style="display:flex;gap:8px;align-items:center"><b style="font-size:15.5px">Nerul – Seawoods</b><span class="pill live" style="margin-left:auto">Live · 12 s ago</span></div><small>MH 43 AB 1234 · To school · started 7:35 by Sunita</small><div class="meter"><i style="width:45%"></i></div><small style="margin-top:5px"><b style="color:#0F172A">4 of 9</b> on the van · 1 not travelling</small></div></div>
   <div class="trip">
    ${stop(1, 'Nerul Sector 6', 'Pickup 7:40', kid('Aarav Shah', 'on') + kid('Diya Patel', 'on'), 'past')}
    ${stop(2, 'Nerul Sector 19', 'Pickup 7:50', kid('Kabir Sethi', 'on') + kid('Ira Kapoor', 'on') + kid('Neil Dsouza', 'abs'), 'past')}
    ${stop(3, 'Seawoods Sector 44', 'Pickup 8:00', kid('Meera Nair', 'wait') + kid('Rohan Iyer', 'wait') + kid('Sara Khan', 'wait') + kid('Tara Joshi', 'wait'), 'next')}
    <div style="display:flex;gap:10px;margin-top:4px"><button class="b" style="flex:1">📞 Call attendant</button><button class="b" style="flex:1">📞 Call driver</button></div>
   </div>
  </div>
  <div class="card"><div class="r"><span class="bar" style="background:${B}"></span><div class="g"><div style="display:flex;gap:8px;align-items:center"><b style="font-size:15.5px">Belapur – Karave</b><span class="pill warn" style="margin-left:auto">Phone stopped · 4 min</span></div><small>MH 43 CD 5678 · To school · started 7:30 by Ramesh</small><div class="meter"><i style="width:66%"></i></div><small style="margin-top:5px"><b style="color:#0F172A">4 of 6</b> on the van</small></div></div></div>
  <div class="grp" style="margin-top:4px">Not out yet <span style="color:#0F172A">1</span></div>
  <div class="card"><div class="r"><span class="bar" style="background:${C}"></span><div class="g"><b style="font-size:15.5px">Kharghar</b><small>MH 46 EF 9012 · first pickup 8:10 · 6 children</small></div><span class="pill wait">Not started</span></div></div>
  <div class="grp" style="margin-top:4px">Finished today <span style="color:#0F172A">0</span></div>
 </div>
</div>`);

// ── 2. First time: no routes yet ───────────────────────────────────────────
const empty = page(`
.hero{margin:0 40px;display:grid;grid-template-columns:1fr 1fr;border:1px solid #E8E8E8;border-radius:24px;overflow:hidden;height:600px}
.hero .txt{padding:56px 52px;display:flex;flex-direction:column;gap:22px}
.hero h2{font-size:30px;letter-spacing:-.03em;line-height:1.15}.hero p{color:#475569;font-size:15.5px}
.steps{display:grid;gap:16px}.step{display:flex;gap:14px;align-items:flex-start}.step i{width:34px;height:34px;border-radius:11px;background:#FFF9E0;border:1px solid #F4C400;display:grid;place-items:center;font:800 14px "Segoe UI";font-style:normal;flex:none}
.step b{display:block;font-size:15px}.hero .map{border-radius:0;border:0}
.note{margin:18px 40px 0;display:flex;gap:28px;color:#475569;font-size:14px}.note span{display:flex;gap:9px;align-items:center}`,
`<div class="head"><h1>Transport</h1><span class="sub"></span></div>
<div class="hero">
 <div class="txt">
  <h2>See every school van live,<br>and tell parents when it's near.</h2>
  <p>Add each van's route once. After that the attendant starts the trip on their phone, and parents follow it.</p>
  <div class="steps">
   <div class="step"><i>1</i><div><b>Name the van</b><small>Vehicle number, driver and attendant with their phone numbers</small></div></div>
   <div class="step"><i>2</i><div><b>Place its stops on the map</b><small>Click the map, or paste a location from Google Maps. Add pickup and drop times.</small></div></div>
   <div class="step"><i>3</i><div><b>Put each child at their stop</b><small>Their parents get the van's alerts from the first trip</small></div></div>
  </div>
  <div style="margin-top:auto;display:flex;gap:12px;align-items:center"><button class="b y" style="height:48px;font-size:15px;padding:0 26px">Add your first route</button></div>
 </div>
 <div class="map">${streets(700, 600)}${path('90,500 230,420 380,350 520,230 600,140', A)}${pin(90, 500, 1, A)}${pin(230, 420, 2, A)}${pin(380, 350, 3, A)}${school(600, 130)}${van(380, 350, A, 'Van is near stop 3')}</div>
</div>
<div class="note"><span>📱 Trips run from the staff app on the attendant's phone</span><span>🔔 Parents get: on the van · dropped · van about 5 min away</span></div>`);

// ── 3. Routes & stops: editing one route ───────────────────────────────────
const srow = (i, name, land, pu, dr, n) => `<div class="srow"><span class="grip">⋮⋮</span>${pin(0, 0, i, A).replace('position:absolute;left:0px;top:0px;transform:translate(-50%,-50%);', 'flex:none;')}<div class="g"><b>${name}</b><small>${land} · ${n} children</small></div><span class="t">${pu}</span><span class="t">${dr}</span><span class="x">⋯</span></div>`;
const setup = page(`
.wrap{display:grid;grid-template-columns:250px 520px 1fr;gap:20px;padding:0 40px;height:790px}
.list{display:grid;gap:8px;align-content:start}.li{padding:12px 14px;border:1px solid #E8E8E8;border-radius:14px}.li.on{border:2px solid #F4C400;background:#FFF9E0}.li b{display:block}
.ed{display:flex;flex-direction:column}.tabs{display:flex;gap:6px;padding:6px;background:#F3F4F6;border-radius:13px}.tabs span{flex:1;text-align:center;padding:8px;border-radius:9px;font-weight:650;color:#475569}.tabs .on{background:#fff;color:#0F172A;box-shadow:0 1px 3px rgba(0,0,0,.1)}
.th{display:flex;gap:12px;padding:16px 6px 6px;font:700 12px "Segoe UI";color:#64748B;text-transform:uppercase;letter-spacing:.05em}.th .g{padding-left:62px}.th span:not(.g){width:74px}
.srow{display:flex;align-items:center;gap:12px;padding:11px 6px;border-bottom:1px solid #F1F1F1}.grip{color:#CBD5E1;letter-spacing:-3px;font-weight:800}
.t{width:74px;border:1px solid #D5D9E0;border-radius:10px;padding:7px 9px;font-weight:600;text-align:center}.x{color:#94A3B8;font-weight:800;width:16px}
.add{margin-top:12px;border:1.5px dashed #CBD5E1;border-radius:14px;padding:14px;color:#475569;font-weight:600;display:flex;gap:10px;align-items:center}
.foot{margin-top:auto;display:flex;gap:10px;padding-top:16px;border-top:1px solid #F1F1F1}.foot .y{flex:1;height:46px}
.hint{position:absolute;left:50%;top:16px;transform:translateX(-50%);background:#0F172A;color:#fff;border-radius:12px;padding:9px 14px;font-weight:600;font-size:13px}
.ghost{position:absolute;left:640px;top:250px;transform:translate(-50%,-50%);width:26px;height:26px;border-radius:50%;border:3px dashed ${A};background:#ffffffcc}`,
`<div class="head"><h1>Routes & stops</h1><span class="sub">← Back to live board</span><button class="b y">+ New route</button></div>
<div class="wrap">
 <div class="list">
  <div class="li on"><b>Nerul – Seawoods</b><small>3 stops · 9 children</small></div>
  <div class="li"><b>Belapur – Karave</b><small>2 stops · 6 children</small></div>
  <div class="li"><b>Kharghar</b><small>2 stops · 6 children</small></div>
 </div>
 <div class="ed">
  <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:14px"><b style="font-size:20px">Nerul – Seawoods</b><small>MH 43 AB 1234</small></div>
  <div class="tabs"><span>Van & people</span><span class="on">Stops 3</span><span>Children 9</span></div>
  <div class="th"><span class="g">Stop</span><span>Pickup</span><span>Drop</span></div>
  ${srow(1, 'Nerul Sector 6', 'Near D-Mart', '7:40', '1:10', 2)}
  ${srow(2, 'Nerul Sector 19', 'Shiv temple gate', '7:50', '1:00', 3)}
  ${srow(3, 'Seawoods Sector 44', 'Opposite Grand Central', '8:00', '12:50', 4)}
  <div class="add"><span style="font-size:20px">＋</span><span>Add a stop: click the map, or paste a Google Maps location</span></div>
  <small style="margin-top:10px">Drag ⋮⋮ to change the order. Drop times run the other way, from school.</small>
  <div class="foot"><button class="b" style="height:46px">Cancel</button><button class="b y">Save route</button></div>
 </div>
 <div class="map">${streets(560, 790)}${path('70,640 200,520 380,420 470,180', A)}${pin(70, 640, 1, A)}${pin(200, 520, 2, A)}${pin(380, 420, 3, A)}${school(470, 170)}
  <div class="hint">Click the map to place stop 4</div></div>
</div>`);

fs.writeFileSync('board.html', board);
fs.writeFileSync('empty.html', empty);
fs.writeFileSync('setup.html', setup);
