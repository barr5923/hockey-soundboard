async function runLocalSongManagementTests() {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const originalFetch = window.fetch;
  const originalUser = window.SOUNDBOARD_USER;
  const originalPlaylists = localStorage.getItem(STORAGE_KEY);
  const song = { id: 'song-1', name: 'Preview fixture', audioUrl: '/sounds/among-us-drip-theme.mp3', available: true, durationSeconds: 20, nameVersion: 0 };
  const track = { name: song.name, audioUrl: song.audioUrl, startTime: 0.125, stopTime: 0.75, durationSeconds: 2 };
  const categories = [
    { id: 1, name: 'Goals', tracks: [{ ...track }], updated: 1 },
    { id: 2, name: 'Warmup', tracks: [{ ...track, startTime: 0, stopTime: 0 }], updated: 2 }
  ];
  let savedPayload;
  let failLoad = false;
  state.playlists['manager-test'] = [{ ...track }];
  window.SOUNDBOARD_USER = { isAdmin: true };
  window.fetch = async (url, options) => {
    if (url === '/api/local-song-management') {
      if (failLoad) return new Response(JSON.stringify({ error: 'Connection failed' }), { status: 503 });
      return new Response(JSON.stringify({ songs: [song], categories }), { status: 200 });
    }
    if (url === '/api/admin/local-categories') {
      savedPayload = JSON.parse(options.body);
      const category = categories.find((entry) => entry.id === savedPayload.id);
      category.tracks = savedPayload.tracks;
      category.updated += 1;
      return new Response(JSON.stringify({ tracks: category.tracks, updated: category.updated }), { status: 200 });
    }
    return originalFetch(url, options);
  };
  const wait = async (condition, message) => {
    const deadline = Date.now() + 5000;
    while (!condition()) {
      if (Date.now() > deadline) throw new Error(message);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  };
  const byId = (id) => document.getElementById(id);
  const clickText = (root, text) => {
    const button = [...root.querySelectorAll('button')].find((item) => item.textContent === text);
    assert(button, 'Missing button: ' + text);
    button.click();
  };
  const typeTime = (field, text) => {
    field.focus();
    field.select();
    for (const character of text) {
      assert(document.execCommand('insertText', false, character), 'Could not type time fixture');
      assert(field.value.includes(':'), 'The time separator disappeared while typing');
    }
  };
  try {
    byId('localSongManagementOpen').click();
    await wait(() => byId('localSongLibraryRows').querySelector('button'), 'Songs did not load');
    const dialog = byId('localSongManagement');
    const library = dialog.querySelector('.local-song-library');
    const details = byId('localSongDetails');
    if (innerWidth <= 800) assert(getComputedStyle(details).display === 'none', 'Small screen did not start on song list');
    byId('localSongLibraryRows').querySelector('button').click();
    if (innerWidth <= 800) {
      assert(getComputedStyle(library).display === 'none' && getComputedStyle(details).display !== 'none',
        'Small screen did not switch to song details');
      byId('localSongBack').click();
      assert(getComputedStyle(library).display !== 'none', 'Back did not restore song list');
      byId('localSongLibraryRows').querySelector('button').click();
    } else {
      assert(getComputedStyle(library).display !== 'none' && getComputedStyle(details).display !== 'none',
        'Large screen did not show both columns');
    }
    assert(details.querySelectorAll('.local-song-assignment').length === 3, 'Template or personal-board categories missing');
    const audio = byId('localSongAudio');
    await wait(() => Number.isFinite(audio.duration) && audio.duration > 0.3, 'Preview metadata did not load');
    byId('localSongPlay').click();
    await wait(() => !audio.paused && audio.currentTime > 0.05, 'Preview did not play');
    byId('localSongPlay').click();
    await wait(() => audio.paused, 'Preview did not pause');
    const seekTime = byId('localSongSeekTime');
    typeTime(seekTime, '123');
    assert(seekTime.value === '01:23', 'Digits did not automatically form minutes and seconds: ' + seekTime.value);
    assert(document.execCommand('insertText', false, ','), 'Could not type decimal separator');
    assert(document.execCommand('insertText', false, '4'), 'Could not type fractional digit');
    assert(seekTime.value === '01:23.4', 'Fractional typing or decimal-comma normalization failed');
    seekTime.value = '01:23';
    seekTime.setSelectionRange(3, 3);
    seekTime.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'deleteContentBackward' }));
    assert(seekTime.value === '00:23', 'Backspace at the colon did not delete the preceding digit');
    byId('localSongSeekTime').value = '00:00.234';
    byId('localSongSeekGo').click();
    await wait(() => Math.abs(audio.currentTime - 0.234) < 0.01, 'Subsecond seeking failed');
    const goals = details.querySelector('.local-song-assignment');
    clickText(goals, 'Set start to position');
    const inputs = goals.querySelectorAll('input');
    assert(inputs[0].value === '00:00.234', 'Preview position did not populate start');
    typeTime(inputs[0], '000234');
    assert(inputs[0].value === '02:34', 'Category timing did not add its colon automatically');
    inputs[0].value = '00:00.234';
    inputs[0].dispatchEvent(new Event('input'));
    byId('localCategoriesTab').click();
    byId('localSongUpdateTarget').value = 'manager-test';
    byId('localSongUpdateTemplate').value = '1';
    byId('localSongUpdateFromTemplate').click();
    assert(byId('localSongManagementStatus').textContent.includes('Save or discard'),
      'Updating from a template did not protect unsaved drafts');
    const templateTime = byId('localSongCategoryList').querySelector('.local-song-table input[aria-label^="Start"]');
    typeTime(templateTime, '123');
    assert(templateTime.value === '01:23', 'Template timing did not add its colon automatically');
    templateTime.value = '00:00.234';
    templateTime.dispatchEvent(new Event('input'));
    byId('localSongsTab').click();
    assert(details.querySelector('.local-song-assignment input').value === '00:00.234',
      'Switching tabs lost a draft');
    clickText(details.querySelector('.local-song-assignment'), 'Save category');
    await wait(() => savedPayload && byId('localSongManagementStatus').textContent.includes('saved.'), 'Category was not saved');
    assert(savedPayload.tracks[0].startTime === 0.234 && savedPayload.tracks[0].stopTime === 0.75,
      'Fractional timing was not preserved on save');
    let first = details.querySelector('.local-song-assignment');
    first.querySelector('input').value = '00:01.5';
    first.querySelector('input').dispatchEvent(new Event('input'));
    savedPayload = null;
    clickText(first, 'Save category');
    assert(!savedPayload && byId('localSongManagementStatus').textContent.includes('Stop must be later'),
      'Invalid timing was not rejected');
    clickText(first, 'Discard');
    const second = details.querySelectorAll('.local-song-assignment')[1];
    second.querySelector('input').value = '00:00.1';
    second.querySelector('input').dispatchEvent(new Event('input'));
    savedPayload = null;
    clickText(second, 'Save category');
    await wait(() => savedPayload && byId('localSongManagementStatus').textContent.startsWith('Warmup saved.'), 'Automatic-end category was not saved');
    assert(savedPayload.tracks[0].stopTime === 0 && savedPayload.tracks[0].startTime === 0.1, 'Automatic end was changed');
    const personal = details.querySelectorAll('.local-song-assignment')[2];
    assert(personal.textContent.includes('My board'), 'Personal category was not distinguished from templates');
    personal.querySelector('input').value = '00:00.345';
    personal.querySelector('input').dispatchEvent(new Event('input'));
    clickText(personal, 'Save category');
    assert(state.playlists['manager-test'][0].startTime === 0.345 && categories[0].tracks[0].startTime === 0.234,
      'Personal board timing was not saved independently');
    byId('localSongManagementClose').click();
    assert(dialog.classList.contains('hidden') && audio.paused && !audio.getAttribute('src'),
      'Closing manager did not stop preview');
    window.SOUNDBOARD_USER = { isAdmin: false };
    byId('localSongManagementOpen').click();
    await wait(() => byId('localSongLibraryRows').querySelector('button'), 'Read-only songs did not load');
    byId('localSongLibraryRows').querySelector('button').click();
    const readonlyAssignments = details.querySelectorAll('.local-song-assignment');
    assert(readonlyAssignments[0].querySelector('input').readOnly
      && !readonlyAssignments[2].querySelector('input').readOnly,
      'Non-admin template and personal-board permissions are incorrect');
    byId('localCategoriesTab').click();
    byId('localSongUpdateTarget').value = 'manager-test';
    byId('localSongUpdateTemplate').value = '1';
    const newTrack = { name: 'New song', audioUrl: '/api/shared-audio/new-song', startTime: 1.125, stopTime: 2.5, played: true };
    categories[0].tracks.push(newTrack, { ...newTrack, name: 'Duplicate' });
    const original = state.playlists['manager-test'][0];
    original.name = 'My renamed song';
    original.played = true;
    byId('localSongUpdateFromTemplate').click();
    await wait(() => byId('localSongManagementStatus').textContent.startsWith('Added 1 song'), 'Non-admin update did not add the latest template song');
    assert(state.playlists['manager-test'].length === 2 && state.playlists['manager-test'][0] === original
      && original.name === 'My renamed song' && original.startTime === 0.345 && original.played,
      'Update changed an existing personal song');
    assert(state.playlists['manager-test'][1].startTime === 1.125 && state.playlists['manager-test'][1].stopTime === 2.5
      && !state.playlists['manager-test'][1].played, 'Added song lost template timing or inherited played state');
    assert(JSON.parse(localStorage.getItem(STORAGE_KEY))['manager-test'].length === 2,
      'Updated category was not persisted');
    byId('localSongUpdateFromTemplate').click();
    await wait(() => byId('localSongManagementStatus').textContent.includes('already has all songs'), 'Repeated update did not report no changes');
    assert(state.playlists['manager-test'].length === 2, 'Repeated update created duplicates');
    failLoad = true;
    byId('localSongUpdateFromTemplate').click();
    await wait(() => byId('localSongManagementStatus').textContent.includes('Connection failed'), 'Update did not report a fetch failure');
    assert(state.playlists['manager-test'].length === 2, 'Failed update changed the board');
    failLoad = false;
    categories[0].tracks.push({ ...newTrack, audioUrl: '/api/shared-audio/another-song' });
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function () { throw new Error('Storage unavailable'); };
    try {
      byId('localSongUpdateFromTemplate').click();
      await wait(() => byId('localSongManagementStatus').textContent.includes('Could not save your category'), 'Storage failure was not reported');
      assert(state.playlists['manager-test'].length === 2, 'Failed save did not roll back additions');
    } finally {
      Storage.prototype.setItem = originalSetItem;
    }
    byId('localSongManagementClose').click();
    assert(!document.getElementById('musicDescriptionOverride') && !document.getElementById('editSongDescription')
      && !document.querySelector('.track-description'), 'Song descriptions remain visible');
    return { passed: true };
  } finally {
    window.fetch = originalFetch;
    window.SOUNDBOARD_USER = originalUser;
    delete state.playlists['manager-test'];
    if (originalPlaylists === null) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, originalPlaylists);
    renderBoard();
    byId('localSongAudio').pause();
    byId('localSongManagement').classList.add('hidden');
  }
}
