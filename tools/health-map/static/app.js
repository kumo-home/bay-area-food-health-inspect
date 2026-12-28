'use strict';
const $ = id => document.getElementById(id);
const LABEL = { closure: '红牌/关停', conditional_pass: '黄牌/有条件通过', pass: '绿牌/通过', unknown: '无牌色结果' };
const SYMBOL = { closure: '✕', conditional_pass: '!', pass: '✓', unknown: '?' };
const state = { view: 'recent', counties: {}, recent: {}, mine: [], files: null, selected: null, run: 0, lookupRun: 0, detailRun: 0 };

// Insert external text using textContent.
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v; else if (k.startsWith('on')) node.addEventListener(k.slice(2), v); else node[k] = v;
  }
  node.append(...kids.filter(k => k !== null && k !== undefined && k !== ''));
  return node;
}
function link(url, text) {
  return /^https:\/\//.test(url || '') ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text) : null;
}
// Prefix estimates with ≈ and keep them separate from official scores.
function estimateText(e) { return `估算 ≈${e.score}${e.low !== e.high ? `（${e.low}–${e.high}）` : ''}`; }
function estimateLine(e) {
  if (!e) return null;
  if (e.score == null) return el('p', { class: 'hint' }, `无估算分：${e.reason}`);
  return el('p', { class: 'estimate' }, el('b', {}, estimateText(e)), ` 非官方。${e.basis === 'marked' ? '按记录里标明的严重违规，套用 Santa Clara 的扣分规则。' : '县里没标哪条严重，按违规类别和牌色推算。'}`);
}
async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'X-Health-Map': '1', 'Content-Type': 'application/json' }, body });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || '请求失败');
  return data;
}

