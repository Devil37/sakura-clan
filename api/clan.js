import * as cheerio from 'cheerio';
export function parse(html){
 const $=cheerio.load(html), clean=s=>s.replace(/\s+/g,' ').trim();
 const body=clean($('body').text().replace(/\s+/g,' '));
 const spaced=clean($('body').find('*').contents().filter((_,n)=>n.type==='text').map((_,n)=>n.data).get().join(' '));
 const num=s=>Number(s.replace(/\s/g,''));
 const get=(re)=>{const m=spaced.match(re)||body.match(re);if(!m)throw Error('Missing '+re);return m[1];};
 const roster=[];
 $('tr').each((_,tr)=>{const cells=$(tr).find('td').map((_,td)=>clean($(td).text())).get();if(cells.length<4||!/^\d+$/.test(cells[0])||!/^\d[\d ]*$/.test(cells[3]))return; const role=({Leader:'Лидер',Commander:'Командир',Member:'Участник'})[cells[2]]||cells[2];const href=$(tr).find('a[href*="/profile/"]').attr("href"); roster.push([cells[1],role,num(cells[3]),href ? new URL(href,"https://rpogaming.ru").pathname : null]);});
 const count=num(get(/(?:Clan roster|Состав клана)\s*(\d+)/i));
 if(!roster.length||roster.length!==count||new Set(roster.map(r=>r[0])).size!==count)throw Error('Incomplete roster');
 return {roster,count,rank:num(get(/(?:Place in ranking|Место в рейтинге)\s*#?\s*(\d+)/i)),activity:num(get(/(?:Activity|Активность)\s*(\d+(?: \d{3})*)/i)),level:get(/(?:Level|Уровень)\s*([A-ZА-Я][+\-]?)/i),wins:num(get(/(?:Wins|Победы|Побед)\s*(\d+)/i)),losses:num(get(/(?:Loses|Losses|Поражения|Поражений)\s*(\d+)/i)),rate:num(get(/(?:Win Rate|Процент побед)\s*(\d+)\s*%/i)),founded:get(/(?:Founded|Основан[а-я]*)\s*(\d{2}\.\d{2}\.\d{4})/i),updated:new Date().toISOString()};
}
export default async function handler(req,res){try{const r=await fetch('https://rpogaming.ru/clan/4031',{headers:{'Accept-Language':'en-US,en;q=0.9','User-Agent':'SAKURA community website'},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('RPO '+r.status);const data=parse(await r.text());res.setHeader('Cache-Control','public, s-maxage=300, stale-while-revalidate=60');res.status(200).json(data);}catch(e){res.setHeader('Cache-Control','no-store');res.status(502).json({error:'Источник временно недоступен или изменил формат'});}}
