import * as cheerio from 'cheerio';
import { clanPath, parse, profilePath, readRpoPage, visibleText } from './clan.js';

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
  const stats = parsePlayer(await readRpoPage(`/public/profile/${id}`));
  if (!Number.isFinite(stats.exp) || stats.exp < 0) throw new Error('RPO: страница игрока не содержит статистику.');
  return stats;
}

export async function collect() {
  const clan = parse(await readRpoPage(clanPath));
  const players = [];
  for (const [name, role, contribution, path] of clan.roster) {
    let stats = {};
    const canonical = profilePath(path);
    if (canonical) {
      try { stats = await readPlayer(canonical.split('/').at(-1)); }
      catch (error) { console.warn(`RPO ${canonical}:`, error.message); }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    players.push({ name, role, contribution, path, ...stats });
  }
  if (!players.some((player) => Number.isFinite(player.exp))) {
    throw new Error('RPO: свежая статистика игроков недоступна; предыдущий снимок сохранён.');
  }
  return { ...clan, players };
}
