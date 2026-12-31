'use strict';
const COLS = ['members', 'clients', 'tasks', 'stock', 'ledger', 'recipes', 'radio', 'meta'];
const DAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const QUAL = ['Trash', 'Poor', 'Standard', 'Premium', 'Heavenly'];
const STATUS = ['Pas débloqué', 'Échantillon donné', 'Débloqué', 'Fidèle'];
const GRADES = ['Parrain', 'Associé', 'Chimiste', 'Cultivateur', 'Vendeur', 'Logistique'];
const REGIONS = [['Northtown', '#2e7d4f', 'ouvert dès le début'], ['Westville', '#7a5aa8', 'rang Hoodlum I'], ['Downtown', '#b5651d', 'cartel Westville ≤ 30 %'],
  ['Docks', '#1f6f8b', 'cartel Downtown ≤ 30 %'], ['Suburbia', '#a33d5e', 'cartel Docks ≤ 30 %'], ['Uptown', '#8c7a1f', 'cartel Suburbia ≤ 30 %']];

let D, ME = store('pdq-me') || '', db = null, mode = 'loading';
const state = Object.fromEntries(COLS.map(c => [c, {}]));
const ui = { region: '', status: '', who: '', q: '', base: 'OG Kush', seq: [], want: [], found: null, all: false, hour: 720, only: false, zoom: 1, help: '' };

function store(k, v) {
  try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; }
}
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let FXRE;
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>').replace(/★ (Trash|Poor|Standard|Premium|Heavenly)/g, (m, q) => `<b class="q${QUAL.indexOf(q)}">${m}</b>`);
const fxColor = n => (D.mix.effects.find(e => e.n === n) || {}).c || '#e9f1ea';
const fx = (n, mark) => `<span class="fx" style="color:${fxColor(n)}">${mark ? '✔ ' : ''}${esc(n)}</span>`;
const hm = m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}h${String(m % 60).padStart(2, '0')}`;
const money = n => (n < 0 ? '-' : '') + '$' + Math.abs(Math.round(n)).toLocaleString('fr-FR');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const list = c => Object.entries(state[c]).map(([id, v]) => ({ id, ...v }));
const person = id => D.people.find(p => p.id === id);
const customers = () => D.people.filter(p => p.kind === 'customer');
const unlocked = id => (info(id).status || 0) >= 2;
const game = () => state.meta.game || {};
const memberName = id => (CREW[id] || {}).name || (person(id) || {}).name || '';
const face = (p, size) => p.face ? `<img ${size ? 'class="face"' : ''} src="${p.face}" alt="" loading="lazy">` : `<span class="ph">${esc(p.name.split(' ').map(w => w[0]).slice(0, 2).join(''))}</span>`;
const opts = (arr, cur, empty) => (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') + arr.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`).join('');

function toast(t) {
  const el = $('#toast'); el.textContent = t; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3500);
}

