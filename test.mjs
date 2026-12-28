// Gerçek dosyalara dokunmaz: her şey geçici klasörde. Çalıştır: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import v8 from 'node:v8';
import { spawn } from 'node:child_process';
import { cevirici, dilBul } from './public/ceviri.js';
import { tokenTahmini } from './cekirdek.mjs';

const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'defter-')));
const y = (p, m) => { fs.mkdirSync(path.dirname(path.join(T, p)), { recursive: true }); fs.writeFileSync(path.join(T, p), m); return path.join(T, p); };
const oku = (p) => fs.readFileSync(path.join(T, p), 'utf8');
const A = y('kok/Ajan Bir/AGENTS.md', '# Harita\n\nKurgu: `kurallar/kurgu.md`, notlar `notlar/`.\nKopuk: `kurallar/yok.md`. Örnek: `videolar/<ad>/x.md`\n@kurallar/dil.md\n\n```\n`kurallar/kod-icinde.md`\n```\n');
const KURGU = y('kok/Ajan Bir/kurallar/kurgu.md', '# Kurgu\n\nBkz. [dil](dil.md) ve `kurallar/dil.md`.\n');
const DIL = y('kok/Ajan Bir/kurallar/dil.md', '# Dil\n');
const NOT = y('kok/Ajan Bir/notlar/bir.md', '# Not\n');
const YALNIZ = y('kok/Ajan Bir/baska/yalniz.md', '# Yalnız\n');
const ILKI = y('kok/Ajan Bir/baska/ilk.md', '# İlk\n');
y('kok/Ajan Bir/.claude/settings.local.json', '{"permissions":{"allow":["Bash(ls *)"]}}');
const STIL = y('kok/Ajan İki/STIL.md', '# Stil\n\nKısa yaz.\n');
const KAYIT = path.join('claude/projects', path.join(T, 'kok/Ajan Bir').replace(/[^a-zA-Z0-9]/g, '-'));
y(KAYIT + '/eski.jsonl', '');
const CLI = '11111111-1111-4111-8111-111111111111', KAYITLI = 'masa/h1/o1/local_a.json';
const kayit = (id, ek) => JSON.stringify({ sessionId: id, cliSessionId: CLI, title: 'Baş', cwd: path.join(T, 'kok/Ajan Bir'), lastActivityAt: 5000, isArchived: false, ...ek });
y(KAYITLI, kayit('local_a', { isStarred: true })); y('masa/h1/o1/local_b.json', kayit('local_b', { isArchived: true, cliSessionId: null })); y('masa/h2/o2/local_c.json', kayit('local_c', { lastActivityAt: 9 }));
y(KAYIT + '/' + CLI + '.jsonl', '');
const GENELK = y('claude/rules/genel.md', '# Genel\n');
const PORT = 8800 + (process.pid % 500);
const s = spawn(process.execPath, ['server.mjs'], { cwd: import.meta.dirname, env: { ...process.env, DEFTER_PORT: PORT, DEFTER_VERI: path.join(T, 'veri'), DEFTER_KOK: path.join(T, 'kok'), DEFTER_CLAUDE_DIR: path.join(T, 'claude'), DEFTER_MASAUSTU: path.join(T, 'masa'), DEFTER_ONBELLEK: path.join(T, 'onbellek') } });
await new Promise((ok, no) => { s.stdout.once('data', ok); s.stderr.once('data', (d) => no(new Error(String(d)))); });
test.after(() => { s.kill(); fs.rmSync(T, { recursive: true, force: true }); });
const U = `http://127.0.0.1:${PORT}`;
const K = /name="anahtar" content="(\w+)"/.exec(await (await fetch(U)).text())[1];
const api = async (p, g, h = { 'x-anahtar': K }) => { const r = await fetch(`${U}/api/${p}`, g ? { method: 'POST', headers: h, body: JSON.stringify(g) } : { headers: h }); return { kod: r.status, j: await r.json() }; };
const hal = async (p) => (await api('durum')).j.ajanlar['Ajan Bir'][p]?.d;
const AYAR = 'kok/Ajan Bir/.claude/settings.local.json', REHBER = 'kok/Ajan Bir/.claude/rules/defter.md';

