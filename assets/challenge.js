const date = value => new Date(value).toLocaleString('ru-RU', {
  dateStyle:'short', timeStyle:'short', timeZone:'Europe/Moscow'
});
const monthName = value => new Date(value+'-01T00:00:00Z').toLocaleString('ru-RU',{
  month:'long',year:'numeric',timeZone:'UTC'
});
function add(parent, tag, text, cls) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  parent.append(el);
  return el;
}
function button(parent, label, handler) {
  const btn = add(parent,'button',label,'btn');
  btn.type = 'button';
  btn.onclick = handler;
  return btn;
}

export async function openChallenge(root,db,user,current,month) {
  if(!current()) return;
  root.replaceChildren('Загрузка статистики…');
  for(const el of document.querySelectorAll('#challenge [data-winner]')) el.textContent='';
  let busy=false;
  async function load(args={},notice='') {
    if(busy || !current()) return;
    busy=true;
    root.setAttribute('aria-busy','true');
    const {data:d,error}=await db.rpc('sakura_challenge_month',{month_key:month||null,...args});
    busy=false;
    if(!current()) return;
    root.removeAttribute('aria-busy');
    if(error) {
      const errors={
        no_votes:'Нужен хотя бы один голос за другого допущенного участника, кроме активиста.',
        too_few:'Нужны минимум три допущенных игрока.',
        closed:'Итоги уже зафиксированы. Обновите страницу.',
        invalid_vote:'Голос не принят. Проверьте допуск и обновите страницу.',
        forbidden:'Недостаточно прав. Проверьте вход на сайт.',
        invalid_month:'Месяц недоступен.'
      };
      if(!args.action) root.replaceChildren();
      root.querySelector('[role=alert]')?.remove();
      const msg=add(root,'p',errors[error.message]||'Не удалось получить ответ сервера. Обновите данные перед повторной попыткой.');
      msg.role='alert';
      button(msg,'Обновить',()=>{ if(error.message==='invalid_month') location.hash='challenge'; else load(); });
      return;
    }
    month=d.month;
    root.replaceChildren();
    const bar=add(root,'div',null,'community-actions');
    const selector=add(bar,'select');
    selector.setAttribute('aria-label','Месяц и архив итогов');
    for(const key of new Set([d.current,d.previous,...(d.pending||[]),...(d.history||[])])){
      selector.add(new Option(monthName(key)+(d.history?.includes(key)?' · итоги':''),key,false,key===month));
    }
    selector.onchange=()=>location.hash='challenge/'+selector.value;
    button(bar,'Обновить',()=>load());
    if(notice) add(root,'strong',notice);
    if(d.finished) {
      add(root,'p','Итоги за '+monthName(month)+' · '+date(d.finished)+' МСК');
      d.prizes.forEach((id,i)=>{
        document.querySelector('#challenge [data-winner="'+i+'"]').textContent=
          d.board.find(row=>row.id===id)?.name;
      });
    }
    const eligible=d.board.filter(row=>row.points>=50);
    if(month==='2026-12' && !d.finished) {
      add(root,'p','Первый расчёт по вкладу RPO на 23 декабря, 00:54 МСК. Для участников из первого снимка учтён прирост с 4 декабря. За 1–3 декабря данных нет. Для новичков учтён вклад с момента вступления. Перед итогами нужно сверить полные суммы.');
    }
    add(root,'h3','Допущено игроков · '+eligible.length);
    if(!d.board.length) add(root,'p','За этот месяц очки ещё не внесены.');
    else {
      const latest=d.board.map(row=>row.updated).sort().at(-1);
      add(root,'small','Данные обновлены '+date(latest)+' МСК');
      const list=add(root,'div',null,'sc-list');
      d.board.forEach((row,i)=>{
        const line=add(list,'div',null,'sc-line');
        add(line,'strong',(i+1)+'. '+row.name);
        add(line,'span',row.points+' очк. · '+(row.points>=50?'голосов: '+row.votes:'нет допуска'));
      });
    }
    if(d.finished) return;
    if(!user) add(root,'a','Войти для голосования','btn').href='#account';
    else if(!d.canVote) add(root,'p','Для голосования нужно подтверждение участия в клане за этот месяц.');
    else {
      const voters=add(root,'div',null,'community-form');
      const label=add(voters,'label','Кто помогал команде? Один голос можно изменить до итогов.');
      const select=add(label,'select');
      select.add(new Option('Выберите соклановца',''));
      for(const row of eligible.filter(row=>row.id!==user.id))
        select.add(new Option(row.name,row.id,false,row.id===d.vote));
      const submit=button(voters,'Сохранить голос',()=>load({action:'vote',target:select.value},'Голос сохранён.'));
      select.onchange=()=>submit.disabled=!select.value||select.value===d.vote;
      select.onchange();
    }
    if(!d.admin) return;
    const form=add(root,'form',null,'community-form sc-panel');
    add(form,'h3','Управление · '+monthName(month));
    const player=add(add(form,'label','Профиль участника'),'select');
    player.required=true;
    player.add(new Option('Выберите профиль',''));
    for(const row of d.choices||[]) player.add(new Option(row.name+' · '+row.id.slice(-8),row.id));
    const points=add(add(form,'label','Очки клановой активности только за выбранный месяц'),'input');
    Object.assign(points,{type:'number',min:0,max:2147483647,required:true});
    const check=add(form,'label',null,'choice');
    const active=add(check,'input');
    active.type='checkbox';
    check.append('Действующий участник клана №4031. Снимите отметку для исключения.');
    player.onchange=()=>{
      const row=d.choices.find(r=>r.id===player.value);
      points.value=row?.points??'';
      active.checked=!!row?.active;
    };
    add(form,'button','Сохранить очки и статус','btn').type='submit';
    form.onsubmit=e=>{
      e.preventDefault();
      load({action:'save',target:player.value,score:points.valueAsNumber,confirmed:active.checked},'Очки и статус сохранены.');
    };
    if(month!==d.current) button(form,'Подвести итоги',()=>{
      if(confirm('Зафиксировать итоги за '+monthName(month)+'? Проверьте состав и очки. Изменить победителей будет нельзя.'))
        load({action:'finish'});
    });
    else add(form,'small','Подведение итогов откроется первого числа следующего месяца по Москве.');
  }
  await load();
}
