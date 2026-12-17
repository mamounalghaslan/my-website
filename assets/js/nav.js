// Highlights the menu link of the section being read.
(function () {
  const links = [...document.querySelectorAll('.site-header nav a')];
  const sections = links.map((link) => document.querySelector(link.hash));
  let queued = false;

  function update() {
    queued = false;
    // A section becomes current once its top passes this line.
    const line = Math.min(window.innerHeight * 0.4, 320);
    const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    let current = -1; // none while the opening photo is showing
    sections.forEach((section, i) => {
      if (section.getBoundingClientRect().top <= line) current = i;
    });
    if (atBottom) current = sections.length - 1;
    links.forEach((link, i) => {
      if (i === current) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  }

  function queue() {
    if (!queued) {
      queued = true;
      requestAnimationFrame(update);
    }
  }

  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', queue);
  update();
})();
