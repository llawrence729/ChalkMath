// CalcBoard drawing engine + floating calculator.
// Drawings are kept as a list of operations (strokes, shapes, text, clears) in CSS pixels, so the board can be
// redrawn crisply after a resize, and undo/redo is just moving operations between two stacks.
(function () {
  'use strict';
  var board = document.getElementById('board'), cv = document.getElementById('cb-canvas');
  if (!board || !cv) return;
  var ctx = cv.getContext('2d');
  var base = document.createElement('canvas'), bctx = base.getContext('2d');
  var ops = [], redo = [], cur = null, W = 0, H = 0, dpr = 1;
  var state = { tool: 'pen', size: 2, color: 0, theme: 'green', paper: 'none' };
  var PALETTES = {
    dark: ['#f4f1e6', '#f6d55c', '#f19bb5', '#8fc9f2', '#9be08f', '#f4a261'],
    light: ['#22303a', '#d9573f', '#2563eb', '#15803d', '#7c3aed', '#ea7a10']
  };
  var NAMES = ['White chalk', 'Yellow', 'Pink', 'Blue', 'Green', 'Orange'], NAMES_L = ['Black marker', 'Red', 'Blue', 'Green', 'Purple', 'Orange'];
  var SIZES = { 1: 3, 2: 6, 3: 12 }, TEXT = { 1: 24, 2: 34, 3: 52 };
  var BG = { green: '#2e5641', black: '#23272b', white: '#fbfbf8' };
  function pal() { return state.theme === 'white' ? PALETTES.light : PALETTES.dark; }
  function store(k, v) { try { localStorage.setItem('cb_' + k, v); } catch (e) {} }
  function load(k) { try { return localStorage.getItem('cb_' + k); } catch (e) { return null; } }

  // ---- sizing ----
  function resize() {
    // The canvas fills the inside of the board (its border excluded), so nothing drawn near an edge is hidden under the border.
    W = Math.max(1, board.clientWidth); H = Math.max(1, board.clientHeight); dpr = Math.min(window.devicePixelRatio || 1, 2);
    [cv, base].forEach(function (c) { c.width = W * dpr; c.height = H * dpr; });
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    renderBase(); paint();
  }

  // ---- rendering ----
  function strokePath(c, pts) {
    c.beginPath();
    if (pts.length === 1) { c.moveTo(pts[0][0], pts[0][1]); c.lineTo(pts[0][0] + 0.01, pts[0][1]); return; }
    c.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length - 1; i++) { var mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2; c.quadraticCurveTo(pts[i][0], pts[i][1], mx, my); }
    var l = pts[pts.length - 1]; c.lineTo(l[0], l[1]);
  }
  function drawOp(c, o) {
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    if (o.t === 'eraser') { c.globalCompositeOperation = 'destination-out'; c.strokeStyle = '#000'; c.lineWidth = o.w; strokePath(c, o.p); c.stroke(); }
    else if (o.t === 'pen') { c.strokeStyle = o.c; c.globalAlpha = 0.95; c.lineWidth = o.w; strokePath(c, o.p); c.stroke(); }
    else if (o.t === 'marker') { c.strokeStyle = o.c; c.globalAlpha = 0.35; c.lineWidth = o.w; c.lineCap = 'square'; strokePath(c, o.p); c.stroke(); }
    else if (o.t === 'text') { c.fillStyle = o.c; c.font = o.s + "px 'Patrick Hand', 'Comic Sans MS', cursive"; c.textBaseline = 'top'; c.fillText(o.x0, o.x, o.y); }
    else {
      c.strokeStyle = o.c; c.lineWidth = o.w; c.globalAlpha = 0.95;
      var x1 = o.a[0], y1 = o.a[1], x2 = o.b[0], y2 = o.b[1];
      c.beginPath();
      if (o.t === 'line' || o.t === 'arrow') { c.moveTo(x1, y1); c.lineTo(x2, y2); }
      else if (o.t === 'rect') c.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      else if (o.t === 'circle') c.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, Math.PI * 2);
      c.stroke();
      if (o.t === 'arrow') { var a = Math.atan2(y2 - y1, x2 - x1), h = Math.max(12, o.w * 3); c.beginPath(); c.moveTo(x2, y2); c.lineTo(x2 - h * Math.cos(a - 0.45), y2 - h * Math.sin(a - 0.45)); c.moveTo(x2, y2); c.lineTo(x2 - h * Math.cos(a + 0.45), y2 - h * Math.sin(a + 0.45)); c.stroke(); }
    }
    c.restore();
  }
  function renderBase() {
    bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, base.width, base.height); bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var start = 0; for (var i = ops.length - 1; i >= 0; i--) if (ops[i].t === 'clear') { start = i + 1; break; }
    for (var j = start; j < ops.length; j++) drawOp(bctx, ops[j]);
  }
  function paint() {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(base, 0, 0);
    if (cur) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawOp(ctx, cur); }
    hint.style.display = (ops.length || cur) ? 'none' : '';
    undoBtn.disabled = !ops.length; redoBtn.disabled = !redo.length;
  }
  function commit(o) { ops.push(o); redo = []; drawOp(bctx, o); paint(); }

  // ---- pointer drawing ----
  var hint = document.getElementById('board-hint'), undoBtn = document.getElementById('cb-undo'), redoBtn = document.getElementById('cb-redo');
  function pos(e) { var r = cv.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * 10) / 10, Math.round((e.clientY - r.top) * 10) / 10]; }
  function colour() { return pal()[state.color]; }
  cv.addEventListener('pointerdown', function (e) {
    if (e.button !== undefined && e.button > 0) return;
    closePop();
    var p = pos(e), t = state.tool;
    if (t === 'text') { startText(p); e.preventDefault(); return; }
    cv.setPointerCapture(e.pointerId);
    var w = SIZES[state.size];
    if (t === 'pen') cur = { t: 'pen', c: colour(), w: w, p: [p] };
    else if (t === 'marker') cur = { t: 'marker', c: colour(), w: w * 3, p: [p] };
    else if (t === 'eraser') cur = { t: 'eraser', w: w * 4, p: [p] };
    else cur = { t: t, c: colour(), w: Math.max(2, w * 0.6), a: p, b: p };
    paint(); e.preventDefault();
  });
  cv.addEventListener('pointermove', function (e) {
    if (!cur) return;
    var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    if (cur.p) evs.forEach(function (ev) { var p = pos(ev), l = cur.p[cur.p.length - 1]; if (Math.abs(p[0] - l[0]) + Math.abs(p[1] - l[1]) > 0.8) cur.p.push(p); });
    else { var b = pos(e); if (e.shiftKey && (cur.t === 'rect' || cur.t === 'circle')) { var s = Math.max(Math.abs(b[0] - cur.a[0]), Math.abs(b[1] - cur.a[1])); b = [cur.a[0] + s * Math.sign(b[0] - cur.a[0] || 1), cur.a[1] + s * Math.sign(b[1] - cur.a[1] || 1)]; } cur.b = b; }
    paint();
  });
  function end() { if (!cur) return; var o = cur; cur = null; if (o.p || Math.abs(o.a[0] - o.b[0]) + Math.abs(o.a[1] - o.b[1]) > 3) commit(o); else paint(); }
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end); cv.addEventListener('lostpointercapture', end);

  // ---- text tool ----
  var tin = document.getElementById('cb-text'), tpos = null;
  function startText(p) {
    if (!tin.hidden && tin.value.trim()) finishText();
    tpos = p; tin.hidden = false; tin.value = '';
    tin.style.left = Math.min(p[0], W - 220) + 'px'; tin.style.top = Math.min(p[1], H - 50) + 'px';
    tin.style.fontSize = TEXT[state.size] + 'px'; tin.style.color = colour();
    tin.focus(); setTimeout(function () { if (document.activeElement !== tin && !tin.hidden) tin.focus(); }, 30);
  }
  function finishText() {
    var v = tin.value.trim(); tin.hidden = true;
    if (v && tpos) commit({ t: 'text', c: colour(), s: TEXT[state.size], x: tpos[0], y: tpos[1] + 4, x0: v });
    tin.value = ''; tpos = null;
  }
  tin.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); finishText(); } else if (e.key === 'Escape') { tin.value = ''; finishText(); } e.stopPropagation(); });
  tin.addEventListener('blur', function () { setTimeout(finishText, 0); });

  // ---- toolbar ----
  var tools = [].slice.call(document.querySelectorAll('.tool')), sizes = [].slice.call(document.querySelectorAll('.size'));
  function setTool(t) { state.tool = t; tools.forEach(function (b) { var on = b.getAttribute('data-tool') === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); board.setAttribute('data-tool', t); }
  tools.forEach(function (b) { b.addEventListener('click', function () { setTool(b.getAttribute('data-tool')); }); });
  sizes.forEach(function (b) { b.addEventListener('click', function () { state.size = +b.getAttribute('data-size'); sizes.forEach(function (x) { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); }); });
  var sw = document.getElementById('swatches');
  function buildSwatches() {
    var names = state.theme === 'white' ? NAMES_L : NAMES;
    sw.innerHTML = pal().map(function (c, i) { return '<button class="swatch' + (i === state.color ? ' on' : '') + '" data-i="' + i + '" style="--c:' + c + '" title="' + names[i] + '" aria-label="' + names[i] + '" aria-pressed="' + (i === state.color) + '"></button>'; }).join('');
  }
  sw.addEventListener('click', function (e) { var b = e.target.closest('.swatch'); if (!b) return; state.color = +b.getAttribute('data-i'); buildSwatches(); if (state.tool === 'eraser') setTool('pen'); });
  undoBtn.addEventListener('click', function () { if (!ops.length) return; redo.push(ops.pop()); renderBase(); paint(); });
  redoBtn.addEventListener('click', function () { if (!redo.length) return; ops.push(redo.pop()); renderBase(); paint(); });
  document.getElementById('cb-clear').addEventListener('click', function () { if (!ops.length || ops[ops.length - 1].t === 'clear') return; if (ops.length > 3 && !confirm('Clear the whole board? You can still undo this.')) return; commit({ t: 'clear' }); renderBase(); paint(); });

  // Board theme + paper
  var bgBtn = document.getElementById('cb-bg-btn'), bgPop = document.getElementById('cb-bg-pop');
  function closePop() { bgPop.classList.remove('open'); bgBtn.setAttribute('aria-expanded', 'false'); }
  bgBtn.addEventListener('click', function (e) {
    e.stopPropagation(); var o = !bgPop.classList.contains('open'); bgPop.classList.toggle('open', o); bgBtn.setAttribute('aria-expanded', o);
    if (o) { var r = bgBtn.getBoundingClientRect(), w = bgPop.offsetWidth, h = bgPop.offsetHeight; bgPop.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8)) + 'px'; bgPop.style.top = Math.max(8, r.top - h - 8) + 'px'; }
  });
  window.addEventListener('scroll', closePop, { passive: true });
  document.addEventListener('click', function (e) { if (!e.target.closest('.pop-wrap')) closePop(); });
  function setTheme(t) { var wasLight = state.theme === 'white'; state.theme = t; board.className = board.className.replace(/theme-\w+/, 'theme-' + t); markPop('data-theme', t); if (wasLight !== (t === 'white')) buildSwatches(); store('theme', t); }
  function setPaper(p) { state.paper = p; board.className = board.className.replace(/paper-\w+/, 'paper-' + p); markPop('data-paper', p); store('paper', p); }
  function markPop(attr, v) { bgPop.querySelectorAll('[' + attr + ']').forEach(function (b) { b.classList.toggle('on', b.getAttribute(attr) === v); }); }
  bgPop.addEventListener('click', function (e) { var b = e.target.closest('button'); if (!b) return; if (b.hasAttribute('data-theme')) setTheme(b.getAttribute('data-theme')); else setPaper(b.getAttribute('data-paper')); });

  // Save as PNG (board colour + paper + drawing)
  document.getElementById('cb-save').addEventListener('click', function () {
    var out = document.createElement('canvas'); out.width = cv.width; out.height = cv.height; var o = out.getContext('2d');
    o.fillStyle = BG[state.theme]; o.fillRect(0, 0, out.width, out.height);
    if (state.paper !== 'none') {
      o.strokeStyle = state.theme === 'white' ? 'rgba(37,99,235,.18)' : 'rgba(255,255,255,.13)'; o.lineWidth = dpr;
      var g = 32 * dpr; for (var y = g; y < out.height; y += g) { o.beginPath(); o.moveTo(0, y); o.lineTo(out.width, y); o.stroke(); }
      if (state.paper === 'grid') for (var x = g; x < out.width; x += g) { o.beginPath(); o.moveTo(x, 0); o.lineTo(x, out.height); o.stroke(); }
    }
    o.drawImage(cv, 0, 0);
    var a = document.createElement('a'); a.download = 'calcboard-' + new Date().toISOString().slice(0, 10) + '.png'; a.href = out.toDataURL('image/png'); document.body.appendChild(a); a.click(); a.remove();
  });

  // Full screen (the whole stage, so the calculator comes along)
  var stage = document.getElementById('stage'), fullBtn = document.getElementById('cb-full');
  fullBtn.addEventListener('click', function () {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    var el = stage; (el.requestFullscreen || el.webkitRequestFullscreen || function () {}).call(el);
  });
  document.addEventListener('fullscreenchange', function () { fullBtn.querySelector('i').className = document.fullscreenElement ? 'fa-solid fa-compress' : 'fa-solid fa-expand'; setTimeout(resize, 60); keepCalcInside(); });

  // Keyboard shortcuts (letters only, digits belong to the calculator)
  var KEYS = { p: 'pen', h: 'marker', e: 'eraser', t: 'text', l: 'line', a: 'arrow', r: 'rect', c: 'circle' };
  document.addEventListener('keydown', function (e) {
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    var ov = document.getElementById('vault-overlay'); if (ov && ov.classList.contains('open')) return;
    var k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); (e.shiftKey ? redoBtn : undoBtn).click(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redoBtn.click(); return; }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && KEYS[k]) setTool(KEYS[k]);
  });

  // ---- floating calculator ----
  var fc = document.getElementById('float-calc'), handle = document.getElementById('fc-handle'), fab = document.getElementById('calc-fab'), minBtn = document.getElementById('fc-min');
  function place(x, y) {
    var r = stage.getBoundingClientRect(), w = fc.offsetWidth, h = fc.offsetHeight;
    x = Math.max(6, Math.min(x, r.width - w - 6)); y = Math.max(6, Math.min(y, r.height - h - 6));
    fc.style.left = x + 'px'; fc.style.top = y + 'px'; return [x, y];
  }
  function keepCalcInside() { if (fc.hidden) return; place(parseFloat(fc.style.left) || 0, parseFloat(fc.style.top) || 0); }
  var drag = null;
  handle.addEventListener('pointerdown', function (e) { if (e.target.closest('.fc-min')) return; drag = [e.clientX - fc.offsetLeft, e.clientY - fc.offsetTop]; handle.setPointerCapture(e.pointerId); fc.classList.add('dragging'); e.preventDefault(); });
  handle.addEventListener('pointermove', function (e) { if (drag) place(e.clientX - drag[0], e.clientY - drag[1]); });
  function dragEnd() { if (!drag) return; drag = null; fc.classList.remove('dragging'); store('calc', fc.style.left + ',' + fc.style.top); }
  handle.addEventListener('pointerup', dragEnd); handle.addEventListener('pointercancel', dragEnd);
  function showCalc(show) {
    fc.hidden = !show; fab.hidden = show; window.cbCalcHidden = !show; store('calcOpen', show ? '1' : '0');
    if (show) { var s = (load('calc') || '').split(','); if (s.length === 2 && parseFloat(s[0]) >= 0) place(parseFloat(s[0]), parseFloat(s[1])); else defaultSpot(); }
  }
  function defaultSpot() { var r = stage.getBoundingClientRect(); place(r.width - fc.offsetWidth - 22, 22); }
  minBtn.addEventListener('click', function () { showCalc(false); });
  fab.addEventListener('click', function () { showCalc(true); });

  // The vault lives outside the stage, so leave board full screen when it opens.
  var vo = document.getElementById('vault-overlay');
  if (vo && window.MutationObserver) new MutationObserver(function () { if (vo.classList.contains('open') && document.fullscreenElement === stage) document.exitFullscreen(); }).observe(vo, { attributes: true, attributeFilter: ['class'] });

  // ---- start ----
  var t0 = load('theme'), p0 = load('paper');
  if (t0 && BG[t0]) setTheme(t0); if (p0 && /^(none|lines|grid)$/.test(p0)) setPaper(p0);
  buildSwatches(); setTool('pen');
  resize();
  var open = load('calcOpen'); showCalc(open ? open === '1' : window.innerWidth >= 760);
  var rt = null; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { resize(); keepCalcInside(); }, 80); });
  if (document.fonts && document.fonts.load) document.fonts.load("30px 'Patrick Hand'").then(function () { renderBase(); paint(); }, function () {});
})();