// ---------- map ----------
const map = L.map('map', { zoomControl: false }).setView([37.55, -122.15], 10);
L.control.zoom({ position: 'topleft' }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
const layer = L.layerGroup().addTo(map);
const markers = new Map();

function pin(kind, text, past, done, guess) { return el('i', { class: `pin ${kind}${past ? ' past' : ''}${done ? ' done' : ''}${guess ? ' guess' : ''}` }, text); }

function rows() {
  if (state.view === 'recent') {
    const redOnly = $('red-only').checked, openOnly = $('open-only').checked;
    return Object.values(state.recent).flatMap(c => c.items || [])
      .filter(r => (!redOnly || r.worst === 'closure') && (!openOnly || !r.passed_on))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
      .map(r => ({ key: r.id, id: r.id, name: r.name, lat: r.lat, lng: r.lng, kind: r.result, score: r.score, link: r.link,
        county: r.county, sub: [r.address, r.city].filter(Boolean).join(', '),
        line: `${r.date} ${LABEL[r.result]}${r.score != null ? `，${r.score} 分` : ''}${r.count > 1 ? `，期间共 ${r.count} 次` : ''}${r.lat == null ? '（没有坐标，未上图）' : ''}`,
        extra: r.passed_on ? `✓ ${r.passed_on} 的检查已通过` : '', done: !!r.passed_on,
        approx: r.approx }));
  }
  const problems = $('mine-problems').checked;
  return state.mine.filter(p => !problems || (p.health && p.health.problems > 0)).map(p => {
    const h = p.health, ok = h && h.status === 'ok';
    let line = `去过 ${p.visits} 次`;
    if (ok) line = `${h.date} ${LABEL[h.result] || LABEL.unknown}${h.score != null ? `，${h.score} 分${h.score_date !== h.date ? `（${h.score_date}）` : ''}` : h.estimate ? `，${estimateText(h.estimate)}${h.estimate_date !== h.date ? `（${h.estimate_date}）` : ''}` : ''}`;
    else if (h) line = { skipped: h.note, not_found: '县里没有匹配的记录，不代表没有检查过', ambiguous: h.note, no_inspections: '公开数据里没有检查记录', unsupported_county: '这个地区还不支持', unknown_city: '认不出这个城市' }[h.status] || '暂时查不到，稍后再试';
    return { key: p.key, id: ok ? h.id : null, name: p.name, lat: p.lat, lng: p.lng, kind: ok && LABEL[h.result] ? h.result : 'unknown',
      score: ok ? h.score : null, pinScore: ok && h.score_date === h.date, guess: ok && h.score == null && h.estimate && h.estimate_date === h.date ? h.estimate.score : null, county: h ? h.county : '', sub: p.address, line, past: ok && h.result === 'pass' && h.problems > 0,
      extra: ok && h.problems ? `最近 ${h.checked} 次检查里有 ${h.problems} 次黄/红牌` : '', note: ok ? h.note : '', link: h ? h.link : '', health: h };
  });
}

function render(fit) {
  const data = rows();
  layer.clearLayers(); markers.clear();
  const list = $('list'); list.replaceChildren();
  const seen = new Map();
  for (const r of data) {
    // Show older scores with their date in the text only. Keep them off the latest inspection marker.
    const text = r.score != null && r.pinScore !== false ? String(Math.round(r.score)) : r.guess != null ? `≈${r.guess}` : SYMBOL[r.kind];
    const item = el('li', { tabIndex: 0, onclick: () => select(r, true), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(r, true); } } },
      pin(r.kind, text, r.past, r.done, r.guess != null),
      el('div', {}, el('strong', {}, r.name), el('span', {}, r.line), r.extra ? el('span', {}, r.extra) : null, r.note ? el('span', {}, `⚠ ${r.note}`) : null, el('span', {}, r.sub)));
    item.dataset.key = r.key;
    list.append(item);
    if (r.lat == null || r.lng == null) continue;
    // Offset coincident markers so each restaurant in a mall can be selected.
    const spot = `${r.lat.toFixed(4)},${r.lng.toFixed(4)}`, n = seen.get(spot) || 0; seen.set(spot, n + 1);
    const angle = n * 2.4, d = n ? 0.00016 * Math.sqrt(n) : 0;
    const m = L.marker([r.lat + d * Math.sin(angle), r.lng + d * Math.cos(angle)], {
      icon: L.divIcon({ className: '', html: pin(r.kind, text, r.past, r.done, r.guess != null), iconSize: [26, 26], iconAnchor: [13, 13] }),
      title: r.name, alt: `${r.name}，${LABEL[r.kind]}`, zIndexOffset: r.done ? -1000 : { closure: 3000, conditional_pass: 2000, pass: 1000 }[r.kind] || 0,
    }).on('click', () => select(r, false)).addTo(layer);
    markers.set(r.key, m);
  }
  if (!data.length) list.append(el('li', { class: 'empty' }, emptyText()));
  if (fit && markers.size) map.fitBounds(L.featureGroup([...markers.values()]).getBounds().pad(0.15), { maxZoom: 14 });
  highlight();
}
function emptyText() {
  if (state.view === 'mine') return state.mine.length ? '没有符合条件的店。' : '还没有导入时间线。';
  return Object.values(state.recent).some(c => c.status === 'loading') ? '正在查询各县官方数据…' : '这段时间没有列出黄牌或红牌。请看上面各县的数据状态，有的县数据停更。';
}
function highlight() {
  document.querySelectorAll('#list li').forEach(li => li.classList.toggle('on', li.dataset.key === state.selected));
  markers.forEach((m, k) => m.getElement() && m.getElement().classList.toggle('on', k === state.selected));
}

