// Clue: yerel sunucu. Yalnız 127.0.0.1'i dinler.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { baglantilariBul, coz, yeniRef, basligiBul, tokenTahmini, ajanDurumu, okumaKurali, desenRegex, sluglastir } from './cekirdek.mjs';
import { chatDefteri } from './onbellek.mjs';
import { oturumDefteri } from './oturum.mjs';
import { araclar } from './araclar.mjs';
import { cevirici } from './public/ceviri.js';

const BURASI = path.dirname(fileURLToPath(import.meta.url));
const EV = os.homedir();
const PORT = Number(process.env.DEFTER_PORT || 8791);
const VERI = process.env.DEFTER_VERI || path.join(EV, 'Library/Application Support/Clue');
const TARANAN = process.env.DEFTER_KOK || path.join(EV, 'Desktop');
const CLAUDE = process.env.DEFTER_CLAUDE_DIR || path.join(EV, '.claude');
const CLAUDE_JSON = process.env.DEFTER_CLAUDE_DIR ? path.join(CLAUDE, '.claude.json') : path.join(EV, '.claude.json');
const PROJELER = process.env.DEFTER_PROJELER || path.join(CLAUDE, 'projects');
const MASAUSTU = process.env.DEFTER_MASAUSTU || path.join(EV, 'Library/Application Support/Claude/claude-code-sessions');
const ONBELLEK = process.env.DEFTER_ONBELLEK || path.join(EV, 'Library/Application Support/Claude/IndexedDB/https_claude.ai_0.indexeddb.blob');
const CLAUDE_BIN = [path.join(EV, '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'].find((p) => fs.existsSync(p)) || 'claude';
const ANAHTAR = crypto.randomBytes(24).toString('hex');
const ATLA = new Set(['node_modules', 'venv', 'dist', 'build', 'target', '__pycache__', 'site-packages', 'Pods']);
const GENEL = 'genel';
fs.mkdirSync(path.join(VERI, 'gecmis'), { recursive: true });

const oturumlar = oturumDefteri({ masaustu: MASAUSTU, projeler: PROJELER, veri: VERI, hata: (...a) => hata(...a) });
const chatler = chatDefteri(ONBELLEK);

const ozet = (s) => crypto.createHash('sha1').update(s).digest('hex');
const oku = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
// Arayüz dili: sayfa her istekte x-dil başlığıyla bildirir. Metinler public/diller içindedir, eksik olan İngilizceden gelir.
const DIL_KLASORU = path.join(BURASI, 'public/diller');
const DILLER = Object.fromEntries(fs.readdirSync(DIL_KLASORU).filter((x) => x.endsWith('.json')).sort().map((x) => [x.slice(0, -5), JSON.parse(fs.readFileSync(path.join(DIL_KLASORU, x), 'utf8'))]));
const istekDili = new AsyncLocalStorage();
const dil = () => istekDili.getStore() || 'en';
const cevir = (anahtar, deger) => cevirici(dil(), DILLER[dil()], DILLER.en)(anahtar, deger);
// Metnin bütün dillerdeki hâllerini tanıyan düzenli ifade parçası: dosyalar başka dilde yazılmış olabilir.
const herDilde = (anahtar, yer = '') => Object.values(DILLER).map((m) => m[anahtar]).filter(Boolean).map((m) => m.split(/\{\w+\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join(yer)).join('|');
const hata = (kod, anahtar, ek, deger) => Object.assign(new Error(cevir(anahtar, deger)), { kod, ek });

let alanlar = [];               // { id, ad, kok, hafiza }
const dosyalar = new Map();     // yol -> { yol, alan, rel, hafiza, metin, baslik, satir, token, mtime, baglar }
const klasorSeti = new Set();
let adDizini = new Map();
const kendiYazdigim = new Map(); // yol -> özet

// ---------- tarama ----------
function gez(kok, fn, derinlik = 0) {
  let girdiler;
  try { girdiler = fs.readdirSync(kok, { withFileTypes: true }); } catch { return; }
  klasorSeti.add(kok);
  for (const g of girdiler) {
    if (g.isSymbolicLink()) continue;
    const p = path.join(kok, g.name);
    if (g.isDirectory()) {
      if (ATLA.has(g.name) || g.name.endsWith('.app') || (g.name.startsWith('.') && g.name !== '.claude') || derinlik > 9) continue;
      gez(p, fn, derinlik + 1);
    } else if (g.name.endsWith('.md')) fn(p);
  }
}
const UYGULAMA_DOSYASI = path.join('.claude', 'rules', 'defter.md');
const ORTAK_KLASOR = path.join('.claude', 'rules', 'defter-ortak');   // başka klasördeki kuralların eşitlenen kopyaları

function dosyaOku(p, alan, rel, hafiza) {
  const metin = oku(p);
  if (metin === null) return null;
  return { yol: p, alan: alan.id, rel, hafiza, metin, baslik: basligiBul(metin, p), satir: metin.split('\n').length - (metin.endsWith('\n') ? 1 : 0), token: tokenTahmini(metin), mtime: fs.statSync(p).mtimeMs, baglar: [] };
}

function alanlariBul() {
  const liste = [];
  for (const g of fs.readdirSync(TARANAN, { withFileTypes: true })) {
    if (!g.isDirectory() || g.name.startsWith('.') || g.name.endsWith('.app')) continue;
    const kok = path.join(TARANAN, g.name);
    if (kok === BURASI) continue;
    liste.push({ id: g.name, ad: g.name, kok, hafiza: path.join(CLAUDE, 'projects', sluglastir(kok), 'memory') });
  }
  liste.push({ id: GENEL, ad: '', kok: CLAUDE, hafiza: null });
  return liste;
}

function tara() {
  dosyalar.clear(); klasorSeti.clear();
  alanlar = alanlariBul().filter((a) => {
    const once = dosyalar.size;
    const ekle = (p, rel, hafiza = false) => { const d = dosyaOku(p, a, rel, hafiza); if (d) dosyalar.set(p, d); };
    if (a.id === GENEL) {
      for (const ad of fs.readdirSync(a.kok)) if (ad.endsWith('.md')) ekle(path.join(a.kok, ad), ad);
      for (const alt of ['rules', 'agents', 'commands']) gez(path.join(a.kok, alt), (p) => ekle(p, path.relative(a.kok, p)));
    } else {
      gez(a.kok, (p) => { const rel = path.relative(a.kok, p); if (rel !== UYGULAMA_DOSYASI && !rel.startsWith(ORTAK_KLASOR + '/')) ekle(p, rel); });
      if (dosyalar.size === once) return false;
      gez(a.hafiza, (p) => ekle(p, path.relative(a.hafiza, p), true));
    }
    return true;
  });
  baglariKur();
}

function baglariKur() {
  adDizini = new Map();
  for (const d of dosyalar.values()) {
    const adlar = new Set([path.basename(d.yol, '.md')]);
    const n = /^---\n[\s\S]*?^name:\s*["']?([^\n"']+)/m.exec(d.metin);
    if (n && d.hafiza) adlar.add(n[1].trim());
    for (const ad of adlar) { const k = d.alan + '\0' + ad; if (!adDizini.has(k)) adDizini.set(k, []); adDizini.get(k).push(d.yol); }
  }
  for (const d of dosyalar.values()) {
    const ctx = baglam(d);
    d.baglar = baglantilariBul(d.metin).map((l) => ({ ...l, ...coz(l.ref, l.tur, d.yol, ctx) })).filter((l) => l.hedef !== d.yol);
  }
  ortakEsitle();
}
const alanBul = (id) => alanlar.find((a) => a.id === id);
function baglam(d) {
  const a = alanBul(d.alan) || alanlariBul().find((x) => x.id === d.alan);
  return { kok: d.hafiza ? a.hafiza : a.kok, ev: EV, var: (p) => dosyalar.has(p), klasorVar: (p) => klasorSeti.has(p), sonek: (s) => [...dosyalar.values()].some((x) => x.alan === d.alan && x.rel.endsWith('/' + s)), adla: (ad) => adDizini.get(d.alan + '\0' + ad) || [] };
}

// ---------- geçmiş ----------
const gecmisDizini = (p) => path.join(VERI, 'gecmis', ozet(p));
function surumSakla(p, metin, kim) {
  const dir = gecmisDizini(p);
  fs.mkdirSync(dir, { recursive: true });
  const var_ = fs.readdirSync(dir).filter((x) => x.endsWith('.md')).sort();
  const son = var_.at(-1);
  // peş peşe küçük kayıtlarda yalnız ilk hâli tut
  if (son && kim === 'sen' && son.endsWith('-sen.md') && Date.now() - Number(son.split('-')[0]) < 120e3) return;
  if (son && oku(path.join(dir, son)) === metin) return;
  fs.writeFileSync(path.join(dir, `${Date.now()}-${kim}.md`), metin);
  for (const eski of var_.slice(0, Math.max(0, var_.length - 99))) fs.rmSync(path.join(dir, eski));
}

function yaz(p, metin, kim = 'sen') {
  const eski = oku(p);
  if (eski !== null && eski !== metin) surumSakla(p, eski, kim);
  kendiYazdigim.set(p, ozet(metin));
  fs.writeFileSync(p, metin);
  dosyaTazele(p);
}
function dosyaTazele(p) {
  const e = dosyalar.get(p);
  if (!fs.existsSync(p)) { dosyalar.delete(p); return; }
  const a = e ? alanBul(e.alan) : alanlar.find((x) => p.startsWith(x.kok + '/') || (x.hafiza && p.startsWith(x.hafiza + '/')));
  if (!a) return;
  const hafiza = !!(a.hafiza && p.startsWith(a.hafiza + '/'));
  const d = dosyaOku(p, a, path.relative(hafiza ? a.hafiza : a.kok, p), hafiza);
  if (d) dosyalar.set(p, d);
}

// ---------- ajan görünürlüğü ----------
function ayarlar(a) {
  const liste = [
    [path.join(CLAUDE, 'settings.json'), CLAUDE],
    [path.join(a.kok, '.claude/settings.json'), a.kok],
    [path.join(a.kok, '.claude/settings.local.json'), a.kok],
  ];
  const yasak = [], haric = [];
  for (const [p, dir] of liste) {
    let j; try { j = JSON.parse(oku(p) || '{}'); } catch { continue; }
    for (const k of j.permissions?.deny || []) { const r = okumaKurali(k, dir, a.kok, EV); if (r) yasak.push(r); }
    for (const k of j.claudeMdExcludes || []) haric.push(desenRegex(k));
  }
  return { gizliMi: (p) => yasak.some((r) => r.test(p)), haricMi: (p) => haric.some((r) => r.test(p)) };
}
const kosullu = (d) => /^---\n[\s\S]*?^paths:/m.test(d.metin.split('\n---')[0] + '\n');
const rehberYolu = (a) => path.join(a.kok, UYGULAMA_DOSYASI);
function icRehber(a) {
  const m = oku(rehberYolu(a));
  if (!m) return [];
  const dir = path.dirname(rehberYolu(a));
  return m.split('\n').filter((s) => s.startsWith('@')).map((s) => path.resolve(dir, s.slice(1).replace(/\\ /g, ' ')));
}
// Claude, klasör dışındaki bir dosyayı @ ile veya kısayolla baştan yüklemek için onay ister.
// Bu yüzden ortak kuralın kopyası konur. Aslı değişince kopya yenilenir.
const ILK = /^<!-- defter-asil: (.+) -->$/;
const evli = (p) => (p.startsWith(EV + '/') ? '~/' + path.relative(EV, p) : p);
const kopyaMetni = (asil, metin) => `<!-- defter-asil: ${asil} -->\n> ${cevir('sharedRuleNote', { path: evli(asil) })}\n\n${metin}`;
function kopyalar(a) {
  const dir = path.join(a.kok, ORTAK_KLASOR);
  let l; try { l = fs.readdirSync(dir); } catch { return []; }
  return l.filter((x) => x.endsWith('.md')).map((x) => { const p = path.join(dir, x), m = oku(p) || ''; return { p, m, asil: ILK.exec(m.split('\n')[0])?.[1] }; }).filter((x) => x.asil);
}
const kopyaYolu = (a, asil) => path.join(a.kok, ORTAK_KLASOR, `${path.basename(asil, '.md').replace(/[^\p{L}\d_-]+/gu, '-')}-${ozet(asil).slice(0, 6)}.md`);
function ortakEsitle() {
  for (const a of alanlar) for (const k of a.id === GENEL ? [] : kopyalar(a)) {
    const d = dosyalar.get(k.asil); if (!d) continue;
    const m = k.m.split('\n').slice(0, 3).join('\n') + '\n' + d.metin; if (m !== k.m) fs.writeFileSync(k.p, m);
  }
}
const rehberOku = (a) => [...icRehber(a), ...kopyalar(a).map((k) => k.asil)];
// Kullanıcının verdiği okuma sırası, defter.md içinde numaralı liste olarak durur.
function siraOku(a) {
  return [...(oku(rehberYolu(a)) || '').matchAll(/^\d+\. `(.+)`$/gm)].map(([, r]) => (r.startsWith('~/') ? path.join(EV, r.slice(2)) : path.resolve(a.kok, r)));
}
const sirala = (l, sira) => { const n = (p) => { const i = sira.indexOf(p); return i < 0 ? sira.length : i; }; return [...l].sort((x, y) => n(x) - n(y)); };
const bastanlar = (a) => Object.entries(ajan(a)).filter(([, s]) => s.d === 'bastan').map(([p]) => p);
function rehberYaz(a, hepsi, sira = siraOku(a)) {
  const p = rehberYolu(a), ic = (x) => x.startsWith(a.kok + '/');
  const liste = hepsi.filter(ic), dis = new Set(hepsi.filter((x) => !ic(x)));
  for (const k of kopyalar(a)) if (!dis.has(k.asil)) fs.rmSync(k.p);
  for (const x of dis) {
    const d = dosyalar.get(x), k = kopyaYolu(a, x); if (!d) continue;
    fs.mkdirSync(path.dirname(k), { recursive: true }); fs.writeFileSync(k, kopyaMetni(x, d.metin));
  }
  try { fs.rmdirSync(path.join(a.kok, ORTAK_KLASOR)); } catch {}   // yalnız boşsa silinir
  if (!liste.length && !sira.length) { fs.rmSync(p, { force: true }); return; }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const satirlar = sirala(new Set(liste), sira).map((y) => '@' + path.relative(path.dirname(p), y).replace(/ /g, '\\ '));
  fs.writeFileSync(p, `# Clue\n\n${cevir('ruleListNote')}\n\n${sira.length ? `${cevir('ruleOrderNote')}\n\n${sira.map((y, i) => `${i + 1}. \`${ic(y) ? path.relative(a.kok, y) : evli(y)}\``).join('\n')}\n` : ''}${sira.length && satirlar.length ? '\n' : ''}${satirlar.length ? satirlar.join('\n') + '\n' : ''}`);
}
function dogalBaslangic(a) {
  const l = [];
  const varsa = (p) => { if (dosyalar.has(p)) { l.push(p); return true; } return false; };
  varsa(path.join(CLAUDE, 'CLAUDE.md'));
  for (const d of dosyalar.values()) if (d.alan === GENEL && d.rel.startsWith('rules/') && !kosullu(d)) l.push(d.yol);
  if (a.id !== GENEL) {
    const claude = ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'].map((x) => varsa(path.join(a.kok, x))).some(Boolean);
    if (!claude) ['AGENTS.md', '.claude/AGENTS.md'].forEach((x) => varsa(path.join(a.kok, x)));
    for (const d of dosyalar.values()) if (d.alan === a.id && !d.hafiza && d.rel.startsWith('.claude/rules/') && !kosullu(d)) l.push(d.yol);
    varsa(path.join(a.hafiza, 'MEMORY.md'));
  }
  return l;
}
function ajan(a) {
  const ay = ayarlar(a);
  const r = ajanDurumu({ baslangic: [...dogalBaslangic(a), ...rehberOku(a)], dosyalar, ...ay });
  for (const d of dosyalar.values()) {
    if (r.durum[d.yol] || (d.alan !== a.id && d.alan !== GENEL)) continue;
    r.durum[d.yol] = { d: ay.gizliMi(d.yol) ? 'gizli' : d.hafiza || [...r.klasorler].some((k) => d.yol.startsWith(k + '/')) ? 'klasor' : 'habersiz' };
  }
  return r.durum;
}

function gorunurluk(a, p, istenen) {
  const d = dosyalar.get(p);
  if (!d) throw hata(404, 'errFileNotFound');
  if (a.id === GENEL) throw hata(400, 'errPerAgent');
  if (d.hafiza) throw hata(400, 'memoryManaged');
  const yabanci = d.alan !== a.id && d.alan !== GENEL;
  const ap = path.join(a.kok, '.claude/settings.local.json');
  const ham = oku(ap);
  let j;
  try { j = JSON.parse(ham || '{}'); } catch { throw hata(409, 'errBrokenJson', null, { path: ap }); }
  const yasak = `Read(/${p})`;
  const deny = (j.permissions?.deny || []).filter((x) => x !== yasak);
  const haric = (j.claudeMdExcludes || []).filter((x) => x !== p);
  const rehber = rehberOku(a).filter((x) => x !== p);
  if (istenen === 'gizli' && !yabanci) { deny.push(yasak); haric.push(p); }
  const uygula = () => {
    const y = structuredClone(j);
    if (deny.length || y.permissions?.deny) { y.permissions ??= {}; if (deny.length) y.permissions.deny = deny; else delete y.permissions.deny; if (!Object.keys(y.permissions).length) delete y.permissions; }
    if (haric.length) y.claudeMdExcludes = haric; else delete y.claudeMdExcludes;
    if (JSON.stringify(y) !== JSON.stringify(j)) {
      fs.mkdirSync(path.dirname(ap), { recursive: true });
      fs.writeFileSync(ap, JSON.stringify(y, null, 2) + '\n');
      j = y;
    }
    rehberYaz(a, rehber);
  };
  uygula();
  let s = ajan(a)[p]?.d;
  if (istenen === 'bastan' && s !== 'bastan') { rehber.push(p); uygula(); }
  if (istenen === 'gerekince' && s === 'bastan') { haric.push(p); uygula(); }
  if (istenen === 'gizli' && yabanci && s) { deny.push(yasak); uygula(); }   // bir kural hâlâ yolunu söylüyorsa okumayı da kapat
  s = ajan(a)[p]?.d;
  const sira = siraOku(a);
  if (sira.length && sira.includes(p) !== (s === 'bastan')) rehberYaz(a, rehber, s === 'bastan' ? [...sira, p] : sira.filter((x) => x !== p));
  const oldu = istenen === 'gerekince' ? !['bastan', 'gizli'].includes(s) : s === istenen || (istenen === 'gizli' && yabanci && !s);
  if (!oldu) throw hata(409, 'errBlocked');
}

// ---------- simgeler: emoji, "ikon:ad:#renk" veya küçük PNG ----------
const SIMGE_DOSYASI = path.join(VERI, 'simgeler.json');
let simgeler = {}; try { simgeler = JSON.parse(oku(SIMGE_DOSYASI) || '{}'); } catch {}
const simgeYaz = () => { fs.writeFileSync(SIMGE_DOSYASI + '.yeni', JSON.stringify(simgeler)); fs.renameSync(SIMGE_DOSYASI + '.yeni', SIMGE_DOSYASI); };
const simgeUygun = (s) => typeof s === 'string' && (/^ikon:[a-z]+:#[0-9a-f]{6}$/.test(s) || (s.length < 120e3 && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s)) || (s.length <= 24 && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(s)));

// ---------- durum ----------
function sinirlar() {
  const out = [];
  for (const d of dosyalar.values()) {
    for (const m of d.metin.matchAll(/^\s*\|\s*`([^`]+\.md)`\s*\|.*\|\s*(\d+)\s*(?:satır|lines?)\s*\|\s*$/gm)) {
      const h = coz(m[1], 'kod', d.yol, baglam(d)).hedef;
      if (h && dosyalar.get(h).satir > Number(m[2])) out.push({ yol: h, satir: dosyalar.get(h).satir, sinir: Number(m[2]), kaynak: d.yol });
    }
  }
  return out;
}
const disari = (d) => ({ yol: d.yol, alan: d.alan, rel: d.rel, hafiza: d.hafiza, baslik: d.baslik, satir: d.satir, token: d.token, mtime: d.mtime,
  baglar: d.baglar.filter((l) => l.hedef || l.kirik).map((l) => ({ ref: l.ref, tur: l.tur, hedef: l.hedef, kirik: !!l.kirik })) });
const durum = () => ({
  alanlar: alanlar.map((a) => ({ id: a.id, ad: a.id === GENEL ? cevir('allAgents') : a.ad, kok: a.kok })),
  dosyalar: [...dosyalar.values()].map(disari),
  ajanlar: Object.fromEntries(alanlar.map((a) => [a.id, ajan(a)])),
  sinirlar: sinirlar(),
  sira: Object.fromEntries(alanlar.map((a) => [a.id, sirala(bastanlar(a), siraOku(a))])),
  siraVar: alanlar.filter((a) => a.id !== GENEL && siraOku(a).length).map((a) => a.id),
  simgeler,
  oksuz: alanlar.flatMap((a) => (a.id === GENEL ? [] : kopyalar(a).filter((k) => !dosyalar.has(k.asil)).map((k) => ({ alan: a.id, asil: k.asil })))),
});

// ---------- dosya işlemleri ----------
const dosyaSart = (p) => dosyalar.get(p) || (() => { throw hata(404, 'errFileMoved'); })();
function yeniYol(a, rel) {
  if (typeof rel !== 'string' || !rel.trim()) throw hata(400, 'errNameEmpty');
  if (!rel.endsWith('.md')) rel += '.md';
  const p = path.resolve(a.kok, rel);
  if (!p.startsWith(a.kok + '/') || rel.split('/').some((x) => x === '..' || ATLA.has(x) || x === '.git')) throw hata(400, 'errPathNotAllowed');
  let ust = path.dirname(p);
  while (!fs.existsSync(ust)) ust = path.dirname(ust);
  if (!(fs.realpathSync(ust) + '/').startsWith(fs.realpathSync(a.kok) + '/')) throw hata(400, 'errPathOutside');
  if (fs.existsSync(p)) throw hata(409, 'errFileExists');
  return p;
}
function tasi(p, rel) {
  const d = dosyaSart(p);
  if (d.hafiza) throw hata(400, 'memoryManaged');
  const a = alanBul(d.alan);
  const y = yeniYol(a, rel);
  const isler = new Map();
  for (const k of dosyalar.values()) {
    const kok = baglam(k).kok;
    const yeniYer = k.yol === p ? y : k.yol;
    const deg = [];
    for (const l of k.baglar) {
      if (!l.hedef) continue;
      if (l.hedef !== p && !(k.yol === p && l.bicim === 'goreli')) continue;
      deg.push([l, yeniRef(l, yeniYer, l.hedef === p ? y : l.hedef, kok, EV)]);
    }
    let m = k.metin;
    for (const [l, r] of deg.sort((x, z) => z[0].bas - x[0].bas)) m = m.slice(0, l.bas) + r + m.slice(l.son);
    if (m !== k.metin) isler.set(k.yol, m);
  }
  // önce yedek, sonra taşıma, en son göndermeler
  const eskiMetin = d.metin;
  const eskiRehber = alanlar.filter((x) => x.id !== GENEL).map((x) => [x, rehberOku(x), siraOku(x)]).filter(([, l, s]) => l.includes(p) || s.includes(p));
  fs.mkdirSync(path.dirname(y), { recursive: true });
  fs.renameSync(p, y);
  dosyalar.delete(p);
  surumSakla(y, eskiMetin, 'sen');
  let n = 0;
  for (const [k, m] of isler) { yaz(k === p ? y : k, m); if (k !== p) n++; }
  for (const x of alanlar) {
    const ap = path.join(x.kok, '.claude/settings.local.json');
    const ham = x.id === GENEL ? null : oku(ap);
    if (!ham || !ham.includes(p)) continue;
    try {
      const j = JSON.parse(ham);
      if (j.permissions?.deny) j.permissions.deny = j.permissions.deny.map((q) => (q === `Read(/${p})` ? `Read(/${y})` : q));
      if (j.claudeMdExcludes) j.claudeMdExcludes = j.claudeMdExcludes.map((q) => (q === p ? y : q));
      fs.writeFileSync(ap, JSON.stringify(j, null, 2) + '\n');
    } catch {}
  }
  tara();
  const yeniAd = (q) => (q === p ? y : q);
  for (const [x, l, s] of eskiRehber) rehberYaz(x, l.map(yeniAd), s.map(yeniAd));
  if (simgeler[p]) { simgeler[y] = simgeler[p]; delete simgeler[p]; simgeYaz(); }
  return { yol: y, guncellenen: n };
}
function bagla(kimden, kime) {
  const a = dosyaSart(kimden), b = dosyaSart(kime);
  if (kimden === kime) throw hata(400, 'errLinkSelf');
  if (a.baglar.some((l) => l.hedef === kime)) throw hata(409, 'errAlreadyLinked');
  const kok = baglam(a).kok;
  const ref = kime.startsWith(kok + '/') ? path.relative(kok, kime) : '~/' + path.relative(EV, kime);
  const satir = `- \`${ref}\`: ${b.baslik}`;
  let m = a.metin.replace(/\s*$/, '\n');
  const bas = new RegExp(`^## (?:${herDilde('relatedFiles')})[ \\t]*\\n`, 'm').exec(m);
  if (bas) {
    const from = bas.index + bas[0].length;
    const sonraki = m.slice(from).search(/^#{1,2} /m);
    const son = sonraki < 0 ? m.length : from + sonraki;
    m = m.slice(0, son).replace(/\s*$/, '\n') + satir + '\n' + (sonraki < 0 ? '' : '\n' + m.slice(son));
  } else m += `\n## ${cevir('relatedFiles')}\n\n${satir}\n`;
  yaz(kimden, m);
  baglariKur();
}

// ---------- Claude ----------
const sohbetler = new Map();
const ACIK_DOSYA = new RegExp(`^\\[(?:${herDilde('openFileNote', '[^\\]]*')})\\]\\s*`);
function sohbet(req, res, g) {
  const a = alanBul(g.alan);
  if (!a) throw hata(400, 'errAgentNotFound');
  if (typeof g.mesaj !== 'string' || !g.mesaj.trim()) throw hata(400, 'errMessageEmpty');
  if (g.oturum && !/^[0-9a-f-]{36}$/.test(g.oturum)) throw hata(400, 'errSession');
  const mod = g.mod === 'duzenle' ? 'duzenle' : 'oku';
  const model = ['opus', 'sonnet', 'haiku'].includes(g.model) ? g.model : null;
  const acik = g.dosya && dosyalar.get(g.dosya);
  const mesaj = (acik ? `[${cevir('openFileNote', { path: acik.yol })}]\n\n` : '') + g.mesaj;
  const arac = mod === 'duzenle' ? 'Read,Grep,Glob,Edit,Write' : 'Read,Grep,Glob';
  const arg = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools', arac, '--strict-mcp-config',
    '--permission-mode', mod === 'duzenle' ? 'acceptEdits' : 'manual', '--permission-prompts', 'none', '--append-system-prompt', cevir(mod === 'duzenle' ? 'instructionsEdit' : 'instructionsRead')];
  if (model) arg.push('--model', model);
  if (g.oturum) arg.push('--resume', g.oturum, ...(g.catalla ? ['--fork-session'] : []));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDE|DEFTER)/.test(k)));
  env.PATH = [path.dirname(CLAUDE_BIN), path.dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');
  const c = spawn(CLAUDE_BIN, arg, { cwd: a.kok, env });
  const id = crypto.randomUUID();
  sohbetler.set(id, c);
  res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store' });
  const yolla = (o) => { if (!res.writableEnded) res.write(JSON.stringify(o) + '\n'); };
  yolla({ t: 'id', id });
  let kalan = '', err = '', bitti = false;
  const isle = (s) => {
    let o; try { o = JSON.parse(s); } catch { return; }
    if (o.type === 'system' && o.subtype === 'init') yolla({ t: 'oturum', oturum: o.session_id, model: o.model });
    else if (o.type === 'stream_event' && !o.parent_tool_use_id) {
      const e = o.event;
      if (e.type === 'content_block_start' && e.content_block?.type === 'text') yolla({ t: 'yeni' });
      if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') yolla({ t: 'metin', s: e.delta.text });
    } else if (o.type === 'assistant') {
      for (const b of o.message.content) if (b.type === 'tool_use') yolla({ t: 'arac', ad: b.name, yol: b.input?.file_path || b.input?.path || null, ne: b.input?.pattern || null });
    } else if (o.type === 'result') { bitti = true; yolla({ t: 'son', hata: o.is_error ? String(o.result || o.subtype) : null }); }
  };
  c.stdout.setEncoding('utf8');
  c.stdout.on('data', (d) => { kalan += d; const s = kalan.split('\n'); kalan = s.pop(); s.forEach(isle); });
  c.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
  c.on('error', (e) => { yolla({ t: 'son', hata: cevir('errClaudeStart', { reason: e.message }) }); res.end(); });
  c.on('close', (kod) => { sohbetler.delete(id); if (kalan) isle(kalan); if (!bitti) yolla({ t: 'son', hata: kod === null ? cevir('stopped') : cevir('errClaudeExit', { code: kod, detail: err.trim() }) }); res.end(); });
  res.on('close', () => { if (!bitti) c.kill(); });
  c.stdin.end(mesaj);
}

// ---------- canlı izleme ----------
const dinleyenler = new Set();
const bildir = (o) => { for (const r of dinleyenler) r.write(`data: ${JSON.stringify(o)}\n\n`); };
const bekleyen = new Set();
let zaman;
function degisti(p) {
  if (/(^|\/)(node_modules|\.git|\.venv)\//.test(p) || p.includes('/' + ORTAK_KLASOR)) return;
  bekleyen.add(p);
  clearTimeout(zaman);
  zaman = setTimeout(() => {
    const l = [...bekleyen]; bekleyen.clear();
    let tam = false; const degisen = [];
    for (const q of l) {
      if (q.endsWith('.md')) {
        const e = dosyalar.get(q), yeni = oku(q);
        if (e && yeni === e.metin) continue;
        if (e && yeni !== null && kendiYazdigim.get(q) !== ozet(yeni)) surumSakla(q, e.metin, 'ajan');
        if (e && yeni === null) surumSakla(q, e.metin, 'ajan');
        degisen.push(q); tam = true;
      } else if (/settings(\.local)?\.json$/.test(q)) tam = true;
      else if (!path.extname(q) && (klasorSeti.has(q) !== fs.existsSync(q))) tam = true;
    }
    if (tam) { tara(); bildir({ t: 'degisti', yollar: degisen }); }
  }, 200);
}
function izle() {
  const kur = (dir, recursive, suz) => { try { fs.watch(dir, { recursive }, (_, f) => { if (f && (!suz || suz(f))) degisti(path.join(dir, f)); }).on('error', () => {}); } catch {} };
  kur(TARANAN, true);
  kur(CLAUDE, false, (f) => /\.(md|json)$/.test(f));
  for (const alt of ['rules', 'agents', 'commands']) kur(path.join(CLAUDE, alt), true);
  for (const a of alanlar) if (a.hafiza) kur(a.hafiza, true);
}

// ---------- açık Claude sohbetleri ----------
// Claude Code her sohbeti ~/.claude/projects altında satır satır yazar. Yalnız yeni eklenen satırlar okunur.
const konumlar = new Map(), bekleyenKayit = new Map(), gorulenArac = new Set(), yeniOturum = new Set();
const slugAlan = () => new Map(alanlar.filter((a) => a.id !== GENEL).map((a) => [sluglastir(a.kok), a]));
const kayitlar = (a) => { const dir = path.join(PROJELER, sluglastir(a.kok)); try { return fs.readdirSync(dir).filter((x) => x.endsWith('.jsonl')).map((x) => { const p = path.join(dir, x), s = fs.statSync(p); return { p, id: x.slice(0, -6), boy: s.size, mtime: s.mtimeMs }; }); } catch { return []; } };
function parcaOku(p, bas, son) { const f = fs.openSync(p, 'r'); try { const b = Buffer.alloc(son - bas); fs.readSync(f, b, 0, b.length, bas); return b; } finally { fs.closeSync(f); } }
const basliklar = new Map();
function sohbetListesi() {
  const l = oturumlar.liste(), bilinen = new Set(l.map((k) => k.cli)), out = [];
  const alanAdi = (cwd) => alanlar.find((a) => a.id !== GENEL && (cwd === a.kok || cwd.startsWith(a.kok + '/')))?.id || null;
  for (const k of l) out.push({ ...k, alan: alanAdi(k.cwd), klasor: path.basename(k.cwd) });
  // Claude'un kenar çubuğunda olmayanlar: terminalden veya buradan açılanlar
  for (const a of alanlar) if (a.id !== GENEL) {
    for (const k of kayitlar(a).filter((k) => !bilinen.has(k.id)).sort((x, y) => y.mtime - x.mtime).slice(0, 30)) out.push(((k) => {
      let e = basliklar.get(k.p);
      if (!e || e.boy !== k.boy) {
        const m = parcaOku(k.p, Math.max(0, k.boy - 400e3), k.boy).toString('utf8');
        const son = (re) => { const l = [...m.matchAll(re)]; try { return l.length ? JSON.parse(`"${l.at(-1)[1]}"`) : null; } catch { return null; } };
        e = { boy: k.boy, baslik: son(/"customTitle":"((?:[^"\\]|\\.)*)"/g) || son(/"aiTitle":"((?:[^"\\]|\\.)*)"/g) || son(/"lastPrompt":"((?:[^"\\]|\\.)*)"/g) || e?.baslik || '' };
        basliklar.set(k.p, e);
      }
      return { id: k.id, cli: k.id, terminal: true, alan: a.id, klasor: a.ad, baslik: e.baslik.replace(ACIK_DOSYA, '').slice(0, 90), mtime: k.mtime };
    })(k));
  }
  // Clue'da taşınanlar. Hedef klasör silinmişse sohbet kendi klasöründe görünür.
  return out.map((s) => { const a = alanBul(oturumlar.tasinan(s.id)); return a && a.id !== GENEL ? { ...s, alan: a.id, klasor: a.ad, tasindi: s.klasor || cevir('noFolder') } : s; });
}
function dokunulan(a, ad, g) {
  const tek = g?.file_path || g?.notebook_path;
  if (tek) return [path.resolve(a.kok, tek)];
  const k = ad === 'Bash' && typeof g?.command === 'string' && g.command.includes('.md') ? g.command.split('<<')[0].replace(/\\ /g, ' ') : null;
  if (!k) return [];
  const gecer = (s) => { const i = k.indexOf(s); return i >= 0 && !/[\w/.-]/.test(k[i - 1] || ' ') && !/[\w-]/.test(k[i + s.length] || ' '); };
  return [...dosyalar.values()].filter((d) => gecer(d.yol) || gecer(evli(d.yol)) || (d.alan === a.id && !d.hafiza && (gecer(d.rel) || gecer('./' + d.rel)))).map((d) => d.yol).slice(0, 12);
}
function satirIsle(a, oturum, satir) {
  let o; try { o = JSON.parse(satir); } catch { return; }
  if (o.isSidechain || (o.timestamp && Date.now() - Date.parse(o.timestamp) > 20e3)) return;
  const yolla = (e) => bildir({ t: 'canli', alan: a.id, oturum, ...e });
  const arac = (id, ad, g) => {
    if (!id || gorulenArac.has(id)) return; gorulenArac.add(id); if (gorulenArac.size > 5000) gorulenArac.clear();
    yolla({ e: 'basla', id, ad, yaz: /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(ad), yollar: dokunulan(a, ad, g), ne: String(g?.description || g?.pattern || g?.query || '').slice(0, 60) });
  };
  if (o.type === 'call-started') arac(o.toolUseId, o.name, o.input);
  else if (o.type === 'assistant') {
    for (const b of o.message?.content || []) if (b.type === 'tool_use') arac(b.id, b.name, b.input);
    if (o.message?.stop_reason === 'end_turn') yolla({ e: 'cevap' });
  } else if (o.type === 'user' && !o.isMeta) {
    const c = o.message?.content, l = Array.isArray(c) ? c : [];
    const sonuc = l.filter((b) => b.type === 'tool_result');
    for (const b of sonuc) yolla({ e: 'bitir', id: b.tool_use_id });
    if (!sonuc.length && (typeof c === 'string' || l.some((b) => b.type === 'text'))) { yolla({ e: 'istek', ilk: yeniOturum.has(oturum) }); yeniOturum.delete(oturum); }
  }
}
function kayitOku(a, p) {
  let boy; try { boy = fs.statSync(p).size; } catch { return; }
  if (!konumlar.has(p)) yeniOturum.add(path.basename(p, '.jsonl'));
  let bas = konumlar.get(p) ?? 0;
  if (boy < bas) bas = 0;
  if (boy - bas > 4e6) bas = boy - 4e6;
  if (boy === bas) return;
  const b = parcaOku(p, bas, boy), son = b.lastIndexOf(10);
  if (son < 0) return;
  konumlar.set(p, bas + son + 1);
  for (const s of b.subarray(0, son).toString('utf8').split('\n')) if (s) satirIsle(a, path.basename(p, '.jsonl'), s);
}
function sohbetleriIzle() {
  for (const a of alanlar) if (a.id !== GENEL) for (const k of kayitlar(a)) konumlar.set(k.p, k.boy);
  try {
    fs.watch(PROJELER, { recursive: true }, (_, f) => {
      const m = f && /^([^/]+)\/([^/]+\.jsonl)$/.exec(f); if (!m) return;
      const a = slugAlan().get(m[1]); if (!a || bekleyenKayit.has(f)) return;
      bekleyenKayit.set(f, setTimeout(() => { bekleyenKayit.delete(f); try { kayitOku(a, path.join(PROJELER, f)); } catch (e) { console.error(e.message); } }, 40));
    }).on('error', () => {});
  } catch {}
}

let masaZaman = null;
function masaustunuIzle() {
  try { fs.watch(ONBELLEK, { recursive: true }, () => { if (!masaZaman) masaZaman = setTimeout(() => { masaZaman = null; bildir({ t: 'sohbetler' }); }, 1200); }).on('error', () => {}); } catch {}
  try { fs.watch(MASAUSTU, { recursive: true }, (_, f) => { if (f?.endsWith('.json') && !masaZaman) masaZaman = setTimeout(() => { masaZaman = null; bildir({ t: 'sohbetler' }); }, 1200); }).on('error', () => {}); } catch {}
}

const TRASH_BIN = process.env.DEFTER_TRASH_BIN || '/usr/bin/trash';
const OSASCRIPT_BIN = '/usr/bin/osascript';
const TRASH_JXA = 'ObjC.import("Foundation"); function run(argv) { if (!$.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(argv[0]), null, null)) throw new Error("trash failed"); }';

// macOS 15 added /usr/bin/trash; macOS 13 and 14 use Foundation via JXA (no Finder automation permission needed).
function moveToTrash(filePath) {
  return new Promise((ok, no) => {
    const fallback = () => execFile(OSASCRIPT_BIN, ['-l', 'JavaScript', '-e', TRASH_JXA, '--', filePath], (err) => (err ? no(hata(500, 'errTrash')) : ok()));
    execFile(TRASH_BIN, [filePath], (err) => {
      if (!err) return ok();
      if (err.code === 'ENOENT') return fallback();
      no(hata(500, 'errTrash'));
    });
  });
}

// ---------- http ----------
const TURLER = { '.json': 'application/json; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const govde = (req) => new Promise((ok, no) => {
  let s = ''; req.setEncoding('utf8');
  req.on('data', (d) => { s += d; if (s.length > 5e6) { no(hata(413, 'errTooLarge')); req.destroy(); } });
  req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { no(hata(400, 'errBadRequest')); } });
});
const YOLLAR = {
  'GET /api/durum': () => durum(),
  'GET /api/araclar': (q) => { const a = alanBul(q.get('a')); if (!a || a.id === GENEL) throw hata(400, 'errAgentNotFound'); return araclar({ kok: a.kok, claude: CLAUDE, claudeJson: CLAUDE_JSON }); },
  'GET /api/dosya': (q) => { const d = dosyaSart(q.get('p')); return { metin: d.metin, ozet: ozet(d.metin) }; },
  'POST /api/dosya': (q, g) => {
    const d = dosyaSart(g.p);
    if (typeof g.metin !== 'string') throw hata(400, 'errNoText');
    const disk = oku(g.p);
    if (disk !== null && ozet(disk) !== g.ozet) throw hata(409, 'errChangedWhileWriting', { metin: disk, ozet: ozet(disk) });
    yaz(d.yol, g.metin); baglariKur();
    bildir({ t: 'degisti', yollar: [d.yol], kaynak: g.istemci });
    return { ozet: ozet(g.metin) };
  },
  'POST /api/yeni': (q, g) => {
    const a = alanBul(g.alan); if (!a) throw hata(400, 'errFolderNotFound');
    const p = yeniYol(a, g.rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, `# ${path.basename(p, '.md')}\n`, { flag: 'wx' });
    tara(); bildir({ t: 'degisti', yollar: [p] });
    return { yol: p };
  },
  // Yeni ajan: masaüstünde klasör + AGENTS.md. Klasör var ama içinde MD yoksa yalnız dosya eklenir.
  'POST /api/yeni-klasor': (q, g) => {
    const ad = typeof g.ad === 'string' ? g.ad.trim() : '', kok = path.join(TARANAN, ad);
    if (!ad || ad.length > 100 || /[\/\\:\0]/.test(ad) || ad.startsWith('.') || ad.endsWith('.app') || ad === GENEL || kok === BURASI) throw hata(400, 'errFolderName');
    if (alanlar.some((a) => a.id.toLowerCase() === ad.toLowerCase())) throw hata(409, 'errFolderExists');
    const st = fs.lstatSync(kok, { throwIfNoEntry: false });
    if (st && !st.isDirectory()) throw hata(409, 'errDesktopTaken');
    fs.mkdirSync(kok, { recursive: true });
    const p = path.join(kok, 'AGENTS.md');
    if (!fs.existsSync(p)) fs.writeFileSync(p, `# ${ad}\n`, { flag: 'wx' });
    tara(); bildir({ t: 'degisti', yollar: [p] });
    return { alan: ad };
  },
  'POST /api/tasi': (q, g) => { const r = tasi(g.p, g.rel); bildir({ t: 'degisti', yollar: [r.yol] }); return r; },
  'POST /api/bagla': (q, g) => { bagla(g.kimden, g.kime); bildir({ t: 'degisti', yollar: [g.kimden] }); return {}; },
  'POST /api/cop': async (q, g) => {
    const d = dosyaSart(g.p); surumSakla(d.yol, d.metin, 'sen');
    await moveToTrash(d.yol);
    for (const x of alanlar) if (x.id !== GENEL) { const l = rehberOku(x), s = siraOku(x), f = (q) => q !== d.yol; if (l.includes(d.yol) || s.includes(d.yol)) rehberYaz(x, l.filter(f), s.filter(f)); }
    tara(); bildir({ t: 'degisti', yollar: [d.yol] }); return {};
  },
  'POST /api/gorunurluk': (q, g) => {
    const a = alanBul(g.alan); if (!a) throw hata(400, 'errAgentNotFound');
    if (!['bastan', 'gerekince', 'gizli'].includes(g.durum)) throw hata(400, 'errState');
    for (const p of g.yollar || [g.p]) gorunurluk(a, p, g.durum);
    bildir({ t: 'degisti', yollar: [] }); return {};
  },
  'POST /api/sira': (q, g) => {
    const a = alanBul(g.alan); if (!a || a.id === GENEL) throw hata(400, 'errAgentNotFound');
    if (!Array.isArray(g.yollar)) throw hata(400, 'errOrder');
    const b = new Set(bastanlar(a)), l = [...new Set(g.yollar)].filter((p) => b.has(p));
    rehberYaz(a, rehberOku(a), l.length ? [...l, ...sirala(b, siraOku(a)).filter((p) => !l.includes(p))] : []);
    bildir({ t: 'degisti', yollar: [] }); return {};
  },
  'POST /api/simge': (q, g) => {
    if (typeof g.k !== 'string' || !alanlar.some((a) => g.k === a.kok || g.k.startsWith(a.kok + '/') || (a.hafiza && g.k.startsWith(a.hafiza + '/')))) throw hata(400, 'errIconPath');
    if (g.s && !simgeUygun(g.s)) throw hata(400, 'errIcon');
    if (g.s) simgeler[g.k] = g.s; else delete simgeler[g.k];
    simgeYaz(); bildir({ t: 'degisti', yollar: [] }); return {};
  },
  'GET /api/gecmis': (q) => {
    const dir = gecmisDizini(dosyaSart(q.get('p')).yol);
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.md')).sort().reverse().map((x) => { const [z, k] = x.slice(0, -3).split('-'); return { id: x, zaman: Number(z), kim: k, metin: oku(path.join(dir, x)) }; }) : [];
  },
  'GET /api/ara': (q) => {
    const s = (q.get('q') || '').toLocaleLowerCase(dil()); if (s.length < 2) return [];
    const out = [];
    for (const d of dosyalar.values()) {
      const i = d.metin.toLocaleLowerCase(dil()).indexOf(s);
      if (i >= 0) { const b = d.metin.lastIndexOf('\n', i) + 1, e = d.metin.indexOf('\n', i); out.push({ yol: d.yol, satir: d.metin.slice(b, e < 0 ? undefined : e).trim().slice(0, 160) }); }
      if (out.length >= 40) break;
    }
    return out;
  },
  'GET /api/sohbetler': () => [...sohbetListesi(), ...chatler()].map((s) => (s.baslik ? s : { ...s, baslik: cevir('untitledChat') })),
  'POST /api/kopya-sil': (q, g) => { const a = alanBul(g.alan); for (const k of a ? kopyalar(a) : []) if (k.asil === g.asil) fs.rmSync(k.p); bildir({ t: 'degisti', yollar: [] }); return {}; },
  'POST /api/arsiv': (q, g) => { if (!['defter', 'claude', 'cikar'].includes(g.nerede)) throw hata(400, 'errArchive'); oturumlar.arsivle(g.id, g.nerede); bildir({ t: 'sohbetler' }); return {}; },
  'POST /api/sohbet-tasi': (q, g) => {
    const s = sohbetListesi().find((x) => x.id === g.id);
    if (!s) throw hata(404, 'errChatNotFound');
    if (g.alan !== null && (g.alan === GENEL || !alanBul(g.alan))) throw hata(400, 'errFolderNotFound');
    oturumlar.tasi(s.id, g.alan); bildir({ t: 'sohbetler' }); return {};
  },
  'POST /api/claude-ac': async (q, g) => {
    if (!/^(local_)?[0-9a-f-]{36}$/.test(g.id || '')) throw hata(400, 'errChat');
    await new Promise((ok, no) => execFile('/usr/bin/open', [`claude://claude.ai/${g.id.startsWith('local_') ? 'epitaxy' : 'chat'}/${g.id}`], (e) => (e ? no(hata(500, 'errClaudeApp')) : ok()))); return {};
  },
  'POST /api/dur': (q, g) => { sohbetler.get(g.id)?.kill(); return {}; },
};

const istek = async (req, res) => {
  const json = (kod, o) => { res.writeHead(kod, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
  try {
    if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host)) return json(403, { hata: cevir('errForbidden') });
    const u = new URL(req.url, `http://${req.headers.host}`);
    if (u.pathname.startsWith('/api/') || u.pathname === '/resim') {
      const k = req.headers['x-anahtar'] || (req.method === 'GET' ? u.searchParams.get('k') : null);
      if (k !== ANAHTAR) return json(403, { hata: cevir('errReload') });
    }
    if (u.pathname === '/api/olay') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write(': merhaba\n\n'); dinleyenler.add(res); res.on('close', () => dinleyenler.delete(res)); return;
    }
    if (u.pathname === '/resim') {
      const d = dosyaSart(u.searchParams.get('d')), p = path.resolve(path.dirname(d.yol), u.searchParams.get('p') || '');
      const tur = TURLER[path.extname(p).toLowerCase()];
      if (!tur?.startsWith('image/') || !p.startsWith(TARANAN + '/') || !fs.existsSync(p)) return json(404, { hata: cevir('errNoImage') });
      res.writeHead(200, { 'content-type': tur }); return void fs.createReadStream(p).pipe(res);
    }
    if (u.pathname.startsWith('/api/')) {
      const g = req.method === 'POST' ? await govde(req) : null;
      if (u.pathname === '/api/sohbet' && g) return sohbet(req, res, g);
      const f = YOLLAR[`${req.method} ${u.pathname}`];
      if (!f) return json(404, { hata: cevir('errNone') });
      return json(200, await f(u.searchParams, g));
    }
    const pub = path.join(BURASI, 'public');
    const p = path.join(pub, u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname));
    if (!p.startsWith(pub + '/') || !fs.existsSync(p) || !TURLER[path.extname(p)]) return json(404, { hata: cevir('errNone') });
    const bas = { 'content-type': TURLER[path.extname(p)], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
      'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'" };
    const ic = await fsp.readFile(p);
    res.writeHead(200, bas); res.end(p.endsWith('index.html') ? ic.toString().replace('__ANAHTAR__', ANAHTAR).replace('__DILLER__', Object.keys(DILLER).join(',')) : ic);
  } catch (e) {
    if (!e.kod) console.error(e);
    if (!res.headersSent) json(typeof e.kod === 'number' ? e.kod : 500, { hata: e.kod ? e.message : cevir('errUnexpected') + e.message, ...(e.ek || {}) }); else res.end();
  }
};
const sunucu = http.createServer((req, res) => istekDili.run(Object.hasOwn(DILLER, req.headers['x-dil'] || '') ? req.headers['x-dil'] : 'en', () => istek(req, res)));
const kapat = () => { for (const c of sohbetler.values()) c.kill(); process.exit(0); };
process.on('SIGTERM', kapat); process.on('SIGINT', kapat);
tara(); izle(); sohbetleriIzle(); masaustunuIzle();
sunucu.listen(PORT, '127.0.0.1', () => console.log(`Clue: http://localhost:${PORT}`));
