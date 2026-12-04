import * as cheerio from 'cheerio';
import { readRpoPage, visibleText } from './clan.js';

export function parsePlayer(html) {
  const text = visibleText(cheerio.load(html));
  const read = (pattern) => {
    const match = text.match(pattern);
    return match ? Number(match[1].replace(/\s/g, '').replace(',', '.')) : null;
  };
  return {
    exp: read(/(\d+(?: \d{3})*)\s*(?:EXP\b|Опыт(?=\s|$))/i),
    kd: read(/(?:K\/D|У\/С)\s*(\d+(?:[.,]\d+)?)/i),
    win: read(/(?:Win Rate|Процент побед|Винрейт)\s*(\d+(?:[.,]\d+)?)\s*%/i),
    head: read(/(?:Headshots|Убийства в голову|В голову)\s*(\d+(?:[.,]\d+)?)\s*%/i),
  };
}

export async function readPlayer(id) {
  const stats = parsePlayer(await readRpoPage('/public/profile/' + id));
  if (!Number.isFinite(stats.exp) || stats.exp < 0) throw new Error('RPO: страница игрока не содержит статистику.');
  return stats;
}

export default async function handler(request, response) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.setHeader('Allow', 'GET, HEAD');
    return response.status(405).json({ error: 'Используйте GET или HEAD.' });
  }

  const ids = new URL(request.url, 'http://localhost').searchParams.getAll('id');
  const [id] = ids;
  if (ids.length !== 1 || !/^[1-9]\d{0,17}$/.test(id)) {
    response.setHeader('Cache-Control', 'no-store');
    return response.status(400).json({ error: 'Укажите ID профиля RPO Fire.' });
  }

  try {
    const stats = await readPlayer(id);
    response.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');
    return response.status(200).json({ id, ...stats, updated: new Date().toISOString() });
  } catch (error) {
    console.warn('RPO profile:', error.message);
    response.setHeader('Cache-Control', 'no-store');
    return response.status(502).json({ error: 'Статистика RPO Fire временно недоступна.' });
  }
}
