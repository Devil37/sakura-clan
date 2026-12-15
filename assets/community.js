(() => {
  'use strict';

  const url = 'https://yiulhvtllfcrsgffsgon.supabase.co';
  const key = 'sb_publishable_G7DsDTp2SdA-38jk8KWITg_K7ZVBqfD';
  const confirmation = new URLSearchParams(location.hash.slice(1));
  let signupReturn = confirmation.get('type') === 'signup' && confirmation.has('access_token');
  const db = window.supabase?.createClient(url, key);
  const profileFields = 'id,nickname,avatar_url,banner_url,status,bio,clan,role,game_role';
  const achievementFields = 'id,name,description,icon,color';
  const applicationFields = 'id,user_id,nickname,age,discord,experience,reason,status,admin_comment,created_at';
  const newsFields = 'id,title,content,category,created_at';
  const roles = { player: 'Игрок', member: 'Участник', commander: 'Командир', leader: 'Лидер' };
  const statusLabels = { pending: 'На рассмотрении', accepted: 'Принята', rejected: 'Отклонена' };
  const medalIcons = { crown: '👑', 'flower-2': '🌸', swords: '⚔️', star: '⭐', trophy: '🏆' };
  const warMedals = {
    first_war: { name: 'Боевое крещение', description: 'Сыграть в первой опубликованной КВ', icon: 'swords' },
    ten_wars: { name: 'Ветеран КВ', description: 'Сыграть в 10 опубликованных КВ', icon: 'trophy' },
    twenty_kills: { name: 'Машина фрагов', description: 'Сделать 20 убийств за одну КВ', icon: 'star' },
  };
  const notificationOptions = [
    ['notify_applications', 'Решения по заявкам'],
    ['notify_awards', 'Награды от руководства'],
    ['follow_news', 'Новости клана'],
    ['follow_tournaments', 'Объявления о турнирах'],
    ['follow_wars', 'Опубликованные КВ'],
  ];
  const defaultSettings = { notify_applications: true, notify_awards: true };
  const newsCategories = ['Объявление', 'Турнир', 'Итоги недели', 'Общее'];
  let dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });
  let playerSettings = defaultSettings;
  let recoverySession = false;
  const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  const rpoIdPattern = /^[1-9]\d{0,17}$/;
  const rpoOrigin = 'https://rpogaming.ru';
  const rpoMetrics = [
    ['exp', 'Опыт'], ['kd', 'K/D'], ['kills', 'Убийства'], ['deaths', 'Смерти'],
  ];
  const imageTypes = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const $ = (id) => document.getElementById(id);
  const value = (form, name) => form.elements[name].value.trim();
  let user;
  let staff = false;
  let canModerate = false;
  let accountStatus = {};
  let ready = false;
  let viewVersion = 0;
  let authVersion = 0;
  let authIssue = '';
  let accountNotice = '';
  let refreshRpoStats;
  const accountTabs = {
    profile: 'account-profile-tab',
    edit: 'account-edit-tab',
    notifications: 'account-notifications-tab',
  };
  const wars = db ? import('./clan-wars.js').then(({ createWars }) =>
    createWars({ db, node, link, button, panel, actions, message, take, errorText, makeField, photo, photoViewerLink })
  ).catch(() => null) : Promise.resolve(null);

  function node(tag, content, className) {
    const element = document.createElement(tag);
    if (content !== undefined) element.textContent = content;
    if (className) element.className = className;
    return element;
  }

  function link(label, href, className) {
    const element = node('a', label, className);
    element.href = href;
    return element;
  }

  function button(label, run, primary = false) {
    const element = node('button', label, primary ? 'btn' : 'btn secondary');
    element.type = 'button';
    if (run) element.addEventListener('click', () => run(element));
    return element;
  }

  function panel(...children) {
    const element = node('div', undefined, 'panel community-stack');
    element.append(...children);
    return element;
  }

  function actions(...children) {
    const element = node('div', undefined, 'community-actions');
    element.append(...children);
    return element;
  }

  function message(text) { return node('p', text, 'community-empty'); }
  function time(date) { return date ? dateFormat.format(new Date(date)) : ''; }

  function applyPlayerSettings(settings) {
    playerSettings = { ...defaultSettings, ...settings };
    try {
      dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short', timeZone: playerSettings.time_zone || undefined });
    } catch {
      dateFormat = new Intl.DateTimeFormat('ru', { dateStyle: 'medium', timeStyle: 'short' });
    }
  }

  async function savePlayerSettings(owner, change) {
    const settings = await take(db.from('sakura_player_settings')
      .upsert({ user_id: owner, ...change }, { onConflict: 'user_id', defaultToNull: false }).select().single());
    if (user?.id === owner) applyPlayerSettings(settings);
  }

  function personalNotifications(query) {
    if (playerSettings.notify_applications === false) query = query.neq('type', 'application');
    if (playerSettings.notify_awards === false) query = query.neq('type', 'achievement');
    return query;
  }

  function clanFeed() {
    if (!playerSettings.follow_news && !playerSettings.follow_tournaments && !playerSettings.follow_wars) return Promise.resolve([]);
    return take(db.rpc('sakura_clan_feed')).catch(() => []);
  }

  function timeZonePanel(owner) {
    const fromDevice = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const zones = [...new Set(['UTC', 'Asia/Qyzylorda', 'Asia/Almaty', 'Europe/Moscow', fromDevice,
      playerSettings.time_zone, ...(Intl.supportedValuesOf?.('timeZone') || [])].filter(Boolean))].sort();
    const status = node('small', 'Сейчас: ' + (playerSettings.time_zone || fromDevice));
    const editor = form([
      selectField('Часовой пояс', 'time_zone', [['', 'Как на устройстве'], ...zones.map((zone) => [zone, zone.replaceAll('_', ' ')])], playerSettings.time_zone || ''),
    ], 'Сохранить часовой пояс', async (element) => {
      const zone = value(element, 'time_zone') || null;
      if (zone && !zones.includes(zone)) throw { userText: 'Выберите часовой пояс из списка.' };
      await savePlayerSettings(owner, { time_zone: zone });
      status.textContent = 'Сейчас: ' + (playerSettings.time_zone || fromDevice);
      return 'Часовой пояс сохранён.';
    });
    return panel(node('h3', 'Время на сайте'), status, editor);
  }

  function makeField(labelText, name, properties = {}, tag = 'input') {
    const label = node('label', labelText);
    const field = Object.assign(node(tag), { name }, properties);
    if (field.type === 'checkbox') label.className = 'choice';
    label.append(field);
    return label;
  }

  function selectField(label, name, options, selected) {
    const field = makeField(label, name, {}, 'select');
    for (const [value, label] of options) field.lastChild.add(new Option(label, value));
    if (selected) field.lastChild.value = selected;
    return field;
  }

  function fileField(label, name, required = false) {
    return makeField(label, name, { type: 'file', required, accept: Object.keys(imageTypes).join(',') });
  }

  function errorText(error) {
    if (error?.message === 'sakura_recruitment_closed') return 'Набор в клан закрыт.';
    if (error?.message === 'sakura_banned') return 'Ваш аккаунт заблокирован на сайте клана.';
    if (error?.message === 'sakura_muted') return 'Мут активен. Публикации и комментарии временно недоступны.';
    if (error?.code === '42501') return 'У аккаунта нет доступа к этому действию.';
    if (error?.code === '23505') return 'Такая запись уже существует.';
    if (error?.code === '23514') return 'Проверьте заполненные поля.';
    if (error?.code === 'email_not_confirmed') return 'Сначала подтвердите адрес по ссылке из письма.';
    if (error?.code === 'invalid_credentials') return 'Проверьте адрес почты и пароль.';
    if (error?.code === 'over_email_send_rate_limit' || error?.status === 429) return 'Слишком много запросов. Попробуйте позже.';
    if (error?.code === 'weak_password') return 'Выберите более сложный пароль.';
    if (error?.name === 'AuthRetryableFetchError' || /fetch|network/i.test(error?.message || '')) return 'Связь с Supabase прервалась. Попробуйте ещё раз.';
    return error?.userText || 'Действие не выполнено. Попробуйте ещё раз.';
  }

  async function take(query) {
    const response = await query;
    if (response.error) {
      response.error.httpStatus = response.status;
      throw response.error;
    }
    return response.data;
  }

  function form(fields, label, run) {
    const element = node('form', undefined, 'community-form');
    const submit = button(label, null, true);
    const feedback = node('p', '', 'form-notice');
    feedback.setAttribute('role', 'status');
    feedback.hidden = true;
    submit.type = 'submit';
    element.append(...fields, submit, feedback);
    element.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      submit.disabled = true;
      feedback.hidden = false;
      feedback.textContent = 'Подождите…';
      try { feedback.textContent = await run(element) || 'Готово.'; }
      catch (error) { feedback.textContent = errorText(error); }
      finally { submit.disabled = false; }
    });
    return element;
  }

  async function withButton(element, run, feedback) {
    if (element.disabled) return;
    element.disabled = true;
    try { await run(); }
    catch (error) { feedback.textContent = errorText(error); }
    finally { element.disabled = false; }
  }

  function safeImage(src) {
    if (!src) return null;
    try {
      const parsed = new URL(src);
      return parsed.protocol === 'https:' ? parsed.href : null;
    } catch { return null; }
  }

  function photo(src, alt, className) {
    const href = safeImage(src);
    if (!href) return null;
    const image = node('img', undefined, className);
    Object.assign(image, { src: href, alt, loading: 'lazy', referrerPolicy: 'no-referrer' });
    return image;
  }

  function photoViewerLink(image, label, portrait = false) {
    const trigger = link('', image.src, 'photo-trigger');
    Object.assign(trigger, { target: '_blank', rel: 'noopener noreferrer' });
    trigger.setAttribute('aria-label', label);
    trigger.append(image);
    trigger.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const viewer = node('dialog', undefined, portrait ? 'photo-viewer photo-viewer-portrait' : 'photo-viewer');
      if (typeof viewer.showModal !== 'function') return;
      event.preventDefault();
      viewer.setAttribute('aria-label', label);
      const preview = photo(image.src, image.alt || label, 'photo-viewer-image');
      preview.loading = 'eager';
      viewer.append(actions(button('Закрыть', () => viewer.close())), preview);
      viewer.addEventListener('close', () => viewer.remove(), { once: true });
      viewer.addEventListener('click', (event) => {
        if (event.target === viewer) viewer.close();
      });
      document.body.append(viewer);
      viewer.showModal();
    });
    return trigger;
  }

  function storedPath(bucket, src, owner) {
    const prefix = `${url}/storage/v1/object/public/${bucket}/${owner}/`;
    if (!src?.startsWith(prefix)) return null;
    const filename = src.slice(prefix.length);
    return /^[a-zA-Z0-9._-]+$/.test(filename) && filename !== '.' && filename !== '..' ? `${owner}/${filename}` : null;
  }

  async function upload(bucket, file, owner) {
    const extension = imageTypes[file.type];
    const limit = bucket === 'avatars' ? 5 : 10;
    if (!extension || !file.size || file.size > limit * 1024 * 1024) {
      throw { userText: `Выберите JPEG, PNG или WebP размером до ${limit} МБ.` };
    }
    const path = `${owner}/${crypto.randomUUID()}.${extension}`;
    const storage = db.storage.from(bucket);
    await take(storage.upload(path, file, { contentType: file.type, upsert: false }));
    return { bucket, path, url: storage.getPublicUrl(path).data.publicUrl };
  }

  async function clean(uploads) {
    await Promise.allSettled(uploads.filter(({ path }) => path).map(({ bucket, path }) => db.storage.from(bucket).remove([path])));
  }

  function playerLink(id, name) {
    return link(name || 'Игрок', `#club/${id}`, 'player-link');
  }

  function parseRpoId(input) {
    let id = input;
    if (!/^\d+$/.test(id)) {
      try {
        const parsed = new URL(/^rpogaming\.ru\//i.test(input) ? `https://${input}` : input);
        if (parsed.hostname !== 'rpogaming.ru' || !['http:', 'https:'].includes(parsed.protocol) || parsed.port || parsed.username || parsed.password) return null;
        id = parsed.pathname.match(/^\/(?:public\/)?profile\/(\d+)\/?$/)?.[1] || '';
      } catch { return null; }
    }
    id = id.replace(/^0+/, '');
    return rpoIdPattern.test(id) ? id : null;
  }

  function rpoLink(id) {
    const anchor = link('Открыть профиль в RPO Fire ↗', `${rpoOrigin}/public/profile/${id}`, 'player-link');
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    return anchor;
  }

  async function linkedRpoId(profileId) {
    const row = await take(db.from('profiles').select('rpo_player_id').eq('id', profileId).maybeSingle());
    return typeof row?.rpo_player_id === 'string' && rpoIdPattern.test(row.rpo_player_id) ? row.rpo_player_id : null;
  }

  function rpoSettings(owner, current) {
    const heading = node('h3', 'Профиль RPO Fire');
    const status = node('p', 'Загрузка привязки…', 'form-notice');
    status.setAttribute('role', 'status');
    const holder = panel(heading, status);

    linkedRpoId(owner).then((id) => {
      if (!current()) return;
      const linked = actions();
      let saving = false;
      const editor = form([
        makeField('Ссылка на профиль или ID игрока RPO', 'rpo', { type: 'text', maxLength: 250, autocomplete: 'off', required: true, value: id || '' }),
      ], 'Сохранить привязку', async (element) => {
        const next = parseRpoId(value(element, 'rpo'));
        if (!next) throw { userText: 'Введите ID игрока или ссылку на профиль с сайта rpogaming.ru.' };
        await save(next);
        return 'Профиль RPO привязан.';
      });

      const unlink = button('Отвязать профиль', (clicked) => withButton(clicked, async () => {
        await save(null);
        if (current()) status.textContent = 'Привязка удалена.';
      }, status));
      function show(id) {
        editor.elements.rpo.value = id || '';
        linked.replaceChildren(...(id ? [rpoLink(id), unlink] : []));
        linked.hidden = !id;
      }
      async function save(next) {
        if (saving) throw { userText: 'Дождитесь сохранения профиля RPO.' };
        saving = true;
        status.textContent = '';
        try {
          const row = await take(db.from('profiles').update({ rpo_player_id: next }).eq('id', owner).select('rpo_player_id').single());
          if (current()) show(row.rpo_player_id);
        } finally { saving = false; }
      }
      status.textContent = '';
      holder.append(node('small', 'Ссылка и статистика будут видны в вашем профиле.'), linked, editor);
      show(id);
    }).catch((error) => {
      if (!current()) return;
      status.textContent = ['42703', 'PGRST204'].includes(error.code)
        ? 'Привязка появится после настройки базы сайта.'
        : errorText(error);
    });
    return holder;
  }

  async function attachRpoStats(profileId, target, source, current) {
    const info = node('small', 'Загрузка статистики…');
    info.setAttribute('role', 'status');
    const metrics = node('dl', undefined, 'player-metrics');
    metrics.hidden = true;
    target.append(metrics, info);
    let id;
    try { id = await linkedRpoId(profileId); }
    catch {
      if (current()) info.textContent = 'Связь с профилем RPO Fire временно недоступна.';
      return;
    }
    if (!current()) return;
    if (!id) {
      info.textContent = user?.id === profileId ? 'Привяжите RPO Fire в настройках аккаунта, чтобы увидеть статистику.' : 'Игрок пока не добавил ссылку на свой профиль RPO Fire.';
      return;
    }
    source.append(rpoLink(id));
    source.hidden = false;
    const cacheKey = `sakura-rpo-profile-${id}`;
    const isPlayerStats = (data) => data?.id === id && Number.isFinite(data.exp) && Number.isFinite(Date.parse(data.updated));
    let last;
    let lastWasLive = false;
    let loading = false;

    function showStats(data, live) {
      if (!current() || !isPlayerStats(data)) return;
      const timestamp = Date.parse(data.updated);
      if (last && (timestamp < Date.parse(last.updated) || (!live && timestamp === Date.parse(last.updated) && lastWasLive))) return;
      last = data;
      lastWasLive = live;
      metrics.replaceChildren(...rpoMetrics.filter(([key]) => Number.isFinite(data[key])).map(([key, label]) => {
        const card = node('div', undefined, 'tile player-metric');
        card.append(node('dt', label), node('dd', data[key].toLocaleString('ru-RU')));
        return card;
      }));
      metrics.hidden = false;
      info.hidden = true;
    }

    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey));
      showStats(cached, false);
    } catch { /* Local storage can be unavailable in a private or local preview. */ }

    async function readSaved() {
      const response = await fetch('./data/stats.json', { cache: 'no-cache' });
      if (!response.ok) return;
      const snapshot = await response.json();
      const player = snapshot.players?.find(({ path }) => path === `/profile/${id}` || path === `/public/profile/${id}`);
      if (player) showStats({ ...player, id, updated: snapshot.updated }, false);
    }

    async function readLive() {
      const response = await fetch(`./api/rpo-profile?id=${id}`);
      if (!response.ok) return false;
      const data = await response.json();
      showStats(data, true);
      if (last !== data) return false;
      try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch {}
      return true;
    }

    async function refresh() {
      if (loading || !current()) return;
      loading = true;
      const [live] = await Promise.allSettled([readLive(), readSaved()]);
      loading = false;
      if (!current()) return;
      if (!last) info.textContent = 'Статистика RPO Fire пока недоступна.';
      else if (live.status !== 'fulfilled' || !live.value) {
        lastWasLive = false;
        showStats(last, false);
      }
    }
    refreshRpoStats = refresh;
    await refresh();
  }

  async function nameMap(ids) {
    if (!ids.length) return new Map();
    const rows = await take(db.from('profiles').select('id,nickname').in('id', [...new Set(ids)]));
    return new Map(rows.map((row) => [row.id, row.nickname]));
  }

  async function presenceMap(ids) {
    if (!user || !ids.length) return new Map();
    const targets = [...new Set(ids)];
    const live = await db.rpc('sakura_public_presence', { targets });
    const result = !live.error && Array.isArray(live.data)
      ? live : await db.from('user_presence').select('id,online_status,last_seen').in('id', targets);
    return result.error ? null : new Map(result.data.map((row) => [row.id, row]));
  }

  async function heartbeat() {
    if (!db || !user || document.hidden || accountStatus.banned) return;
    await db.rpc('update_presence');
  }

  function updatePresence(element, role, presence) {
    const status = presence?.online_status;
    const state = { online: 'В сети', offline: 'Не в сети', hidden: 'Статус скрыт' }[status];
    const seen = presence?.last_seen && Number.isFinite(Date.parse(presence.last_seen)) ? 'Последний визит: ' + time(presence.last_seen) : '';
    element.textContent = [roles[role], state, seen].filter(Boolean).join(' · ');
    element.classList.toggle('presence-online', status === 'online');
    element.classList.toggle('presence-offline', status === 'offline');
  }

  async function refreshPresence() {
    if (!user || document.hidden) return;
    const hash = location.hash;
    const target = hash.startsWith('#club') ? $('profile-results') :
      (hash === '#account' ? $('account-content') : null);
    if (!target) return;
    const currentView = viewVersion;
    const badges = [...target.querySelectorAll('[data-player]')];
    try {
      const states = await presenceMap(badges.map((badge) => badge.dataset.player));
      if (!states || currentView !== viewVersion) return;
      for (const badge of badges) updatePresence(badge, badge.dataset.role, states.get(badge.dataset.player));
    } catch { /* Keep the last rendered status during a connection interruption. */ }
  }

  function identity(profile, presence, { linked = false, headingTag = 'h3' } = {}) {
    const row = node('div', undefined, 'community-identity');
    const heading = node(headingTag);
    heading.append(linked ? playerLink(profile.id, profile.nickname) : profile.nickname);
    const meta = node('small');
    meta.dataset.player = profile.id;
    meta.dataset.role = profile.role;
    updatePresence(meta, profile.role, presence);
    const about = node('div');
    about.append(heading, meta);
    const role = window.sakuraPlayerUI?.roleBadge(profile.game_role);
    if (role) about.append(role);
    const avatar = photo(profile.avatar_url, '', 'community-avatar');
    const portrait = avatar && !linked ? photoViewerLink(avatar, 'Открыть фото профиля', true) : avatar;
    row.append(portrait || node('span', profile.nickname?.slice(0, 1) || '🌸', 'community-avatar'), about);
    return row;
  }

  function medal(info, awardedAt) {
    const tile = node('article', undefined, 'panel medal');
    const glyph = node('span', medalIcons[info.icon] || '🏅', 'medal-icon');
    glyph.setAttribute('aria-hidden', 'true');
    if (/^#[\da-f]{6}$/i.test(info.color || '')) glyph.style.color = info.color;
    const detail = node('div');
    detail.append(node('h3', info.name), node('p', info.description || ''));
    if (awardedAt) detail.append(node('small', time(awardedAt)));
    tile.append(glyph, detail);
    return tile;
  }

  function paging(page, more, go) {
    const previous = button('Назад', () => go(page - 1));
    const next = button('Дальше', () => go(page + 1));
    previous.disabled = page === 0;
    next.disabled = !more;
    return actions(previous, node('small', `Страница ${page + 1}`), next);
  }

  function escapeFilter(text) { return text.replace(/[\\%_*]/g, '\\$&'); }

  async function showProgress(target, owner, current) {
    try {
      const id = await linkedRpoId(owner);
      if (!current()) return;
      if (!id) {
        target.replaceChildren(link('Привязать профиль RPO Fire', '#account/edit', 'player-link'));
        return;
      }
      const sources = await Promise.allSettled(['history', 'stats'].map(async (name) => {
        const response = await fetch('./data/' + name + '.json', { cache: 'no-cache' });
        if (!response.ok) throw Error('Snapshot unavailable');
        return response.json();
      }));
      if (!current()) return;
      const snapshots = sources.flatMap((source) => source.status === 'fulfilled' ? source.value : []);
      const result = window.sakuraPlayerUI?.comparePlayer(id, snapshots);
      if (!result) {
        target.replaceChildren(message('Прогресс появится после двух сохранённых снимков вашей статистики RPO.'));
        return;
      }
      const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
      const metrics = node('dl', undefined, 'player-metrics');
      for (const [label, change] of [['Опыт', result.exp], ['K/D', result.kd]]) {
        const tile = node('div', undefined, 'tile player-metric');
        tile.append(node('dt', label), node('dd', change === null ? '—' : number.format(change)));
        metrics.append(tile);
      }
      target.replaceChildren(metrics, node('small', 'В сравнении с предыдущим замером'));
      if (result.kd === null) target.append(message('В предыдущем снимке пока нет K/D.'));
    } catch {
      if (current()) target.replaceChildren(message('Не удалось загрузить прогресс RPO.'));
    }
  }

  async function openProfiles(current, id, ownView = false) {
    const target = $(ownView ? 'account-content' : 'profile-results');
    if (!ownView) $('club-heading').hidden = Boolean(id);
    if (id) {
      const back = ownView ? [] : [link('← Все профили', '#club', 'player-link')];
      target.replaceChildren(...back, message('Загрузка профиля…'));
      if (!uuidPattern.test(id)) { target.replaceChildren(...back, message('Профиль не найден.')); return; }
      const [profile, presence, awards, automatic] = await Promise.all([
        take(db.from('profiles').select(profileFields).eq('id', id).maybeSingle()),
        presenceMap([id]).catch(() => null),
        take(db.from('user_achievements').select(`awarded_at,achievements(${achievementFields})`).eq('user_id', id).order('awarded_at', { ascending: false })).catch(() => null),
        take(db.rpc('sakura_war_medals', { target: id })).catch(() => []),
      ]);
      if (!current()) return;
      if (!profile) { target.replaceChildren(...back, message('Профиль не найден.')); return; }

      const details = node('article', undefined, 'panel player-profile-header');
      const banner = photo(profile.banner_url, '', 'player-profile-cover');
      if (banner) details.append(banner);
      const summary = node('div', undefined, 'player-profile-summary');
      summary.append(identity(profile, presence?.get(id), { headingTag: 'h2' }));
      const tags = actions();
      if (profile.clan) tags.append(node('span', profile.clan, 'player-profile-tag'));
      if (profile.status) tags.append(node('span', profile.status, 'player-profile-tag'));
      if (tags.childElementCount) summary.append(tags);
      if (profile.bio) summary.append(node('p', profile.bio, 'community-text'));
      const source = node('div', undefined, 'player-profile-source');
      source.hidden = true;
      summary.append(source);
      details.append(summary);

      const rpo = node('section', undefined, 'player-profile-section rpo-profile-stats');
      rpo.append(node('h3', 'Общая статистика RPO Fire'));
      const achievements = node('section', undefined, 'player-profile-section player-profile-awards');
      achievements.append(node('h3', 'Достижения и медали'));
      const grid = node('div', undefined, 'community-grid');
      for (const award of awards || []) if (award.achievements) grid.append(medal(award.achievements, award.awarded_at));
      for (const award of automatic || []) if (Object.hasOwn(warMedals, award.code)) grid.append(medal(warMedals[award.code], award.awarded_at));
      achievements.append(grid.childElementCount ? grid : message(awards ? 'У игрока пока нет наград.' : 'Награды временно недоступны.'));

      const profilePage = node('div', undefined, 'player-profile-page');
      if (!ownView) {
        const controls = node('div', undefined, 'community-actions player-profile-toolbar');
        controls.append(...back);
        controls.append(button('Скопировать ссылку', (clicked) => window.sakuraShare('#club/' + profile.id, clicked)));
        if (user?.id === profile.id) controls.append(link('Мой профиль', '#account', 'btn secondary'));
        profilePage.append(controls);
      }
      if (ownView && accountNotice) {
        const notice = node('p', accountNotice, 'form-notice');
        notice.setAttribute('role', 'status');
        profilePage.append(notice);
        accountNotice = '';
      }
      profilePage.append(details, rpo);
      if (ownView) {
        const progress = node('div', undefined, 'community-stack');
        progress.append(message('Загрузка прогресса…'));
        profilePage.append(panel(node('h3', 'Мой прогресс в RPO Fire'), progress));
        showProgress(progress, id, current);
      }
      profilePage.append(achievements);
      target.replaceChildren(profilePage);
      attachRpoStats(profile.id, rpo, source, current);
      window.sakuraPrepareRosterLinks?.().then(() => {
        const trophy = current() && window.sakuraWeeklyBadge?.(profile.nickname);
        if (trophy) summary.append(trophy);
      });
      wars.then((feature) => { if (current()) feature?.playerHistory(profilePage, profile, current); });
      return;
    }

    const controls = node('div', undefined, 'community-search');
    const search = Object.assign(node('input'), { type: 'search', placeholder: 'Поиск по игровому нику', maxLength: 50 });
    search.setAttribute('aria-label', 'Поиск по игровому нику');
    controls.append(search);
    const results = node('div', undefined, 'community-stack');
    target.replaceChildren(controls, results);
    let request = 0;
    let debounce;
    async function load(page) {
      const version = ++request;
      results.replaceChildren(message('Загрузка профилей…'));
      try {
        const size = 24;
        let query = db.from('profiles').select(profileFields).order('nickname').order('id').range(page * size, (page + 1) * size);
        if (search.value.trim()) query = query.ilike('nickname', `%${escapeFilter(search.value.trim())}%`);
        const profiles = await take(query);
        const visible = profiles.slice(0, size);
        const presence = await presenceMap(visible.map((profile) => profile.id));
        if (!current() || version !== request) return;
        const grid = node('div', undefined, 'community-grid');
        for (const profile of visible) grid.append(panel(identity(profile, presence?.get(profile.id), { linked: true })));
        results.replaceChildren(visible.length ? grid : message('Игроки не найдены.'));
        if (!user) results.append(link('Войти, чтобы увидеть, кто в сети', '#account', 'player-link'));
        if (page || profiles.length > size) results.append(paging(page, profiles.length > size, load));
      } catch (error) { if (current() && version === request) results.replaceChildren(message(errorText(error))); }
    }
    search.addEventListener('input', () => { request++; clearTimeout(debounce); debounce = setTimeout(() => load(0), 250); });
    await load(0);
  }

  function authForms() {
    const content = $('account-content');
    const tab = (label, mode) => button(label, () => render(mode));
    function render(mode = 'login') {
      const register = mode === 'register';
      const fields = [
        makeField('Электронная почта', 'email', { type: 'email', autocomplete: 'email', required: true }),
        makeField('Пароль', 'password', { type: 'password', autocomplete: register ? 'new-password' : 'current-password', required: true, minLength: register ? 8 : 0 }),
      ];
      const login = tab('Вход', 'login');
      const signup = tab('Регистрация', 'register');
      login.setAttribute('aria-pressed', String(!register));
      signup.setAttribute('aria-pressed', String(register));
      const authForm = form(fields, register ? 'Зарегистрироваться' : 'Войти', async (element) => {
        const credentials = { email: value(element, 'email'), password: element.elements.password.value };
        if (register) {
          const confirmation = new URL(location.pathname, location.origin).href;
          const result = await take(db.auth.signUp({ ...credentials, options: { emailRedirectTo: confirmation } }));
          element.reset();
          return result.session ? 'Аккаунт создан.' : 'Проверьте почту и подтвердите адрес по ссылке из письма.';
        }
        await take(db.auth.signInWithPassword(credentials));
        return 'Вход выполнен.';
      });
      content.replaceChildren(panel(actions(login, signup), authForm,
        ...(!register ? [link('Забыли пароль?', '#account/recover', 'player-link')] : [])));
    }
    content.className = 'community-narrow';
    render();
  }

  function recoveryForm(content, section) {
    content.className = 'community-narrow';
    const back = link('← К входу', '#account', 'player-link');
    if (section === 'reset' && user && recoverySession) {
      const editor = form([
        makeField('Новый пароль', 'password', { type: 'password', autocomplete: 'new-password', minLength: 8, required: true }),
        makeField('Повторите пароль', 'repeat_password', { type: 'password', autocomplete: 'new-password', minLength: 8, required: true }),
      ], 'Сохранить новый пароль', async (element) => {
        const password = element.elements.password.value;
        if (password !== element.elements.repeat_password.value) throw { userText: 'Пароли должны совпадать.' };
        await take(db.auth.updateUser({ password }));
        recoverySession = false;
        accountNotice = 'Пароль обновлён.';
        location.replace('#account');
      });
      content.replaceChildren(panel(node('h3', 'Новый пароль'), editor));
      return;
    }
    const request = form([
      makeField('Электронная почта', 'email', { type: 'email', autocomplete: 'email', required: true }),
    ], 'Отправить ссылку', async (element) => {
      await take(db.auth.resetPasswordForEmail(value(element, 'email'), {
        redirectTo: new URL(location.pathname, location.origin).href,
      }));
      return 'Если для этого адреса есть аккаунт, на почту придёт ссылка для восстановления.';
    });
    content.replaceChildren(panel(node('h3', 'Восстановление доступа'),
      ...(section === 'reset' ? [message('Откройте ссылку из письма или запросите новую.')] : []), request, back));
  }

  async function openAccount(current, section) {
    const content = $('account-content');
    $('account-notice').hidden = true;
    $('account-tabs').hidden = !user || Boolean(accountStatus.banned);
    if (section === 'recover' || section === 'reset') {
      $('account-tabs').hidden = true;
      recoveryForm(content, section);
      return;
    }
    if (!user) { authForms(); return; }
    if (accountStatus.banned) {
      const notice = node('p', '', 'form-notice');
      const reason = accountStatus.ban_reason ? ' Причина: ' + accountStatus.ban_reason : '';
      const expiry = accountStatus.ban_until ? ' До ' + time(accountStatus.ban_until) + '.' : '';
      content.className = 'community-narrow';
      content.replaceChildren(panel(node('h3', 'Аккаунт заблокирован'), message(expiry.trim() + reason),
        actions(button('Выйти', (clicked) => withButton(clicked, () => take(db.auth.signOut({ scope: 'local' })), notice))), notice));
      return;
    }
    if (accountStatus.muted) {
      const notice = $('account-notice');
      notice.textContent = 'Мут действует до ' + time(accountStatus.mute_until) + '. Публикации и комментарии временно недоступны.';
      notice.hidden = false;
    }
    const owner = user.id;
    for (const [tab, id] of Object.entries(accountTabs)) {
      if (tab === section) $(id).setAttribute('aria-current', 'page');
      else $(id).removeAttribute('aria-current');
    }
    if (section === 'profile') {
      content.className = '';
      await openProfiles(current, owner, true);
      return;
    }
    content.className = 'community-stack community-narrow';
    if (section === 'notifications') {
      const inbox = panel();
      const settings = form(notificationOptions.map(([key, label]) =>
        makeField(label, key, { type: 'checkbox', checked: playerSettings[key] === true })),
      'Сохранить уведомления', async (element) => {
        await savePlayerSettings(owner, Object.fromEntries(notificationOptions.map(([key]) => [key, element.elements[key].checked])));
        await Promise.all([refreshBadge(), renderInbox(inbox, owner, current)]);
        return 'Настройки уведомлений сохранены.';
      });
      content.replaceChildren(panel(node('h3', 'Настройки уведомлений'), settings), inbox);
      await renderInbox(inbox, owner, current);
      return;
    }
    content.replaceChildren(message('Загрузка аккаунта…'));
    const profile = await take(db.from('profiles').select(profileFields).eq('id', owner).maybeSingle());
    if (!current()) return;
    if (!profile) throw { userText: 'Для аккаунта отсутствует запись профиля. Обратитесь к руководителю сайта.' };
    const preview = node('div');
    let presence;
    const updatePreview = () => {
      const banner = photo(profile.banner_url, 'Баннер профиля', 'community-banner');
      preview.replaceChildren(identity(profile, presence));
      if (banner) preview.prepend(banner);
    };
    updatePreview();
    const presenceControl = node('div');
    presenceControl.hidden = true;
    const gameRoles = window.sakuraPlayerUI?.roles;
    const profileForm = form([
      makeField('Игровой ник', 'nickname', { required: true, maxLength: 50, value: profile.nickname }),
      fileField('Фото профиля (аватар), до 5 МБ', 'avatar'), fileField('Баннер, до 10 МБ', 'banner'),
      makeField('Клан', 'clan', { maxLength: 80, value: profile.clan || '' }),
      makeField('Статус', 'status', { maxLength: 120, value: profile.status || '' }),
      makeField('О себе', 'bio', { maxLength: 1000, value: profile.bio || '' }, 'textarea'),
      ...(gameRoles ? [selectField('Игровая роль', 'game_role', [['', 'Без роли'], ...Object.entries(gameRoles).map(([id, [label]]) => [id, label])], profile.game_role || '')] : []),
      presenceControl,
    ], 'Сохранить профиль', async (element) => {
      const change = Object.fromEntries(['nickname', 'clan', 'status', 'bio'].map((key) => [key, value(element, key)]));
      if (!change.nickname) throw { userText: 'Укажите игровой ник.' };
      const presenceField = element.elements.namedItem('presence');
      if (presenceField) change.show_presence = presenceField.checked;
      if (gameRoles) {
        const role = value(element, 'game_role');
        if (role && !Object.hasOwn(gameRoles, role)) throw { userText: 'Выберите игровую роль из списка.' };
        change.game_role = role || null;
      }
      const newImages = [];
      const oldImages = [];
      try {
        for (const [name, bucket] of [['avatar', 'avatars'], ['banner', 'banners']]) {
          const file = element.elements[name].files[0];
          if (!file) continue;
          const field = `${name}_url`;
          const image = await upload(bucket, file, owner);
          newImages.push(image);
          oldImages.push({ bucket, path: storedPath(bucket, profile[field], owner) });
          change[field] = image.url;
        }
        await take(db.from('profiles').update(change).eq('id', owner).select('id').single());
      } catch (error) {
        if (error.userText || error.httpStatus >= 400 && error.httpStatus < 500) await clean(newImages);
        throw error;
      }
      Object.assign(profile, change);
      if (presenceField && !change.show_presence) presence = { online_status: 'hidden' };
      if (presenceField && change.show_presence && presence?.online_status === 'hidden') presence = undefined;
      updatePreview();
      await clean(oldImages);
      element.elements.avatar.value = '';
      element.elements.banner.value = '';
      return 'Профиль сохранён.';
    });
    const notice = node('p', '', 'form-notice');
    notice.setAttribute('role', 'status');
    const profileHeader = panel(preview, actions(button('Выйти', (clicked) => withButton(clicked, async () => { await take(db.auth.signOut({ scope: 'local' })); }, notice))), notice);
    content.replaceChildren(profileHeader, rpoSettings(owner, current), panel(node('h3', 'Редактировать профиль'), profileForm), timeZonePanel(owner));
    presenceMap([owner]).then((states) => {
      if (!current()) return;
      presence = states?.get(owner);
      if (presence) {
        presenceControl.append(makeField('Показывать мой онлайн и последний визит вошедшим игрокам', 'presence', { type: 'checkbox', checked: presence.online_status !== 'hidden' }));
        presenceControl.hidden = false;
        updatePreview();
      }
    }).catch(() => { /* The profile form remains available if presence cannot load. */ });
  }

  async function refreshBadge() {
    if (!db || !user) return;
    const owner = user.id;
    const [result, feed] = await Promise.all([
      personalNotifications(db.from('notifications').select('id', { head: true, count: 'exact' }).eq('user_id', owner).eq('is_read', false)),
      clanFeed(),
    ]);
    if (!result.error && user?.id === owner) {
      const total = (result.count || 0) + (Number(feed?.[0]?.unread_count) || 0);
      const count = total ? ` (${total})` : '';
      $('account-link').textContent = 'Мой профиль' + count;
      $('account-notifications-tab').textContent = 'Уведомления' + count;
    }
  }

  async function renderInbox(target, owner, current, page = 0) {
    const size = 20;
    const [rows, feed] = await Promise.all([
      take(personalNotifications(db.from('notifications').select('id,title,message,type,is_read,created_at').eq('user_id', owner))
        .order('created_at', { ascending: false }).order('id').range(page * size, (page + 1) * size)),
      page === 0 ? clanFeed() : [],
    ]);
    if (!current()) return;
    const feedback = node('p', '', 'form-notice');
    feedback.setAttribute('role', 'status');
    const go = (next) => renderInbox(target, owner, current, next).catch((error) => { feedback.textContent = errorText(error); });
    const mark = async (id) => {
      let query = personalNotifications(db.from('notifications').update({ is_read: true }).eq('user_id', owner).eq('is_read', false));
      if (id) query = query.eq('id', id);
      await take(query);
      await Promise.all([go(page), refreshBadge()]);
    };
    target.replaceChildren(feedback);
    if (feed?.length) {
      const updates = node('div', undefined, 'community-stack');
      updates.append(node('h3', 'Обновления клана'));
      for (const entry of feed) {
        const href = entry.href === '#news' || uuidPattern.test(entry.href?.slice(6) || '') && entry.href?.startsWith('#wars/')
          ? entry.href : '#home';
        const card = panel(link(entry.title, href, 'player-link'), node('small', entry.category + ' · ' + time(entry.created_at)));
        if (entry.unread) card.classList.add('community-unread');
        updates.append(card);
      }
      if (feed.some((entry) => entry.unread)) updates.append(button('Прочитать обновления клана', (clicked) => withButton(clicked, async () => {
        await savePlayerSettings(owner, { feed_seen_at: feed[0].created_at });
        await Promise.all([go(0), refreshBadge()]);
      }, feedback)));
      target.append(updates);
    }
    if (!rows.length && !feed?.length) target.append(message('Уведомлений пока нет.'));
    for (const row of rows.slice(0, size)) {
      const card = panel(node('strong', row.title), node('p', row.message), node('small', time(row.created_at)));
      if (!row.is_read) {
        card.classList.add('community-unread');
        card.append(actions(button('Прочитано', (clicked) => withButton(clicked, () => mark(row.id), feedback))));
      }
      target.append(card);
    }
    if (rows.length) target.append(actions(button('Отметить все прочитанными', (clicked) => withButton(clicked, () => mark(), feedback))));
    if (page || rows.length > size) target.append(paging(page, rows.length > size, go));
  }

  async function recruitmentSettings() {
    return take(db.from('sakura_recruitment').select('is_open,requirements').eq('id', 1).single());
  }

  function recruitmentStatus(settings) {
    return node('p', settings.is_open ? 'Набор открыт' : 'Набор закрыт',
      'recruitment-status ' + (settings.is_open ? 'recruitment-open' : 'recruitment-closed'));
  }

  async function openJoin(current) {
    const target = $('join-content');
    const owner = user?.id;
    const [settings, profile, rows] = await Promise.all([
      recruitmentSettings().catch(() => null),
      owner ? take(db.from('profiles').select('nickname').eq('id', owner).maybeSingle()) : null,
      owner ? take(db.from('clan_applications').select('id,status,admin_comment,created_at').eq('user_id', owner).order('created_at', { ascending: false }).limit(10)) : [],
    ]);
    if (!current()) return;
    target.replaceChildren();
    if (settings) {
      const status = panel(recruitmentStatus(settings));
      if (settings.requirements) status.append(node('p', settings.requirements, 'community-text'));
      target.append(status);
    }
    if (!owner) {
      if (settings?.is_open !== false) target.append(link('Войти и подать заявку', '#account', 'btn secondary'));
      return;
    }
    if (rows.length) {
      const history = panel(node('strong', 'Последние заявки'));
      for (const row of rows) {
        history.append(node('small', `${statusLabels[row.status] || row.status} · ${time(row.created_at)}`));
        if (row.admin_comment) history.append(node('p', row.admin_comment, 'community-text'));
      }
      target.append(history);
    }
    if (settings?.is_open === false || rows.some((row) => ['pending', 'accepted'].includes(row.status))) return;
    const apply = form([
      makeField('Игровой ник', 'nickname', { required: true, maxLength: 50, value: profile?.nickname || '' }),
      makeField('Возраст', 'age', { type: 'number', min: 1, max: 120, required: true }),
      makeField('Ник в Discord', 'discord', { maxLength: 80 }),
      makeField('Игровой опыт', 'experience', { maxLength: 1000 }, 'textarea'),
      makeField('Почему хотите вступить?', 'reason', { required: true, maxLength: 2000 }, 'textarea'),
    ], 'Отправить заявку', async (element) => {
      const fields = ['nickname', 'discord', 'experience', 'reason'];
      const record = Object.fromEntries(fields.map((key) => [key, value(element, key)]));
      record.age = Number(value(element, 'age'));
      await take(db.from('clan_applications').insert(record));
      await openJoin(current);
      return 'Заявка отправлена.';
    });
    target.append(apply);
  }

  function commentsFor(postId) {
    const details = node('details', undefined, 'community-comments');
    const target = node('div');
    details.append(node('summary', 'Комментарии'), target);
    let expandedBefore = false;
    let page = 0;
    const size = 15;
    async function load(next = 0) {
      const rows = await take(db.from('gallery_comments').select('id,user_id,content,created_at').eq('post_id', postId).order('created_at', { ascending: false }).order('id').range(next * size, (next + 1) * size));
      const visible = rows.slice(0, size);
      const names = await nameMap(visible.map((row) => row.user_id));
      const feedback = node('p', '', 'form-notice');
      feedback.setAttribute('role', 'status');
      page = next;
      target.replaceChildren(feedback);
      if (!visible.length) target.append(message('Комментариев пока нет.'));
      for (const row of visible) {
        const article = node('article');
        article.append(playerLink(row.user_id, names.get(row.user_id)), node('small', ` · ${time(row.created_at)}`), node('p', row.content, 'community-text'));
        if (user?.id === row.user_id || staff) article.append(actions(button('Удалить комментарий', (clicked) => withButton(clicked, async () => {
          if (!confirm('Удалить этот комментарий?')) return;
          await take(db.from('gallery_comments').delete().eq('id', row.id).select('id').single());
          await load(visible.length === 1 && page ? page - 1 : page);
        }, feedback))));
        target.append(article);
      }
      if (page || rows.length > size) target.append(paging(page, rows.length > size, (next) => load(next).catch((error) => { feedback.textContent = errorText(error); })));
      if (user) target.append(form([
        makeField('Комментарий', 'comment', { maxLength: 1000, required: true }, 'textarea'),
      ], 'Отправить', async (element) => {
        const content = value(element, 'comment');
        if (!content) throw { userText: 'Введите комментарий.' };
        await take(db.from('gallery_comments').insert({ post_id: postId, content }));
        await load();
        return 'Комментарий добавлен.';
      }));
    }
    details.addEventListener('toggle', () => {
      if (!details.open || expandedBefore) return;
      expandedBefore = true;
      target.replaceChildren(message('Загрузка комментариев…'));
      load().catch((error) => { expandedBefore = false; target.replaceChildren(message(errorText(error))); });
    });
    return details;
  }

  async function openGallery(current) {
    const uploader = $('gallery-upload');
    const results = $('gallery-results');
    uploader.replaceChildren();
    results.className = 'community-stack';
    let request = 0;
    if (user) {
      const owner = user.id;
      const uploadForm = form([
        fileField('Фото, до 10 МБ', 'image', true),
        makeField('Подпись', 'caption', { maxLength: 1000 }, 'textarea'),
      ], 'Опубликовать фото', async (element) => {
        const image = await upload('gallery', element.elements.image.files[0], owner);
        try { await take(db.from('gallery_posts').insert({ image_url: image.url, caption: value(element, 'caption') })); }
        catch (error) {
          if (error.httpStatus >= 400 && error.httpStatus < 500) await clean([image]);
          throw error;
        }
        element.reset();
        await load(0);
        return 'Фото опубликовано.';
      });
      uploader.append(panel(uploadForm));
    } else uploader.append(actions(link('Войти, чтобы добавить фото, лайк или комментарий', '#account', 'player-link')));

    async function load(page) {
      const version = ++request;
      results.replaceChildren(message('Загрузка галереи…'));
      try {
        const size = 12;
        const rows = await take(db.from('gallery_posts').select('id,user_id,image_url,caption,created_at,gallery_likes(count)').order('created_at', { ascending: false }).order('id').range(page * size, (page + 1) * size));
        const visible = rows.slice(0, size);
        const owner = user?.id;
        const [names, myLikes] = await Promise.all([
          nameMap(visible.map((post) => post.user_id)),
          owner && visible.length ? take(db.from('gallery_likes').select('post_id').eq('user_id', owner).in('post_id', visible.map((post) => post.id))) : [],
        ]);
        if (!current() || version !== request) return;
        const likedIds = new Set(myLikes.map((like) => like.post_id));
        const grid = node('div', undefined, 'community-grid gallery-grid');
        for (const post of visible) {
          const card = node('article', undefined, 'panel community-stack');
          const image = photo(post.image_url, post.caption || 'Фото из галереи клана', 'community-photo');
          if (image) card.append(photoViewerLink(image, 'Открыть фото из галереи'));
          if (post.caption) card.append(node('p', post.caption, 'community-text'));
          card.append(actions(playerLink(post.user_id, names.get(post.user_id)), node('small', time(post.created_at))));
          const feedback = node('p', '', 'form-notice');
          feedback.setAttribute('role', 'status');
          let count = post.gallery_likes?.[0]?.count ?? 0;
          let liked = likedIds.has(post.id);
          const likeButton = button('', (clicked) => withButton(clicked, async () => {
            if (liked) await take(db.from('gallery_likes').delete().eq('post_id', post.id).eq('user_id', owner));
            else {
              const result = await db.from('gallery_likes').insert({ post_id: post.id });
              if (result.error && result.error.code !== '23505') throw result.error;
            }
            liked = !liked;
            count = Math.max(0, count + (liked ? 1 : -1));
            showLikes();
            const total = await db.from('gallery_likes').select('post_id', { head: true, count: 'exact' }).eq('post_id', post.id);
            if (!total.error && Number.isFinite(total.count)) { count = total.count; showLikes(); }
          }, feedback));
          function showLikes() {
            likeButton.textContent = `♥ ${count}`;
            likeButton.setAttribute('aria-label', `${liked ? 'Убрать лайк' : 'Поставить лайк'}. Лайков: ${count}`);
            likeButton.setAttribute('aria-pressed', String(liked));
          }
          showLikes();
          const controls = actions(owner ? likeButton : node('small', `♥ ${count}`));
          if (owner && (owner === post.user_id || staff)) controls.append(button('Удалить публикацию', (clicked) => withButton(clicked, async () => {
            if (!confirm('Удалить публикацию вместе с лайками и комментариями?')) return;
            await take(db.from('gallery_posts').delete().eq('id', post.id).select('id').single());
            if (owner === post.user_id) await clean([{ bucket: 'gallery', path: storedPath('gallery', post.image_url, owner) }]);
            await load(visible.length === 1 && page ? page - 1 : page);
          }, feedback)));
          card.append(controls, feedback, commentsFor(post.id));
          grid.append(card);
        }
        results.replaceChildren(visible.length ? grid : message('В галерее пока нет фотографий.'));
        if (page || rows.length > size) results.append(paging(page, rows.length > size, load));
      } catch (error) { if (current() && version === request) results.replaceChildren(message(errorText(error))); }
    }
    await load(0);
  }

  async function loadNews() {
    if (!db) return;
    try {
      const rows = await take(db.from('clan_news').select(newsFields).order('created_at', { ascending: false }).limit(20));
      $('community-news').replaceChildren(...rows.map((row) => {
        const item = node('article', undefined, 'panel newsitem');
        item.dataset.cat = newsCategories.includes(row.category) ? row.category : 'Общее';
        item.append(node('div', `${row.category} · ${time(row.created_at)}`, 'eyebrow'), node('h2', row.title), node('p', row.content, 'community-text'));
        return item;
      }));
      window.filterNews();
    } catch { /* v9 news remain available independently of Supabase. */ }
  }

  function applicationsPanel(current) {
    const target = node('div', undefined, 'community-stack');
    const status = selectField('Статус заявки', 'filter', [['all', 'Все'], ...Object.entries(statusLabels)], 'pending');
    const filter = node('div', undefined, 'community-form');
    filter.append(status);
    const list = node('div', undefined, 'community-stack');
    target.append(panel(node('h3', 'Заявки в клан'), filter), list);
    let request = 0;
    async function load(page = 0) {
      const version = ++request;
      const size = 15;
      list.replaceChildren(message('Загрузка заявок…'));
      try {
        let query = db.from('clan_applications').select(applicationFields).order('created_at', { ascending: false }).order('id').range(page * size, (page + 1) * size);
        const state = status.lastChild.value;
        if (state !== 'all') query = query.eq('status', state);
        const rows = await take(query);
        if (!current() || version !== request) return;
        list.replaceChildren();
        if (!rows.length) list.append(message('Заявок в этой категории нет.'));
        for (const row of rows.slice(0, size)) {
          const card = panel(playerLink(row.user_id, row.nickname), node('small', `${statusLabels[row.status]} · ${time(row.created_at)} · Возраст ${row.age}`));
          if (row.discord) card.append(node('p', `Discord — ${row.discord}`));
          if (row.experience) card.append(node('p', `Опыт — ${row.experience}`, 'community-text'));
          card.append(node('p', row.reason, 'community-text'));
          if (row.status === 'pending') card.append(form([
            selectField('Решение', 'decision', [['accepted', 'Принять'], ['rejected', 'Отклонить']]),
            makeField('Комментарий для игрока', 'comment', { maxLength: 1000 }, 'textarea'),
          ], 'Сохранить решение', async (element) => {
            const decision = value(element, 'decision');
            const updated = await take(db.from('clan_applications').update({ status: decision, admin_comment: value(element, 'comment') }).eq('id', row.id).eq('status', 'pending').select('id').maybeSingle());
            if (!updated) throw { userText: 'Заявку уже рассмотрели. Обновите список.' };
            await load(page && rows.length === 1 ? page - 1 : page);
            return 'Решение сохранено.';
          }));
          else if (row.admin_comment) card.append(node('p', row.admin_comment, 'community-text'));
          list.append(card);
        }
        if (page || rows.length > size) list.append(paging(page, rows.length > size, load));
      } catch (error) { if (current() && version === request) list.replaceChildren(message(errorText(error))); }
    }
    status.lastChild.addEventListener('change', () => load());
    load();
    return target;
  }

  async function awardsPanel(current) {
    const catalog = await take(db.from('achievements').select(achievementFields).order('id'));
    if (!current()) return null;
    if (!catalog.length) return panel(node('h3', 'Достижения'), message('Каталог наград пока пуст.'));
    const formContainer = node('div');
    const searchResults = node('div');
    const search = form([makeField('Поиск игрока по нику', 'nickname', { maxLength: 50, required: true })], 'Найти', async (element) => {
      const rows = await take(db.from('profiles').select('id,nickname').ilike('nickname', `%${escapeFilter(value(element, 'nickname'))}%`).order('nickname').order('id').limit(31));
      if (!rows.length) { searchResults.replaceChildren(message('Игроки не найдены.')); return ''; }
      const options = rows.slice(0, 30).map((player) => [player.id, `${player.nickname} · ${player.id.slice(0, 8)}`]);
      const grant = form([
        selectField('Игрок', 'player', options),
        selectField('Награда', 'achievement', catalog.map((award) => [String(award.id), award.name])),
        selectField('Действие', 'operation', [['award', 'Выдать'], ['remove', 'Снять']]),
      ], 'Применить', async (action) => {
        const user_id = value(action, 'player');
        const achievement_id = Number(value(action, 'achievement'));
        if (value(action, 'operation') === 'award') {
          await take(db.from('user_achievements').insert({ user_id, achievement_id }));
          return 'Награда выдана.';
        }
        const removed = await take(db.from('user_achievements').delete().eq('user_id', user_id).eq('achievement_id', achievement_id).select('achievement_id').maybeSingle());
        return removed ? 'Награда снята.' : 'У игрока нет этой награды.';
      });
      searchResults.replaceChildren(grant);
      return rows.length > 30 ? 'Показаны первые 30 игроков. Уточните запрос при необходимости.' : `Найдено игроков: ${rows.length}.`;
    });
    formContainer.append(search, searchResults);
    return panel(node('h3', 'Достижения'), formContainer);
  }

  async function adminNews(target, current) {
    const list = node('div', undefined, 'community-stack');
    async function load() {
      const rows = await take(db.from('clan_news').select(newsFields).order('created_at', { ascending: false }).limit(20));
      if (!current()) return;
      list.replaceChildren();
      for (const row of rows) {
        const notice = node('p', '', 'form-notice');
        notice.setAttribute('role', 'status');
        list.append(panel(node('h3', row.title), node('small', time(row.created_at)), actions(button('Удалить новость', (clicked) => withButton(clicked, async () => {
          if (!confirm('Удалить эту новость с сайта?')) return;
          await take(db.from('clan_news').delete().eq('id', row.id).select('id').single());
          await Promise.all([load(), loadNews()]);
        }, notice))), notice));
      }
    }
    const editor = form([
      makeField('Заголовок', 'title', { maxLength: 200, required: true }),
      selectField('Категория', 'category', newsCategories.map((category) => [category, category])),
      makeField('Текст новости', 'content', { maxLength: 10000, required: true }, 'textarea'),
    ], 'Опубликовать новость', async (element) => {
      const title = value(element, 'title');
      const content = value(element, 'content');
      if (!title || !content) throw { userText: 'Заполните заголовок и текст.' };
      await take(db.from('clan_news').insert({ title, content, category: value(element, 'category') }));
      element.reset();
      await Promise.all([load(), loadNews()]);
      return 'Новость опубликована.';
    });
    target.append(panel(node('h3', 'Новости'), editor, list));
    await load();
  }

  async function openRecruitment(target, current) {
    const settings = await recruitmentSettings();
    if (!current()) return;
    let state = recruitmentStatus(settings);
    const editor = form([
      makeField('Набор открыт', 'is_open', { type: 'checkbox', checked: settings.is_open }),
      makeField('Требования к кандидатам', 'requirements', { maxLength: 1500, value: settings.requirements }, 'textarea'),
    ], 'Сохранить настройки', async (element) => {
      const saved = await take(db.from('sakura_recruitment').update({
        is_open: element.elements.is_open.checked,
        requirements: value(element, 'requirements'),
      }).eq('id', 1).select('is_open,requirements').single());
      if (current()) {
        const next = recruitmentStatus(saved);
        state.replaceWith(next);
        state = next;
      }
      return 'Настройки сохранены.';
    });
    target.replaceChildren(panel(node('h3', 'Набор в клан'), state, editor));
  }

  function adminOverview(current) {
    const grid = node('div', undefined, 'admin-overview');
    const add = (label, href) => {
      const tile = link('', href, 'tile');
      const value = node('strong', 'Загрузка…');
      tile.append(node('span', label), value);
      grid.append(tile);
      return value;
    };
    const pending = add('Новые заявки', '#admin/applications');
    const drafts = add('Черновики КВ', '#admin/wars');
    const recruitment = add('Набор в клан', '#admin/recruitment');
    const show = async (output, read) => {
      try {
        const value = await read();
        if (current()) output.textContent = value;
      } catch {
        if (current()) output.textContent = 'Недоступно';
      }
    };
    const count = async (query) => {
      const result = await query;
      if (result.error || !Number.isInteger(result.count)) throw result.error || Error('Missing count');
      return result.count.toLocaleString('ru-RU');
    };
    show(pending, () => count(db.from('clan_applications').select('id', { count: 'exact', head: true }).eq('status', 'pending')));
    show(drafts, () => count(db.from('clan_war_matches').select('id', { count: 'exact', head: true }).is('published_at', null)));
    show(recruitment, async () => (await recruitmentSettings()).is_open ? 'Открыт' : 'Закрыт');
    return panel(node('h3', 'Сводка'), grid);
  }

  function adminRefresh() {
    const holder = node('div', undefined, 'community-stack');
    const feedback = node('p', '', 'form-notice');
    feedback.setAttribute('role', 'status');
    const update = button('Обновить статистику RPO', async (clicked) => {
      clicked.disabled = true;
      clicked.textContent = 'Обновляю…';
      feedback.hidden = true;
      try {
        const ok = await window.sakuraRefreshRpo?.();
        if (!ok) {
          feedback.textContent = 'RPO Fire временно недоступен. Показаны сохранённые данные.';
          feedback.hidden = false;
        } else {
          feedback.textContent = 'Статистика RPO обновлена.';
          feedback.hidden = false;
        }
      } catch {
        feedback.textContent = 'RPO Fire временно недоступен. Показаны сохранённые данные.';
        feedback.hidden = false;
      } finally {
        clicked.disabled = false;
        clicked.textContent = 'Обновить статистику RPO';
      }
    });
    holder.append(panel(node('h3', 'Статистика RPO'), node('p', 'Запросить свежий состав и показатели клана с сайта RPO Fire.', 'community-text'), update, feedback));
    return holder;
  }

  async function openAdmin(current, section) {
    const target = $('admin-content');
    if (!staff) {
      target.replaceChildren(message('Панель доступна лидеру и командиру клана.'));
      if (!user) target.append(link('Войти', '#account', 'btn secondary'));
      return;
    }
    target.className = 'community-stack';
    const adminLinks = actions(
      link('Сводка', '#admin', 'btn secondary'),
      link('Заявки', '#admin/applications', 'btn secondary'),
      link('Набор', '#admin/recruitment', 'btn secondary'),
      link('Матчи КВ', '#admin/wars', 'btn secondary'),
    );
    if (canModerate) adminLinks.append(link('Пользователи', '#admin/users', 'btn secondary'));
    if (section === 'applications') {
      target.replaceChildren(adminLinks, applicationsPanel(current));
      return;
    }
    if (section === 'recruitment') {
      const editor = node('div');
      target.replaceChildren(adminLinks, editor);
      try { await openRecruitment(editor, current); }
      catch (error) { if (current()) editor.replaceChildren(message(errorText(error))); }
      return;
    }
    if (section === 'users') {
      const editor = node('div', undefined, 'community-stack');
      target.replaceChildren(adminLinks, node('h3', 'Пользователи'), editor);
      if (!canModerate) { editor.append(message('Управлять пользователями может лидер клана.')); return; }
      const { openModeration } = await import('./moderation.js');
      if (current()) await openModeration(editor, current, {
        db, node, link, button, panel, actions, message, take, errorText, makeField, selectField, form, value, withButton, paging, time, parseRpoId, rpoLink,
      });
      return;
    }
    if (section === 'wars') {
      const editor = node('div', undefined, 'community-stack');
      target.replaceChildren(adminLinks, node('h3', 'Матчи КВ'), editor);
      const feature = await wars;
      if (!current()) return;
      if (feature) await feature.openAdmin(editor, user.id, current);
      else editor.replaceChildren(message('Раздел КВ не загрузился. Перезагрузите страницу.'));
      return;
    }
    const awards = node('div');
    const news = node('div');
    target.replaceChildren(adminLinks, adminOverview(current), adminRefresh(), awards, news, actions(link('Модерация галереи', '#gallery', 'btn secondary')));
    await Promise.all([
      awardsPanel(current).then((panel) => { if (panel) awards.replaceChildren(panel); }).catch((error) => { if (current()) awards.replaceChildren(message(errorText(error))); }),
      adminNews(news, current).catch((error) => { if (current()) news.append(message(errorText(error))); }),
    ]);
  }

  async function loadRosterProfiles(current) {
    const fields = 'id,nickname,avatar_url';
    let columns = fields + ',rpo_player_id,game_role';
    const profiles = [];
    const size = 200;
    const fetchPage = (offset) => take(db.from('profiles').select(columns).order('id').range(offset, offset + size - 1));
    for (let offset = 0; current(); offset += size) {
      let rows;
      try {
        rows = await fetchPage(offset);
      } catch (error) {
        if (offset || !['42703', '42501', 'PGRST204'].includes(error?.code)) throw error;
        columns = fields + ',rpo_player_id';
        try { rows = await fetchPage(offset); }
        catch (fallbackError) {
          if (!['42703', '42501', 'PGRST204'].includes(fallbackError?.code)) throw fallbackError;
          columns = fields;
          rows = await fetchPage(offset);
        }
      }
      if (!current()) return;
      for (const profile of rows) {
        if (uuidPattern.test(profile.id) && typeof profile.nickname === 'string') {
          profiles.push({
            id: profile.id,
            nickname: profile.nickname,
            avatar: safeImage(profile.avatar_url),
            rpoId: rpoIdPattern.test(profile.rpo_player_id) ? profile.rpo_player_id : null,
            gameRole: profile.game_role,
          });
        }
      }
      if (rows.length < size) {
        const presence = await presenceMap(profiles.map((profile) => profile.id)).catch(() => null);
        if (!current()) return;
        for (const profile of profiles) profile.presence = presence?.get(profile.id);
        window.setRosterProfiles?.(profiles);
        return;
      }
    }
  }

  async function routeCommunity() {
    const [page, id] = location.hash.slice(1).split('/');
    const version = ++viewVersion;
    refreshRpoStats = undefined;
    const current = () => version === viewVersion;
    if (page === 'stats' || page === 'weekly') {
      const feature = await wars;
      if (current() && id === 'wars') await window.sakuraPrepareRosterLinks?.();
      if (current() && id === 'wars') await Promise.all([
        feature?.openArchive($('war-archive-stats'), undefined, current),
        feature?.openRankings($('war-rankings'), current),
      ]);
      return;
    }
    if (page === 'personal' || page === 'roster') {
      if (db) await loadRosterProfiles(current).catch(() => { /* RPO rows remain available during a connection interruption. */ });
      return;
    }
    if (page === '' || page === 'home') {
      const feature = await wars;
      if (current()) await feature?.refreshLatest(current).catch(() => {});
      return;
    }
    const target = { join: 'join-content', club: 'profile-results', gallery: 'gallery-results', account: 'account-content', admin: 'admin-content', wars: 'war-results' }[page];
    if (!target) return;
    if (!db) {
      $(target).replaceChildren(message('Клиент Supabase не загрузился. Перезагрузите страницу.'));
      return;
    }
    if (!ready && ['join', 'account', 'admin'].includes(page)) {
      $(target).replaceChildren(message('Проверка входа…'));
      return;
    }
    if (page === 'club' && !id && !staff) {
      $(target).replaceChildren(message('Список игроков доступен только руководству клана.'));
      return;
    }
    try {
      if (page === 'join') await openJoin(current);
      else if (page === 'club') await openProfiles(current, id);
      else if (page === 'gallery') await openGallery(current);
      else if (page === 'account') {
        if (!user && id && !['recover', 'reset'].includes(id)) {
          location.replace('#account');
          return;
        }
        await openAccount(current, ['edit', 'notifications', 'recover', 'reset'].includes(id) ? id : 'profile');
        if (!user && authIssue) {
          $('account-notice').hidden = false;
          $('account-notice').textContent = authIssue;
        }
      } else if (page === 'admin') await openAdmin(current, id);
      else if (page === 'wars') {
        const feature = await wars;
        if (current() && id) await window.sakuraPrepareRosterLinks?.();
        if (!current()) return;
        if (feature) await feature.openArchive($(target), id, current);
        else $(target).replaceChildren(message('Архив КВ не загрузился. Перезагрузите страницу.'));
      }
    } catch (error) {
      if (current()) $(target).replaceChildren(message(errorText(error)));
    }
  }

  async function setSession(session) {
    const next = session?.user || null;
    if (ready && user?.id === next?.id) return;
    const version = ++authVersion;
    ready = false;
    user = next;
    staff = false;
    canModerate = false;
    accountStatus = {};
    applyPlayerSettings();
    $('admin-link').hidden = true;
    $('club-link').hidden = true;
    $('account-link').textContent = 'Мой профиль';
    $('account-notifications-tab').textContent = 'Уведомления';
    if (next) {
      authIssue = '';
      const [result, moderation, status, personalSettings] = await Promise.all([
        db.rpc('is_staff'), db.rpc('sakura_can_moderate'), db.rpc('sakura_account_status'),
        db.from('sakura_player_settings').select().eq('user_id', next.id).maybeSingle(),
      ]);
      if (version !== authVersion) return;
      accountStatus = !status.error && status.data ? status.data : {};
      if (!personalSettings.error) applyPlayerSettings(personalSettings.data);
      staff = !accountStatus.banned && !result.error && result.data === true;
      canModerate = staff && !moderation.error && moderation.data === true;
      $('admin-link').hidden = !staff;
      $('club-link').hidden = !staff;
      if (!accountStatus.banned) await heartbeat();
      if (version !== authVersion) return;
      refreshBadge();
    }
    ready = true;
    routeCommunity();
  }

  window.addEventListener('hashchange', routeCommunity);
  if (!db) { routeCommunity(); return; }
  if (confirmation.has('error')) {
    history.replaceState(null, '', `${location.pathname}${location.search}#account`);
    authIssue = 'Ссылка из письма недействительна или истекла. Запросите новую ссылку.';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
  db.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => {
      if (_event === 'PASSWORD_RECOVERY' && session) {
        recoverySession = true;
        history.replaceState(null, '', `${location.pathname}${location.search}#account/reset`);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
      if (session && signupReturn) {
        signupReturn = false;
        accountNotice = 'Почта подтверждена. Заполните игровой профиль.';
        history.replaceState(null, '', `${location.pathname}${location.search}#account`);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
      setSession(session);
    }, 0);
  });
  const refreshActivity = async () => {
    const owner = user?.id;
    if (!owner || document.hidden) return;
    const status = await db.rpc('sakura_account_status');
    if (user?.id !== owner) return;
    if (!status.error && status.data) {
      const changed = ['banned','muted','ban_until','mute_until','ban_reason'].some((key) => accountStatus[key] !== status.data[key]);
      accountStatus = status.data;
      if (changed && /^#account(?:\/|$)/.test(location.hash)) routeCommunity();
    }
    await heartbeat();
    await Promise.all([refreshPresence(), refreshBadge()]);
    if (/^#(?:personal|roster)(?:\/|$)/.test(location.hash)) {
      const current = viewVersion;
      await loadRosterProfiles(() => current === viewVersion).catch(() => {});
    }
  };
  setInterval(refreshActivity, 45_000);
  setInterval(() => { if (!document.hidden) refreshRpoStats?.(); }, 300_000);
  let hidden = document.hidden;
  document.addEventListener('visibilitychange', () => {
    if (hidden && !document.hidden) refreshActivity();
    if (hidden && !document.hidden && /^#(?:stats|wars|weekly)(?:\/|$)/.test(location.hash)) routeCommunity();
    hidden = document.hidden;
  });
  routeCommunity();
  loadNews();
})();
