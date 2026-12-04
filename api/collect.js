import {parse} from './clan.js';
import * as cheerio from 'cheerio';
export async function collect(){
 const get=async path=>{const r=await fetch('https://rpogaming.ru'+path,{headers:{'Accept-Language':'en-US,en;q=0.9'},signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error(String(r.status));return r.text()};
 const clan=parse(await get('/clan/4031'));const players=[];
 for(const [name,role,contribution,path] of clan.roster){let stats={};try{if(!/^\/profile\/\d+$/.test(path))throw Error('profile');const $=cheerio.load(await get(path));const t=$('body').find('*').contents().filter((_,n)=>n.type==='text').map((_,n)=>n.data).get().join(' ').replace(/\s+/g,' ');const n=re=>{const m=t.match(re);return m?Number(m[1].replace(/\s/g,'').replace(',','.')):null};stats={exp:n(/(\d+(?: \d{3})*)\s*EXP\b/i),kd:n(/K\/D\s*(\d+(?:[.,]\d+)?)/i),win:n(/Win Rate\s*(\d+(?:[.,]\d+)?)\s*%/i),head:n(/Headshots\s*(\d+(?:[.,]\d+)?)\s*%/i)};}catch{}players.push({name,role,contribution,path,...stats});await new Promise(r=>setTimeout(r,500));}return {...clan,players};}