test('anahtarsız istek ve klasör dışı yol reddedilir', async () => {
  assert.equal((await api('durum', null, {})).kod, 403);
  assert.equal((await api('dosya?p=/etc/passwd')).kod, 404);
  assert.equal((await api('yeni', { alan: 'Ajan Bir', rel: '../../kacak' })).kod, 400);
  assert.equal((await fetch(U + '/..%2fserver.mjs')).status, 404);
});
test('görünürlük doğru hesaplanır', async () => {
  assert.deepEqual(await Promise.all([A, DIL, GENELK, KURGU, NOT, YALNIZ].map(hal)), ['bastan', 'bastan', 'bastan', 'yol', 'klasor', 'habersiz']);
  const b = (await api('durum')).j.dosyalar.find((d) => d.yol === A).baglar;
  assert.deepEqual(b.filter((l) => l.kirik).map((l) => l.ref), ['kurallar/yok.md']);
  assert.ok(!b.some((l) => l.ref.includes('kod-icinde')));
});
test('token tahmini karakter sayısından hesaplanır ve dosyayla birlikte gelir', async () => {
  assert.deepEqual(['', 'abcd', 'abcde', 'şğıü', '🎬🎬🎬🎬'].map(tokenTahmini), [0, 1, 2, 1, 1]);
  const d = (await api('durum')).j.dosyalar.find((x) => x.yol === KURGU);
  assert.equal(d.token, tokenTahmini(oku('kok/Ajan Bir/kurallar/kurgu.md')));
});
test('baştan, gizli ve geri alma ayar dosyasını bozmaz', async () => {
  const once = JSON.parse(oku(AYAR));
  assert.equal((await api('gorunurluk', { alan: 'Ajan Bir', p: YALNIZ, durum: 'bastan' })).kod, 200);
  assert.equal(await hal(YALNIZ), 'bastan'); assert.match(oku(REHBER), /@\.\.\/\.\.\/baska\/yalniz\.md/);
  await api('gorunurluk', { alan: 'Ajan Bir', p: YALNIZ, durum: 'gizli' });
  assert.equal(await hal(YALNIZ), 'gizli'); assert.ok(JSON.parse(oku(AYAR)).permissions.deny.includes(`Read(/${YALNIZ})`));
  await api('gorunurluk', { alan: 'Ajan Bir', p: YALNIZ, durum: 'gerekince' });
  assert.equal(await hal(YALNIZ), 'habersiz'); assert.deepEqual(JSON.parse(oku(AYAR)), once); assert.ok(!fs.existsSync(path.join(T, REHBER)));
  for (const p of [A, GENELK]) { await api('gorunurluk', { alan: 'Ajan Bir', p, durum: 'gerekince' }); assert.notEqual(await hal(p), 'bastan'); await api('gorunurluk', { alan: 'Ajan Bir', p, durum: 'bastan' }); assert.equal(await hal(p), 'bastan'); }
  assert.deepEqual(JSON.parse(oku(AYAR)), once);
});
test('okuma sırası yazılır, değişikliği izler, kaldırılınca iz kalmaz', async () => {
  const sira = async () => (await api('durum')).j.sira['Ajan Bir'], once = await sira();
  assert.ok(!(await api('durum')).j.siraVar.length);
  await api('gorunurluk', { alan: 'Ajan Bir', p: ILKI, durum: 'bastan' });
  assert.equal((await api('sira', { alan: 'Ajan Bir', yollar: [ILKI, GENELK, KURGU] })).kod, 200);
  assert.deepEqual(await sira(), [ILKI, GENELK, ...once.filter((p) => p !== GENELK)]);
  assert.match(oku(REHBER), /^1\. `baska\/ilk\.md`$/m); assert.match(oku(REHBER), /^@\.\.\/\.\.\/baska\/ilk\.md$/m);
  const y = (await api('tasi', { p: ILKI, rel: 'baska/tek.md' })).j.yol; assert.equal((await sira())[0], y);
  await api('tasi', { p: y, rel: 'baska/ilk.md' }); assert.equal((await sira())[0], ILKI);
  await api('gorunurluk', { alan: 'Ajan Bir', p: ILKI, durum: 'gerekince' });
  assert.equal((await sira())[0], GENELK); assert.doesNotMatch(oku(REHBER), /ilk/);
  await api('sira', { alan: 'Ajan Bir', yollar: [] }); assert.deepEqual(await sira(), once); assert.ok(!fs.existsSync(path.join(T, REHBER)));
});
test('simge kaydedilir, geçersizi ve dışarıdaki yol reddedilir', async () => {
  for (const s of ['🎬', '❗️', 'ikon:yildiz:#d97757', 'data:image/png;base64,AAAA']) { assert.equal((await api('simge', { k: NOT, s })).kod, 200); assert.equal((await api('durum')).j.simgeler[NOT], s); }
  for (const s of ['<b>', 'abc', 'data:image/svg+xml;base64,AAAA', 'ikon:x:red']) assert.equal((await api('simge', { k: NOT, s })).kod, 400);
  assert.equal((await api('simge', { k: '/etc/passwd', s: '🎬' })).kod, 400);
  await api('simge', { k: NOT, s: null }); assert.deepEqual((await api('durum')).j.simgeler, {});
});
test('kayıt çakışmayı yakalar, geçmiş eski hâli tutar', async () => {
  const d = (await api('dosya?p=' + encodeURIComponent(NOT))).j;
  assert.equal((await api('dosya', { p: NOT, metin: '# Not 2\n', ozet: d.ozet })).kod, 200);
  assert.equal((await api('dosya', { p: NOT, metin: '# Ezme\n', ozet: d.ozet })).kod, 409);
  assert.equal(oku('kok/Ajan Bir/notlar/bir.md'), '# Not 2\n');
  assert.equal((await api('gecmis?p=' + encodeURIComponent(NOT))).j[0].metin, '# Not\n');
});
test('taşıma bütün göndermeleri düzeltir', async () => {
  await api('gorunurluk', { alan: 'Ajan Bir', p: KURGU, durum: 'gizli' });
  const r = await api('tasi', { p: DIL, rel: 'temel/dil.md' }); assert.equal(r.kod, 200);
  assert.equal(oku('kok/Ajan Bir/kurallar/kurgu.md'), '# Kurgu\n\nBkz. [dil](../temel/dil.md) ve `temel/dil.md`.\n');
  assert.match(oku('kok/Ajan Bir/AGENTS.md'), /^@temel\/dil\.md$/m);
  const k = (await api('tasi', { p: KURGU, rel: 'kurallar/alt/kurgu.md' })).j.yol;
  assert.match(oku('kok/Ajan Bir/kurallar/alt/kurgu.md'), /\]\(\.\.\/\.\.\/temel\/dil\.md\)/); assert.equal(await hal(k), 'gizli');
});
test('bağlama bir kez ekler', async () => {
  assert.equal((await api('bagla', { kimden: A, kime: YALNIZ })).kod, 200);
  assert.match(oku('kok/Ajan Bir/AGENTS.md'), /## Related files\n\n- `baska\/yalniz\.md`: Yalnız\n$/);
  assert.equal(await hal(YALNIZ), 'yol'); assert.equal((await api('bagla', { kimden: A, kime: YALNIZ })).kod, 409);
});
test('dışarıdan değişen dosyanın eski hâli saklanır', async () => {
  fs.writeFileSync(YALNIZ, '# Ajan yazdı\n');
  for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 100)); const g = (await api('gecmis?p=' + encodeURIComponent(YALNIZ))).j; if (g.length) { assert.equal(g[0].kim, 'ajan'); assert.equal(g[0].metin, '# Yalnız\n'); return; } }
  assert.fail('değişiklik görülmedi');
});

