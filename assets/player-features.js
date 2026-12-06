(() => {
  const roles = {
    rifler: ['Штурмовик', 'M6 6h12v8a6 6 0 0 1-12 0V6Zm3 5h6m-3-3v6'],
    sniper: ['Снайпер', 'M12 3v4m0 10v4M3 12h4m10 0h4M19 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z'],
    entry: ['Разведчик', 'M4 17 11 5l2 6h7L13 19l-2-6H7'],
    support: ['Поддержка', 'M12 21S3 16 3 10c0-5 6-6 9-1 3-5 9-4 9 1 0 6-9 11-9 11Zm-3-8h6m-3-3v6'],
    universal: ['Универсал', 'm12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.9L12 3Z'],
  };

  function roleBadge(role) {
    if (!Object.hasOwn(roles, role)) return null;
    const [label, shape] = roles[role];
    const badge = document.createElement('span');
    badge.className = 'game-role-badge';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', shape);
    svg.append(path);
    badge.append(svg, label);
    return badge;
  }

  function comparePlayer(id, snapshots) {
    const path = new RegExp('^/(?:public/)?profile/' + id + '/?$');
    const matches = new Map();
    for (const snapshot of snapshots) {
      const date = Date.parse(snapshot?.updated);
      if (!Number.isFinite(date) || !Array.isArray(snapshot.players)) continue;
      const player = snapshot.players.find((value) => path.test(value.path));
      if (!player || !Number.isFinite(player.exp)) continue;
      matches.set(date, { ...matches.get(date), ...player, date });
    }
    const [latest, previous] = [...matches.values()].sort((a, b) => b.date - a.date);
    if (!previous) return null;
    return {
      previous: previous.date, latest: latest.date,
      exp: latest.exp - previous.exp,
      kd: Number.isFinite(latest.kd) && Number.isFinite(previous.kd) ? latest.kd - previous.kd : null,
    };
  }

  window.sakuraPlayerUI = { roles, roleBadge, comparePlayer };
})();
