#!/usr/bin/env node
/* ============================================================
   build.mjs — يقرأ محتوى الروايات ويكتب ملفات data/ التي يقرأها الموقع.
   التشغيل:  node scripts/build.mjs
   لا يحتاج أي حزم خارجية.
   ============================================================ */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = path.join(ROOT, 'content');
const DATA = path.join(ROOT, 'data');

const read = (p) => fs.readFile(p, 'utf8');
const exists = async (p) => { try { await fs.access(p); return true; } catch { return false; } };

function parseFrontMatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw.trim() };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^\s*([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (!kv) continue;
    meta[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
  }
  return { meta, body: m[2].trim() };
}

const paragraphsOf = (text) =>
  text.split(/\r?\n\s*\r?\n/).map((p) => p.replace(/\s*\r?\n\s*/g, ' ').trim()).filter(Boolean);

function die(msg) {
  console.error('✖ ' + msg);
  process.exit(1);
}

async function build() {
  const sitePath = path.join(CONTENT, 'site.json');
  if (!(await exists(sitePath))) die('ملف content/site.json غير موجود');
  const site = JSON.parse(await read(sitePath));

  const categoriesPath = path.join(CONTENT, 'categories.json');
  const categories = (await exists(categoriesPath)) ? JSON.parse(await read(categoriesPath)) : [];

  const novelsDir = path.join(CONTENT, 'novels');
  if (!(await exists(novelsDir))) die('مجلد content/novels غير موجود');
  const dirs = (await fs.readdir(novelsDir, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  const novels = [];
  let chaptersTotal = 0;

  for (const dir of dirs) {
    const novelDir = path.join(novelsDir, dir);
    const metaPath = path.join(novelDir, 'novel.json');
    if (!(await exists(metaPath))) {
      console.warn(`! تجاهلت المجلد ${dir}: لا يوجد novel.json`);
      continue;
    }
    const meta = JSON.parse(await read(metaPath));
    if (!meta.title) die(`${dir}: حقل title مطلوب في novel.json`);

    const chaptersDir = path.join(novelDir, 'chapters');
    const files = (await exists(chaptersDir))
      ? (await fs.readdir(chaptersDir)).filter((f) => f.endsWith('.md')).sort()
      : [];

    const chapters = [];
    const outDir = path.join(DATA, 'chapters', dir);
    await fs.mkdir(outDir, { recursive: true });

    for (let i = 0; i < files.length; i++) {
      const { meta: fm, body } = parseFrontMatter(await read(path.join(chaptersDir, files[i])));
      const fileNum = (files[i].match(/^(\d+)/) || [])[1];
      const id = fm.id || (fileNum ? String(parseInt(fileNum, 10)) : String(i + 1));
      const chapter = {
        id,
        title: fm.title || `الفصل ${id}`,
        date: fm.date || meta.published || '',
        paragraphs: paragraphsOf(body)
      };
      await fs.writeFile(
        path.join(outDir, `${id}.json`),
        JSON.stringify(chapter),
        'utf8'
      );
      chapters.push({ id: chapter.id, title: chapter.title, date: chapter.date });
      chaptersTotal++;
    }

    if (!chapters.length) console.warn(`! ${dir}: لا يوجد أي فصل في chapters/`);

    if (meta.cover) {
      const coverPath = path.join(ROOT, meta.cover);
      if (await exists(coverPath)) {
        const size = (await fs.stat(coverPath)).size;
        if (size > 250 * 1024) {
          console.warn(`! ${dir}: الغلاف ${meta.cover} حجمه ${Math.round(size / 1024)} كيلوبايت — الأفضل WebP أو JPEG أقل من 150 كيلوبايت للسرعة.`);
        }
      } else {
        console.warn(`! ${dir}: مسار الغلاف غير موجود: ${meta.cover}`);
      }
    }

    novels.push({
      slug: dir,
      title: meta.title,
      author: meta.author || site.owner || '',
      cover: meta.cover || '',
      status: meta.status === 'completed' ? 'completed' : 'ongoing',
      genres: Array.isArray(meta.genres) ? meta.genres : [],
      altTitles: Array.isArray(meta.altTitles) ? meta.altTitles : [],
      categories: Array.isArray(meta.categories) ? meta.categories : [],
      translator: meta.translator || '',
      publisher_id: meta.publisher_id || null,
      translator_id: meta.translator_id || null,
      contributors: Array.isArray(meta.contributors) ? meta.contributors : [],
      team: meta.team || meta.translator || '',
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      rating: meta.rating && typeof meta.rating === 'object'
        ? { score: Number(meta.rating.score) || null, votes: Number(meta.rating.votes) || 0 }
        : (typeof meta.rating === 'number' ? { score: meta.rating, votes: 0 } : null),
      volumes: Array.isArray(meta.volumes) ? meta.volumes : [],
      excerpt: meta.excerpt || '',
      description: meta.description || meta.excerpt || '',
      published: meta.published || '',
      chapterCount: chapters.length,
      latest: chapters.length ? chapters[chapters.length - 1] : null,
      chapters
    });
  }

  novels.sort((a, b) => {
    const da = a.latest ? a.latest.date : a.published;
    const db = b.latest ? b.latest.date : b.published;
    return String(db).localeCompare(String(da));
  });

  await fs.mkdir(DATA, { recursive: true });
  await fs.writeFile(
    path.join(DATA, 'library.json'),
    JSON.stringify({ site, categories, generated: new Date().toISOString(), novels }, null, 2),
    'utf8'
  );

  console.log(`✔ ${novels.length} رواية · ${chaptersTotal} فصل → data/library.json`);
}


/* ------------------------------------------------------------
   بصمة الملفات: نضيف ?v=<hash> لروابط CSS/JS المحلية في صفحات HTML
   حتى لا يخدم GitHub Pages نسخة قديمة بعد كل نشر (كاش 10 دقائق).
   ------------------------------------------------------------ */
async function stampAssets() {
  const { createHash } = await import('node:crypto');
  const rootHtml = (await fs.readdir(ROOT)).filter((f) => f.endsWith('.html'));
  const skip = new Set(['assets', 'data', 'content', 'scripts', 'supabase', 'node_modules', '.git']);
  const dirEntries = [];
  for (const name of await fs.readdir(ROOT)) {
    if (skip.has(name)) continue;
    let isDir = false;
    try { isDir = (await fs.stat(path.join(ROOT, name))).isDirectory(); } catch { isDir = false; }
    if (!isDir) continue;
    try { await fs.access(path.join(ROOT, name, 'index.html')); dirEntries.push(path.join(name, 'index.html')); } catch { /* ليست صفحة */ }
  }
  const htmlFiles = rootHtml.concat(dirEntries);
  const hashes = new Map();
  const hashOf = async (rel) => {
    if (hashes.has(rel)) return hashes.get(rel);
    let h = null;
    try {
      const buf = await fs.readFile(path.join(ROOT, rel));
      h = createHash('sha1').update(buf).digest('hex').slice(0, 8);
    } catch { /* ملف غير موجود: نترك الرابط كما هو */ }
    hashes.set(rel, h);
    return h;
  };
  let stamped = 0;
  for (const file of htmlFiles) {
    const full = path.join(ROOT, file);
    const original = await fs.readFile(full, 'utf8');
    // نجمع المسارات أولًا ثم نبني النسخة الجديدة بسطر واحد قابل للتحديث في كل بناء
    const rels = new Set();
    const scan = /(?:src|href)="(assets\/(?:js|css)\/[^"?#]+)/g;
    let m;
    while ((m = scan.exec(original)) !== null) rels.add(m[1]);
    if (!rels.size) continue;
    const map = new Map();
    for (const rel of rels) map.set(rel, await hashOf(rel));
    const html = original.replace(
      /(src|href)="(assets\/(?:js|css)\/[^"?#]+)(?:\?v=[a-f0-9]*)?"/g,
      (whole, attr, rel) => {
        const h = map.get(rel);
        return h ? `${attr}="${rel}?v=${h}"` : whole;
      }
    );
    if (html !== original) {
      await fs.writeFile(full, html, 'utf8');
      stamped++;
    }
  }
  if (stamped) console.log(`✔ بصمة الأصول في ${stamped} صفحة`);
}

build().then(stampAssets).catch((err) => die(err.stack || String(err)));