test('ortak kural iki ajana bağlanır, aslı değişince kopya yenilenir, kesilince gider', async () => {
  const dir = path.join(T, 'kok/Ajan Bir/.claude/rules/defter-ortak'), kopya = () => fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8');
  assert.equal((await api('gorunurluk', { alan: 'Ajan Bir', p: STIL, durum: 'bastan' })).kod, 200);
  assert.equal(await hal(STIL), 'bastan'); assert.match(kopya(), /Kısa yaz\./);
  assert.equal((await api('durum')).j.dosyalar.filter((d) => d.baslik === 'Stil').length, 1);
  const d = (await api('dosya?p=' + encodeURIComponent(STIL))).j;
  await api('dosya', { p: STIL, metin: '# Stil\n\nUzun yaz.\n', ozet: d.ozet }); assert.match(kopya(), /Uzun yaz\./);
  const yeni = (await api('tasi', { p: STIL, rel: 'kural/stil.md' })).j.yol;
  assert.equal(await hal(yeni), 'bastan'); assert.equal(fs.readdirSync(dir).length, 1); assert.match(kopya(), /kural\/stil\.md/);
  assert.equal((await api('gorunurluk', { alan: 'Ajan Bir', p: yeni, durum: 'gizli' })).kod, 200);
  assert.equal(await hal(yeni), undefined); assert.ok(!fs.existsSync(dir));
});
test('açık sohbetin okuduğu dosya canlı bildirilir, eski satırlar yok sayılır', async () => {
  const r = await fetch(`${U}/api/olay?k=${K}`), o = r.body.getReader(), c = new TextDecoder();
  const yaz = (x) => fs.appendFileSync(path.join(T, KAYIT, 'eski.jsonl'), JSON.stringify(x) + '\n');
  const simdi = new Date().toISOString(), arac = (id, input, timestamp, name = 'Read') => ({ type: 'assistant', timestamp, message: { content: [{ type: 'tool_use', id, name, input }] } });
  await new Promise((r) => setTimeout(r, 200));
  yaz(arac('eski', { file_path: A }, '2020-01-01T00:00:00Z')); yaz(arac('a1', { file_path: A }, simdi)); yaz(arac('a2', { command: 'cat baska/yalniz.md', description: 'x' }, simdi, 'Bash'));
  yaz({ type: 'user', timestamp: simdi, message: { content: [{ type: 'tool_result', tool_use_id: 'a1' }] } });
  let s = ''; const bitis = Date.now() + 5000;
  while (!s.includes('"bitir"') && Date.now() < bitis) s += c.decode((await Promise.race([o.read(), new Promise((r) => setTimeout(() => r({}), 5000))])).value || new Uint8Array());
  o.cancel();
  const l = s.split('\n').filter((x) => x.startsWith('data:')).map((x) => JSON.parse(x.slice(5))).filter((x) => x.t === 'canli');
  assert.deepEqual(l.map((x) => [x.e, x.id, x.yollar?.[0]]), [['basla', 'a1', A], ['basla', 'a2', YALNIZ], ['bitir', 'a1', undefined]]);
});
test('sohbetler Claude ile aynı, iki arşiv ayrı çalışır', async () => {
  const bul = async (id) => (await api('sohbetler')).j.find((x) => x.id === id), ISARET = path.join(T, KAYIT, CLI, 'archived.json');
  const a = await bul('local_a'); assert.deepEqual([a.sabit, a.arsiv, a.alan, a.baskaHesap], [true, null, 'Ajan Bir', false]);
  assert.equal((await bul('local_b')).arsiv, 'claude'); assert.equal((await bul('local_c')).baskaHesap, true); assert.equal((await bul('eski')).terminal, true);
  const once = oku(KAYITLI);
  await api('arsiv', { id: 'local_a', nerede: 'defter' }); assert.equal((await bul('local_a')).arsiv, 'defter'); assert.ok(!fs.existsSync(ISARET));
  await api('arsiv', { id: 'local_a', nerede: 'cikar' }); assert.equal((await bul('local_a')).arsiv, null); assert.ok(!fs.existsSync(ISARET));
  await api('arsiv', { id: 'local_a', nerede: 'claude' }); assert.equal((await bul('local_a')).arsiv, 'bekliyor'); assert.equal(JSON.parse(fs.readFileSync(ISARET)).archived, true); assert.equal(oku(KAYITLI), once);
  y(KAYITLI, kayit('local_a', { archivedInTerminalAtMs: 6000 })); assert.equal((await bul('local_a')).arsiv, 'claude');
  await api('arsiv', { id: 'local_a', nerede: 'cikar' }); assert.equal(JSON.parse(fs.readFileSync(ISARET)).archived, false);
  y(KAYITLI, kayit('local_a')); assert.equal((await bul('local_a')).arsiv, null);
  assert.equal((await api('arsiv', { id: 'local_b', nerede: 'cikar' })).kod, 409); assert.equal((await api('arsiv', { id: 'yok', nerede: 'defter' })).kod, 404);
  assert.equal((await api('claude-ac', { id: '../x' })).kod, 400);
});
test('sohbet başka klasöre taşınır, geri alınır, Claude kaydı değişmez', async () => {
  const bul = async (id) => (await api('sohbetler')).j.find((x) => x.id === id), once = oku(KAYITLI);
  for (const id of ['local_a', 'eski']) {
    assert.equal((await api('sohbet-tasi', { id, alan: 'Ajan İki' })).kod, 200);
    let a = await bul(id); assert.deepEqual([a.alan, a.klasor, a.tasindi], ['Ajan İki', 'Ajan İki', 'Ajan Bir']);
    await api('sohbet-tasi', { id, alan: null }); a = await bul(id); assert.deepEqual([a.alan, a.tasindi], ['Ajan Bir', undefined]);
  }
  assert.equal(oku(KAYITLI), once);
  assert.equal((await api('sohbet-tasi', { id: 'local_a', alan: 'yok' })).kod, 400); assert.equal((await api('sohbet-tasi', { id: 'local_a', alan: 'genel' })).kod, 400);
  assert.equal((await api('sohbet-tasi', { id: 'yok', alan: 'Ajan İki' })).kod, 404);
});
test('yeni klasör açılır, sohbet oraya taşınabilir, bozuk ad reddedilir', async () => {
  fs.mkdirSync(path.join(T, 'kok/Boş')); y('kok/dosya', 'x');
  for (const ad of ['Yeni Ajan ', 'Boş']) assert.equal((await api('yeni-klasor', { ad })).kod, 200);
  assert.equal(oku('kok/Yeni Ajan/AGENTS.md'), '# Yeni Ajan\n'); assert.equal(oku('kok/Boş/AGENTS.md'), '# Boş\n');
  assert.equal((await api('sohbet-tasi', { id: 'local_a', alan: 'Yeni Ajan' })).kod, 200);
  for (const ad of ['', '../kacak', '.gizli', 'x.app', 'genel', 5]) assert.equal((await api('yeni-klasor', { ad })).kod, 400);
  for (const ad of ['yeni ajan', 'dosya']) assert.equal((await api('yeni-klasor', { ad })).kod, 409);
});
test('normal sohbetler Claude\'un önbelleğinden okunur, bozuk kayıt listeyi silmez', async () => {
  const id = (n) => `${n}`.repeat(8) + '-1111-4111-8111-111111111111', sohbet = (n, ek) => ({ uuid: id(n), name: 'Sohbet ' + n, updated_at: '2026-12-01T10:00:00Z', is_starred: false, is_temporary: false, is_archived: false, project: null, ...ek });
  const ham = Buffer.concat([Buffer.from([0xff, 0x15, 0xfe]), Buffer.alloc(12), v8.serialize({ clientState: { queries: [
    { queryKey: ['chat_conversation_list', {}, 'infinite'], state: { data: { pages: [{ data: [sohbet(1), sohbet(2, { is_temporary: true })] }] } } },
    { queryKey: ['chat_conversation_list', {}], state: { data: { data: [sohbet(3, { is_starred: true, project: { name: 'Proje' } })] } } },
    { queryKey: ['current_account'], state: { data: { gizli: 'sizmasin' } } }] } })]);
  const boy = []; for (let n = ham.length; ; n = Math.floor(n / 128)) { boy.push((n % 128) | (n > 127 ? 128 : 0)); if (n < 128) break; }
  fs.mkdirSync(path.join(T, 'onbellek/1/00'), { recursive: true });
  fs.writeFileSync(path.join(T, 'onbellek/1/00/a'), Buffer.concat([Buffer.from([0xff, 0x11, 2, ...boy, 61 << 2, (ham.length - 1) & 255, (ham.length - 1) >> 8]), ham]));
  const al = async () => (await api('sohbetler')).j.filter((x) => x.chat);
  const l = await al(); assert.deepEqual(l.map((x) => [x.id, x.baslik, x.sabit, x.klasor]), [[id(1), 'Sohbet 1', false, null], [id(3), 'Sohbet 3', true, 'Proje']]); assert.ok(!JSON.stringify(l).includes('sizmasin'));
  fs.writeFileSync(path.join(T, 'onbellek/1/00/b'), Buffer.from([0xff, 0x11, 2, 5, 9, 9])); assert.equal((await al()).length, 2);
  assert.equal((await api('sohbet-tasi', { id: id(1), alan: 'Ajan İki' })).kod, 404);
});

