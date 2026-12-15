const table = 'clan_war_matches';
const bucket = 'clan-war-screenshots';
const columns = 'id,played_on,opponent,map_name,sakura_score,opponent_score,players,screenshot_path,published_at,updated_at';
const summaryColumns = 'id,played_on,opponent,map_name,sakura_score,opponent_score,published_at';
const stats = [['kills', 'Убийства'], ['deaths', 'Смерти'], ['assists', 'Ассисты']];
const types = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'medium' });
const numberFormat = new Intl.NumberFormat('ru', { maximumFractionDigits: 2 });
const key = (name) => name.trim().normalize('NFC').toLowerCase();
const localDate = (date = new Date()) => [
  date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0'),
].join('-');
const matchDate = (value) => dateFormat.format(new Date(value + 'T12:00:00'));
const ratio = (kills, deaths) => deaths || kills ? numberFormat.format(kills / Math.max(deaths, 1)) : '—';
const readNumber = (value) => /^\d+$/.test(value) ? Number(value) : null;

function result(match) {
  if (match.sakura_score === match.opponent_score) return 'Ничья';
  return match.sakura_score > match.opponent_score ? 'Победа' : 'Поражение';
}

export function summarizeWeek(matches) {
  const players = new Map();
  for (const match of matches) {
    for (const player of match.players) {
      if (player.team !== 'sakura') continue;
      const id = player.profile_id || key(player.nickname);
      if (!players.has(id)) players.set(id, { nickname: player.nickname, profile_id: player.profile_id, games: 0, kills: 0, deaths: 0, assists: 0 });
      const row = players.get(id);
      row.games++;
      for (const [stat] of stats) row[stat] += player[stat];
    }
  }
  return [...players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || b.assists - a.assists || a.nickname.localeCompare(b.nickname, 'ru'));
}

export function validateWar(draft, publishing) {
  if (!draft.played_on) return 'Укажите дату матча.';
  if (draft.players.length > 40) return 'Можно добавить до 40 игроков.';
  if ([draft.sakura_score, draft.opponent_score].some((value) => value !== null && (!Number.isInteger(value) || value < 0 || value > 99))) return 'Укажите счёт от 0 до 99.';
  if (!publishing) return '';
  if (!draft.screenshot_path) return 'Добавьте исходный скриншот матча.';
  if (!draft.opponent || !draft.map_name || draft.sakura_score === null || draft.opponent_score === null) return 'Проверьте карту, название соперника и счёт.';
  if (!draft.players.some((player) => player.team === 'sakura')) return 'Добавьте хотя бы одного игрока «Сакуры».';
  if (draft.players.some((player) => !player.nickname || stats.some(([stat]) => player[stat] === null))) return 'Введите ники и все три показателя в каждой строке.';
  const names = draft.players.map((player) => player.team + '/' + key(player.nickname));
  if (new Set(names).size !== names.length) return 'Уберите повторяющиеся ники внутри каждой команды.';
  return '';
}

