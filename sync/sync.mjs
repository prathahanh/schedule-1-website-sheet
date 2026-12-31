import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';

const DRY = process.argv.includes('--dry');
const CONFIG = join(dirname(fileURLToPath(import.meta.url)), 'config.json');
const ROOT = process.env.SCHEDULE1_SAVES || join(process.env.USERPROFILE || '', 'AppData/LocalLow/TVGS/Schedule I/Saves');

const json = path => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const dirs = path => readdirSync(path, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => join(path, d.name));

const plain = s => String(s).toLowerCase().replace(/\s+/g, '');

function findSave(name) {
  const found = [];
  for (const user of dirs(ROOT)) for (const slot of dirs(user)) {
    if (!/SaveGame_\d+$/.test(slot)) continue;
    try {
      const org = json(join(slot, 'Game.json')).OrganisationName;
      if (!name || plain(org) === plain(name)) found.push({ slot, org, at: statSync(join(slot, 'Money.json')).mtimeMs });
    } catch { /* slot being written or empty */ }
  }
  return found.sort((a, b) => b.at - a.at)[0];
}

function cashIn(slot) {
  let total = 0;
  for (const player of dirs(join(slot, 'Players'))) {
    for (const item of json(join(player, 'Inventory.json')).Items || []) total += JSON.parse(item).CashBalance || 0;
  }
  return total;
}

function owned(slot) {
  return ['Properties', 'Businesses'].flatMap(folder => readdirSync(join(slot, folder)).filter(f => f.endsWith('.json')).map(f => json(join(slot, folder, f)))).filter(p => p.IsOwned).map(p => p.PropertyCode);
}

function read({ slot, org, at }) {
  const money = json(join(slot, 'Money.json')), rank = json(join(slot, 'Rank.json')), time = json(join(slot, 'Time.json'));
  const cartel = json(join(slot, 'Cartel.json')), products = json(join(slot, 'Products.json'));
  const npcs = {}, dealers = {}, suppliers = {};
  for (const npc of json(join(slot, 'NPCs.json')).NPCs) {
    const base = JSON.parse(npc.BaseData);
    const extra = Object.fromEntries((npc.AdditionalDatas || []).map(a => [a.Name, a.Contents]));
    const rel = extra.Relationship ? JSON.parse(extra.Relationship) : {};
    if (npc.DataType === 'DealerData') {
      if (base.ID !== 'carteldealer') dealers[base.ID] = { on: !!base.Recruited, cash: Math.round(base.Cash || 0), clients: base.AssignedCustomerIDs || [] };
    } else if (npc.DataType === 'SupplierData') suppliers[base.ID] = { u: !!rel.Unlocked, debt: Math.round(base.debt || 0) };
    else npcs[base.ID] = { u: !!rel.Unlocked, r: Math.round((rel.RelationDelta || 0) * 10) / 10 };
  }
  const prices = Object.fromEntries((products.ProductPrices || []).map(p => [p.String, p.Int]));
  const made = [['CreatedWeed', 'Weed'], ['CreatedMeth', 'Meth'], ['CreatedCocaine', 'Coke'], ['CreatedShrooms', 'Champis']]
    .flatMap(([key, type]) => (products[key] || []).map(p => ({ name: p.Name, type, fx: p.Properties || [], price: prices[p.ID] || 0 })));
  return {
    org, rank: rank.Rank, tier: rank.Tier, xp: rank.TotalXP, regions: rank.UnlockedRegions,
    cash: Math.round(cashIn(slot)), online: Math.round(money.OnlineBalance), networth: Math.round(money.Networth),
    elapsed: time.ElapsedDays, day: time.ElapsedDays % 7, time: Math.floor(time.TimeOfDay / 100) * 60 + time.TimeOfDay % 100,
    cartel: cartel.RegionInfluence.slice().sort((a, b) => a.Region - b.Region).map(r => r.Influence),
    npcs, dealers, suppliers, products: made, owned: owned(slot), savedAt: Math.round(at)
  };
}

async function config() {
  if (existsSync(CONFIG)) return json(CONFIG);
  const ask = createInterface({ input: process.stdin, output: process.stdout });
  const url = (await ask.question('Adresse du site (ex : https://mon-site.vercel.app) : ')).trim().replace(/\/+$/, '');
  const code = (await ask.question('Code de l\'organisation : ')).trim();
  const partie = (await ask.question('Nom de la partie (Entrée = la dernière jouée) : ')).trim();
  ask.close();
  writeFileSync(CONFIG, JSON.stringify({ url, code, partie }, null, 2));
  return { url, code, partie };
}

if (!existsSync(ROOT)) {
  console.log('Sauvegardes Schedule I introuvables : ' + ROOT);
  process.exit(1);
}

if (DRY) {
  const save = findSave(process.argv[process.argv.indexOf('--dry') + 1]);
  console.log(save ? JSON.stringify(read(save)) : 'Aucune partie trouvée');
} else {
  const { url, code, partie } = await config();
  if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)/.test(url)) {
    console.log('L\'adresse doit commencer par https:// (corrige ou supprime sync/config.json)');
    process.exit(1);
  }
  let last = '', waiting = false;
  console.log('Suivi en marche. Laisse cette fenêtre ouverte pendant que tu joues.');
  const tick = async () => {
    try {
      const save = findSave(partie);
      if (!save) {
        if (!waiting) console.log('Aucune partie trouvée' + (partie ? ' au nom de ' + partie : ''));
        waiting = true;
      } else {
        const data = read(save), text = JSON.stringify(data);
        if (text !== last) {
          const r = await fetch(url + '/api/state', { method: 'POST', headers: { 'x-code': code, 'Content-Type': 'application/json' }, body: JSON.stringify({ col: 'meta', id: 'save', value: { ...data, updated: Date.now() } }) });
          if (r.ok) {
            last = text;
            console.log(`${new Date().toLocaleTimeString('fr-FR')}  envoyé : ${data.org}, jour ${data.elapsed + 1}, banque $${data.online}`);
          } else console.log(r.status === 401 ? 'Code refusé (supprime sync/config.json et relance)' : 'Le site a répondu ' + r.status);
        }
      }
    } catch (e) {
      console.log('Lecture ou envoi impossible, nouvel essai : ' + e.message);
    }
    setTimeout(tick, 5000);
  };
  tick();
}
