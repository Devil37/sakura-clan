const tesseractScript = 'https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js';
let loadingEngine;

function loadEngine() {
  if (!loadingEngine) {
    loadingEngine = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = tesseractScript;
      script.crossOrigin = 'anonymous';
      const fail = () => {
        clearTimeout(timeout);
        script.remove();
        reject(new Error('Распознавание не загрузилось.'));
      };
      const timeout = setTimeout(fail, 12000);
      script.addEventListener('error', fail, { once: true });
      script.addEventListener('load', () => {
        if (!window.Tesseract?.createWorker) { fail(); return; }
        clearTimeout(timeout);
        resolve(window.Tesseract);
      }, { once: true });
      document.head.append(script);
    }).catch((error) => {
      loadingEngine = undefined;
      throw error;
    });
  }
  return loadingEngine;
}

const fields = ['kills', 'deaths', 'assists'];
const divides = /(?<!\d)(\d{1,3})\s*[/\\|]\s*(\d{1,3})\s*[/\\|]\s*(\d{1,3})(?!\d)/;
const clanName = (name) => /(?:sakura|сакура)/i.test(name);

function cleanName(value) {
  return value.trim().replace(/^[^a-zа-яё0-9[._-]+|[^a-zа-яё0-9\]_.!?-]+$/giu, '').slice(0, 80);
}

function score(value) {
  return /^\d{1,2}$/.test(value) ? Number(value) : null;
}

function readDate(text) {
  const iso = text.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  const local = text.match(/\b(\d{1,2})[./](\d{1,2})[./](20\d\d)\b/);
  const parts = iso?.slice(1) || local?.slice(1).reverse();
  if (!parts) return '';
  const date = parts.map((part) => part.padStart(2, '0')).join('-');
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(date) ? date : '';
}

function playerRows(text, team, tightlyCropped = false) {
  const rows = [];
  for (const fullLine of text.split('\n')) {
    const line = fullLine.trim();
    if (!line) continue;
    const values = line.match(divides) || (tightlyCropped
      ? line.match(/(?<=\S\s)(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*$/)
      : null);
    if (!values) continue;
    const label = line.slice(0, values.index).trim()
      .replace(/^\d{1,2}[ .:]+/, '').replace(/^(?:Ас|Ace)\s+/i, '');
    const nickname = cleanName(label);
    const stats = Object.fromEntries(fields.map((field, index) => [field, Number(values[index + 1])]));
    if (nickname && rows.some((row) => row.nickname === nickname)) continue;
    rows.push({ team, nickname, ...stats });
    if (rows.length === 20) break;
  }
  return rows;
}

function teamHeader(text) {
  for (const line of text.split('\n')) {
    const match = line.trim().match(/^(.{2,50}?)\s+(\d{1,2})\s*$/);
    if (match) return { name: cleanName(match[1]), score: score(match[2]) };
  }
  return {};
}

export function parseWarText(text, panels = []) {
  const map = text.match(/(?:^|\n)\s*(?:карта|map)\s*[:—-]\s*([^\r\n]{2,80})/i);
  const opponentLine = text.match(/(?:^|\n)\s*(?:соперник|opponent)\s*[:—-]\s*([^\r\n]{2,80})/i);
  const scoreLine = text.match(/(?:^|\n)\s*(?:(?:сч[ёе]т|score|результат|result)\s*[:—-]?\s*)?(\d{1,2})\s*[:–-]\s*(\d{1,2})\s*(?:$|\n)/i);
  const first = teamHeader(panels[0]?.header || '');
  const second = teamHeader(panels[1]?.header || '');
  const reversed = clanName(second.name) && !clanName(first.name);
  const home = reversed ? second : first;
  const away = reversed ? first : second;
  const rows = panels.flatMap(({ table }, index) =>
    playerRows(table, index === (reversed ? 1 : 0) ? 'sakura' : 'opponent', true));
  if (!rows.length) {
    let team = 'sakura';
    for (const line of text.split('\n')) {
      if (!divides.test(line)) {
        if (/(?:^|\s)(?:соперник|opponent)\s*[:—-]/i.test(line)) team = 'opponent';
        else if (clanName(line) && !opponentLine?.[1]?.includes(line.trim())) team = 'sakura';
      }
      rows.push(...playerRows(line, team));
    }
  }
  return {
    played_on: readDate(text),
    map_name: map?.[1]?.trim() || '',
    opponent: opponentLine?.[1]?.trim() || (away.name && !clanName(away.name) ? away.name : ''),
    sakura_score: home.score ?? score(scoreLine?.[1]),
    opponent_score: away.score ?? score(scoreLine?.[2]),
    players: rows.slice(0, 40),
    checkSides: Boolean(panels.length && !clanName(first.name) && !clanName(second.name)),
  };
}

function crop(bitmap, [left, top, width, height], longest) {
  const w = Math.max(1, Math.round(bitmap.width * width));
  const h = Math.max(1, Math.round(bitmap.height * height));
  const scale = longest / Math.max(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const context = canvas.getContext('2d', { alpha: false });
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, bitmap.width * left, bitmap.height * top, w, h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function recognizeWar(file, progress) {
  const ocr = await loadEngine();
  const bitmap = await createImageBitmap(file);
  let worker;
  let timer;
  let expired = false;
  const execute = async () => {
    worker = await ocr.createWorker(['eng', 'rus'], 1, {
      logger: (event) => {
        if (event.status === 'recognizing text' && !expired) progress?.(Math.round(event.progress * 100));
      },
    });
    if (expired) { await worker.terminate(); return null; }
    const read = async (rect, longest, mode) => {
      const image = crop(bitmap, rect, longest);
      try {
        const { data } = await worker.recognize(image, { tessedit_pageseg_mode: mode });
        return data.text;
      } finally { image.width = 0; image.height = 0; }
    };
    const text = await read([0, 0, 1, 1], 1750, '11');
    const aspect = bitmap.width / bitmap.height;
    const panels = [];
    if (aspect >= 1.25 && aspect <= 1.43) {
      for (const offset of [0, .48]) {
        const header = await read([.10, .036 + offset, .405, .066], 900, '7');
        const table = await read([.109, .154 + offset, .275, .303], 1030, '6');
        panels.push({ header, table });
      }
    }
    return parseWarText(text, panels.some(({ header, table }) => teamHeader(header).name || divides.test(table)) ? panels : []);
  };
  try {
    return await Promise.race([execute(), new Promise((_, reject) => {
      timer = setTimeout(() => {
        expired = true;
        reject(new Error('Распознавание заняло слишком много времени.'));
      }, 85000);
    })]);
  } finally {
    clearTimeout(timer);
    bitmap.close();
    if (worker) await worker.terminate().catch(() => {});
  }
}
