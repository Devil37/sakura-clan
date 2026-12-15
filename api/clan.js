import * as cheerio from 'cheerio';

const rpoOrigin = 'https://rpogaming.ru';
export const clanPath = '/public/clan/4031';
export const weeklyRankingPath = '/public/ranking/clans';

export async function readRpoPage(path, timeoutMs = 10_000) {
  const response = await fetch(new URL(path, rpoOrigin), {
    headers: { Accept: 'text/html', 'Accept-Language': 'ru,en;q=0.5', 'User-Agent': 'Sakura-Clan (+https://sakura-clan.vercel.app/)' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (new URL(response.url).origin !== rpoOrigin) {
    throw new Error('RPO перенаправил запрос на другой адрес.');
  }
  if (!response.ok) throw new Error('RPO HTTP ' + response.status);
  const html = await response.text();
  if (/<title[^>]*>[^<]*(?:проверка пользователя|user verification|killbot)/i.test(html)) {
    throw new Error('RPO показал страницу проверки посетителя.');
  }
  return html;
}

export function visibleText($) {
  return $('body').find('*').contents().filter((_, node) => node.type === 'text'
    && !['script', 'style'].includes(node.parent?.name)).map((_, node) => node.data).get().join(' ').replace(/\s+/g, ' ').trim();
}

export function profilePath(href) {
  if (!href) return null;
  try {
    const url = new URL(href, rpoOrigin);
    const match = url.pathname.match(/^\/(?:public\/)?profile\/(\d+)$/);
    return url.origin === rpoOrigin && match ? '/profile/' + match[1] : null;
  } catch { return null; }
}

export function parse(html) {
  const $ = cheerio.load(html);
  const text = visibleText($);
  const number = (value) => Number(value.replace(/\s/g, ''));
  const read = (pattern) => {
    const match = text.match(pattern);
    if (!match) throw new Error('RPO: отсутствует поле ' + pattern.source);
    return match[1];
  };
  const roles = { leader: 'Лидер', лидер: 'Лидер', commander: 'Командир', командир: 'Командир', member: 'Участник', боец: 'Участник' };
  const roster = [];
  $('tr').each((_, row) => {
    const cells = $(row).find('td').map((_, cell) => $(cell).text().replace(/\s+/g, ' ').trim()).get();
    if (cells.length < 4 || !/^\d+$/.test(cells[0]) || !/^\d[\d ]*$/.test(cells[3])) return;
    const [ , name, role, contribution] = cells;
    const href = $(row).find('a[href*="/profile/"]').attr('href');
    roster.push([name, roles[role.toLowerCase()] || role, number(contribution), profilePath(href)]);
  });
  const count = number(read(/(?:Clan roster|Состав клана)\s*(\d+)/i));
  if (!roster.length || roster.length !== count || new Set(roster.map(([name]) => name)).size !== count) {
    throw new Error('RPO: получен неполный состав клана.');
  }
  return {
    roster, count,
    rank: number(read(/(?:Place in ranking|Место в рейтинге)\s*#?\s*(\d+(?: \d{3})*)/i)),
    activity: number(read(/(?:Activity|Активность)\s*(\d+(?: \d{3})*)/i)),
    level: read(/(?:Level|Уровень)\s*([A-ZА-Я][+-]?)/i),
    wins: number(read(/(?:Wins|Победы|Побед)\s*(\d+(?: \d{3})*)/i)),
    losses: number(read(/(?:Loses|Losses|Поражения|Поражений)\s*(\d+(?: \d{3})*)/i)),
    rate: number(read(/(?:Win Rate|Процент побед)\s*(\d+)\s*%/i)),
    founded: read(/(?:Founded|Основан[а-я]*)\s*(\d{2}\.\d{2}\.\d{4})/i),
    updated: new Date().toISOString(),
  };
}

export function parseWeeklyRank(html) {
  const $ = cheerio.load(html);
  const period = $('.rk-periods button.active').text().trim();
  if (!/^(?:неделя|week)$/i.test(period)) return null;

  const clan = $('.rk-table-clans a.rk-col-name, a.rk-podium-card').filter((_, link) => {
    const href = $(link).attr('href');
    if (!href) return false;
    try {
      const url = new URL(href, rpoOrigin);
      return url.origin === rpoOrigin && [clanPath, '/clan/4031'].includes(url.pathname);
    } catch { return false; }
  }).first();
  const place = clan.is('.rk-podium-card') ? clan.find('.rk-podium-place') : clan.closest('.rk-row').find('.rk-col-place');
  const rank = Number(place.text().trim());
  if (!Number.isSafeInteger(rank) || rank < 1) return null;
  const value = clan.is('.rk-podium-card') ? clan.find('.rk-podium-value') : clan.closest('.rk-row').find('.rk-col-value');
  const digits = value.text().trim().replace(/\s/g, '');
  const points = /^\d+$/.test(digits) ? Number(digits) : null;
  return { rank, ...(Number.isSafeInteger(points) ? { points } : {}), updated: new Date().toISOString() };
}

export default async function handler(request, response) {
  if (request.method && !['GET', 'HEAD'].includes(request.method)) {
    response.setHeader('Allow', 'GET, HEAD');
    return response.status(405).json({ error: 'Используйте GET или HEAD.' });
  }
  try {
    const data = parse(await readRpoPage(clanPath));
    try {
      const weeklyRanking = parseWeeklyRank(await readRpoPage(weeklyRankingPath, 3_500));
      if (weeklyRanking) data.weeklyRanking = weeklyRanking;
    } catch (error) {
      console.warn('RPO weekly ranking:', error.message);
    }
    response.setHeader('Cache-Control', 'public, max-age=0, s-maxage=240');
    return response.status(200).json(data);
  } catch (error) {
    console.warn('RPO clan:', error.message);
    response.setHeader('Cache-Control', 'no-store');
    return response.status(502).json({ error: 'Источник временно недоступен или изменил формат' });
  }
}
