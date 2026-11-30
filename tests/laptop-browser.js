async function runLaptopBrowserTests() {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const layout = window.SoundboardLaptopLayout;
  const preferenceKey = 'hs-laptop-mode-v1';
  const dock = document.getElementById('laptopControls');
  const toolbar = document.querySelector('.topbar');
  const menu = document.querySelector('.side-menu');
  const status = document.getElementById('status');
  const toggle = document.getElementById('laptopModeToggle');
  const input = document.getElementById('laptopModePreference');
  const foldableInput = document.getElementById('foldableDevice');
  const scoreActions = document.querySelector('.scorekeeper-category-actions');
  const original = {
    preference: localStorage.getItem(preferenceKey), game: state.gameMode,
    foldable: localStorage.getItem('hs-foldable-device-v1'),
    toolbarParent: toolbar.parentElement, menuParent: menu.parentElement,
    statusParent: status.parentElement, settingsHidden: settingsPanel.classList.contains('hidden'),
    menuHidden: document.getElementById('sideMenuList').classList.contains('hidden'),
    posture: Object.getOwnPropertyDescriptor(navigator, 'devicePosture'),
    viewport: Object.getOwnPropertyDescriptor(window, 'viewport'),
    track: state.currentTrack, trackKey: state.currentCategoryKey
  };
  const sizes = JSON.stringify(state.mobileCategoryLayouts);
  const songs = JSON.stringify(state.playlists);
  const score = scoreActions.querySelector('.scorekeeper-score').textContent;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const posture = new EventTarget();
  posture.type = 'continuous';
  const viewport = { segments: [] };
  const signal = () => window.dispatchEvent(new Event('resize'));
  const bounds = (element) => element.getBoundingClientRect();
  const checkLayout = (upperBottom, lowerTop) => {
    assert(layout.active && state.laptopMode && document.body.classList.contains('laptop-mode'), 'Laptop state is inconsistent');
    assert(toolbar.parentElement === dock && menu.parentElement === toolbar && status.parentElement === dock, 'Playback/menu/status not on lower screen');
    assert(bounds(boardElement).bottom <= upperBottom + 1 && bounds(dock).top >= lowerTop - 1, 'Songs or controls overlap hinge');
    assert(boardElement.clientHeight > 60 && dock.clientHeight > 60, 'A screen pane collapsed');
    assert(!boardElement.querySelector('.scorekeeper-category') && dock.querySelectorAll('.scorekeeper-category').length === 1, 'Scorekeeper is not on lower screen');
    assert(document.querySelector('.scorekeeper-category-actions') === scoreActions, 'Score actions were duplicated or replaced');
    const menuRect = bounds(menu.querySelector('button'));
    assert(menuRect.width >= 44 && menuRect.top >= lowerTop, 'Menu is hidden or outside lower screen');
    for (const id of ['stopPlayback', 'pauseToggle', 'goalHorn', 'visitorHorn', 'scoreButton', 'laptopModeToggle', 'gameModeToggle']) {
      const button = document.getElementById(id);
      const rect = bounds(button);
      assert(rect.width >= 44 && rect.height >= 44 && rect.top >= lowerTop && rect.right <= width,
        `${id} is clipped or too small on lower screen`);
    }
    assert(toggle.getAttribute('aria-pressed') === 'true', 'Manual toggle did not reflect automatic posture');
    const controls = document.querySelector('.top-controls').getBoundingClientRect();
    const stop = bounds(document.getElementById('stopPlayback'));
    assert(Math.abs((stop.left + stop.right) / 2 - (controls.left + controls.right) / 2) < 1,
      'Laptop Stop is not centered');
    assert(Math.abs((stop.left + stop.right) / 2 - (bounds(toolbar).left + bounds(toolbar).right) / 2) < 1,
      'Laptop Stop is not centered in the toolbar');
    if (width >= 600) {
      assert(gameModeToggleButton.parentElement === toggle.parentElement
        && bounds(gameModeToggleButton).bottom <= stop.top + 1
        && bounds(toggle).bottom <= stop.top + 1, 'Laptop mode buttons are not above the actions');
    }
  };
  try {
    assert(!layout.active, 'Laptop fixture started active');
    Object.defineProperty(navigator, 'devicePosture', { configurable: true, value: undefined });
    Object.defineProperty(window, 'viewport', { configurable: true, value: undefined });
    layout.setPreference('auto');
    assert(!layout.active, 'Unsupported browser guessed laptop posture');
    foldableInput.checked = true;
    foldableInput.dispatchEvent(new Event('change'));
    assert(!toggle.hidden, 'Foldable override did not expose Laptop mode');
    toggle.click();
    assert(input.value === 'on' && localStorage.getItem(preferenceKey) === 'on', 'Manual button did not persist override');
    checkLayout(height / 2, height / 2);
    const track = { name: 'Active layout fixture' };
    state.currentTrack = track;
    state.currentCategoryKey = 'our-goal';
    layout.setPreference('off');
    assert(!layout.active && dock.hidden && state.currentTrack === track, 'Leaving laptop mode stopped playback');
    assert(toolbar.parentElement === original.toolbarParent && menu.parentElement === original.menuParent
      && status.parentElement === original.statusParent, 'Original controls were not restored');
    assert(boardElement.querySelector('.scorekeeper-category'), 'Scorekeeper did not return to board');
    state.currentTrack = original.track;
    state.currentCategoryKey = original.trackKey;

    Object.defineProperty(navigator, 'devicePosture', { configurable: true, value: posture });
    Object.defineProperty(window, 'viewport', { configurable: true, value: viewport });
    viewport.segments = [new DOMRect(0, 0, width, 300), new DOMRect(0, 320, width, height - 320)];
    layout.setPreference('auto');
    assert(!layout.active, 'Flat open screen triggered laptop mode');
    posture.type = 'folded';
    signal();
    checkLayout(300, 320);
    assert(document.documentElement.style.getPropertyValue('--laptop-lower-top') === '320px', 'Actual segment geometry was ignored');
    boardElement.scrollTop = 150;
    assert(dock.scrollTop === 0 && bounds(toolbar).top >= 320, 'Upper scrolling moved lower controls');
    renderBoard();
    renderBoard();
    checkLayout(300, 320);
    assert(scoreActions.querySelector('.scorekeeper-score').textContent === score, 'Score changed on layout/render');

    gameModeToggleButton.value = 'combined';
    gameModeToggleButton.dispatchEvent(new Event('change'));
    assert(state.gameMode && layout.active, 'Game mode exited laptop mode');
    checkLayout(300, 320);
    for (const button of scoreActions.querySelectorAll('button')) {
      assert(getComputedStyle(button).display !== 'none', 'Game mode hid a lower scorekeeper action');
    }
    menu.querySelector('button').click();
    assert(!document.getElementById('sideMenuList').classList.contains('hidden'), 'Menu cannot open in laptop game mode');
    document.getElementById('settingsToggle').click();
    assert(!settingsPanel.classList.contains('hidden') && bounds(settingsPanel).top === 0
      && bounds(settingsPanel).bottom <= 300, 'Settings did not open on upper screen');
    input.value = 'off';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    assert(!layout.active && state.gameMode, 'Manual Off override did not work in game mode');
    signal();
    assert(!layout.active, 'Automatic posture overwrote manual Off');
    toggle.click();
    checkLayout(300, 320);
    closeSettingsPanel();
    document.getElementById('scoreButton').click();
    assert(!scoreDialog.classList.contains('hidden') && bounds(scoreDialog).top === 0
      && bounds(scoreDialog).bottom <= 300, 'Score announcement dialog is not on upper screen');
    document.getElementById('cancelScoreButton').click();
    layout.setPreference('auto');
    viewport.segments = [new DOMRect(0, 0, width / 2 - 10, height), new DOMRect(width / 2 + 10, 0, width / 2 - 10, height)];
    signal();
    assert(!layout.active, 'Book posture triggered laptop layout');
    assert(!document.documentElement.style.getPropertyValue('--laptop-lower-top'), 'Book posture retained stale segment geometry');
    viewport.segments = [new DOMRect(0, 0, width, 300), new DOMRect(0, 320, width, height - 320)];
    posture.type = 'continuous';
    signal();
    assert(!layout.active, 'Continuous posture with two segments activated laptop mode');
    posture.type = 'folded';
    signal();
    checkLayout(300, 320);
    assert(JSON.stringify(state.mobileCategoryLayouts) === sizes && JSON.stringify(state.playlists) === songs,
      'Posture changes modified layouts or songs');
    gameModeToggleButton.value = 'game';
    gameModeToggleButton.dispatchEvent(new Event('change'));
    assert(state.gameMode && state.gameModeVariant === 'game'
      && !document.querySelector('.scorekeeper-category') && boardElement.querySelector('.playlist-column'),
      'Game mode did not show music without the Scorekeeper, including in laptop mode');
    gameModeToggleButton.value = 'combined';
    gameModeToggleButton.dispatchEvent(new Event('change'));
    assert(dock.querySelector('.scorekeeper-category') && document.querySelector('.scorekeeper-category-actions') === scoreActions,
      'G/S did not restore the existing Scorekeeper');
    gameModeToggleButton.value = 'scorekeeper';
    gameModeToggleButton.dispatchEvent(new Event('change'));
    assert(!state.gameMode && document.body.classList.contains('scorekeeper-mode')
      && !document.querySelector('.score-sheet-editor').classList.contains('hidden'),
      'Scorekeeper mode did not open the sheet');
    document.querySelector('[aria-label="Close score sheet"]').click();
    assert(!document.body.classList.contains('scorekeeper-mode') && gameModeToggleButton.value === 'normal'
      && document.querySelector('.score-sheet-editor').classList.contains('hidden'),
      'Closing Scorekeeper mode did not return to normal');
    return { passed: true, unsupportedFallback: true, manualOverride: true, automaticPosture: true,
      hingeGeometry: true, bookIgnored: true, gameMode: true, lowerDialogs: true, playbackPreserved: true };
  } finally {
    if (original.posture) Object.defineProperty(navigator, 'devicePosture', original.posture);
    else delete navigator.devicePosture;
    if (original.viewport) Object.defineProperty(window, 'viewport', original.viewport);
    else delete window.viewport;
    layout.setPreference(original.preference || 'auto');
    if (original.preference === null) localStorage.removeItem(preferenceKey);
    foldableInput.checked = original.foldable === 'true';
    foldableInput.dispatchEvent(new Event('change'));
    if (original.foldable === null) localStorage.removeItem('hs-foldable-device-v1');
    state.currentTrack = original.track;
    state.currentCategoryKey = original.trackKey;
    if (state.gameMode !== original.game) setViewingMode(original.game ? 'combined' : 'normal');
    settingsPanel.classList.toggle('hidden', original.settingsHidden);
    document.getElementById('sideMenuList').classList.toggle('hidden', original.menuHidden);
    menu.querySelector('button').setAttribute('aria-expanded', String(!original.menuHidden));
    renderBoard();
  }
}

