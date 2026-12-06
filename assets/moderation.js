const profileColumns = 'id,nickname,role,clan,status,bio,avatar_url,banner_url,rpo_player_id';
const labels = {
  ban: 'Бан', unban: 'Бан снят', mute: 'Мут', unmute: 'Мут снят', edit_profile: 'Профиль обновлён',
};
const durations = [['1','1 час'],['24','1 день'],['168','7 дней'],['720','30 дней'],['permanent','Бессрочно']];

export async function openModeration(target, current, helpers) {
  const { db, node, link, button, panel, actions, message, take, errorText, makeField, selectField, form, value, withButton, paging, time, parseRpoId, rpoLink } = helpers;
  const search = Object.assign(node('input'), { type:'search', placeholder:'Поиск по нику', maxLength:50 });
  search.setAttribute('aria-label', 'Поиск пользователя по нику');
  const list = node('div', undefined, 'user-admin-list');
  const detail = node('div', undefined, 'community-stack');
  const grid = node('div', undefined, 'user-admin-grid');
  grid.append(panel(search, list), detail);
  target.replaceChildren(grid);
  detail.replaceChildren(message('Выберите профиль из списка.'));
  let version = 0;
  let selection = 0;
  let timer;

  async function showProfile(id, notice) {
    const selected = ++selection;
    const active = () => current() && selected === selection;
    detail.replaceChildren(message('Загрузка профиля…'));
    try {
      const [profile, details] = await Promise.all([
        take(db.from('profiles').select(profileColumns).eq('id', id).single()),
        take(db.rpc('sakura_moderation_detail', { target:id })),
      ]);
      if (!active()) return;
      const feedback = node('p', notice || '', 'form-notice');
      feedback.setAttribute('role', 'status');
      const summary = actions(link('Открыть публичный профиль', '#club/' + id, 'player-link'));
      summary.append(node('small', [details.banned ? 'Бан активен' : '', details.muted ? 'Мут активен' : ''].filter(Boolean).join(' · ') || 'Аккаунт активен'));
      const heading = panel(node('h3', profile.nickname), summary, feedback);
      const edit = form([
        makeField('Игровой ник', 'nickname', { value:profile.nickname, required:true, maxLength:50 }),
        makeField('Клан', 'clan', { value:profile.clan || '', maxLength:80 }),
        makeField('Статус', 'status', { value:profile.status || '', maxLength:120 }),
        makeField('О себе', 'bio', { value:profile.bio || '', maxLength:1000 }, 'textarea'),
        makeField('Ссылка на аватар', 'avatar_url', { type:'url', value:profile.avatar_url || '', maxLength:2048 }),
        makeField('Ссылка на баннер', 'banner_url', { type:'url', value:profile.banner_url || '', maxLength:2048 }),
      ], 'Сохранить профиль', async (element) => {
        const fields = Object.fromEntries(['nickname','clan','status','bio','avatar_url','banner_url'].map((field) => [field,value(element,field)]));
        if (!fields.nickname) throw { userText:'Укажите ник игрока.' };
        for (const image of [fields.avatar_url, fields.banner_url]) {
          if (image && !/^https:\/\//i.test(image)) throw { userText:'Адрес изображения должен начинаться с https://.' };
        }
        await take(db.rpc('sakura_edit_player', { target:id, fields }));
        if (active()) { await showProfile(id, 'Профиль обновлён.'); load(0); }
      });
      detail.replaceChildren(heading, panel(node('h3', 'Редактировать профиль'), edit));
      const rpoEdit = form([
        makeField('Ссылка на профиль или ID игрока RPO', 'rpo', { value: profile.rpo_player_id || '', maxLength: 250 }),
      ], 'Сохранить привязку RPO', async (element) => {
        const input = value(element, 'rpo');
        const id = input ? parseRpoId(input) : null;
        if (input && !id) throw { userText: 'Введите ID игрока или ссылку с rpogaming.ru.' };
        await take(db.rpc('sakura_set_player_rpo', { target: profile.id, player_id: id }));
        if (active()) await showProfile(profile.id, id ? 'Профиль RPO привязан.' : 'Привязка RPO удалена.');
      });
      detail.append(panel(node('h3', 'Профиль RPO Fire'),
        ...(profile.rpo_player_id ? [rpoLink(profile.rpo_player_id)] : []),
        node('small', 'Чтобы отвязать профиль, очистите поле и сохраните.'), rpoEdit));
      if (!['leader','commander'].includes(profile.role)) {
        const controls = form([
          selectField('Действие', 'action', [['ban','Заблокировать аккаунт'],['mute','Выдать мут']], 'ban'),
          selectField('Срок', 'duration', durations, '24'),
          makeField('Причина', 'reason', { maxLength:240 }),
        ], 'Применить ограничение', async (element) => {
          const operation = value(element, 'action');
          const duration = value(element, 'duration');
          if (operation === 'mute' && duration === 'permanent') throw { userText:'Выберите срок мута.' };
          await take(db.rpc('sakura_moderate_player', {
            target:id, operation, hours:duration === 'permanent' ? null : Number(duration), explanation:value(element,'reason'),
          }));
          if (active()) await showProfile(id, operation === 'ban' ? 'Бан выдан.' : 'Мут выдан.');
        });
        const lift = actions();
        for (const [flag, operation, label] of [['banned','unban','Снять бан'],['muted','unmute','Снять мут']]) {
          if (!details[flag]) continue;
          lift.append(button(label, (clicked) => withButton(clicked, async () => {
            await take(db.rpc('sakura_moderate_player', { target:id, operation, hours:null, explanation:'' }));
            if (active()) await showProfile(id, labels[operation] + '.');
          }, feedback)));
        }
        detail.append(panel(node('h3', 'Бан и мут'), controls, lift));
      }
      const history = node('ul');
      for (const item of details.history || []) {
        const reason = item.reason ? ' · ' + item.reason : '';
        history.append(node('li', time(item.created_at) + ' · ' + labels[item.action] + reason));
      }
      if (history.childElementCount) detail.append(panel(node('h3', 'История действий'), history));
    } catch (error) {
      if (active()) detail.replaceChildren(message(errorText(error)));
    }
  }

  async function load(page) {
    const request = ++version;
    const size = 24;
    list.replaceChildren(message('Загрузка пользователей…'));
    try {
      let query = db.from('profiles').select('id,nickname,role').order('nickname').order('id').range(page*size,(page+1)*size);
      const nickname = search.value.trim().replace(/[\\%_*]/g, '\\$&');
      if (nickname) query = query.ilike('nickname','%' + nickname + '%');
      const profiles = await take(query);
      if (!current() || version !== request) return;
      list.replaceChildren();
      for (const profile of profiles.slice(0,size)) list.append(button(profile.nickname, () => showProfile(profile.id)));
      if (!profiles.length) list.append(message('Пользователи не найдены.'));
      if (page || profiles.length > size) list.append(paging(page,profiles.length > size,load));
    } catch (error) {
      if (current() && version === request) list.replaceChildren(message(errorText(error)));
    }
  }
  search.addEventListener('input', () => {
    version++;
    clearTimeout(timer);
    timer = setTimeout(() => load(0), 220);
  });
  await load(0);
}