/* server */
let CODE = store('pdq-code') || '', version = null, writes = 0, pending = 0, hourSet = false;
const queues = {};
const api = (method, body, query = '') => fetch('api/state' + query, { method, headers: { 'x-code': CODE, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
function localSave() { store('pdq-data', JSON.stringify(state)); }
function write(col, id, value) {
  if (mode === 'loading') { toast('Connexion en cours, réessaie dans 2 secondes'); return false; }
  if (value === null) delete state[col][id]; else state[col][id] = value;
  if (mode === 'local') { localSave(); render(); return true; }
  writes++; pending++;
  const path = `${col}/${id}`;
  queues[path] = (queues[path] || Promise.resolve()).then(() => api('POST', { col, id, value }))
    .then(r => { if (!r.ok) throw new Error(r.status); })
    .catch(() => { toast('Pas enregistré, réessaie'); })
    .finally(() => { pending--; version = null; });
  render();
  return true;
}
function patch(col, id, fields) { return write(col, id, { ...(state[col][id] || {}), ...fields }); }
function setMode(m) {
  mode = m;
  const el = $('#sync');
  el.textContent = { db: '● en direct', local: 'solo (pas partagé)', offline: 'hors ligne…', loading: 'connexion…' }[m];
  el.className = 'pill ' + (m === 'db' ? 's2' : m === 'loading' ? 's0' : 's1');
}
function localMode() {
  try { const saved = JSON.parse(store('pdq-data') || '{}'); COLS.forEach(c => Object.assign(state[c], saved[c] || {})); } catch (e) { /* corrupted save: start empty */ }
  setMode('local'); gate();
}
async function pull() {
  const before = writes;
  const r = await api('GET', null, version === null ? '' : '?v=' + version);
  if (r.status === 401) { CODE = ''; store('pdq-code', ''); gate('Code refusé'); return false; }
  if (r.status === 503) { localMode(); return false; }
  if (!r.ok) throw new Error(r.status);
  const d = await r.json();
  if (mode !== 'db') setMode('db');
  if (d.same || before !== writes || pending) return true;
  version = d.v;
  COLS.forEach(c => { state[c] = d.data[c] || {}; });
  const save = state.meta.save;
  if (save && !hourSet) { ui.hour = Math.floor(save.time / 30) * 30; hourSet = true; }
  render();
  return true;
}
let timer;
async function connect() {
  clearTimeout(timer);
  if (mode === 'local' || !CODE) return;
  let go = true;
  try { if (!document.hidden) go = await pull(); } catch (e) { setMode('offline'); }
  if (go) timer = setTimeout(connect, 4000);
}
function gate(error) {
  const el = $('#gate');
  const need = mode !== 'local' && !CODE ? 'code' : !CREW[ME] ? 'who' : '';
  el.hidden = !need;
  if (!need) return render();
  el.innerHTML = `<div class="panel"><img src="logo.svg" alt="" width="110" height="110"><h1>PHARMA DU QUARTIER</h1>${need === 'code'
    ? `<form data-gate="code"><input name="code" type="password" placeholder="Code de l'organisation" required><button class="primary">Entrer</button></form><p class="bad">${esc(error || '')}</p>`
    : `<p>T'es qui ?</p><div class="row">${Object.entries(CREW).map(([id, m]) => `<button class="primary big" data-who="${id}">${m.name}</button>`).join('')}</div>`}</div>`;
}
async function enter(code) {
  CODE = code;
  try {
    const r = await api('GET');
    if (r.status === 401) { CODE = ''; return gate('Mauvais code'); }
    if (r.status === 503) { store('pdq-code', code); return localMode(); }
    if (!r.ok) throw new Error(r.status);
  } catch (e) { CODE = ''; return gate('Serveur injoignable, réessaie'); }
  store('pdq-code', code); setMode('loading'); gate(); connect();
}

/* game save and level */
const CREW = { miguel: { name: 'Miguel', grade: 'Parrain' }, prath: { name: 'Prath', grade: 'Parrain' } };
const ALIAS = { greg_figgle: 'greg_fliggle', marco_barone: 'marco_baron', mrs_ming: 'ming' };
const gameId = id => { const g = id.replace(/-/g, '_'); return ALIAS[g] || g; };
const RANKS = ['Street Rat', 'Hoodlum', 'Peddler', 'Hustler', 'Bagman', 'Enforcer', 'Shot Caller', 'Block Boss', 'Underlord', 'Baron', 'Kingpin'];
const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
const save = () => state.meta.save;
const level = () => save() ? { rank: save().rank, tier: save().tier, regions: save().regions } : state.meta.level;
const levelValue = l => l ? l.rank * 5 + l.tier : 999;
const rankValue = t => { const m = /^(.*) (I|II|III|IV|V)$/.exec(t || ''); return m ? RANKS.indexOf(m[1]) * 5 + ROMAN.indexOf(m[2]) + 1 : 0; };
const rankName = l => `${RANKS[l.rank] || '?'} ${ROMAN[l.tier - 1] || ''}`;
const canBuy = i => rankValue(D.mix.ing[i].rank) <= levelValue(level());
function info(id) {
  const manual = state.clients[id] || {}, s = save();
  if (!s) return manual;
  const g = gameId(id), out = { ...manual };
  const dealer = s.dealers[g];
  if (dealer) return { ...out, status: dealer.on ? 2 : 0, cash: dealer.cash };
  const n = s.npcs[g];
  if (n) out.status = n.u ? (n.r >= 4 ? 3 : 2) : Math.min(manual.status || 0, 1);
  const owner = Object.entries(s.dealers).find(([, d]) => d.clients.includes(g));
  if (owner) out.who = owner[0].replace(/_/g, '-');
  return out;
}
const GAME_FX = {"giraffying": "Long Faced", "seizure": "Seizure-Inducing", "glowie": "Glowing", "schizophrenic": "Schizophrenia"};
const effectName = k => GAME_FX[k] || (D.mix.effects.find(e => e.n.toLowerCase().replace(/[^a-z]/g, '') === k) || {}).n || k;

/* mixing */
function applyMix(set, g) {
  const rankOf = i => D.mix.effects[i].o;
  const sorted = [...set].sort((a, b) => rankOf(a) - rankOf(b)), out = [...sorted], row = D.mix.M[g];
  for (const x of sorted) {
    const y = row[x];
    if (y < 0 || out.includes(y)) continue;
    const at = out.indexOf(x);
    if (at >= 0) out[at] = y;
  }
  const add = D.mix.ing[g].add;
  if (!out.includes(add) && out.length < 8) out.push(add);
  return [...new Set(out)];
}
const baseOf = n => D.mix.bases.find(b => b.n === n);
function mixResult(base, seq) {
  const b = baseOf(base);
  let s = b.fx >= 0 ? [b.fx] : [];
  for (const g of seq) s = applyMix(s, g);
  const value = Math.round(b.price * (1 + s.reduce((t, i) => t + D.mix.effects[i].m, 0)));
  return { effects: s.map(i => D.mix.effects[i].n), value, cost: seq.reduce((t, g) => t + D.mix.ing[g].price, 0) };
}
function findRecipe(base, want, allowed = () => true, depth = 6) {
  const b = baseOf(base), ids = want.map(n => D.mix.effects.findIndex(e => e.n === n));
  const start = b.fx >= 0 ? [b.fx] : [];
  let frontier = [[start, []]], best = { hits: ids.filter(i => start.includes(i)).length, seq: [] };
  const seen = new Set([[...start].sort().join()]);
  for (let d = 0; d < depth && best.hits < ids.length; d++) {
    const next = [];
    for (const [s, seq] of frontier) for (let g = 0; g < D.mix.ing.length; g++) {
      if (!allowed(g)) continue;
      const n = applyMix(s, g), key = [...n].sort().join();
      if (seen.has(key)) continue;
      seen.add(key);
      const item = [n, [...seq, g]];
      next.push(item);
      const hits = ids.filter(i => n.includes(i)).length;
      if (hits > best.hits) best = { hits, seq: item[1] };
    }
    frontier = next.length > 30000 ? next.slice(0, 30000) : next;
  }
  return best;
}
const tile = (icon, label) => `<span class="tile"><i><img src="${icon}" alt=""></i>${esc(label)}</span>`;
function strip(base, seq) {
  return `<div class="strip">${tile(baseOf(base).icon, base)}${seq.map(g => `<span class="op">+</span>${tile(D.mix.ing[g].icon, D.mix.ing[g].n)}`).join('')}</div>`;
}
function recipeBlock(r) {
  const seq = r.steps.map(n => D.mix.ing.findIndex(i => i.n === n));
  return `<div class="panel recipe"><h3>${esc(r.label)} <span class="muted small">${r.steps.length} étape(s) · $${r.cost}${r.rank ? ' · rang ' + esc(r.rank) : ''}</span>${level() ? seq.every(canBuy) ? ' <span class="pill s2">faisable</span>' : ' <span class="pill s1">pas encore</span>' : ''}</h3>${strip(r.base, seq)}
    <div>Résultat : ${r.fx.map(n => fx(n, r.hit.includes(n))).join('')}</div>
    <button data-act="tolab" data-base="${esc(r.base)}" data-seq="${seq.join(',')}">Ouvrir au labo</button></div>`;
}

/* map */
function mapHtml(markers, zoom) {
  const lm = D.landmarks.filter(l => l.r < 3).map(l => `<span class="lm" style="left:${l.x / 20.48}%;top:${l.y / 20.48}%">${esc(l.n)}</span>`).join('');
  return `<div class="mapwrap"><div class="map" style="width:${zoom * 100}%"><img src="map.jpg" alt="Carte de Hyland Point">${lm}${markers}</div></div>`;
}
const zoomButtons = () => `<span class="row">Zoom ${[1, 2, 3].map(z => `<button data-act="zoom" data-z="${z}" class="${ui.zoom === z ? 'on' : ''}">×${z}</button>`).join('')}</span>`;
function stopAt(p, t) {
  return p.stops.findIndex(s => s.a === s.b || (s.a < s.b ? t >= s.a && t < s.b : t >= s.a || t < s.b));
}
function centerMap() {
  const w = $('.mapwrap');
  if (!w) return;
  const m = w.querySelector('.mk.now'), box = w.firstElementChild;
  w.scrollLeft = (m ? m.offsetLeft : box.offsetWidth * 0.46) - w.clientWidth / 2;
  w.scrollTop = (m ? m.offsetTop : box.offsetHeight * 0.48) - w.clientHeight / 2;
}

/* views */
const V = {};
const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`; };
function nextSteps() {
  const l = level(), s = save(), out = [], cs = customers();
  const open = REGIONS.slice(0, l.regions.length || l.regions).map(r => r[0]);
  const ready = cs.filter(p => !unlocked(p.id) && open.includes(p.region) && (p.auto || p.contacts.some(n => { const x = cs.find(c => c.name === n); return x && unlocked(x.id); })));
  if (ready.length) out.push(`<b>${ready.length} clients à tenter</b> : ${ready.slice(0, 6).map(p => `<a href="#p-${p.id}">${esc(p.name)}</a>`).join(', ')}`);
  const next = REGIONS[open.length];
  if (next) {
    const prev = REGIONS[open.length - 1][0], inf = s && s.cartel[open.length - 1];
    out.push(open.length === 1 ? `Pour ouvrir <b>${next[0]}</b> : atteindre le rang Hoodlum I.` : `Pour ouvrir <b>${next[0]}</b> : cartel à ${prev} à 30 % ou moins${inf === undefined ? '' : ` (actuellement <b>${Math.round(inf * 100)} %</b>)`}.`);
  }
  D.mix.ing.filter((g, i) => !canBuy(i)).sort((a, b) => rankValue(a.rank) - rankValue(b.rank)).slice(0, 2).forEach(g => out.push(`<b>${esc(g.n)}</b> se débloque au rang ${esc(g.rank)}.`));
  if (levelValue(l) < rankValue('Hoodlum V')) out.push('Le <b>Warehouse</b> ouvre au rang Hoodlum V.');
  if (s) {
    Object.entries(s.suppliers).filter(([, v]) => v.debt > 0).forEach(([id, v]) => out.push(`Dette chez <b>${esc(memberName(id.replace(/_/g, '-')) || id)}</b> : ${money(v.debt)}.`));
    Object.entries(s.dealers).filter(([, v]) => v.on && v.cash > 0).forEach(([id, v]) => out.push(`Ramasser <b>${money(v.cash)}</b> chez ${esc(memberName(id.replace(/_/g, '-')) || id)}.`));
  }
  return out;
}
const levelForm = () => `<div class="panel"><h3>On en est où ?</h3><p class="small muted">Regarde ton rang dans le jeu. Avec le suivi automatique, tout ça se remplit tout seul.</p>
  <form class="row" data-form="level"><select name="rank">${opts(RANKS.map((r, i) => [i, r]), 0)}</select><select name="tier">${opts(ROMAN.map((r, i) => [i + 1, r]), 1)}</select>
  <label>Jusqu'à <select name="regions">${opts(REGIONS.map((r, i) => [i + 1, r[0]]), 1)}</select></label><input name="cash" type="number" min="0" placeholder="Cash"><input name="bank" type="number" min="0" placeholder="Banque"><button class="primary">C'est parti</button></form></div>`;

V.qg = () => {
  const g = game(), s = save(), l = level(), day = s ? s.day : g.day ?? 0;
  const led = list('ledger');
  const sum = a => led.filter(e => e.account === a).reduce((t, e) => t + e.amount, 0);
  const cs = customers(), open = list('tasks').filter(t => t.col < 2);
  const today = cs.filter(p => unlocked(p.id) && p.day === day).sort((a, b) => a.time - b.time);
  return `<div class="hero"><img src="logo.svg" alt="" width="90" height="90"><div><h1>Le QG</h1><div class="muted">Salut ${esc(memberName(ME))}. ${esc(g.goal || 'Aucun objectif pour le moment')}</div></div></div>
  ${s ? `<p class="notice">Suivi automatique : partie <b>${esc(s.org)}</b> · rang <b>${esc(rankName(l))}</b> · jour ${s.elapsed + 1} (${DAYS[day]}) à ${hm(s.time)} · dernière sauvegarde lue ${ago(s.updated)}.</p>` : l ? `<p class="notice">Niveau : <b>${esc(rankName(l))}</b>. <button data-act="relevel">Changer</button></p>` : ''}
  ${l ? '' : levelForm()}
  <div class="row" style="margin:14px 0">${s ? '' : `<label>Jour dans le jeu <select id="day">${opts(DAYS.map((d, i) => [i, d]), day)}</select></label>`}
    <form class="row" data-form="goal"><input name="goal" placeholder="Notre objectif du moment" maxlength="120" value="${esc(g.goal || '')}"><button>Fixer</button></form></div>
  <div class="stats">
    <div class="stat">Cash sur vous<b>${money(s ? s.cash : sum('cash'))}</b></div><div class="stat">Banque<b>${money(s ? s.online : sum('bank'))}</b></div>
    ${s ? `<div class="stat">Patrimoine<b>${money(s.networth)}</b></div>` : ''}
    <div class="stat">Clients débloqués<b>${cs.filter(p => unlocked(p.id)).length} / ${cs.length}</b></div><div class="stat">Tâches à faire<b>${open.length}</b></div></div>
  <div class="cols">
    ${l ? `<section><h2>Prochaines étapes</h2><div class="panel">${nextSteps().map(t => `<div class="task">${t}</div>`).join('') || '<span class="muted">Tout est débloqué.</span>'}</div></section>` : ''}
    <section><h2>Jour préféré : ${DAYS[day]}</h2><div class="panel">${today.length ? `<table>${today.map(p => `<tr><td>${hm(p.time)}</td><td><a href="#p-${p.id}">${esc(p.name)}</a></td><td class="muted">${esc(memberName(info(p.id).who) || 'personne')}</td></tr>`).join('')}</table>` : '<span class="muted">Aucun client débloqué dont c\'est le jour préféré.</span>'}</div></section>
    <section><h2>Territoires</h2><div class="panel">${REGIONS.map(([r, c, how], k) => { const all = cs.filter(p => p.region === r), n = all.filter(p => unlocked(p.id)).length; return `<div style="margin-bottom:8px"><div class="row spread"><a href="#clients" data-act="region" data-r="${r}"><b style="color:${c}">${r}</b></a><span class="small muted">${n}/${all.length} · ${s ? (s.regions.includes(k) ? 'ouvert' : 'fermé') + ' · cartel ' + Math.round((s.cartel[k] || 0) * 100) + ' %' : how}</span></div><div class="bar"><i style="width:${n / all.length * 100}%;background:${c}"></i></div></div>`; }).join('')}</div></section>
    <section><h2>Radio du cartel</h2><div class="panel"><div class="feed">${list('radio').sort((a, b) => b.ts - a.ts).map(m => `<div class="msg"><b>${esc(memberName(m.by) || '?')}</b> ${esc(m.text)} <span class="muted small">${new Date(m.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span></div>`).join('') || '<span class="muted">Silence radio.</span>'}</div>
      <form class="row" data-form="radio" style="margin-top:8px"><input name="text" placeholder="Message à l'équipe" maxlength="200" style="flex:1" required><button class="primary">Envoyer</button></form></div></section>
    <section><h2>Tâches en cours</h2><div class="panel">${open.slice(0, 6).map(t => `<div class="task">${esc(t.title)} <span class="muted small">${esc(memberName(t.who))}</span></div>`).join('') || '<span class="muted">Rien à faire.</span>'}<a href="#orga">Voir l'organisation</a></div></section>
  </div>`;
};

function clientCards() {
  const q = ui.q.toLowerCase();
  const rows = D.people.filter(p => (!ui.region || p.region === ui.region) && (!q || (p.name + ' ' + (p.wants || []).join(' ')).toLowerCase().includes(q)) &&
    (ui.status === '' || (p.kind === 'customer' && (info(p.id).status || 0) === +ui.status)) && (!ui.who || info(p.id).who === ui.who));
  const order = { customer: 0, supplier: 1, dealer: 2 };
  return rows.sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name)).map(p => {
    const s = info(p.id).status || 0;
    const tag = p.kind === 'customer' ? `<span class="pill s${s}">${STATUS[s]}</span>` : `<span class="pill s1">${p.kind === 'dealer' ? 'Dealer' : 'Fournisseur'}</span>`;
    return `<a class="card" href="#p-${p.id}">${face(p)}<b>${esc(p.name)}</b>${tag}<span class="muted small">${esc(memberName(info(p.id).who))}</span></a>`;
  }).join('') || '<p class="muted">Personne avec ces filtres.</p>';
}
const handlers = () => [...Object.entries(CREW).map(([id, m]) => [id, m.name]), ...D.people.filter(p => p.kind === 'dealer').map(p => [p.id, 'Dealer : ' + p.name])];
V.clients = () => `<h1>Clients</h1><div class="row panel">
  <input id="q" placeholder="Nom ou effet…" value="${esc(ui.q)}">
  <select data-ui="region">${opts(REGIONS.map(r => [r[0], r[0]]), ui.region, 'Toutes les régions')}</select>
  <select data-ui="status">${opts(STATUS.map((s, i) => [i, s]), ui.status, 'Tous les statuts')}</select>
  <select data-ui="who">${opts(handlers(), ui.who, 'Géré par n\'importe qui')}</select></div>
  <div class="grid" id="grid" style="margin-top:12px">${clientCards()}</div>`;

V.p = id => {
  const p = person(id);
  if (!p) return '<p>Fiche introuvable. <a href="#clients">Retour</a></p>';
  const i = info(p.id), s = i.status || 0, now = stopAt(p, ui.hour);
  const names = arr => arr.map(n => { const x = D.people.find(y => y.name === n); return x ? `<a href="#p-${x.id}">${esc(n)}</a>` : esc(n); }).join(', ');
  const kind = { customer: 'Client', dealer: 'Dealer', supplier: 'Fournisseur' }[p.kind];
  let profile = '';
  if (p.kind === 'customer') profile = `<span>Effets aimés</span><span>${p.wants.map(w => fx(w)).join('') || 'peu importe'}</span>
    <span>Drogues</span><span>${p.tastes.map(([n, v], k) => k < 2 ? `<b>${n} ${v > 0 ? '+' : ''}${v}%</b>` : `${n} ${v > 0 ? '+' : ''}${v}%`).join(' &gt; ')}</span>
    <span>Qualité attendue</span><span class="q${p.std}"><b>★ ${QUAL[p.std]}</b></span>
    <span>Argent</span><span><b>${esc(p.weekly)}</b> / semaine · ${esc(p.deal)} par vente au début</span>
    <span>Commandes</span><span>${p.min === p.max ? p.max : p.min + '-' + p.max} par semaine · vers <b>${hm(p.time)}</b> · jour préféré <b>${DAYS[p.day]}</b></span>
    <span>Police</span><span>${p.police} % de risque d'appel</span>
    <span>Débloquer</span><span>${p.auto ? 'Automatique à l\'ouverture de la région. Contacts : ' : 'Débloquer d\'abord un de : '}${names(p.contacts)}${p.auto ? '' : ', puis donner un échantillon emballé.'}</span>`;
  else if (p.kind === 'dealer') profile = `<span>Embauche</span><span><b>${money(p.fee)}</b> · commission 20 % · 10 clients max</span><span>Qui le recommande</span><span>${names(p.contacts)}</span><span>Repère</span><span>${md(p.info)}</span>`;
  else profile = `<span>Vend</span><span><b>${esc(p.sells)}</b></span><span>Rang</span><span>${esc(p.rank)}</span><span>Débloquer</span><span>Devenir Friendly avec : ${names(p.contacts)}</span><span>Payer la dette</span><span>${md(p.debt)}</span>`;
  const synced = save() && (save().npcs[gameId(p.id)] || save().dealers[gameId(p.id)]);
  const auto = synced && (p.kind === 'dealer' || synced.u);
  const mine = auto ? `<p><span class="pill s2">lu dans la partie</span> ${p.kind === 'dealer' ? (synced.on ? `Embauché · cash à ramasser <b>${money(synced.cash)}</b>` : 'Pas encore embauché') : `<b>${STATUS[s]}</b> · relation ${synced.r.toFixed(1)} / 5`}</p>
      ${p.kind === 'customer' ? `<p><label>Géré par <select data-client="who" data-id="${p.id}">${opts(handlers(), i.who, 'personne')}</select></label></p>` : ''}`
    : p.kind === 'customer' ? `<div class="row">${STATUS.map((t, k) => `<button data-act="status" data-id="${p.id}" data-v="${k}" class="${s === k ? 'on' : ''}">${t}</button>`).join('')}</div>
      <p><label>Géré par <select data-client="who" data-id="${p.id}">${opts(handlers(), i.who, 'personne')}</select></label></p>
      <form class="row" data-form="sale" data-id="${p.id}" ${save() ? 'hidden' : ''}><input name="amount" type="number" min="1" placeholder="Montant d'une vente ($)" required><button class="primary">Vente encaissée</button></form>`
    : p.kind === 'dealer' ? `<div class="row"><button data-act="status" data-id="${p.id}" data-v="${s ? 0 : 2}" class="${s ? 'on' : ''}">${s ? 'Embauché ✔' : 'Marquer comme embauché'}</button></div>
      <p><label>Cash à ramasser ($) <input type="number" min="0" data-client="cash" data-id="${p.id}" value="${esc(i.cash || '')}"></label></p>
      <p class="small muted">Clients confiés : ${customers().filter(c => info(c.id).who === p.id).map(c => `<a href="#p-${c.id}">${esc(c.name)}</a>`).join(', ') || 'aucun'}</p>` : '';
  const where = p.stops.length ? `<h2>Où le trouver</h2><div class="row spread"><label>Heure dans le jeu <input type="range" id="hour" min="0" max="1410" step="30" value="${ui.hour}"> <b id="hourv">${hm(ui.hour)}</b></label>${zoomButtons()}</div>
    ${mapHtml(p.stops.map((st, k) => `<span class="mk ${k === now ? 'now' : ''}" data-k="${k}" style="left:${st.x / 20.48}%;top:${st.y / 20.48}%">${k + 1}</span>`).join(''), ui.zoom)}
    <div class="scroll"><table><tr><th>N°</th><th>Heure</th><th>Endroit</th></tr>${p.stops.map((st, k) => `<tr data-k="${k}" class="${k === now ? 'now' : ''}"><td>${k + 1}</td><td>${st.a === st.b ? 'Toute la journée' : hm(st.a) + ' → ' + hm(st.b)}</td><td>${md(st.t)}</td></tr>`).join('')}</table></div>
    <p class="small muted">Trajets des jours sans couvre-feu.</p>` : '';
  return `<p><a href="#clients">← Tous les clients</a></p><div class="hero">${face(p, true)}<div><h1>${esc(p.name)}</h1><span class="pill">${kind} · ${p.region}</span></div></div>
    <div class="cols">${mine ? `<section><h2>Notre suivi</h2><div class="panel">${mine}<p><textarea data-client="note" data-id="${p.id}" maxlength="600" placeholder="Nos notes (enregistrées en quittant la case)">${esc(i.note || '')}</textarea></p></div></section>` : ''}
    <section><h2>Profil</h2><div class="panel kv">${profile}</div></section></div>
    ${p.photo ? `<div class="shots" style="margin-top:12px"><img src="${D.shots[p.photo]}" alt=""></div>` : ''}
    ${where}${p.recipes && p.recipes.length ? `<h2>Quoi lui préparer</h2>${p.recipes.map(recipeBlock).join('')}` : ''}`;
};

V.carte = () => {
  const marks = D.people.filter(p => p.stops.length && (!ui.only || unlocked(p.id))).map(p => {
    const k = stopAt(p, ui.hour), s = p.stops[k];
    if (!s) return '';
    const j = [...p.id].reduce((t, c) => t + c.charCodeAt(0), 0);
    return `<a class="mk face" href="#p-${p.id}" title="${esc(p.name + ' : ' + s.t.replace(/\*\*/g, ''))}" style="left:${(s.x + (j % 7 - 3) * 6) / 20.48}%;top:${(s.y + (j % 5 - 2) * 7) / 20.48}%;${p.face ? `background-image:url(${p.face})` : ''}">${p.face ? '' : esc(p.name[0])}</a>`;
  }).join('');
  return `<h1>Qui est où ?</h1><div class="row spread panel"><label>Heure dans le jeu <input type="range" id="hour" min="0" max="1410" step="30" value="${ui.hour}"> <b>${hm(ui.hour)}</b></label>
    <label><input type="checkbox" data-ui="only" ${ui.only ? 'checked' : ''}> Seulement nos clients débloqués</label>${zoomButtons()}</div>
    ${mapHtml(marks, ui.zoom)}<p class="small muted">Touche une tête pour ouvrir la fiche. Positions des jours sans couvre-feu.</p>`;
};

V.labo = () => {
  const r = mixResult(ui.base, ui.seq);
  const fans = customers().map(p => ({ p, n: p.wants.filter(w => r.effects.includes(w)).length })).filter(x => x.n).sort((a, b) => b.n - a.n || unlocked(b.p.id) - unlocked(a.p.id)).slice(0, 12);
  return `<h1>Le labo</h1>
  <div class="panel"><div class="row"><label>Produit de départ <select data-ui="base">${opts(D.mix.bases.map(b => [b.n, b.n]), ui.base)}</select></label><button data-act="clear">Vider</button></div>
    <p class="muted small">Touche les ingrédients dans l'ordre (8 max).</p>
    <div class="strip">${D.mix.ing.map((g, i) => `<button class="tile ${canBuy(i) ? '' : 'locked'}" data-act="add" data-g="${i}" title="$${g.price} · ${esc(g.rank)}"><i><img src="${g.icon}" alt=""></i>${esc(g.n)}<br>${canBuy(i) ? '$' + g.price : esc(g.rank)}</button>`).join('')}</div></div>
  <h2>Notre mélange</h2><div class="panel">${strip(ui.base, ui.seq)}
    <div class="row">${ui.seq.map((g, k) => `<button class="x" data-act="rm" data-k="${k}">${k + 1}. ${esc(D.mix.ing[g].n)} ✕</button>`).join('')}</div>
    <p>Effets : ${r.effects.map(n => fx(n)).join('') || '<span class="muted">aucun</span>'}</p>
    <div class="stats"><div class="stat">Prix conseillé<b>$${r.value}</b></div><div class="stat">Coût des ingrédients<b>$${r.cost}</b></div></div>
    <form class="row" data-form="recipe" style="margin-top:10px"><input name="name" placeholder="Nom de notre recette" maxlength="40" required><button class="primary">Garder dans nos recettes</button></form></div>
  <div class="cols">
    <section><h2>Qui aimerait ça</h2><div class="panel">${fans.map(({ p, n }) => `<div class="row spread"><a href="#p-${p.id}">${esc(p.name)}</a><span class="small">${n}/${p.wants.length} effets ${unlocked(p.id) ? '<span class="pill s2">débloqué</span>' : ''}</span></div>`).join('') || '<span class="muted">Personne pour le moment.</span>'}</div></section>
    <section><h2>Trouve-moi une recette</h2><div class="panel"><p class="small muted">Coche jusqu'à 4 effets, on cherche le mélange le plus court depuis « ${esc(ui.base)} ».</p><label class="small"><input type="checkbox" data-ui="all" ${ui.all ? 'checked' : ''}> Utiliser aussi les ingrédients pas encore débloqués</label>
      <div class="row">${D.mix.effects.filter(e => e.n !== 'Lethal').map(e => `<button data-act="want" data-n="${esc(e.n)}" class="${ui.want.includes(e.n) ? 'on' : ''}" style="${ui.want.includes(e.n) ? '' : 'color:' + e.c}">${esc(e.n)}</button>`).join('')}</div>
      <p><button class="primary" data-act="find">Chercher</button></p>${ui.found || ''}</div></section></div>
  ${save() ? `<h2>Nos produits dans la partie</h2><div class="cols">${save().products.map(x => `<div class="panel"><h3>${esc(x.name)} <span class="muted small">${esc(x.type)}${x.price ? ' · $' + x.price : ''}</span></h3>${x.fx.map(k => fx(effectName(k))).join('') || '<span class="muted">sans effet</span>'}</div>`).join('')}</div>` : ''}
  <h2>Nos recettes</h2>${list('recipes').map(x => { const m = mixResult(x.base, x.seq); return `<div class="panel recipe"><div class="row spread"><h3>${esc(x.name)} <span class="muted small">$${m.value} · ${esc(memberName(x.by))}</span></h3><button class="x" data-act="del" data-c="recipes" data-id="${x.id}">✕</button></div>${strip(x.base, x.seq)}<div>${m.effects.map(n => fx(n)).join('')}</div></div>`; }).join('') || '<p class="muted">Aucune recette gardée.</p>'}`;
};

V.orga = () => {
  const members = Object.entries(CREW).map(([id, m]) => ({ id, ...m, ...state.members[id] })), who = members.map(m => [m.id, m.name]);
  const tasks = list('tasks').sort((a, b) => a.ts - b.ts), led = list('ledger').sort((a, b) => b.ts - a.ts), stock = list('stock').sort((a, b) => a.name.localeCompare(b.name));
  return `<h1>Organisation</h1>
  <h2>L'équipe</h2><div class="stats">${members.map(m => `<div class="stat"><select data-grade="${m.id}">${opts(GRADES.map(g => [g, g]), m.grade)}</select><b>${esc(m.name)}</b><span class="small muted">${customers().filter(p => info(p.id).who === m.id).length} clients · ${tasks.filter(t => t.who === m.id && t.col < 2).length} tâches</span></div>`).join('')}</div>
  <h2>Tâches</h2><form class="row" data-form="task"><input name="title" placeholder="Nouvelle tâche (ex : racheter de la terre)" maxlength="120" style="flex:1" required><select name="who">${opts(who, ME, 'pour personne')}</select><button class="primary">Ajouter</button></form>
  <div class="kan" style="margin-top:10px">${['À faire', 'En cours', 'Fait'].map((title, col) => `<div class="panel"><h3>${title}</h3>${tasks.filter(t => t.col === col).map(t => `<div class="task">${esc(t.title)}<div class="row spread"><span class="small muted">${esc(memberName(t.who))}</span><span class="row">${col ? `<button data-act="move" data-id="${t.id}" data-v="${col - 1}" aria-label="Reculer">←</button>` : ''}${col < 2 ? `<button data-act="move" data-id="${t.id}" data-v="${col + 1}" aria-label="Avancer">→</button>` : ''}<button class="x" data-act="del" data-c="tasks" data-id="${t.id}">✕</button></span></div></div>`).join('')}</div>`).join('')}</div>
  <div class="cols">
  <section><h2>La caisse</h2><div class="panel"><form class="row" data-form="money"><select name="sign"><option value="1">Entrée</option><option value="-1">Dépense</option></select><input name="amount" type="number" min="1" placeholder="Montant" required style="width:110px"><select name="account"><option value="cash">Cash</option><option value="bank">Banque</option></select><input name="label" placeholder="Pour quoi ?" maxlength="60"><button class="primary">Noter</button></form>
    ${save() ? '<p class="small muted">Le cash et la banque viennent de la partie. Ici vous notez qui a dépensé quoi.</p>' : ''}<p class="small muted">Dépôt ATM : 10 000 $ max par semaine et par joueur.</p>
    <table>${led.slice(0, 20).map(e => `<tr><td style="color:${e.amount < 0 ? 'var(--red)' : 'var(--green)'}"><b>${money(e.amount)}</b></td><td>${esc(e.label)} <span class="muted small">${e.account === 'bank' ? 'banque' : 'cash'} · ${esc(memberName(e.by))}</span></td><td><button class="x" data-act="del" data-c="ledger" data-id="${e.id}">✕</button></td></tr>`).join('')}</table></div></section>
  <section><h2>Le stock</h2><div class="panel"><form class="row" data-form="stock"><input name="name" placeholder="Produit ou ingrédient" maxlength="40" required><select name="q">${opts(QUAL.map((q, i) => [i, q]), 2, 'sans qualité')}</select><input name="qty" type="number" min="0" value="1" style="width:80px"><button class="primary">Ajouter</button></form>
    <table>${stock.map(x => `<tr><td>${esc(x.name)} ${x.q === '' || x.q === undefined ? '' : `<span class="q${+x.q}">★ ${QUAL[+x.q]}</span>`}</td><td class="row"><button data-act="qty" data-id="${x.id}" data-v="-1">-</button><b>${x.qty}</b><button data-act="qty" data-id="${x.id}" data-v="1">+</button><button data-act="qty" data-id="${x.id}" data-v="10">+10</button></td><td><button class="x" data-act="del" data-c="stock" data-id="${x.id}">✕</button></td></tr>`).join('')}</table></div></section>
  </div>
  <h2>Session</h2><div class="panel"><button data-act="logout">Se déconnecter</button></div>`;
};

const PARTS = [['conseils', 'Conseils'], ['qualite', 'Qualité'], ['warehouse', 'Warehouse'], ['groupes', 'Groupes spéciaux']];
const shots = names => `<div class="shots">${names.filter(n => D.shots[n]).map(n => `<img src="${D.shots[n]}" alt="" loading="lazy">`).join('')}</div>`;
const items = arr => `<div class="strip">${arr.map(([k, t]) => D.items[k] ? tile(D.items[k], t) : '').join('<span class="op">+</span>')}</div>`;
const guide = s => `<section id="sec-${s.key}">${`<h2>${esc(s.title)}</h2>`}${shots(s.pics)}${s.blocks.map(b => `<div class="panel recipe"><h3>${md(b.title)}</h3><div class="kv">${b.rows.map(([a, t]) => `<span>${md(a)}</span><span>${md(t)}</span>`).join('')}</div></div>`).join('')}</section>`;

function qualityHtml() {
  const rows = (start, result, extra) => [['Trash', 'Les deux additifs, sans Fertilizer', ['pgr', 'speedgrow']], ['Poor', 'Un seul des deux', ['speedgrow']], ['Standard', 'Aucun additif', []], ['Premium', 'Fertilizer seul', ['fertilizer']], ['Heavenly', 'Premium puis 12 h au Drying Rack', ['fertilizer', 'dryingrack']]]
    .map(([q, t, add], i) => `<div class="panel recipe"><h3 class="q${i}">★ ${q} <span class="muted small">${t}</span></h3><div class="strip">${items([...start, ...add.map(a => [a, a === 'dryingrack' ? 'Drying Rack' : a === 'pgr' ? 'PGR' : a === 'speedgrow' ? 'Speed Grow' : 'Fertilizer'])])}<span class="op">=</span>${tile(D.items[result], extra + ' ' + q)}</div></div>`).join('');
  return `<p>Au-dessus de la qualité attendue par le client : <b>+15 % par niveau</b> (max +60 %). En dessous : moins de ventes.</p>
  <h2>Weed</h2>${rows([['ogkushseed', 'Graine'], ['soil', 'Terre'], ['wateringcan', 'Eau']], 'ogkush', 'Weed')}
  <h2>Coke (feuilles de coca)</h2><p>La base garde la qualité de la <b>feuille la plus faible</b>.</p>${rows([['cocaseed', 'Graine'], ['soil', 'Terre'], ['wateringcan', 'Eau']], 'cocaleaf', 'Coca')}
  <h2>Champis</h2>${rows([['sporesyringe', 'Seringue'], ['grainbag', 'Grain Bag'], ['mushroomsubstrate', 'Substrate']], 'shroom', 'Champis')}
  <h2>Meth</h2><p>La qualité vient <b>uniquement du pseudo</b> (Shirley Watts). Trash et Heavenly : impossibles sur une partie normale.</p>
  ${[[1, 'lowqualitypseudo', 'Low Pseudo 60 $'], [2, 'pseudo', 'Pseudo 80 $'], [3, 'highqualitypseudo', 'High Pseudo 110 $']].map(([i, k, t]) => `<div class="panel recipe"><h3 class="q${i}">★ ${QUAL[i]}</h3><div class="strip">${items([[k, t], ['acid', 'Acid'], ['phosphorus', 'Phosphorus'], ['chemistrystation', 'Chemistry'], ['laboven', 'Lab Oven']])}<span class="op">=</span>${tile(D.items.meth, 'Meth ' + QUAL[i])}</div></div>`).join('')}
  <h2>Temps de séchage jusqu'à Heavenly</h2><div class="panel kv"><span class="q3">★ Premium</span><span>12 h (8 h avec AC chaud à 40°C)</span><span class="q2">★ Standard</span><span>24 h (16 h)</span><span class="q1">★ Poor</span><span>36 h (24 h)</span><span class="q0">★ Trash</span><span>48 h (32 h)</span></div>`;
}
const EMPLOYEES = [['Botanist', 'botanist', '$1,000', '$200', 'Cultive : terre, graines, eau, additifs, récolte, séchage. 8 pots ou racks.', 'Une étagère Supplies et une destination sur chaque pot.'],
  ['Chemist', 'chemist', '$1,500', '$300', 'Mélanges, meth, coke. 4 machines.', 'Un Handler pour les ingrédients et une recette sur la Chemistry Station.'],
  ['Handler', 'handlers', '$1,000', '$200', '3 stations d\'emballage et 5 trajets.', 'Des trajets réglés au clipboard.'],
  ['Cleaner', 'cleaner', '$500', '$100', 'Ramasse les déchets. 6 poubelles.', 'Des poubelles assignées. Le moins urgent.']];
function warehouseHtml() {
  return `<p>Rang <b>Hoodlum V</b>, ouvert de <b>18h à 6h</b>, tout se paie en <b>cash</b>.</p>${shots(['oscar', 'manny'])}
  <div class="panel kv"><span>Oscar</span><span>Matériel, au rez-de-chaussée.</span><span>Manny</span><span>Employés, bureau à l'étage.</span><span>Stan</span><span>Armes, près de l'escalier.</span><span>Igor</span><span>Garde de Manny. Ne pas provoquer.</span></div>
  <h2>Employés</h2><p>1. Payer Manny · 2. Mettre le salaire dans un casier sur la propriété · 3. Assigner les machines avec le clipboard.</p>
  <div class="cols">${EMPLOYEES.map(([n, s, hire, wage, does, needs]) => `<div class="panel">${shots([s])}<h3>${n}</h3><p><span class="pill s1">embauche ${hire}</span> <span class="pill s2">${wage} / jour</span></p><p>${does}</p><p class="muted">Il lui faut : ${needs}</p></div>`).join('')}</div>
  <p class="small muted">+100 $ par employé déjà engagé. Le prix affiché par Manny fait foi. Places : Motel 0, Sweatshop 1, Storage Unit 3, Bungalow 5, Barn 10, Docks Warehouse 12, Hyland Manor 12.</p>
  <h2>Le meilleur setup</h2><div class="panel">${items([['airpot', 'Air Pot $120'], ['suspensionrack', 'Rack $40'], ['fullspectrumgrowlight', 'Full Spectrum $200']])}<p><b>$360 par plante</b>. Version pas chère : Plastic Pot $20 + Rack $40 + LED $80. L'Air Pot sèche 30 % plus vite.</p></div>`;
}
function groupsHtml() {
  return `<div class="panel">Annoncés par message, ils arrivent 3 nuits plus tard et restent 3 jours. Vends au <b>chef</b>, produit emballé. Paiement = valeur × qualité × (+40 % par effet bonus).</div>
  ${D.groups.map(g => `<section><h2 style="border-color:${g.color}">${esc(g.name)}</h2><div class="hero">${face(g, true)}<div><b>Chef : ${esc(g.lead)}</b> · ${g.members} membres<br>Achète : <b>${g.drugs.join(' et ')}</b><br>Bonus : ${g.bonus.map(n => fx(n)).join('')}<br>${md(g.where)}<br><span class="muted small">Boutique : ${g.merch.map(esc).join(' · ')}</span></div></div><div style="margin-top:8px">${g.recipes.map(recipeBlock).join('')}</div></section>`).join('')}`;
}
V.manuel = part => {
  const cur = PARTS.some(p => p[0] === part) ? part : 'conseils';
  const body = cur === 'qualite' ? qualityHtml() : cur === 'warehouse' ? warehouseHtml() : cur === 'groupes' ? groupsHtml()
    : `<div class="row">${D.manual.map(s => `<button data-act="jump" data-k="${s.key}">${esc(s.title)}</button>`).join('')}</div>${D.manual.map(guide).join('')}`;
  return `<h1>Le manuel</h1><div class="row">${PARTS.map(([k, t]) => `<a href="#manuel-${k}"><button class="${cur === k ? 'on' : ''}">${t}</button></a>`).join('')}</div>${body}`;
};

const FAQ = [
  ['Je ne trouve pas un client', 'Ouvre sa fiche, règle le curseur sur l\'heure du jeu : le point jaune montre où il est. S\'il est chez lui, frappe à la porte.'],
  ['Un client refuse mon échantillon', 'Prends le mélange avec le plus d\'effets aimés, dans sa drogue préférée, avec la qualité attendue ou mieux. Vérifie qu\'un de ses contacts est débloqué.'],
  ['Comment avoir un dealer ?', 'Débloque un de ses clients, monte-le à Friendly, réussis une vente : il recommande le dealer. S\'il connaît aussi un fournisseur inconnu, il le recommande d\'abord.'],
  ['Mon employé ne travaille pas', 'Dans l\'ordre : salaire dans le casier, employé coincé, machines et destinations assignées au clipboard, puis lui parler.'],
  ['Comment avoir la qualité Heavenly ?', 'Fertilizer (Premium à la récolte) puis 12 h au Drying Rack. Impossible pour la meth.'],
  ['Je n\'ai pas accès à Downtown', 'Il faut faire descendre l\'influence du cartel à Westville à 30 % ou moins. Si la trêve est acceptée, rompez-la par SMS à Thomas.'],
  ['Je ne peux plus déposer d\'argent', 'L\'ATM est limité à 10 000 $ par semaine. Achète un commerce (Laundromat 4 000 $) pour blanchir.'],
  ['La police m\'arrête tout le temps', 'Évite le couvre-feu et les barrages quand tu es chargé. Les amendes se paient en cash : garde le surplus en banque.'],
  ['Les champignons ne poussent pas', 'Le bac doit être à 15°C ou moins (AC en mode froid) et rester humide avec le Spray Bottle.'],
  ['Mes recettes ne donnent pas les bons effets', 'Les recettes valent pour une partie normale (pas Seeded Mixing). L\'ordre des ingrédients compte.']];
const REFS = [['Wiki Schedule I (Fandom)', 'https://schedule-1.fandom.com/'], ['schedule1.app : clients, carte, calculateur', 'https://schedule1.app/'], ['Calculateur de mélanges', 'https://schedule1-calculator.com/'], ['Page Steam du jeu', 'https://store.steampowered.com/app/3164500/']];
function helpResults() {
  const q = ui.help.trim().toLowerCase();
  const faq = FAQ.filter(([a, b]) => !q || (a + b).toLowerCase().includes(q));
  let out = faq.map(([a, b]) => `<details ${q ? 'open' : ''}><summary>${esc(a)}</summary><p>${esc(b)}</p></details>`).join('');
  if (q.length > 1) {
    const ppl = D.people.filter(p => (p.name + ' ' + (p.wants || []).join(' ')).toLowerCase().includes(q)).slice(0, 20);
    const rows = D.manual.flatMap(s => s.blocks.flatMap(b => b.rows.map(r => [s.title, r[0], r[1]]))).filter(r => r.join(' ').toLowerCase().includes(q)).slice(0, 15);
    if (ppl.length) out += `<h2>Personnes</h2><div class="row">${ppl.map(p => `<a href="#p-${p.id}"><button>${esc(p.name)}</button></a>`).join('')}</div>`;
    if (rows.length) out += `<h2>Dans le manuel</h2><div class="panel kv">${rows.map(([s, a, t]) => `<span>${md(a)}<br><span class="small">${esc(s)}</span></span><span>${md(t)}</span>`).join('')}</div>`;
  }
  return out || '<p class="muted">Rien trouvé.</p>';
}
V.aide = () => `<h1>Centre d'aide</h1><input id="help" placeholder="Cherche : un nom, un effet, « police », « employé »…" value="${esc(ui.help)}" style="width:100%">
  <div id="results" style="margin-top:12px">${helpResults()}</div><h2>Références</h2><div class="panel">${REFS.map(([t, u]) => `<div><a href="${u}" target="_blank" rel="noopener">${t}</a></div>`).join('')}<p class="small muted">Données du jeu vérifiées le 31/12/2026. Rien ne remplace un test en jeu.</p></div>`;

/* rendering and events */
let dirty = false, lastHash = '';
const route = () => {
  const h = location.hash.slice(1) || 'qg';
  if (h.startsWith('p-')) return ['p', h.slice(2)];
  if (h.startsWith('manuel')) return ['manuel', h.slice(7)];
  return [V[h] ? h : 'qg', ''];
};
const FIELDS = 'form[data-form] [name]';
const fieldKey = el => el.form ? `${el.form.dataset.form}/${el.form.dataset.id || ''}/${el.name}` : el.id;
function render() {
  if (!D) return;
  const main = $('#main'), a = document.activeElement;
  if (a && main.contains(a) && a.matches('input:not([type=checkbox]):not([type=range]),textarea,select') && lastHash === location.hash) { dirty = true; return; }
  dirty = false;
  const [view, arg] = route(), moved = lastHash !== location.hash;
  lastHash = location.hash;
  const wrap = $('.mapwrap'), pos = wrap && !moved ? [wrap.scrollLeft, wrap.scrollTop] : null;
  const keep = moved ? [] : [...main.querySelectorAll(FIELDS)].filter(el => el.value !== el.defaultValue && el.tagName !== 'SELECT').map(el => [fieldKey(el), el.value]);
  main.innerHTML = V[view](arg);
  keep.forEach(([k, v]) => { const el = [...main.querySelectorAll(FIELDS)].find(x => fieldKey(x) === k); if (el) el.value = v; });
  document.querySelectorAll('nav a').forEach(l => l.classList.toggle('on', l.hash === '#' + (view === 'p' ? 'clients' : view)));
  $('#me').innerHTML = opts(Object.entries(CREW).map(([id, m]) => [id, m.name]), ME);
  if (moved) window.scrollTo(0, 0);
  if (pos) { $('.mapwrap').scrollLeft = pos[0]; $('.mapwrap').scrollTop = pos[1]; } else centerMap();
}
const redraw = () => { if (document.activeElement) document.activeElement.blur(); render(); };

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const d = b.dataset, act = d.act;
  if (act === 'region') { ui.region = d.r; return; }
  if (act === 'status') patch('clients', d.id, { status: +d.v });
  else if (act === 'del') write(d.c, d.id, null);
  else if (act === 'move') patch('tasks', d.id, { col: +d.v });
  else if (act === 'qty') patch('stock', d.id, { qty: Math.max(0, (state.stock[d.id].qty || 0) + +d.v) });
  else if (act === 'zoom') { ui.zoom = +d.z; redraw(); centerMap(); return; }
  else if (act === 'add') { if (ui.seq.length < 8) ui.seq.push(+d.g); }
  else if (act === 'rm') ui.seq.splice(+d.k, 1);
  else if (act === 'clear') { ui.seq = []; ui.found = null; }
  else if (act === 'tolab') { ui.base = d.base; ui.seq = d.seq ? d.seq.split(',').map(Number) : []; location.hash = 'labo'; return; }
  else if (act === 'want') { const i = ui.want.indexOf(d.n); if (i >= 0) ui.want.splice(i, 1); else if (ui.want.length < 4) ui.want.push(d.n); else toast('4 effets maximum'); }
  else if (act === 'find') {
    if (!ui.want.length) return toast('Coche au moins un effet');
    const r = findRecipe(ui.base, ui.want, ui.all ? () => true : canBuy);
    ui.seq = r.seq;
    ui.found = `<p><b>${r.hits}/${ui.want.length} effets</b> en ${r.seq.length} étape(s), chargé dans « Notre mélange » :</p>${strip(ui.base, r.seq)}`;
  } else if (act === 'jump') { const el = $('#sec-' + d.k); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - $('header').offsetHeight - 8); return; }
  else if (act === 'relevel') delete state.meta.level;
  else if (act === 'logout') { store('pdq-code', ''); store('pdq-me', ''); return location.reload(); }
  redraw();
});