export function createWars({ db, node, link, button, panel, actions, message, take, errorText, makeField, photo, photoViewerLink }) {
  const published = (select = columns) => db.from(table).select(select).not('published_at', 'is', null);
  const ordered = (query) => query.order('played_on', { ascending: false }).order('published_at', { ascending: false }).order('id', { ascending: false });
  const issue = (error) => ['PGRST205', '42P01'].includes(error?.code) ? 'Архив КВ ещё не подключён.' : errorText(error);
  const matchLink = (match, className = 'player-link') => link(
    'Сакура ' + match.sakura_score + ':' + match.opponent_score + ' ' + match.opponent,
    '#wars/' + match.id, className,
  );

  function matchCard(match) {
    const outcome = node('small', result(match), 'war-result');
    outcome.dataset.result = result(match);
    return panel(outcome, node('h3', undefined), node('small', matchDate(match.played_on) + ' · ' + match.map_name));
  }

  function matchList(matches) {
    const list = node('div', undefined, 'war-list');
    for (const match of matches) {
      const card = matchCard(match);
      card.querySelector('h3').append(matchLink(match));
      list.append(card);
    }
    return list;
  }

  function rankingTable(players, weekly = false) {
    const wrapper = node('div', undefined, 'tablewrap war-table');
    wrapper.tabIndex = 0;
    wrapper.setAttribute('role', 'region');
    wrapper.setAttribute('aria-label', weekly ? 'Недельная статистика КВ' : 'Статистика игроков в матче');
    const grid = node('table');
    const head = grid.createTHead().insertRow();
    const headings = ['Игрок', ...(weekly ? ['Матчи'] : []), ...stats.map(([, label]) => label), 'K/D'];
    for (const label of headings) {
      const cell = node('th', label);
      cell.scope = 'col';
      head.append(cell);
    }
    const body = grid.createTBody();
    for (const player of players) {
      const row = body.insertRow();
      const name = row.insertCell();
      const profile = player.profile_id && uuid.test(player.profile_id) ? '#club/' + player.profile_id
        : player.team === 'sakura' || weekly ? window.sakuraRosterLink?.(player.nickname) : undefined;
      if (profile) name.append(link(player.nickname, profile, 'player-link'));
      else name.textContent = player.nickname;
      if (weekly) row.insertCell().textContent = player.games;
      for (const [stat] of stats) row.insertCell().textContent = player[stat];
      row.insertCell().textContent = ratio(player.kills, player.deaths);
    }
    wrapper.append(grid);
    return wrapper;
  }

  async function screenshot(path, target, current) {
    if (!path) return;
    try {
      const signed = await take(db.storage.from(bucket).createSignedUrl(path, 3600));
      if (!current()) return;
      const image = photo(signed.signedUrl, 'Скриншот результата КВ', 'war-screenshot');
      if (image) target.replaceChildren(photoViewerLink(image, 'Открыть скриншот матча'));
    } catch (error) {
      if (current()) target.replaceChildren(message(issue(error)));
    }
  }

  async function openArchive(target, id, current) {
    if (id) {
      const back = link('← Все матчи КВ', '#wars', 'player-link');
      target.replaceChildren(back, message('Загрузка матча…'));
      const match = uuid.test(id) ? await take(published().eq('id', id).maybeSingle()) : null;
      if (!current()) return;
      if (!match) { target.replaceChildren(back, message('Матч не найден.')); return; }
      const hero = matchCard(match);
      hero.querySelector('h3').textContent = matchLink(match).textContent;
      const teams = node('div', undefined, 'war-team-grid');
      for (const [side, name] of [['sakura', 'Сакура'], ['opponent', match.opponent]]) {
        const players = match.players.filter((player) => player.team === side);
        teams.append(panel(node('h3', name), players.length ? rankingTable(players) : message('Состав команды отсутствует на скриншоте.')));
      }
      const image = node('div');
      const share = button('Скопировать ссылку', (clicked) => window.sakuraShare('#wars/' + match.id, clicked));
      target.replaceChildren(actions(back, share), hero, teams, panel(node('h3', 'Скриншот матча'), image));
      await screenshot(match.screenshot_path, image, current);
      return;
    }
    let request = 0;
    const size = 15;
    async function load(page) {
      const version = ++request;
      target.replaceChildren(message('Загрузка матчей…'));
      try {
        const matches = await take(ordered(published(summaryColumns)).range(page * size, (page + 1) * size));
        if (!current() || version !== request) return;
        const shown = matches.slice(0, size);
        target.replaceChildren(shown.length ? matchList(shown) : message('Опубликованных матчей пока нет.'));
        if (page || matches.length > size) {
          const previous = button('Назад', () => load(page - 1));
          const next = button('Дальше', () => load(page + 1));
          previous.disabled = !page;
          next.disabled = matches.length <= size;
          target.append(actions(previous, next));
        }
      } catch (error) {
        if (current() && version === request) target.replaceChildren(message(issue(error)));
      }
    }
    await load(0);
  }

  function mvpPlayer(match) {
    const team = (match.players || []).filter((player) => player.team === 'sakura');
    if (!team.length) return null;
    return team.reduce((best, player) => ((player.kills || 0) > (best.kills || 0) ? player : best));
  }

  function latestCard(match) {
    const outcome = result(match);
    const card = node('div', undefined, 'war-latest-card');
    const badge = node('span', outcome, 'war-latest-outcome');
    badge.dataset.result = outcome;
    const teams = node('div', undefined, 'war-latest-teams');
    const us = node('span', 'Сакура', 'war-latest-team');
    const score = node('strong', match.sakura_score + ' : ' + match.opponent_score, 'war-latest-score');
    const them = node('span', match.opponent, 'war-latest-team');
    teams.append(us, score, them);
    const date = node('small', matchDate(match.played_on), 'war-latest-date');
    const body = node('div', undefined, 'war-latest-body');
    body.append(badge, teams, date);
    const mvp = mvpPlayer(match);
    if (mvp && mvp.nickname) body.append(node('small', 'MVP по фрагам: ' + mvp.nickname + ' · ' + mvp.kills + '/' + mvp.deaths, 'war-latest-mvp'));
    card.append(body, link('Разбор матча', '#wars/' + match.id, 'btn'));
    return card;
  }

  async function refreshLatest(current = () => true) {
    const home = document.getElementById('war-latest-home');
    const stats = document.getElementById('war-latest');
    if (!home && !stats) return;
    try {
      const matches = await take(ordered(published(columns)).limit(3));
      if (!current()) return;
      const first = matches[0];
      if (home) home.replaceChildren(...(matches.length
        ? matches.map((match) => latestCard(match))
        : [message('Матчи ещё не опубликованы.')]));
      if (stats) stats.replaceChildren(first
        ? actions(matchLink(first), node('small', matchDate(first.played_on) + ' · ' + first.map_name))
        : message('Матчи ещё не опубликованы.'));
    } catch (error) {
      if (!current()) return;
      if (home) home.replaceChildren(message(issue(error)));
      if (stats) stats.replaceChildren(message(issue(error)));
    }
  }

  async function openRankings(target, current) {
    if (!target) return;
    try {
      const today = new Date();
      const start = new Date(today);
      start.setDate(start.getDate() - 6);
      const matches = [];
      for (let offset = 0; current(); offset += 100) {
        const page = await take(ordered(published('id,played_on,published_at,players'))
          .gte('played_on', localDate(start)).lte('played_on', localDate(today)).range(offset, offset + 99));
        if (!current()) return;
        matches.push(...page);
        if (page.length < 100) break;
      }
      if (!current()) return;
      const score = summarizeWeek(matches);
      target.replaceChildren(score.length ? rankingTable(score, true) : message('За последние 7 дней опубликованных КВ нет.'));
    } catch (error) {
      if (current()) target.replaceChildren(message(issue(error)));
    }
  }

  async function playerHistory(target, profile, current) {
    try {
      const matches = await take(ordered(published(summaryColumns))
        .contains('players', [{ team: 'sakura', profile_id: profile.id }]).limit(5));
      if (matches.length && current()) target.append(panel(node('h3', 'Последние КВ игрока'), matchList(matches)));
    } catch { /* Leave the profile available if the match archive cannot load. */ }
  }

  async function mapProfiles(players) {
    const siteProfiles = new Map();
    for (let offset = 0; ; offset += 200) {
      const page = await take(db.from('profiles').select('id,nickname').order('id').range(offset, offset + 199));
      for (const profile of page) {
        const nickname = key(profile.nickname);
        siteProfiles.set(nickname, siteProfiles.has(nickname) ? null : profile.id);
      }
      if (page.length < 200) break;
    }
    return players.map((player) => ({
      ...player, profile_id: player.team === 'sakura' ? siteProfiles.get(key(player.nickname)) || null : null,
    }));
  }

  function adminEditor(target, owner, match, current, saved) {
    const nextId = match?.id || crypto.randomUUID();
    const block = node('fieldset', undefined, 'war-editor-fields');
    const playedOn = makeField('Дата матча', 'war_date', { type: 'date', required: true, value: match?.played_on || localDate() });
    const opponent = makeField('Соперник', 'war_opponent', { maxLength: 80, value: match?.opponent || '' });
    const map = makeField('Карта', 'war_map', { maxLength: 80, value: match?.map_name || '' });
    const us = makeField('Раунды «Сакуры»', 'war_us', { type: 'number', min: 0, max: 99, value: match?.sakura_score ?? '' });
    const them = makeField('Раунды соперника', 'war_them', { type: 'number', min: 0, max: 99, value: match?.opponent_score ?? '' });
    const [dateInput, opponentInput, mapInput, usInput, themInput] = [playedOn, opponent, map, us, them].map((field) => field.lastChild);
    const uploadField = makeField('Скриншот КВ, до 10 МБ', 'war_file', { type: 'file', accept: Object.keys(types).join(',') });
    const uploadInput = uploadField.lastChild;
    const preview = node('div', undefined, 'war-admin-preview');
    const feedback = node('p', '', 'form-notice');
    feedback.setAttribute('role', 'status');
    const groups = {};
    const rows = [];
    const form = node('form', undefined, 'community-form');
    let file;
    let reading;
    let sequence = 0;
    let writing = false;
    let shownUrl = '';

    function addRow(team, player = {}) {
      if (rows.length >= 40) { feedback.textContent = 'Можно добавить до 40 игроков.'; return; }
      const row = node('div', undefined, 'war-player-fields');
      const nickname = makeField('Ник', 'nickname', { maxLength: 80, value: player.nickname || '' });
      const counts = stats.map(([stat, label]) => makeField(label, stat, { type: 'number', min: 0, max: 999, value: player[stat] ?? '' }));
      const entry = { team, row, nickname: nickname.lastChild, counts: counts.map((field) => field.lastChild) };
      rows.push(entry);
      row.append(nickname, ...counts, button('Убрать', () => {
        rows.splice(rows.indexOf(entry), 1);
        row.remove();
      }));
      groups[team].append(row);
    }

    function flip() {
      [usInput.value, themInput.value] = [themInput.value, usInput.value];
      for (const entry of rows) {
        entry.team = entry.team === 'sakura' ? 'opponent' : 'sakura';
        groups[entry.team].append(entry.row);
      }
      feedback.textContent = 'Команды поменялись местами. Проверьте название соперника.';
    }

    async function readScreenshot() {
      const selected = uploadInput.files[0];
      if (!selected) return;
      if (!types[selected.type] || !selected.size || selected.size > 10 * 1024 * 1024) {
        uploadInput.value = '';
        feedback.textContent = 'Выберите непустой PNG, JPEG или WebP до 10 МБ.';
        return;
      }
      file = selected;
      const version = ++sequence;
      const oldDate = dateInput.value;
      if (shownUrl) URL.revokeObjectURL(shownUrl);
      shownUrl = URL.createObjectURL(file);
      const src = shownUrl;
      const image = node('img', undefined, 'war-screenshot');
      image.alt = 'Предпросмотр скриншота КВ';
      for (const event of ['load', 'error']) image.addEventListener(event, () => URL.revokeObjectURL(src), { once: true });
      image.src = src;
      preview.replaceChildren(image);
      feedback.textContent = 'Читаю скриншот. При первом запуске загружается модуль распознавания.';
      reading = import('./war-ocr.js').then(({ recognizeWar }) => recognizeWar(selected, (percent) => {
        if (current() && version === sequence && !writing) feedback.textContent = 'Читаю скриншот… ' + percent + '%';
      }));
      try {
        const guess = await reading;
        if (!guess || !current() || version !== sequence || writing) return;
        if (guess.played_on && dateInput.value === oldDate) dateInput.value = guess.played_on;
        if (!opponentInput.value) opponentInput.value = guess.opponent;
        if (!mapInput.value) mapInput.value = guess.map_name;
        for (const [input, value] of [[usInput, guess.sakura_score], [themInput, guess.opponent_score]]) {
          if (!input.value && value !== null) input.value = value;
        }
        if (!rows.length) guess.players.forEach((player) => addRow(player.team, player));
        feedback.textContent = 'Распознано строк: ' + guess.players.length + '. Проверьте обе команды и заполните пропуски.' +
          (guess.checkSides ? ' Проверьте, какой счёт у «Сакуры».' : '');
      } catch {
        if (current() && version === sequence) feedback.textContent = 'Распознавание не завершилось. Скриншот добавлен, данные можно ввести вручную.';
      } finally {
        if (version === sequence) reading = undefined;
      }
    }

    async function save(publish) {
      if (writing || !form.reportValidity()) return;
      const pending = reading;
      if (pending) {
        feedback.textContent = 'Дождитесь окончания распознавания и проверьте цифры.';
        return;
      }
      const original = match?.screenshot_path || null;
      const path = file ? owner + '/' + crypto.randomUUID() + '.' + types[file.type] : original;
      const payload = {
        played_on: dateInput.value, opponent: opponentInput.value.trim(), map_name: mapInput.value.trim(),
        sakura_score: readNumber(usInput.value), opponent_score: readNumber(themInput.value), screenshot_path: path,
        players: rows.map(({ team, nickname, counts }) => ({
          team, nickname: nickname.value.trim(),
          ...Object.fromEntries(stats.map(([stat], i) => [stat, readNumber(counts[i].value)])),
        })).filter((player) => player.nickname || stats.some(([stat]) => player[stat] !== null)),
        published_at: match?.published_at || (publish ? new Date().toISOString() : null),
      };
      const problem = validateWar(payload, Boolean(payload.published_at));
      if (problem) { feedback.textContent = problem; return; }
      writing = true;
      block.disabled = true;
      feedback.textContent = 'Сохраняю матч…';
      let uploaded = false;
      try {
        if (payload.published_at) payload.players = await mapProfiles(payload.players);
        if (file) {
          await take(db.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false }));
          uploaded = true;
        }
        const query = match
          ? db.from(table).update(payload).eq('id', match.id).eq('updated_at', match.updated_at)
          : db.from(table).insert({ id: nextId, ...payload });
        const record = await take(query.select(columns).maybeSingle());
        if (!record) throw { userText: 'Этот матч уже изменили. Откройте его снова из списка.', httpStatus: 409 };
        if (file && original?.startsWith(owner + '/')) await db.storage.from(bucket).remove([original]).catch(() => {});
        if (current()) saved(record, publish ? 'Матч опубликован.' : 'Изменения сохранены.');
        if (record.published_at) refreshLatest();
      } catch (error) {
        if (uploaded && error.httpStatus >= 400 && error.httpStatus < 500) await db.storage.from(bucket).remove([path]).catch(() => {});
        if (current()) feedback.textContent = issue(error);
      } finally {
        writing = false;
        block.disabled = false;
      }
    }

    const teams = node('div', undefined, 'war-team-grid');
    for (const [team, name] of [['sakura', 'Игроки «Сакуры»'], ['opponent', 'Игроки соперника']]) {
      groups[team] = node('div', undefined, 'war-player-list');
      teams.append(panel(node('h3', name), groups[team], button('Добавить игрока', () => addRow(team))));
    }
    (match?.players || []).forEach((player) => addRow(player.team, player));
    uploadInput.addEventListener('change', readScreenshot);
    form.addEventListener('submit', (event) => { event.preventDefault(); save(false); });
    const buttons = actions(button(match?.published_at ? 'Сохранить изменения' : 'Сохранить черновик', () => save(false)));
    if (!match?.published_at) buttons.append(button('Опубликовать матч', () => save(true), true));
    block.append(uploadField, preview, node('div', undefined, 'war-match-fields'), button('Поменять команды местами', flip), teams, buttons);
    block.querySelector('.war-match-fields').append(playedOn, opponent, map, us, them);
    form.append(block, feedback);
    target.replaceChildren(panel(node('h3', match?.published_at ? 'Редактирование матча' : 'Проверка матча'), form));
    if (match?.screenshot_path) screenshot(match.screenshot_path, preview, () => current() && !file);
  }

  async function openAdmin(target, owner, current) {
    const list = node('div', undefined, 'war-list');
    const editor = node('div');
    const status = node('p', '', 'form-notice');
    status.setAttribute('role', 'status');
    let version = 0;
    let activePage = 0;
    function open(record) {
      const editorVersion = ++version;
      adminEditor(editor, owner, record, () => current() && version === editorVersion, (saved, notice) => {
        status.textContent = notice;
        open(saved);
        showList(activePage);
      });
      editor.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    let listVersion = 0;
    async function showList(page) {
      const request = ++listVersion;
      activePage = page;
      try {
        const records = await take(db.from(table).select(columns).order('updated_at', { ascending: false })
          .order('id', { ascending: false }).range(page * 12, page * 12 + 12));
        if (!current() || request !== listVersion) return;
        list.replaceChildren();
        for (const record of records.slice(0, 12)) {
          const state = record.published_at ? 'Опубликован' : 'Черновик';
          list.append(panel(node('h3', record.opponent || 'Матч без соперника'),
            node('small', matchDate(record.played_on) + ' · ' + state),
            actions(button('Открыть', () => open(record)))));
        }
        if (!records.length) list.append(message('Матчей пока нет.'));
        if (page || records.length > 12) {
          const previous = button('Назад', () => showList(page - 1));
          const next = button('Дальше', () => showList(page + 1));
          previous.disabled = !page;
          next.disabled = records.length <= 12;
          list.append(actions(previous, next));
        }
      } catch (error) {
        if (current() && request === listVersion) list.replaceChildren(message(issue(error)));
      }
    }
    target.replaceChildren(actions(button('Добавить матч', () => open(null), true), link('Публичный архив', '#wars', 'player-link')),
      status, editor, list);
    await showList(0);
  }

  return { openArchive, refreshLatest, openRankings, playerHistory, openAdmin };
}
