import { readFile, writeFile, rename, appendFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { clanPath, parse, parseWeeklyRank, profilePath, weeklyRankingPath } from '../api/clan.js';
import { parsePlayer } from '../api/rpo-profile.js';

const origin = 'https://rpogaming.ru';
const files = { clan: 'data/clan.json', players: 'data/stats.json', history: 'data/history.json' };
const blocked = /проверк[аи] (?:посетителя|пользователя)|verification|killbot|HTTP (?:403|429)/i;
const canPublishRank = (rank) => Number.isSafeInteger(rank?.rank) && rank.rank > 0 && Number.isSafeInteger(rank.points) && rank.points >= 0;
const canPublishPlayer = (player) => ['exp','kd','kills','deaths','wins','losses'].every((key) => Number.isFinite(player[key]) && player[key] >= 0);
const retention = 35 * 86400000;
const historySpan = 4 * 3600000;

async function readExisting(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; return fallback; }
}

async function writeSnapshot(path, data) {
  const temp = path + '.tmp';
  await writeFile(temp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  await rename(temp, path);
}

export function updateWeeklyHistory(previous, current) {
  const cutoff = Date.parse(current.updated);
  const trimmed = previous.filter(x => Array.isArray(x.players) && Date.parse(x.updated) > cutoff - retention
    && Date.parse(x.updated) <= cutoff).sort((a, b) => Date.parse(a.updated) - Date.parse(b.updated));
  const base = trimmed.filter(({ updated }) => Date.parse(updated) <= cutoff - 7 * 86400000).at(-1);
  const previousExp = new Map((base?.players ?? []).map(({ path, exp }) => [path, exp]));
  const weekly = current.players.flatMap(({ name, path, exp }) => {
    const earlier = previousExp.get(path);
    return Number.isFinite(earlier) && Number.isFinite(exp) && exp >= earlier ? [{ name, gain: exp - earlier }] : [];
  }).sort((a, b) => b.gain - a.gain);
  if (!trimmed.length || cutoff - Date.parse(trimmed.at(-1).updated) >= historySpan) {
    trimmed.push({ updated: current.updated, players: current.players.map(({ path, exp, kd, name }) => ({ path, exp, kd, name })) });
  }
  return { history: trimmed, weekly, baseline: base?.updated ?? null };
}

async function openPublic(page, path) {
  const url = new URL(path, origin).href;
  let response;
  try {
    response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  } catch {
    response = await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  }
  if (response && !response.ok()) throw Error('RPO HTTP ' + response.status());
  if (blocked.test(await page.title())) {
    try {
      await page.waitForFunction(() => !/проверка посетителя|проверка пользователя|verification|killbot/i.test(document.title), null, { timeout: 30000 });
    } catch {
      throw Error('RPO показал страницу проверки посетителя.');
    }
  }
  if (blocked.test(await page.title())) throw Error('RPO показал страницу проверки посетителя.');
  if (new URL(page.url()).origin !== origin) throw Error('RPO перенаправил запрос на другую страницу.');
}

async function browserRank(page) {
  await openPublic(page, weeklyRankingPath);
  const visible = parseWeeklyRank(await page.content());
  if (canPublishRank(visible)) return visible;
  const search = page.getByRole('searchbox').first();
  await search.fill('Сакура', { timeout: 10000 });
  await page.locator('.rk-table-clans a.rk-col-name[href$="/clan/4031"], .rk-podium-card[href$="/clan/4031"]').first()
    .waitFor({ state: 'visible', timeout: 12000 });
  return parseWeeklyRank(await page.content());
}

async function browserPlayer(page, [name, role, contribution, path]) {
  const canonical = profilePath(path);
  if (!canonical) throw Error('Нет ссылки RPO на игрока ' + name);
  await openPublic(page, '/public' + canonical);
  await page.getByRole('button', { name: /^(статистика|statistics)$/i }).click({ timeout: 10000 });
  await page.getByRole('heading', { name: /^(общая статистика|general (stats|statistics)|overall (stats|statistics))$/i })
    .first().waitFor({ state: 'visible', timeout: 10000 });
  const stats = parsePlayer(await page.content());
  if (!canPublishPlayer(stats)) throw Error('Неполная статистика ' + name);
  return { name, role, contribution, path: canonical, ...stats };
}

async function report(message) {
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, '- ' + message + '\n');
}

async function run() {
  const oldClan = await readExisting(files.clan, {});
  const oldPlayers = await readExisting(files.players, {});
  const priorHistory = await readExisting(files.history, []);
  let clan;
  let week;
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: false,
    args: ['--no-sandbox', '--disable-blink-features=AutomationControlled', '--window-size=1366,900'],
  });
  try {
    const page = await browser.newPage({ locale: 'ru-RU', viewport: { width: 1366, height: 900 } });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      Object.defineProperty(navigator, 'languages', { get: () => ['ru-RU', 'ru', 'en'] });
      Object.defineProperty(navigator, 'plugins', { get: () => [1, 2, 3, 4, 5] });
    });
    // Only collect data from the ordinary public pages. A persistent verification page ends this run.
    try {
      await openPublic(page, clanPath);
      clan = parse(await page.content());
    } catch (error) {
      await report('Обновление пропущено. Последний проверенный снимок сохранён. ' + error.message);
      if (!blocked.test(error.message)) process.exitCode = 1;
      return;
    }
    try { week = await browserRank(page); }
    catch (error) {
      await report('Недельный рейтинг оставлен с предыдущей датой. ' + error.message);
      if (blocked.test(error.message)) {
        await writeSnapshot(files.clan, { ...clan, weeklyRanking: oldClan.weeklyRanking ?? null });
        return;
      }
    }
    await writeSnapshot(files.clan, { ...clan, weeklyRanking: canPublishRank(week) ? week : oldClan.weeklyRanking ?? null });
    await report('Обновлён состав RPO: ' + clan.count + ' игроков.' +
      (canPublishRank(week) ? ' Недельное место ' + week.rank + ', очки ' + week.points + '.' : ' Недельный снимок сохранён.'));

    const players = [];
    try {
      for (const member of clan.roster) {
        players.push(await browserPlayer(page, member));
        await delay(600);
      }
    } catch (error) {
      await report('Таблица игроков оставлена целиком с предыдущей датой. ' + error.message);
      return;
    }
    const snapshot = { ...clan, weeklyRanking: canPublishRank(week) ? week : oldClan.weeklyRanking ?? null, updated: new Date().toISOString(), players };
    const { history, weekly, baseline } = updateWeeklyHistory(priorHistory, snapshot);
    await writeSnapshot(files.history, history);
    await writeSnapshot(files.players, { ...oldPlayers, ...snapshot, weekly, baseline });
    await report('Обновлена статистика всех игроков: ' + players.length + '.');
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