// ---------- detail ----------
async function select(r, fly) {
  state.selected = r.key; highlight();
  if (fly && r.lat != null) map.setView([r.lat, r.lng], Math.max(map.getZoom(), 14));
  if (!fly) { const li = [...document.querySelectorAll('#list li')].find(x => x.dataset.key === r.key); if (li) li.scrollIntoView({ block: 'nearest' }); }
  const box = $('detail'), run = ++state.detailRun;
  const county = state.counties[r.county];
  const head = [el('button', { ariaLabel: '关闭', onclick: () => { box.hidden = true; state.selected = null; state.detailRun++; highlight(); } }, '✕'),
    el('h2', {}, r.name), el('p', { class: 'hint' }, `${r.sub}${county ? ` · ${county.name}` : ''}${r.approx ? ' · 位置按地址估算' : ''}`)];
  box.hidden = false; box.scrollTop = 0;
  if (!r.id) {
    box.replaceChildren(...head, el('p', {}, r.line), link(r.link, '打开官方查询页') || '');
    return;
  }
  box.replaceChildren(...head, el('p', {}, '正在读取检查记录…'));
  let d;
  try { d = await api(`/api/health?id=${encodeURIComponent(r.id)}`); }
  catch (e) { if (run === state.detailRun) box.replaceChildren(...head, el('p', {}, `读取失败：${e.message}`), link(r.link, '打开官方页面') || ''); return; }
  if (run !== state.detailRun) return;
  const parts = [...head];
  const official = d.restaurant && d.restaurant.name;
  if (official && official !== r.name) parts.push(el('p', {}, `官方登记名：${official}（${d.restaurant.address || ''}）`));
  if (r.note) parts.push(el('p', {}, `⚠ ${r.note}`));
  if (county) parts.push(el('p', { class: 'hint' }, county.note));
  if (!d.inspections.length) parts.push(el('p', {}, d.message ? '官方来源暂时没有返回检查记录，请到官方页面核对。' : '没有检查记录。'));
  for (const i of d.inspections) {
    const kind = LABEL[i.result] ? i.result : 'unknown';
    const v = i.violations;
    parts.push(el('section', { class: 'insp' },
      el('h3', {}, pin(kind, SYMBOL[kind]), `${i.date || '日期不明'} ${LABEL[kind]}${i.score != null ? `，${i.score} 分` : ''}`),
      i.type ? el('p', { class: 'hint' }, i.type) : null,
      estimateLine(i.estimate),
      v === null ? el('p', { class: 'hint' }, '违规明细暂时读不到') : v.length ? el('ul', {}, ...v.map(x => el('li', {},
        x.critical === true ? el('span', { class: 'major' }, '严重 ') : null, x.description || x.code || '未写明', !x.comment ? null : x.comment.length <= 160 ? el('q', {}, x.comment) : el('details', {}, el('summary', {}, '现场记录'), el('q', {}, x.comment))))) : el('p', { class: 'hint' }, '没有列出违规'),
      i.comment ? el('details', {}, el('summary', {}, '检查员备注'), el('p', { class: 'comment' }, i.comment)) : null,
      link(i.report_url, '官方报告 PDF')));
  }
  const other = (d.source_links || []).filter(s => s.kind !== 'official_pdf');
  for (const s of other) parts.push(el('p', {}, link(s.url, { facility_page: '官方门店页（全部检查）', records_table: '官方检查明细表', portal_search: '到官方门户查这家店' }[s.kind] || '官方查询页') || ''));
  parts.push(el('p', { class: 'hint' }, '检查记录只反映当时的情况，不代表现在的状况。'));
  box.replaceChildren(...parts);
}

// ---------- view 1 ----------
async function loadRecent() {
  const run = ++state.run, days = $('days').value;
  const targets = Object.values(state.counties).filter(c => c.recent);
  state.recent = Object.fromEntries(targets.map(c => [c.id, { status: 'loading', items: [] }]));
  countyStatus(); render();
  await Promise.all(targets.map(async c => {
    let out;
    try { out = await api(`/api/recent?county=${c.id}&days=${days}`); } catch (e) { out = { status: 'error', message: e.message, items: [] }; }
    if (run !== state.run) return;
    state.recent[c.id] = out; countyStatus();
    if (state.view === 'recent') render();
  }));
  if (run === state.run && state.view === 'recent') render(true);
}
function countyStatus() {
  $('county-status').replaceChildren(...Object.values(state.counties).map(c => {
    const r = state.recent[c.id]; let text, cls = '', more = '';
    if (!c.recent) text = '只能单店查';
    else if (r.status === 'loading') text = '查询中…';
    else if (r.status !== 'ok') { text = '没连上'; cls = 'err'; more = '官方来源这次没有返回数据，名单里缺这个县。'; }
    else if (!r.items.length && r.latest_inspection_date && r.latest_inspection_date < r.since) {
      text = `停更于 ${r.latest_inspection_date}`; cls = 'warn'; more = '这段时间没有公开数据，不等于没有问题。';
    } else { text = `${r.items.length} 家${r.truncated ? '（没列全）' : ''}`; if (r.later_checked === false) more = '这次没查到后续检查，已通过的店可能没有标出来。'; }
    return el('li', {}, el('details', {}, el('summary', {}, c.name, el('b', { class: cls }, text)), more ? el('p', {}, more) : null, el('p', {}, c.note), c.portal ? el('p', {}, link(c.portal, '官方查询页')) : null));
  }));
}

