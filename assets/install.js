(() => {
  const control = document.getElementById('install-site');
  const instructions = document.getElementById('install-help');
  let deferred;
  function standalone() {
    return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  }
  control.hidden = standalone();
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event;
  });
  window.addEventListener('appinstalled', () => {
    deferred = undefined;
    instructions.hidden = true;
    control.hidden = true;
  });
  control.addEventListener('click', async () => {
    if (deferred) {
      const prompt = deferred;
      deferred = undefined;
      try {
        await prompt.prompt();
        const answer = await prompt.userChoice;
        if (answer.outcome === 'accepted') control.hidden = true;
        return;
      } catch { /* Show the browser-specific steps if the install prompt expired. */ }
    }
    instructions.hidden = !instructions.hidden;
    control.setAttribute('aria-expanded', String(!instructions.hidden));
  });
})();
