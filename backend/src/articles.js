// Article names offered on the jewel loan form (Chain, Ring, ...).
// Kept as <UPLOAD_DIR>/settings/articles.json, which deploy.py keeps between releases.
import fs from 'node:fs/promises';
import path from 'node:path';
import { UPLOAD_DIR } from './kyc.js';

const FILE = path.join(UPLOAD_DIR, 'settings', 'articles.json');
export const DEFAULT_ARTICLES = ['Chain', 'Dollar chain', 'Ring', 'Bangle', 'Bracelet', 'Necklace', 'Earring (Thodu)',
  'Jimikki', 'Anklet', 'Coin', 'Thali chain'];
export const MAX_ARTICLES = 200;

export const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

export async function loadArticles() {
  try {
    const list = JSON.parse(await fs.readFile(FILE, 'utf8'));
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [...DEFAULT_ARTICLES];
  } catch (e) {
    if (e.code === 'ENOENT') return [...DEFAULT_ARTICLES];
    throw e;
  }
}

async function save(list) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(list, null, 1));
  await fs.rename(tmp, FILE);
  return list;
}

// One change at a time, so two users editing together never lose each other's change
let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn, fn));

class ArticleError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
export { ArticleError };

export const addArticle = (name) => serial(async () => {
  const list = await loadArticles();
  if (!name) throw new ArticleError('Article name is required');
  if (list.some((x) => same(x, name))) throw new ArticleError('This article is already in the list', 409);
  if (list.length >= MAX_ARTICLES) throw new ArticleError(`At most ${MAX_ARTICLES} articles`);
  return save([...list, name]);
});

export const renameArticle = (from, name) => serial(async () => {
  const list = await loadArticles();
  const i = list.findIndex((x) => same(x, from));
  if (i < 0) throw new ArticleError('Article not found', 404);
  if (!name) throw new ArticleError('Article name is required');
  if (list.some((x, j) => j !== i && same(x, name))) throw new ArticleError('This article is already in the list', 409);
  list[i] = name;
  return save(list);
});

export const deleteArticle = (name) => serial(async () => {
  const list = await loadArticles();
  const i = list.findIndex((x) => same(x, name));
  if (i < 0) throw new ArticleError('Article not found', 404);
  list.splice(i, 1);
  return save(list);
});
