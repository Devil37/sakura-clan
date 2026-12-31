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

const awards = [
  ['Активист месяца','Больше всех очков активности за месяц','M13 2 4 14h7l-1 8 10-13h-8z'],
  ['Командный игрок','Больше всего голосов за помощь среди оставшихся','M15 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M3 21v-2a6 5 0 0 1 6-5h4a6 5 0 0 1 6 5v2M18 5q6 3 0 6m2 4q3 1 3 5'],
  ['Счастливчик','Случайный выбор среди оставшихся участников с допуском','M10 3Q9 11 2 12q7 1 8 9 1-8 8-9-7-1-8-9M19 2v6m-3-3h6M20 17v4m-2-2h4']
];
const fmt = n => n.toLocaleString('ru-RU');
// Keep the original three prize slots. Additional IDs are joint team winners.
function prizeNames(d,i){
  const ids=i===1?[d.prizes[1],...d.prizes.slice(3)]:[d.prizes[i]];
  return ids.map(id=>d.board.find(p=>p.id===id)?.name).filter(Boolean).join(' и ');
}
function banner(d,current) {
  const fund=document.querySelector('#challenge .sc-fund');
  fund.firstChild.textContent=(8000*(d.prizes?.length || 3)).toLocaleString('ru-RU')+' КРД ';
  const rules=document.querySelector('#challenge .sc-rules');
  rules.querySelector('.sc-joint')?.remove();
  if(d.prizes?.length>3) add(rules,'p','В декабре 2026 года оба лидера голосования признаны победителями. Каждый получает 8 000 КРД.','sc-joint');
  const label=document.getElementById('sc-clock-label');
  const clock=document.getElementById('sc-clock');
  document.getElementById('sc-month').textContent=monthName(d.month);
  label.textContent=d.finished?'Итоги · МСК':d.month===d.current?'До конца месяца · МСК':'Месяц завершён';
  if(d.finished || d.month!==d.current) {
    clock.textContent=d.finished?date(d.finished):'Ожидаем итоги';
    return;
  }
  const [y,m]=d.month.split('-').map(Number);
  const end=Date.UTC(y,m,1,-3);
  const tick=()=>{
    if(!current() || !clock.isConnected || clock.dataset.period!==d.month) return;
    const s=Math.max(0,Math.ceil((end-Date.now())/1000));
    if(!s) {
      label.textContent='Месяц завершён';
      clock.textContent='Ожидаем итоги';
      return;
    }
    clock.textContent=Math.floor(s/86400)+' д '+[3600,60,1].map((v,i)=>String(Math.floor(s/v)%(i?60:24)).padStart(2,'0')).join(':');
    setTimeout(tick,1000);
  };
  clock.dataset.period=d.month;
  tick();
}
function identity(parent,row){
  const avatar=add(parent,'span',Array.from(row.name||'?').slice(0,2).join('').toUpperCase(),'sc-avatar');
  avatar.setAttribute('aria-hidden','true');
  avatar.dataset.player=row.id;
  add(parent,'strong',row.name);
}
async function portraits(db,root,board){
  if(!board.length) return;
  const {data}=await db.from('profiles').select('id,avatar_url').in('id',board.map(p=>p.id));
  const urls=new Map(data?.map(p=>[p.id,p.avatar_url]));
  root.querySelectorAll('.sc-avatar').forEach(el=>{
    const url=urls.get(el.dataset.player);
    if(!/^https:\/\//i.test(url)) return;
    const img=new Image();
    img.alt='';
    img.referrerPolicy='no-referrer';
    img.onload=()=>el.replaceChildren(img);
    img.src=url;
  });
}
function winners(parent,d){
  awards.forEach((_,i)=>{
    const entry=add(parent,'div');
    add(entry,'small',awards[i][0]+(i===1 && d.prizes.length>3?' · по 8 000 КРД':''));
    add(entry,'strong',prizeNames(d,i));
  });
}
function drawVideo(parent,month) {
  const box=add(parent,'div',null,'sc-box');
  box.style.cssText='grid-column:1/-1;text-align:center;min-width:0';
  add(box,'h3','Видео розыгрыша · декабрь 2026');
  const video=add(box,'video');
  video.controls=true;
  video.playsInline=true;
  video.preload='none';
  video.setAttribute('aria-label','Итоги Sakura Challenge за декабрь 2026 года');
  video.style.cssText='display:block;width:min(100%,390px,54vh);aspect-ratio:3/4;margin:14px auto;border-radius:14px;background:#100910';
  video.poster='/assets/challenge-'+month+'.jpg';
  video.src='/assets/challenge-'+month+'.mp4';
  const link=add(box,'a','Скачать видео · MP4 · 28 с');
  link.href=video.src;
  link.download='Sakura-Challenge-'+month+'.mp4';
  return video;
}
function hall(root,db,d){
  const box=add(root,'div',null,'sc-box sc-hall');
  add(box,'h3','Зал славы');
  if(!d.history?.length) return add(box,'p','Здесь появятся победители после первого подведения итогов.');
  for(const key of d.history){
    const item=add(box,'details');
    add(item,'summary',monthName(key));
    const panel=add(item,'div',null,'sc-history');
    item.ontoggle=async()=>{
      if(!item.open) { panel.querySelector('video')?.pause(); return; }
      if(panel.dataset.loaded) return;
      panel.dataset.loaded='true';
      panel.textContent='Загрузка…';
      const past=key===d.month?d:(await db.rpc('sakura_challenge_month',{month_key:key})).data;
      if(!past?.finished || !past.prizes){
        delete panel.dataset.loaded;
        panel.textContent='Не удалось загрузить итоги. Откройте месяц ещё раз.';
        return;
      }
      panel.replaceChildren();
      winners(panel,past);
      if(key==='2026-12'){
        if(key!==d.month) drawVideo(panel,key);
        else button(panel,'Смотреть розыгрыш',()=>root.querySelector('video')?.scrollIntoView({block:'center',behavior:'smooth'}));
      }
      add(panel,'a','Открыть рейтинг →').href='#challenge/'+key;
    };
    if(key===d.history[0]) item.open=true;
  }
}

export async function openChallenge(root,db,user,current,month) {
  if(!current()) return;
  root.replaceChildren('Загрузка статистики…');
  let revision=0;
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
    const version=++revision;
    banner(d,()=>current() && version===revision);
    const cards=add(root,'div',null,'sc-awards');
    awards.forEach(([title,description,path],i)=>{
      const card=add(cards,'article');
      const icon=add(card,'span',null,'sc-icon');
      icon.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+path+'"/></svg>';
      const joint=i===1 && d.prizes?.length>3;
      add(card,'small',joint?'По 8 000 КРД каждому':'8 000 КРД');
      add(card,'h3',title);
      add(card,'p',joint?'По 2 голоса за помощь команде':description);
      if(d.finished) add(card,'strong',prizeNames(d,i)).dataset.winner=i;
    });
    if(d.finished && d.month==='2026-12') drawVideo(root,d.month);
    const board=d.board.slice().sort((a,b)=>b.points-a.points);
    const rank=row=>1+board.findIndex(p=>p.points===row.points);
    const me=board.find(p=>p.id===user?.id);
    const eligible=board.filter(p=>p.points>=50);
    const info=add(root,'div',null,'sc-info');
    add(info,'span','Один приз на игрока · Допуск от 50 очков');
    button(info,'Правила ↓',()=>{
      const rules=document.querySelector('#challenge .sc-rules');
      rules.open=true;
      rules.scrollIntoView({block:'center'});
    });
    if(month==='2026-12'){
      add(root,'div','Очки за декабрь соответствуют колонке «Вклад» в составе клана на RPO Fire на момент сверки. Бонусы и вычеты не применяются.','sc-caution');
    }
    if(user){
      const mine=add(root,'div',null,'sc-box sc-mine');
      const text=add(mine,'div');
      add(text,'strong',me?'Моё место · №'+rank(me):'Мой прогресс');
      add(text,'small',!me?'За этот месяц нет записи в рейтинге':me.points>=50?'Порог допуска пройден':'До допуска осталось '+(50-me.points)+' очк.');
      const meter=add(mine,'progress');
      meter.max=50;
      meter.value=Math.min(me?.points||0,50);
      meter.setAttribute('aria-label','Прогресс до допуска');
      add(mine,'b',(me?fmt(me.points):'—')+' / 50 очк.');
    }
    const layout=add(root,'div',null,'sc-layout');
    const side=add(layout,'div',null,'sc-box sc-side');
    add(side,'h3','Топ-3 по активности');
    add(side,'small','Места по очкам, без учёта голосов');
    const podium=add(side,'div',null,'sc-podium');
    board.slice(0,3).forEach((row,i)=>{
      const spot=add(podium,'div',null,'sc-place sc-place-'+(i+1));
      identity(spot,row);
      add(spot,'span',fmt(row.points)+' очк.');
      add(spot,'b',rank(row));
    });
    if(!board.length) add(side,'p','Места пока свободны.');
    const box=add(layout,'div',null,'sc-box sc-board');
    add(box,'h3','Рейтинг за '+monthName(month));
    add(box,'small','Допущено игроков · '+eligible.length+' из '+board.length);
    if(!board.length) add(box,'p','За этот месяц очки ещё не внесены.');
    if(!d.finished){
      const tip=add(box,'p',null,'sc-tip');
      if(!user) add(tip,'a','Войти для голосования →').href='#account';
      else if(!d.canVote) tip.textContent='Для голосования нужно подтверждение участия в клане за этот месяц.';
      else tip.textContent=eligible.some(p=>p.id===d.vote)?'Ваш голос можно изменить, выбрав другого игрока.':'Кто помогал команде? Выберите одного соклановца.';
    }
    if(notice && args.action!=='save'){
      const status=add(box,'p',notice,'sc-success');
      status.role='status';
    }
    if(board.length){
      const table=add(box,'table',null,'sc-table');
      table.setAttribute('aria-label','Очки активности и голоса');
      const head=table.createTHead().insertRow();
      for(const title of ['№','Игрок','Очки','Голоса','Допуск']) add(head,'th',title).scope='col';
      const rows=table.createTBody();
      board.forEach(row=>{
        const line=rows.insertRow();
        if(row===me) line.className='sc-self';
        add(line,'td',rank(row));
        identity(add(add(line,'td'),'div',null,'sc-name'),row);
        add(line,'td',fmt(row.points));
        add(line,'td',row.votes);
        const action=add(line,'td');
        if(row.points<50) action.textContent='Нет допуска';
        else if(d.finished || !d.canVote || !user) action.textContent='Допущен';
        else if(row===me) action.textContent='Это вы';
        else if(row.id===d.vote) add(action,'strong','✓ Ваш голос');
        else {
          const vote=button(action,d.vote?'Выбрать':'Голосовать',()=>{
            if(confirm((d.vote?'Изменить голос и выбрать':'Подтвердить голос за')+' «'+row.name+'» в номинации «Командный игрок» за '+monthName(month)+'?'))
              load({action:'vote',target:row.id},'Голос сохранён.');
          });
          vote.setAttribute('aria-label',vote.textContent+' · '+row.name);
        }
      });
      add(box,'small','Очки обновлены '+date(board.map(p=>p.updated).sort().at(-1))+' МСК');
    }
    portraits(db,layout,board).catch(()=>{});
    hall(root,db,d);
    if(d.finished || !d.admin) return;
    const panel=add(root,'details',null,'sc-box sc-admin');
    add(panel,'summary','Управление · '+monthName(month));
    panel.open=args.action==='save';
    const form=add(panel,'form',null,'community-form');
    if(panel.open) add(form,'strong',notice,'sc-success');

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