document.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.dataset.gate) return enter(e.target.elements.code.value.trim());
  const f = e.target, v = Object.fromEntries(new FormData(f)), kind = f.dataset.form;
  let ok = false;
  f.reset();
  if (kind === 'goal') ok = patch('meta', 'game', { goal: v.goal.trim() });
  else if (kind === 'level') {
    ok = patch('meta', 'level', { rank: +v.rank, tier: +v.tier, regions: +v.regions });
    [['cash', v.cash], ['bank', v.bank]].forEach(([account, a]) => { if (ok && a) write('ledger', uid(), { amount: +a, account, label: 'Point de départ', by: ME, ts: Date.now() }); });
  }
  else if (kind === 'task') ok = write('tasks', uid(), { title: v.title.trim(), who: v.who, col: 0, ts: Date.now() });
  else if (kind === 'money') ok = write('ledger', uid(), { amount: +v.sign * Math.abs(+v.amount), account: v.account, label: v.label.trim(), by: ME, ts: Date.now() });
  else if (kind === 'sale') { const p = person(f.dataset.id); ok = write('ledger', uid(), { amount: Math.abs(+v.amount), account: 'cash', label: 'Vente à ' + p.name, by: ME, ts: Date.now() }); if (ok) toast('Vente notée dans la caisse'); }
  else if (kind === 'stock') ok = write('stock', uid(), { name: v.name.trim(), q: v.q, qty: Math.max(0, +v.qty) });
  else if (kind === 'recipe') { ok = write('recipes', uid(), { name: v.name.trim(), base: ui.base, seq: [...ui.seq], by: ME }); if (ok) toast('Recette gardée'); }
  else if (kind === 'radio') {
    ok = write('radio', uid(), { text: v.text.trim(), by: ME, ts: Date.now() });
    const old = list('radio').sort((a, b) => b.ts - a.ts).slice(39);
    if (ok) old.forEach(m => write('radio', m.id, null));
  }
  if (ok) redraw();
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.grade) { patch('members', t.dataset.grade, { grade: t.value }); return redraw(); }
  if (t.id === 'me') { ME = t.value; store('pdq-me', ME); return redraw(); }
  if (t.id === 'day') { patch('meta', 'game', { day: +t.value }); return redraw(); }
  if (t.dataset.ui) { ui[t.dataset.ui] = t.type === 'checkbox' ? t.checked : t.value; if (t.dataset.ui === 'base') ui.found = null; return redraw(); }
  if (t.dataset.client) patch('clients', t.dataset.id, { [t.dataset.client]: t.value });
});

