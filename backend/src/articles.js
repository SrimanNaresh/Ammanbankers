// Name lists for the jewel loan form: article names (Chain, Ring, ...) and article types (Gold, Silver, ...).
// Kept as <UPLOAD_DIR>/settings/articles.json and metal-types.json, which deploy.py keeps between releases.
import fs from 'node:fs/promises';
import path from 'node:path';
import { UPLOAD_DIR } from './kyc.js';

export const DEFAULT_ARTICLES = ['Chain', 'Dollar chain', 'Ring', 'Bangle', 'Bracelet', 'Necklace', 'Earring (Thodu)',
  'Jimikki', 'Anklet', 'Coin', 'Thali chain'];
export const DEFAULT_TYPES = ['Gold', 'Silver'];
export const MAX_ARTICLES = 200;

export const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();

class ArticleError extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }
export { ArticleError };

// One editable list of names kept in <UPLOAD_DIR>/settings/<file>; `what` names it in messages ('Article' / 'Type')
function nameList(file, defaults, what) {
  const FILE = path.join(UPLOAD_DIR, 'settings', file);
  const load = async () => {
    try {
      const list = JSON.parse(await fs.readFile(FILE, 'utf8'));
      return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [...defaults];
    } catch (e) {
      if (e.code === 'ENOENT') return [...defaults];
      throw e;
    }
  };
  const save = async (list) => {
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    const tmp = `${FILE}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(list, null, 1));
    await fs.rename(tmp, FILE);
    return list;
  };
  // One change at a time, so two users editing together never lose each other's change
  let queue = Promise.resolve();
  const serial = (fn) => (queue = queue.then(fn, fn));
  const lower = what.toLowerCase();
  return {
    load,
    add: (name) => serial(async () => {
      const list = await load();
      if (!name) throw new ArticleError(`${what} name is required`);
      if (list.some((x) => same(x, name))) throw new ArticleError(`This ${lower} is already in the list`, 409);
      if (list.length >= MAX_ARTICLES) throw new ArticleError(`At most ${MAX_ARTICLES} ${lower}s`);
      return save([...list, name]);
    }),
    rename: (from, name) => serial(async () => {
      const list = await load();
      const i = list.findIndex((x) => same(x, from));
      if (i < 0) throw new ArticleError(`${what} not found`, 404);
      if (!name) throw new ArticleError(`${what} name is required`);
      if (list.some((x, j) => j !== i && same(x, name))) throw new ArticleError(`This ${lower} is already in the list`, 409);
      list[i] = name;
      return save(list);
    }),
    remove: (name) => serial(async () => {
      const list = await load();
      const i = list.findIndex((x) => same(x, name));
      if (i < 0) throw new ArticleError(`${what} not found`, 404);
      list.splice(i, 1);
      return save(list);
    }),
  };
}

// Article names offered on the jewel loan form (Chain, Ring, ...)
export const articleList = nameList('articles.json', DEFAULT_ARTICLES, 'Article');
// Article types (Gold, Silver, ...) chosen before the article description
export const typeList = nameList('metal-types.json', DEFAULT_TYPES, 'Type');

export const loadArticles = articleList.load;
export const addArticle = articleList.add;
export const renameArticle = articleList.rename;
export const deleteArticle = articleList.remove;
