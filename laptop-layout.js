(() => {
  const STORAGE_KEY = 'hs-laptop-mode-v1';
  const FOLDABLE_KEY = 'hs-foldable-device-v1';
  const foldedQuery = window.matchMedia('(device-posture: folded)');
  const verticalQuery = window.matchMedia('(vertical-viewport-segments: 2)');
  const continuousQuery = window.matchMedia('(device-posture: continuous)');
  const dock = document.getElementById('laptopControls');
  const toggle = document.getElementById('laptopModeToggle');
  const preferenceInput = document.getElementById('laptopModePreference');
  const foldableInput = document.getElementById('foldableDevice');
  const preferenceRow = document.getElementById('laptopModePreferenceRow');
  const status = document.getElementById('laptopModeStatus');
  const board = document.getElementById('board');
  const toolbar = document.querySelector('.topbar');
  const menu = document.querySelector('.side-menu');
  const playbackStatus = document.getElementById('status');
  const gameToggle = document.getElementById('gameModeToggle');
  const gameToggleAnchor = document.createComment('Game mode return position');
  gameToggle.before(gameToggleAnchor);
  const modeControls = document.querySelector('.game-mode-controls');
  const anchors = [toolbar, menu, playbackStatus].map((element) => {
    const anchor = document.createComment('Laptop layout return position');
    element.before(anchor);
    return { element, anchor };
  });
  let preference = 'auto';
  let active = false;
  let saveError = '';
  let foldableOverride = false;
  let detectedFoldable = false;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null && !['auto', 'on', 'off'].includes(saved)) {
      throw new Error('Invalid saved laptop-mode preference.');
    }
    preference = saved || 'auto';
    foldableOverride = localStorage.getItem(FOLDABLE_KEY) === 'true';
  } catch (error) {
    console.error('Could not load laptop-mode preference.', error);
    saveError = 'The saved laptop-mode preference could not be loaded. Automatic mode is selected.';
  }

  function verticalSegments() {
    const segments = window.viewport?.segments;
    if (!segments || segments.length !== 2) return null;
    const sorted = [...segments].sort((a, b) => a.top - b.top);
    const [upper, lower] = sorted;
    const valid = sorted.every((segment) => ['top', 'left', 'width', 'height'].every((key) => Number.isFinite(segment[key]))
      && segment.width > 0 && segment.height > 0 && segment.top >= 0 && segment.left >= 0);
    return valid && upper.top + upper.height <= lower.top && Math.abs(upper.left - lower.left) < 1
      ? sorted : null;
  }

  function sync() {
    const visible = window.visualViewport;
    const rootStyle = document.documentElement.style;
    rootStyle.setProperty('--visible-top', `${visible?.offsetTop || 0}px`);
    rootStyle.setProperty('--visible-left', `${visible?.offsetLeft || 0}px`);
    rootStyle.setProperty('--visible-width', `${visible?.width || window.innerWidth}px`);
    rootStyle.setProperty('--visible-height', `${visible?.height || window.innerHeight}px`);
    const segments = verticalSegments();
    const folded = navigator.devicePosture?.type === 'folded' || foldedQuery.matches;
    detectedFoldable ||= folded || verticalQuery.matches || Boolean(segments)
      || window.viewport?.segments?.length > 1
      || window.matchMedia('(horizontal-viewport-segments: 2)').matches;
    const available = detectedFoldable || foldableOverride;
    const next = available && (preference === 'on'
      || (preference === 'auto' && folded && (verticalQuery.matches || Boolean(segments))));
    const changed = next !== active;
    active = next;
    document.body.classList.toggle('laptop-mode', active);
    dock.hidden = !active;
    if (active || document.body.classList.contains('game-mode')) {
      if (gameToggle.parentElement !== modeControls) modeControls.prepend(gameToggle);
    } else if (gameToggle.previousSibling !== gameToggleAnchor) {
      gameToggleAnchor.after(gameToggle);
    }
    if (!active && !document.body.classList.contains('game-mode')
      && window.matchMedia('(min-width: 600px)').matches) {
      if (toggle.previousSibling !== gameToggle) gameToggle.after(toggle);
    } else if (toggle.parentElement !== modeControls) {
      modeControls.appendChild(toggle);
    }
    if (active) {
      if (toolbar.parentElement !== dock) dock.prepend(toolbar);
      if (menu.parentElement !== toolbar) toolbar.prepend(menu);
      if (playbackStatus.parentElement !== dock) toolbar.after(playbackStatus);
    } else {
      anchors.forEach(({ element, anchor }) => {
        if (element.previousSibling !== anchor) anchor.after(element);
      });
    }

    const card = board.querySelector('.scorekeeper-category') || dock.querySelector('.scorekeeper-category');
    const oldCard = dock.querySelector('.scorekeeper-category');
    if (oldCard && oldCard !== card) oldCard.remove();
    if (card && card.parentElement !== (active ? dock : board)) {
      (active ? dock : board).appendChild(card);
      card.style.gridColumn = '';
      card.style.gridRow = '';
      card.style.order = '';
      card.classList.remove('category-narrow');
    }

    ['upper', 'lower'].forEach((name, index) => {
      ['top', 'left', 'width', 'height'].forEach((key) => {
        const property = `--laptop-${name}-${key}`;
        if (active && segments) document.documentElement.style.setProperty(property, `${segments[index][key]}px`);
        else document.documentElement.style.removeProperty(property);
      });
    });
    toggle.setAttribute('aria-pressed', String(active));
    toggle.hidden = !available;
    preferenceRow.hidden = !available;
    foldableInput.checked = foldableOverride;
    toggle.textContent = active ? 'Exit laptop' : 'Laptop mode';
    preferenceInput.value = preference;
    const supported = Boolean(navigator.devicePosture) || foldedQuery.matches || continuousQuery.matches;
    status.textContent = saveError || (!available
      ? 'Laptop mode is hidden because no foldable has been detected. Enable This is a foldable device if your browser does not expose foldable signals.'
      : preference === 'auto'
      ? (supported ? `Automatic detection is enabled. Laptop layout is ${active ? 'on' : 'off'}.`
        : 'This browser does not expose fold posture. Use Always on or the Laptop mode button.')
      : `Laptop layout is ${preference === 'on' ? 'always on' : 'off'}. Select Automatic to follow device posture.`);
    if (changed) {
      if (active) window.scrollTo(0, 0);
      board.scrollTop = 0;
      dock.scrollTop = 0;
    }
    return active;
  }

  function setPreference(value) {
    if (!['auto', 'on', 'off'].includes(value)) {
      throw new Error('Laptop mode must be Automatic, Always on, or Off.');
    }
    preference = value;
    saveError = '';
    try {
      localStorage.setItem(STORAGE_KEY, preference);
    } catch (error) {
      console.error('Could not save laptop-mode preference.', error);
      saveError = 'Laptop mode changed, but this browser could not save the preference.';
    }
    sync();
    document.dispatchEvent(new Event('laptop-layout-changed'));
  }

  function update() {
    sync();
    document.dispatchEvent(new Event('laptop-layout-changed'));
    requestAnimationFrame(() => {
      const focused = document.activeElement;
      if (focused?.closest('.song-editor:not(.hidden), .settings-panel:not(.hidden)')) {
        focused.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
  }

  toggle.addEventListener('click', () => setPreference(active ? 'off' : 'on'));
  foldableInput.addEventListener('change', () => {
    foldableOverride = foldableInput.checked;
    saveError = '';
    try {
      localStorage.setItem(FOLDABLE_KEY, String(foldableOverride));
    } catch (error) {
      console.error('Could not save foldable-device preference.', error);
      saveError = 'Foldable-device setting changed, but this browser could not save it.';
    }
    update();
  });
  preferenceInput.addEventListener('change', () => setPreference(preferenceInput.value));
  foldedQuery.addEventListener('change', update);
  verticalQuery.addEventListener('change', update);
  window.matchMedia('(horizontal-viewport-segments: 2)').addEventListener('change', update);
  navigator.devicePosture?.addEventListener('change', update);
  window.addEventListener('resize', update);
  window.visualViewport?.addEventListener('resize', update);
  window.visualViewport?.addEventListener('scroll', sync);
  window.screen.orientation?.addEventListener('change', update);
  window.SoundboardLaptopLayout = { sync, setPreference, get active() { return active; } };
  sync();
})();