const DILDIR = path.join(import.meta.dirname, 'public/diller');
const METIN = Object.fromEntries(fs.readdirSync(DILDIR).map((x) => [x.slice(0, -5), JSON.parse(fs.readFileSync(path.join(DILDIR, x), 'utf8'))]));
const parcalar = (m) => [...new Set((typeof m === 'object' ? Object.values(m).join(' ') : m).match(/\{\w+\}/g) || [])].sort();
test('dil dosyaları tutarlı: İngilizce ve Türkçe tam, diğerlerinde fazladan anahtar yok', () => {
  assert.deepEqual(Object.keys(METIN.tr).sort(), Object.keys(METIN.en).sort());
  for (const [d, m] of Object.entries(METIN)) {
    assert.equal(Intl.getCanonicalLocales(d)[0], d, `${d}.json: not a language code`);
    for (const [k, v] of Object.entries(m)) {
      assert.ok(k in METIN.en, `${d}.json: unknown key ${k}`);
      assert.deepEqual(parcalar(v), parcalar(METIN.en[k]), `${d}.json: ${k} must keep the same {placeholders}`);
      if (typeof v === 'object') assert.ok(v.other, `${d}.json: ${k} needs "other"`);
    }
  }
});
test('koddaki her metin anahtarı var, kullanılmayan anahtar yok', () => {
  const kod = ['server.mjs', 'oturum.mjs', 'mac/main.swift', ...fs.readdirSync(path.join(import.meta.dirname, 'public')).filter((x) => x.endsWith('.js')).map((x) => 'public/' + x)].map((x) => fs.readFileSync(path.join(import.meta.dirname, x), 'utf8')).join('\n');
  for (const [, k] of kod.matchAll(/(?:\bcevir\(|\bhata\(\d+, )['"](\w+)['"]/g)) assert.ok(k in METIN.en, `missing in en.json: ${k}`);
  for (const x of fs.readdirSync(path.join(import.meta.dirname, 'public')).filter((f) => /\.js$/.test(f) && f !== 'dil.js')) {
    const m = fs.readFileSync(path.join(import.meta.dirname, 'public', x), 'utf8'), al = /import \{([^}]*)\} from '\.\/dil\.js'/.exec(m)?.[1] || '';
    for (const ad of ['cevir', 'LOKAL', 'DIL']) assert.ok(!new RegExp(`\\b${ad}\\b`).test(m.replace(/^import .*$/gm, '')) || new RegExp(`\\b${ad}\\b`).test(al), `${x}: ${ad} is not imported from dil.js`);
  }
  for (const k of Object.keys(METIN.en)) assert.ok(new RegExp(`['"]${k}['"]`).test(kod), `not used in the code: ${k}`);
});
test('eksik metin İngilizceye düşer, sayı ve tercih sırası doğru işler', () => {
  const c = cevirici('tr', { a: 'Merhaba {ad}' }, { a: 'Hello {ad}', b: 'Only English', n: { one: '{n} file', other: '{n} files' } });
  assert.deepEqual([c('a', { ad: 'Clue' }), c('b'), c('yok')], ['Merhaba Clue', 'Only English', 'yok']);
  const e = cevirici('en', METIN.en, METIN.en); assert.deepEqual([e('fileCount', { n: 1 }), e('fileCount', { n: 2 })], ['1 file', '2 files']);
  assert.deepEqual([dilBul(['en-TR', 'tr-TR'], ['en', 'tr']), dilBul(['ja', 'tr-TR'], ['en', 'tr']), dilBul(['ja'], ['en', 'tr'])], ['en', 'tr', 'en']);
});
test('sunucu sayfanın dilinde yanıt verir, bilinmeyen dilde İngilizce', async () => {
  const de = async (d, yol = 'dosya?p=/yok') => (await api(yol, null, { 'x-anahtar': K, 'x-dil': d })).j;
  for (const [d, m] of [['tr', METIN.tr], ['en', METIN.en], ['xx', METIN.en], ['constructor', METIN.en]]) assert.equal((await de(d)).hata, m.errFileMoved);
  assert.equal((await de('tr', 'durum')).alanlar.find((a) => a.id === 'genel').ad, METIN.tr.allAgents);
});
test('başka dilde yazılmış bağlantı bölümü tanınır', async () => {
  const a = y('kok/Ajan Bir/baska/eski-dil.md', '# Eski\n\n## İlgili dosyalar\n\n- `baska/x.md`: X\n'); await new Promise((r) => setTimeout(r, 900));
  assert.equal((await api('bagla', { kimden: a, kime: NOT })).kod, 200);
  const m = fs.readFileSync(a, 'utf8'); assert.ok(!m.includes('## Related files'), m); assert.match(m, /baska\/x\.md`: X\n- `/);
});
test('satır sınırı Türkçe ve İngilizce tabloda okunur', async () => {
  y('kok/Ajan Bir/baska/uzun.md', '# Uzun\n\na\nb\n'); y('kok/Ajan Bir/baska/kisa.md', '# Kısa\n\na\nb\n');
  y('kok/Ajan Bir/baska/sinir.md', '| File | Job | Limit |\n|---|---|---|\n| `uzun.md` | x | 2 lines |\n| `kisa.md` | x | 3 satır |\n'); await new Promise((r) => setTimeout(r, 900));
  assert.deepEqual((await api('durum')).j.sinirlar.map((s) => [path.basename(s.yol), s.sinir]).sort(), [['kisa.md', 3], ['uzun.md', 2]]);
});
test('skill, hook ve MCP listelenir, gizli değerler sayfaya gitmez', async () => {
  const A1 = path.join(T, 'kok/Ajan Bir'), G = 'GIZLI-DEGER';
  y('kok/Ajan Bir/.claude/skills/yayin/SKILL.md', '# Yayın\n'); y('claude/skills/ozetle/SKILL.md', '# Özetle\n'); y('claude/skills/bos/not.txt', '');
  y('kok/Ajan Bir/.claude/settings.json', JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: `curl -H ${G}` }, { type: 'command', command: 'x' }] }] } }));
  y('claude/settings.json', JSON.stringify({ env: { K: G }, hooks: { Stop: [{ hooks: [{ type: 'command', command: G }] }] } }));
  y('kok/Ajan Bir/.mcp.json', JSON.stringify({ mcpServers: { depo: { command: 'npx', args: [G], env: { TOKEN: G } } } }));
  y('claude/.claude.json', JSON.stringify({ mcpServers: { takvim: { type: 'streamable-http', url: `https://x/?k=${G}`, headers: { a: G } }, tuhaf: { type: G } }, projects: { [A1]: { mcpServers: { benim: { type: 'sse', url: G } } } } }));
  const r = await api('araclar?a=' + encodeURIComponent('Ajan Bir'));
  assert.deepEqual(r.j, {
    skill: [{ ad: 'yayin', yer: 'proje' }, { ad: 'ozetle', yer: 'genel' }],
    hook: [{ ad: 'PreToolUse', ek: 'Bash', yer: 'proje', adet: 2 }, { ad: 'Stop', ek: '', yer: 'genel', adet: 1 }],
    mcp: [{ ad: 'depo', ek: 'stdio', yer: 'proje' }, { ad: 'benim', ek: 'sse', yer: 'yerel' }, { ad: 'takvim', ek: 'http', yer: 'genel' }, { ad: 'tuhaf', ek: '', yer: 'genel' }],
  });
  y('kok/Ajan Bir/.mcp.json', '{bozuk'); assert.equal((await api('araclar?a=' + encodeURIComponent('Ajan Bir'))).j.mcp.length, 3);
  assert.equal((await api('araclar?a=yok')).kod, 400);
});
test('/usr/bin/trash yokken dosya JXA üzerinden Çöp Sepeti\'ne taşınır', async () => {
  const ad = `cop yedek-${process.pid}-${Date.now()}.md`;
  const dosya = y(`kok/Ajan Bir/baska/${ad}`, '# Çöp\n');
  const copYolu = path.join(os.homedir(), '.Trash', ad);
  const port2 = PORT + 1;
  const s2 = spawn(process.execPath, ['server.mjs'], { cwd: import.meta.dirname, env: { ...process.env, DEFTER_PORT: port2, DEFTER_TRASH_BIN: path.join(T, 'yok-trash'), DEFTER_VERI: path.join(T, 'veri2'), DEFTER_KOK: path.join(T, 'kok'), DEFTER_CLAUDE_DIR: path.join(T, 'claude'), DEFTER_MASAUSTU: path.join(T, 'masa'), DEFTER_ONBELLEK: path.join(T, 'onbellek') } });
  try {
    await new Promise((ok, no) => { s2.stdout.once('data', ok); s2.stderr.once('data', (d) => no(new Error(String(d)))); });
    const u2 = `http://127.0.0.1:${port2}`;
    const k2 = /name="anahtar" content="(\w+)"/.exec(await (await fetch(u2)).text())[1];
    const r = await fetch(`${u2}/api/cop`, { method: 'POST', headers: { 'x-anahtar': k2 }, body: JSON.stringify({ p: dosya }) });
    assert.equal(r.status, 200);
    assert.equal(fs.existsSync(dosya), false);
    assert.equal(fs.existsSync(copYolu), true);
  } finally {
    s2.kill();
    fs.rmSync(copYolu, { force: true });
  }
});
