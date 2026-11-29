async function runAutoplayBrowserTests() {
  const assert = (value, message) => {
    if (!value) throw new Error(message);
  };
  const keys = ['playlists', 'categorySettings', 'currentTrack', 'currentCategoryKey',
    'currentTrackIndex', 'currentTrackElapsedMs', 'currentTrackStartedAt',
    'currentTrackDurationSeconds', 'customType', 'youtubeVolume', 'autoplayVisited',
    'isPaused', 'autoTransitioning', 'spectrogramTimer', 'playedThresholdTimer',
    'autoAdvanceTimer', 'autoTransitionTimer'];
  const original = Object.fromEntries(keys.map((key) => [key, state[key]]));
  const functions = {
    timeout: window.setTimeout, start: startCategoryTrack, render: renderBoard,
    mark: markCurrentTrackPlayed, custom: playCustomSource,
    threshold: schedulePlayedThreshold, ramp: rampPlaybackGain
  };
  const gain = playbackGain.gain.value;
  const first = { name: 'First', audioUrl: 'sounds/Default_Horn.wav', played: false };
  const second = { name: 'Second', audioUrl: 'sounds/Default_Horn.wav', played: false };
  let callback;
  let delay;
  let started;
  let timerId = 100000;
  try {
    window.setTimeout = (handler, milliseconds) => {
      callback = handler;
      delay = milliseconds;
      return ++timerId;
    };
    renderBoard = () => {};
    markCurrentTrackPlayed = () => {};
    startCategoryTrack = (...args) => { started = args; };
    state.playlists = { fixture: [first, second] };
    state.categorySettings = { fixture: { autoplay: true, crossfadeSeconds: 10 } };
    state.autoplayVisited = new Map([['fixture', new Set([first])]]);
    state.currentCategoryKey = 'fixture';
    state.currentTrack = first;
    state.currentTrackStartedAt = 0;
    state.currentTrackElapsedMs = 2000;
    state.currentTrackDurationSeconds = 10;
    state.isPaused = false;
    state.autoTransitioning = false;
    state.spectrogramTimer = null;
    state.playedThresholdTimer = null;
    state.autoAdvanceTimer = null;
    state.autoTransitionTimer = null;
    assert(!Object.hasOwn(getCategorySettings('fixture'), 'crossfadeSeconds'), 'Legacy fade setting remained active');
    for (const provider of ['file', 'youtube', 'spotify', 'mood']) {
      state.customType = provider;
      started = null;
      scheduleAutomaticAdvance('fixture', first, 8);
      assert(delay === 8000 && started === null, `${provider} advanced before the clip ended`);
      callback();
      assert(started?.length === 3 && started[0] === 'fixture' && started[1] === 1 && started[2] === second,
        `${provider} did not advance directly without a fade argument`);
    }
    started = null;
    scheduleAutomaticAdvance('fixture', first, 8);
    const stale = callback;
    state.currentTrack = second;
    stale();
    assert(started === null, 'Stale autoplay timer changed a different current song');
    state.currentTrack = first;
    scheduleAutomaticAdvance('fixture', first, 8);
    state.categorySettings.fixture.autoplay = false;
    callback();
    assert(started === null, 'Disabled autoplay still advanced');
    state.categorySettings.fixture.autoplay = true;
    state.customType = 'youtube';
    syncCurrentAutoplaySchedule();
    assert(delay === 8000, 'Rescheduled autoplay lost elapsed clip time');
    state.isPaused = true;
    delay = null;
    syncCurrentAutoplaySchedule();
    assert(delay === null, 'Paused autoplay scheduled an advance');

    state.isPaused = false;
    state.currentTrack = null;
    state.youtubeVolume = 0;
    startCategoryTrack = functions.start;
    schedulePlayedThreshold = () => {};
    playCustomSource = () => { state.customType = 'youtube'; return true; };
    rampPlaybackGain = () => { throw new Error('Starting a song unexpectedly ramped its volume'); };
    playbackGain.gain.setValueAtTime(0, audioContext.currentTime);
    startCategoryTrack('fixture', 0, first);
    assert(state.currentTrack === first && state.youtubeVolume === 100 && playbackGain.gain.value === 1,
      'Song did not start at normal volume');
    return { passed: true, fullClip: true, legacyFadeIgnored: true, directAdvance: true,
      staleTimer: true, autoplayOff: true, pause: true, elapsedTime: true, fullVolume: true };
  } finally {
    clearTrackPlaybackTimers();
    Object.assign(state, original);
    window.setTimeout = functions.timeout;
    startCategoryTrack = functions.start;
    renderBoard = functions.render;
    markCurrentTrackPlayed = functions.mark;
    playCustomSource = functions.custom;
    schedulePlayedThreshold = functions.threshold;
    rampPlaybackGain = functions.ramp;
    playbackGain.gain.cancelScheduledValues(audioContext.currentTime);
    playbackGain.gain.setValueAtTime(gain, audioContext.currentTime);
  }
}
