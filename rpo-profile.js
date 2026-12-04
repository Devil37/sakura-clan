import { readPlayer } from './_collect.js';

export default async function handler(request, response) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.setHeader('Allow', 'GET, HEAD');
    return response.status(405).json({ error: 'Используйте GET или HEAD.' });
  }

  const ids = new URL(request.url, 'http://localhost').searchParams.getAll('id');
  const [id] = ids;
  if (ids.length !== 1 || !/^[1-9]\d{0,17}$/.test(id)) {
    response.setHeader('Cache-Control', 'no-store');
    return response.status(400).json({ error: 'Укажите ID профиля RPO Fire.' });
  }

  try {
    const stats = await readPlayer(id);
    response.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');
    return response.status(200).json({ id, ...stats, updated: new Date().toISOString() });
  } catch (error) {
    console.warn('RPO profile:', error.message);
    response.setHeader('Cache-Control', 'no-store');
    return response.status(502).json({ error: 'Статистика RPO Fire временно недоступна.' });
  }
}