document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'q') { ui.q = t.value; $('#grid').innerHTML = clientCards(); }
  if (t.id === 'help') { ui.help = t.value; $('#results').innerHTML = helpResults(); }
  if (t.id === 'hour') {
    ui.hour = +t.value;
    const [view, arg] = route();
    if (view === 'p') {
      const now = stopAt(person(arg), ui.hour);
      $('#hourv').textContent = hm(ui.hour);
      document.querySelectorAll('[data-k]').forEach(el => el.classList.toggle('now', +el.dataset.k === now));
      centerMap();
    } else {
      render();
      $('#hour').focus();
    }
  }
});
document.addEventListener('focusout', () => setTimeout(() => { if (dirty) render(); }, 150));
window.addEventListener('hashchange', render);
window.addEventListener('scroll', () => { $('#top').hidden = window.scrollY < 500; }, { passive: true });
document.addEventListener('click', e => {
  const b = e.target.closest('[data-who]');
  if (b) { ME = b.dataset.who; store('pdq-me', ME); gate(); }
});
$('#top').addEventListener('click', () => window.scrollTo(0, 0));

fetch('data.json').then(r => r.json()).then(data => {
  D = data;
  render();
  if (CODE) { setMode('loading'); connect(); }
  gate();
}).catch(() => { $('#main').textContent = 'Impossible de charger les données. Recharge la page.'; });