async function runGameControlsBrowserTests() {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const original = { Audio: window.Audio, game: state.gameMode, paused: state.isPaused,
    title: soundboardTitle.textContent, horn: state.settings.builtInHornAudioUrl,
    foldable: localStorage.getItem('hs-foldable-device-v1') };
  const rect = (id) => document.getElementById(id).getBoundingClientRect();
  const narrow = window.innerWidth < 600;
  const checkControls = () => {
    const stop = rect('stopPlayback');
    const actionIds = ['pauseToggle', 'goalHorn', 'visitorHorn', 'scoreButton'];
    const ids = [...actionIds];
    if (!document.getElementById('laptopModeToggle').hidden) ids.push('laptopModeToggle');
    if (state.gameMode || state.laptopMode) ids.push('gameModeToggle');
    const buttons = [stop, ...ids.map(rect)];
    const controls = document.querySelector('.top-controls').getBoundingClientRect();
    assert(Math.abs((stop.left + stop.right) / 2 - (controls.left + controls.right) / 2) < 1,
      'Stop is not centered in the action controls');
    for (const [index, button] of buttons.entries()) {
      assert(button.width >= 44 && button.height >= 44 && button.left >= 0 && button.right <= innerWidth,
        'Playback button is clipped or too small: ' + JSON.stringify({id: index === 0 ? 'stopPlayback' : ids[index - 1], rect: button.toJSON()}));
      assert(!buttons.slice(index + 1).some((other) => button.left < other.right - 0.5 && other.left < button.right - 0.5
        && button.top < other.bottom - 0.5 && other.top < button.bottom - 0.5), 'Playback buttons overlap');
    }
    if (narrow) {
      for (const id of ['pauseToggle', 'goalHorn', 'visitorHorn']) assert(rect(id).right <= stop.left, 'Small control is not left of Stop');
      for (const id of ids.filter((id) => ['scoreButton', 'laptopModeToggle'].includes(id))) assert(rect(id).left >= stop.right, 'Small control is not right of Stop');
      assert(rect('pauseToggle').bottom <= rect('goalHorn').top && rect('goalHorn').bottom <= rect('visitorHorn').top,
        'Small controls are not stacked');
      assert(stop.top <= rect('pauseToggle').top && stop.bottom >= rect('visitorHorn').bottom, 'Stop does not span the control stack');
    } else {
      assert(actionIds.every((id) => Math.abs(rect(id).top - stop.top) < 1), 'Wide playback actions do not share one row '
        + JSON.stringify({ width: innerWidth, game: state.gameMode, actions: [stop, ...actionIds.map(rect)].map((r) => r.toJSON()) }));
      assert(['pauseToggle', 'goalHorn'].every((id) => rect(id).right <= stop.left)
        && ['visitorHorn', 'scoreButton'].every((id) => rect(id).left >= stop.right),
        'Wide actions do not flank Stop');
      assert(actionIds.every((id) => stop.width > rect(id).width), 'Wide Stop is not larger than the other actions');
      if (!state.gameMode && !state.laptopMode) {
        assert(stop.top >= document.querySelector('.brand-block').getBoundingClientRect().bottom,
          'Wide playback row is not below the team title');
        const laptop = document.getElementById('laptopModeToggle');
        if (!laptop.hidden) assert(laptop.parentElement === gameModeToggleButton.parentElement,
          'Laptop mode is not beside Game mode in the title');
      } else {
        assert(rect('gameModeToggle').bottom <= stop.top + 1, 'Game mode is not above the action row');
        if (!document.getElementById('laptopModeToggle').hidden) {
          assert(rect('laptopModeToggle').bottom <= stop.top + 1, 'Laptop mode is not above the action row');
        }
      }
    }
  };
  try {
    if (state.gameMode) setViewingMode('normal');
    const foldable = document.getElementById('foldableDevice');
    foldable.checked = true;
    foldable.dispatchEvent(new Event('change'));
    soundboardTitle.textContent = 'Team Canan';
    assert(gameModeToggleButton.parentElement.classList.contains('brand-block'), 'Game mode is not beside the title');
    if (narrow) {
      const brand = document.querySelector('.brand-block').getBoundingClientRect();
      assert(rect('gameModeToggle').left >= rect('soundboardTitle').right && Math.abs(rect('gameModeToggle').right - brand.right) < 1,
        'Game mode is not at the far right of the team title');
      assert(parseFloat(getComputedStyle(document.querySelector('.page-shell')).paddingTop) <= 10, 'Reserved top gap remains');
    }
    checkControls();
    gameModeToggleButton.value = 'game';
    gameModeToggleButton.dispatchEvent(new Event('change'));
    assert(state.gameMode && state.gameModeVariant === 'game'
      && !document.querySelector('.scorekeeper-category') && boardElement.querySelector('.playlist-column'),
      'Game mode did not show only music categories');
    gameModeToggleButton.value = 'normal';
    gameModeToggleButton.dispatchEvent(new Event('change'));
    gameModeToggleButton.value = 'combined';
    gameModeToggleButton.dispatchEvent(new Event('change'));
    assert(boardElement.getBoundingClientRect().top <= 1, 'Game board retains a top gap');
    checkControls();
    gameModeToggleButton.value = 'normal';
    gameModeToggleButton.dispatchEvent(new Event('change'));
    assert(gameModeToggleButton.parentElement.classList.contains('brand-block') && document.querySelectorAll('#gameModeToggle').length === 1,
      'Exiting Game mode failed to restore singleton header toggle');
    window.Audio = class {
      constructor(source) { this.source = source; this.paused = true; this.currentTime = 0; }
      play() { this.paused = false; return Promise.resolve(); }
      pause() { this.paused = true; }
    };
    state.settings.builtInHornAudioUrl = 'sounds/Foghorn.wav';
    document.getElementById('visitorHorn').click();
    const visitor = activeHornAudio;
    assert(visitor?.source === 'sounds/Default_Horn.wav' && hornPlaying, 'Visitor horn did not play its cue');
    assert(state.settings.builtInHornAudioUrl === 'sounds/Foghorn.wav', 'Visitor horn changed the home horn');
    document.getElementById('pauseToggle').click();
    await new Promise((resolve) => setTimeout(resolve, 70));
    assert(visitor.paused, 'Pause did not pause the visitor horn');
    document.getElementById('pauseToggle').click();
    assert(!visitor.paused, 'Pause did not resume the visitor horn');
    document.getElementById('stopPlayback').click();
    assert(visitor.paused && !activeHornAudio && !hornPlaying, 'Stop left the visitor horn active');
    document.getElementById('visitorHorn').click();
    document.getElementById('visitorHorn').click();
    assert(!activeHornAudio && !hornPlaying, 'Visitor horn did not toggle off');
    document.getElementById('goalHorn').click();
    assert(activeHornAudio?.source === 'sounds/Foghorn.wav', 'Home horn selection changed');
    document.getElementById('visitorHorn').click();
    assert(!activeHornAudio, 'Horn buttons left overlapping playback');
    return {passed: true};
  } finally {
    stopHornPlayback();
    window.Audio = original.Audio;
    state.settings.builtInHornAudioUrl = original.horn;
    state.isPaused = original.paused;
    syncPauseButton();
    soundboardTitle.textContent = original.title;
    if (state.gameMode !== original.game) setViewingMode(original.game ? 'combined' : 'normal');
    const foldable = document.getElementById('foldableDevice');
    foldable.checked = original.foldable === 'true';
    foldable.dispatchEvent(new Event('change'));
    if (original.foldable === null) localStorage.removeItem('hs-foldable-device-v1');
  }
}