// ---------- view 2 ----------
async function readFiles(files) {
  const texts = await Promise.all([...files].map(f => f.text()));
  if (texts.length === 1) return texts[0];
  // Merge the monthly files from legacy Takeout exports.
  const all = texts.map(t => JSON.parse(t));
  if (!all.every(d => d && Array.isArray(d.timelineObjects))) throw new Error('一次选多个文件只支持旧版 Takeout 的月份文件。');
  return JSON.stringify({ timelineObjects: all.flatMap(d => d.timelineObjects) });
}
async function importTimeline(resolve) {
  $('mine-status').textContent = resolve ? '正在查店名…' : '正在本机解析…';
  try {
    const q = new URLSearchParams({ min_minutes: $('min-minutes').value || '0', near_work: $('near-work').value || '0', resolve: resolve ? '1' : '0' });
    showMine(await api(`/api/timeline?${q}`, state.files));
  } catch (e) { $('mine-status').textContent = `导入失败：${e.message}`; }
}
function showMine(out) {
  state.lookupRun++;
  const old = new Map(state.mine.map(p => [p.key, p.health]));
  state.mine = out.places.map(p => ({ ...p, health: old.get(p.key) }));
  $('mine-status').textContent = `找到 ${out.places.length} 家餐厅。${out.resolve_errors ? 'Google 返回了错误，剩下的没有查完。' : ''}`;
  $('resolve-box').hidden = !out.unresolved;
  $('resolve-text').textContent = `还有 ${out.unresolved} 个地点没有店名，不知道是不是餐厅。${out.has_key ? '点下面会把这些地点的 place ID 发给 Google Places，并占用你的 API 额度。' : '要查店名，请先在 .env 里填 GOOGLE_MAPS_API_KEY。'}`;
  $('resolve').hidden = !out.has_key;
  $('lookup-box').hidden = !out.places.length; $('lookup').hidden = false; $('stop').hidden = true;
  $('problem-filter').hidden = !state.mine.some(p => p.health);
  render(true);
}
async function lookupAll() {
  const run = ++state.lookupRun;
  const todo = state.mine.filter(p => !p.health || !['ok', 'skipped', 'not_found', 'ambiguous', 'no_inspections', 'unsupported_county', 'unknown_city'].includes(p.health.status));
  const total = todo.length; let done = 0;
  $('lookup').hidden = true; $('stop').hidden = false; $('problem-filter').hidden = false;
  const worker = async () => {
    for (let p; run === state.lookupRun && (p = todo.shift());) {
      let h;
      try { h = await api('/api/lookup', JSON.stringify({ name: p.name, city: p.city, street: p.street })); } catch (e) { h = { status: 'error' }; }
      if (run !== state.lookupRun) return;
      p.health = h; done++;
      $('mine-status').textContent = `已查 ${done} / ${total} 家`;
      if (state.view === 'mine') render();
    }
  };
  await Promise.all([worker(), worker()]);
  if (run !== state.lookupRun) return;
  const bad = state.mine.filter(p => p.health && p.health.problems > 0).length;
  const failed = state.mine.filter(p => p.health && ['error', 'source_unavailable'].includes(p.health.status)).length;
  $('mine-status').textContent = `查完了。${bad} 家在最近几次检查里拿过黄/红牌${failed ? `，${failed} 家没查成，可以再点一次` : ''}。`;
  $('lookup').hidden = !failed; $('stop').hidden = true;
}

function show(view) {
  state.view = view; state.selected = null; state.detailRun++; $('detail').hidden = true;
  $('tab-recent').ariaSelected = String(view === 'recent'); $('tab-mine').ariaSelected = String(view === 'mine');
  $('controls-recent').hidden = view !== 'recent'; $('controls-mine').hidden = view !== 'mine';
  render(true);
}
$('tab-recent').onclick = () => show('recent');
$('tab-mine').onclick = () => show('mine');
$('days').onchange = loadRecent;
$('red-only').onchange = $('open-only').onchange = () => render();
$('mine-problems').onchange = () => render();
$('file').onchange = async e => {
  if (!e.target.files.length) return;
  try { state.files = await readFiles(e.target.files); await importTimeline(false); }
  catch (err) { $('mine-status').textContent = `导入失败：${err.message}`; }
  e.target.value = '';
};
$('use-csv').onclick = async () => { try { showMine(await api('/api/visited')); } catch (e) { $('mine-status').textContent = e.message; } };
$('resolve').onclick = () => importTimeline(true);
$('lookup').onclick = lookupAll;
$('stop').onclick = () => { state.lookupRun++; $('stop').hidden = true; $('lookup').hidden = false; $('mine-status').textContent += '，已停止。'; };

(async () => {
  const meta = await api('/api/meta');
  state.counties = Object.fromEntries(meta.counties.map(c => [c.id, c]));
  $('demo-flag').hidden = !meta.demo;
  $('use-csv').hidden = !(meta.demo || meta.local_csv);
  if (meta.demo) $('use-csv').textContent = '载入演示用的足迹';
  loadRecent();
})();
