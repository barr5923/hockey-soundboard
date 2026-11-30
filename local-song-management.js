(() => {
  const dialog = document.getElementById('localSongManagement');
  const openButton = document.getElementById('localSongManagementOpen');
  const closeButton = document.getElementById('localSongManagementClose');
  const status = document.getElementById('localSongManagementStatus');
  const search = document.getElementById('localSongSearch');
  const filter = document.getElementById('localSongFilter');
  const libraryRows = document.getElementById('localSongLibraryRows');
  const categoryList = document.getElementById('localSongCategoryList');
  const uploadArea = document.getElementById('localSongUpload');
  const filesInput = document.getElementById('localSongFiles');
  const categoryName = document.getElementById('localSongCategoryName');
  const createButton = document.getElementById('localSongCategoryCreate');
  const updateTarget = document.getElementById('localSongUpdateTarget');
  const updateTemplate = document.getElementById('localSongUpdateTemplate');
  const updateButton = document.getElementById('localSongUpdateFromTemplate');
  const songsTab = document.getElementById('localSongsTab');
  const categoriesTab = document.getElementById('localCategoriesTab');
  const songsPanel = document.getElementById('localSongsPanel');
  const categoriesPanel = document.getElementById('localCategoriesPanel');
  const detailContent = document.getElementById('localSongDetailContent');
  const backButton = document.getElementById('localSongBack');
  const audio = document.getElementById('localSongAudio');
  const playButton = document.getElementById('localSongPlay');
  const seek = document.getElementById('localSongSeek');
  const position = document.getElementById('localSongPosition');
  const playerTitle = document.getElementById('localSongPlayerTitle');
  const seekTime = document.getElementById('localSongSeekTime');
  const seekGo = document.getElementById('localSongSeekGo');
  const seekBack = document.getElementById('localSongSeekBack');
  const seekForward = document.getElementById('localSongSeekForward');
  let songs = [];
  let categories = [];
  let selectedSong = null;
  const personalDrafts = new Map();
  let admin = false;
  let busy = false;

  function setBusy(value) {
    busy = value;
    songsPanel.inert = value;
    categoriesPanel.inert = value;
  }

  function say(message, error = false) {
    status.textContent = message;
    status.classList.toggle('error', error);
  }

  async function request(method, url, body) {
    const response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || `Request failed (${response.status}).`);
    return result;
  }

  function timecode(seconds) {
    const total = Math.max(0, Math.round((Number(seconds) || 0) * 1000));
    const minutes = Math.floor(total / 60000);
    const remainder = total % 60000;
    const fraction = remainder % 1000;
    return `${String(minutes).padStart(2, '0')}:${String(Math.floor(remainder / 1000)).padStart(2, '0')}`
      + (fraction ? `.${String(fraction).padStart(3, '0').replace(/0+$/, '')}` : '');
  }

  function parseTime(value) {
    const match = /^(\d+):([0-5]\d(?:\.\d{1,3})?)$/.exec(value.trim());
    if (!match) throw new Error('Use MM:SS or MM:SS.fff for start and stop times.');
    const result = Number(match[1]) * 60 + Number(match[2]);
    if (!Number.isFinite(result) || result > Number.MAX_SAFE_INTEGER / 1000) throw new Error('The time is too large.');
    return result;
  }

  function configureTimeInput(field) {
    field.inputMode = 'decimal';
    let initiallyEmpty = false;
    let edited = false;
    field.addEventListener('focus', () => {
      initiallyEmpty = !field.value;
      edited = false;
      if (initiallyEmpty) {
        field.value = '00:00';
        field.select();
      }
    });
    field.addEventListener('blur', () => {
      if (initiallyEmpty && !edited) field.value = '';
    });
    field.addEventListener('input', () => {
      edited = true;
      const raw = field.value.replace(',', '.');
      if (!/^\d*:?\d*(?:\.\d*)?$/.test(raw)) return;
      const cursor = field.selectionStart ?? raw.length;
      const dot = raw.indexOf('.');
      const whole = dot < 0 ? raw : raw.slice(0, dot);
      const digits = whole.replace(':', '').replace(/^0+(?=\d)/, '').padStart(4, '0');
      const formattedWhole = `${digits.slice(0, -2)}:${digits.slice(-2)}`;
      const fraction = dot < 0 ? '' : raw.slice(dot);
      field.value = formattedWhole + fraction;
      let nextCursor;
      if (dot >= 0 && cursor > dot) {
        nextCursor = formattedWhole.length + 1 + Math.min(cursor - dot - 1, fraction.length - 1);
      } else {
        const after = whole.slice(cursor).replace(/\D/g, '').length;
        const before = Math.max(0, digits.length - after);
        let count = 0;
        nextCursor = 0;
        while (nextCursor < formattedWhole.length && count < before) {
          if (/\d/.test(formattedWhole[nextCursor])) count += 1;
          nextCursor += 1;
        }
      }
      field.setSelectionRange(nextCursor, nextCursor);
    });
    field.addEventListener('beforeinput', (event) => {
      const cursor = field.selectionStart;
      if (cursor === null || cursor !== field.selectionEnd) return;
      const colon = field.value.indexOf(':');
      const backward = event.inputType === 'deleteContentBackward' && cursor === colon + 1 && colon > 0;
      const forward = event.inputType === 'deleteContentForward' && cursor === colon && colon >= 0;
      if (!backward && !forward) return;
      event.preventDefault();
      const index = backward ? colon - 1 : colon + 1;
      field.setRangeText('', index, index + 1, 'end');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  configureTimeInput(seekTime);

  function makeDraft(track) {
    const song = songs.find((entry) => entry.audioUrl === track.audioUrl);
    const end = Number(track.stopTime) || 0;
    const displayEnd = end ? timecode(end) : song && song.durationSeconds ? timecode(song.durationSeconds) : '';
    return {
      track: { ...track },
      name: track.name,
      start: timecode(track.startTime),
      originalStart: timecode(track.startTime),
      stop: displayEnd,
      automaticEnd: end === 0,
      originalStop: displayEnd
    };
  }

  function prepareCategory(category) {
    return { ...category, draft: category.tracks.map(makeDraft), dirty: false, expanded: false };
  }

  function isDirty() {
    return categories.some((category) => category.dirty)
      || songs.some((song) => song.draftName !== song.name)
      || [...personalDrafts.values()].some((entry) => entry.dirty);
  }

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(text, label) {
    const node = el('button', text, 'source-button');
    node.type = 'button';
    if (label) node.setAttribute('aria-label', label);
    return node;
  }

  function cell(row, value) {
    const node = el('td');
    if (value instanceof Node) node.append(value);
    else node.textContent = value;
    row.append(node);
    return node;
  }

  function input(value, label, maxLength, readonly = !admin) {
    const node = document.createElement('input');
    node.type = 'text';
    node.value = value;
    node.setAttribute('aria-label', label);
    if (maxLength) node.maxLength = maxLength;
    node.readOnly = readonly;
    return node;
  }

  function assignedCategories(song) {
    return categories.filter((category) => category.tracks.some((track) => track.audioUrl === song.audioUrl));
  }

  function updatePlayer() {
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
    seek.max = String(duration);
    seek.value = String(Math.min(duration, audio.currentTime || 0));
    seek.disabled = seekGo.disabled = seekBack.disabled = seekForward.disabled = !duration;
    position.textContent = `${timecode(audio.currentTime)} / ${duration ? timecode(duration) : '--:--'}`;
    playButton.textContent = audio.paused ? 'Play' : 'Pause';
  }

  function clearSelection() {
    selectedSong = null;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    playButton.disabled = true;
    playerTitle.textContent = 'Select a song to preview';
    dialog.classList.remove('show-song-details');
    updatePlayer();
  }

  function selectSong(song) {
    if (selectedSong?.id !== song.id) {
      audio.pause();
      selectedSong = song;
      audio.removeAttribute('src');
      if (song.available) audio.src = song.audioUrl;
      audio.load();
      seekTime.value = '';
    }
    playerTitle.textContent = song.name;
    playButton.disabled = !song.available;
    dialog.classList.add('show-song-details');
    updatePlayer();
    renderLibrary();
    renderDetails();
  }

  function setPosition(seconds) {
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) {
      say('Wait for the song duration before seeking.', true);
      return;
    }
    if (seconds < 0 || seconds > audio.duration) {
      say('Choose a position within the song.', true);
      return;
    }
    audio.currentTime = seconds;
    updatePlayer();
  }

  playButton.addEventListener('click', async () => {
    if (!audio.paused) {
      audio.pause();
      return;
    }
    try {
      if (typeof stopAllPlayback === 'function') stopAllPlayback();
      await audio.play();
    } catch (error) {
      if (error.name === 'AbortError' && audio.paused) return;
      say(`Could not preview this song: ${error.message}`, true);
    }
  });
  seek.addEventListener('input', () => setPosition(Number(seek.value)));
  seekGo.addEventListener('click', () => {
    try {
      setPosition(parseTime(seekTime.value));
    } catch (error) {
      say(error.message, true);
    }
  });
  seekBack.addEventListener('click', () => setPosition(Math.max(0, audio.currentTime - 0.1)));
  seekForward.addEventListener('click', () => setPosition(Math.min(audio.duration, audio.currentTime + 0.1)));
  ['loadedmetadata', 'durationchange', 'timeupdate', 'play', 'pause', 'ended'].forEach((event) => {
    audio.addEventListener(event, updatePlayer);
  });
  audio.addEventListener('error', () => {
    if (selectedSong?.available) say('Could not load this audio file for preview.', true);
    updatePlayer();
  });

  function showTab(tab) {
    const showingSongs = tab === songsTab;
    songsTab.setAttribute('aria-selected', String(showingSongs));
    categoriesTab.setAttribute('aria-selected', String(!showingSongs));
    songsTab.tabIndex = showingSongs ? 0 : -1;
    categoriesTab.tabIndex = showingSongs ? -1 : 0;
    songsTab.classList.toggle('secondary', !showingSongs);
    categoriesTab.classList.toggle('secondary', showingSongs);
    songsPanel.classList.toggle('hidden', !showingSongs);
    categoriesPanel.classList.toggle('hidden', showingSongs);
    if (showingSongs) renderDetails();
    else renderCategories();
  }
  songsTab.addEventListener('click', () => showTab(songsTab));
  categoriesTab.addEventListener('click', () => showTab(categoriesTab));
  [songsTab, categoriesTab].forEach((tab) => tab.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const target = event.key === 'Home' ? songsTab : event.key === 'End' ? categoriesTab
      : tab === songsTab ? categoriesTab : songsTab;
    showTab(target);
    target.focus();
  }));
  backButton.addEventListener('click', () => {
    dialog.classList.remove('show-song-details');
    search.focus();
  });

  function renderLibrary() {
    const query = search.value.trim().toLocaleLowerCase();
    const visible = songs.filter((song) => {
      const assigned = assignedCategories(song);
      return (filter.value !== 'unsorted' || assigned.length === 0)
        && `${song.draftName} ${assigned.map((category) => category.name).join(' ')}`
          .toLocaleLowerCase().includes(query);
    });
    document.getElementById('localSongCount').textContent =
      `${visible.length} of ${songs.length} songs`;
    libraryRows.replaceChildren();
    visible.forEach((song) => {
      const row = button(song.draftName, `Select ${song.draftName}`);
      row.className = 'local-song-list-item';
      row.setAttribute('aria-pressed', String(selectedSong?.id === song.id));
      row.addEventListener('click', () => selectSong(song));
      if (admin) {
        row.draggable = true;
        row.title = 'Select this song or drag it to a category template.';
        row.addEventListener('dragstart', (event) => {
          event.dataTransfer.setData('application/x-soundboard-song', song.id);
          event.dataTransfer.effectAllowed = 'copy';
        });
      }
      if (!song.available) row.append(el('span', 'File unavailable', 'local-song-warning'));
      libraryRows.append(row);
    });
    if (!visible.length) libraryRows.append(el('p', 'No songs match this filter.'));
  }

  function renderDetails() {
    detailContent.replaceChildren();
    const song = selectedSong;
    if (!song) {
      detailContent.append(el('p', 'Select a song to see its categories and timings.'));
      return;
    }
    detailContent.append(el('h3', song.name));
    const nameLabel = el('label', undefined, 'local-song-detail-field');
    nameLabel.append(el('span', 'Library name'));
    const name = input(song.draftName, `Library name for ${song.name}`, 160);
    nameLabel.append(name);
    detailContent.append(nameLabel);
    if (admin) {
      const save = button('Save', `Save library details for ${song.name}`);
      save.disabled = busy || song.draftName === song.name;
      name.addEventListener('input', () => {
        song.draftName = name.value;
        save.disabled = busy || song.draftName === song.name;
      });
      const actions = el('div', undefined, 'local-song-detail-actions');
      actions.append(save);
        save.addEventListener('click', async () => {
          if (busy) return;
          const nameChanged = song.draftName.trim() !== song.name;
          if (nameChanged && categories.some((category) => category.dirty)) {
            return say('Save or discard category changes before renaming a library song.', true);
          }
          setBusy(true);
          save.disabled = true;
          try {
            const result = await request('PUT', '/api/admin/local-song', {
              id: song.id, name: song.draftName, previousName: song.name
            });
            song.name = song.draftName = result.name;
            song.nameVersion = result.nameVersion;
            if (nameChanged) {
              const updates = new Map(result.updatedCategories.map((entry) => [entry.id, entry]));
              categories.forEach((category) => {
                category.tracks.forEach((track) => {
                  if (track.audioUrl === song.audioUrl) {
                    track.name = result.name;
                    track.sharedAudioNameVersion = result.nameVersion;
                  }
                });
                category.draft.forEach((draft) => {
                  if (draft.track.audioUrl === song.audioUrl) {
                    draft.track.name = result.name;
                    draft.track.sharedAudioNameVersion = result.nameVersion;
                    draft.name = result.name;
                  }
                });
                const update = updates.get(category.id);
                if (update && category.updated === update.previousUpdated) category.updated = update.updated;
              });
              document.dispatchEvent(new CustomEvent('shared-audio-renamed', {
                detail: { id: song.id, name: result.name, version: result.nameVersion }
              }));
            }
            playerTitle.textContent = song.name;
            say('Song name updated in the library and playlists.');
            document.dispatchEvent(new Event('managed-playlists-changed'));
          } catch (error) {
            say(error.message, true);
          } finally {
            setBusy(false);
            renderLibrary();
            renderCategories();
            renderDetails();
          }
        });
        const remove = button('Delete', `Delete ${song.name} from the shared library`);
        actions.append(remove);
        remove.addEventListener('click', async () => {
          if (busy) return;
          if (isDirty()) return say('Save or discard your edits before deleting a song.', true);
          if (!confirm(`Permanently delete "${song.name}" from the shared library? This cannot be undone.`)) return;
          setBusy(true);
          try {
            const result = await request('POST', '/api/admin/local-song/delete', { id: song.id });
            songs = songs.filter((entry) => entry.id !== song.id);
            clearSelection();
            say(result.warning || 'Song deleted from the shared library.', Boolean(result.warning));
            document.dispatchEvent(new Event('managed-playlists-changed'));
          } catch (error) {
            say(error.message, true);
          } finally {
            setBusy(false);
            renderLibrary();
            renderCategories();
            renderDetails();
          }
        });
      detailContent.append(actions);
    }
    const assignments = categories.flatMap((category) => category.draft
      .filter((draft) => draft.track.audioUrl === song.audioUrl)
      .map((draft) => ({ category, draft, editable: admin })));
    if (typeof state !== 'undefined') {
      Object.entries(state.playlists).forEach(([key, tracks]) => tracks.forEach((track, index) => {
        if (track.audioUrl !== song.audioUrl) return;
        const id = `${key}:${index}`;
        let entry = personalDrafts.get(id);
        if (!entry || (!entry.dirty && entry.original !== track)) {
          entry = { key, index, original: track, draft: makeDraft(track), dirty: false };
          personalDrafts.set(id, entry);
        }
        assignments.push({ category: entry, draft: entry.draft, editable: true, personal: true });
      }));
    }
    detailContent.append(el('h4', 'Category timings'));
    if (!assignments.length) detailContent.append(el('p', 'This song is not in a category template.'));
    assignments.forEach(({ category, draft, editable, personal }) => {
      const categoryName = personal ? `${formatCategoryTitle(category.key)} (My board)` : `${category.name} (Template)`;
      const section = el('section', undefined, 'local-song-assignment');
      section.append(el('h4', categoryName));
      const fields = el('div', undefined, 'local-song-timing-fields');
      let saveCategoryButton;
      let discardButton;
      for (const [key, label] of [['start', 'Start'], ['stop', 'Stop']]) {
        const wrapper = el('label', undefined, 'local-song-detail-field');
        wrapper.append(el('span', label));
        const field = input(draft[key], `${label} for ${song.name} in ${categoryName}`, 20, !editable);
        if (editable) configureTimeInput(field);
        if (key === 'stop' && draft.automaticEnd) field.title = 'End of file; changing this value sets an explicit stop time.';
        field.addEventListener('input', () => {
          draft[key] = field.value;
          category.dirty = true;
          if (saveCategoryButton) saveCategoryButton.disabled = false;
          if (discardButton) discardButton.disabled = false;
        });
        wrapper.append(field);
        fields.append(wrapper);
        if (editable) {
          const set = button(`Set ${label.toLowerCase()} to position`, `Set ${label.toLowerCase()} for ${categoryName} to preview position`);
          set.disabled = !song.available;
          set.addEventListener('click', () => {
            field.value = timecode(audio.currentTime);
            field.dispatchEvent(new Event('input'));
          });
          fields.append(set);
        }
      }
      section.append(fields);
      if (editable) {
        saveCategoryButton = button('Save category', `Save ${categoryName}`);
        discardButton = button('Discard', `Discard changes to ${categoryName}`);
        saveCategoryButton.disabled = discardButton.disabled = !category.dirty || busy;
        saveCategoryButton.addEventListener('click', () => personal ? savePersonalCategory(category) : saveCategory(category));
        discardButton.addEventListener('click', () => {
          if (personal) {
            personalDrafts.delete(`${category.key}:${category.index}`);
            renderDetails();
            say('Board timing changes discarded.');
          } else discardCategory(category);
        });
        section.append(saveCategoryButton, discardButton);
      }
      detailContent.append(section);
    });
    if (admin) {
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Category to add selected song to');
      select.add(new Option('Choose a category', ''));
      categories.forEach((category) => {
        const option = new Option(category.name, String(category.id));
        option.disabled = category.draft.some((entry) => entry.track.audioUrl === song.audioUrl);
        select.add(option);
      });
      const add = button('Add to category');
      add.addEventListener('click', () => {
        const category = categories.find((entry) => String(entry.id) === select.value);
        if (!category) return say('Choose a category first.', true);
        addSong(category, song.id);
      });
      const controls = el('div', undefined, 'local-song-detail-actions');
      controls.append(select, add);
      detailContent.append(controls);
    }
  }

  function addSong(category, songId) {
    const song = songs.find((entry) => entry.id === songId);
    if (!song || !song.available) {
      say('That audio file is not available.', true);
      return;
    }
    if (category.draft.some((entry) => entry.track.audioUrl === song.audioUrl)) {
      say('That song is already in this category.', true);
      return;
    }
    category.draft.push(makeDraft({
      name: song.name, mood: 'custom',
      startTime: 0, stopTime: 0, durationSeconds: 0,
      audioUrl: song.audioUrl, repeatable: false, sharedAudioNameVersion: song.nameVersion || undefined
    }));
    category.dirty = true;
    category.expanded = true;
    renderCategories();
    renderDetails();
    say(`Added to ${category.name} as a draft. Save the category to publish it.`);
  }

  function categoryPayload(category) {
    return category.draft.map((draft) => {
      const { start, stop } = draftTimes(draft);
      if (!draft.name.trim()) throw new Error('Each song needs a name.');
      return {
        ...draft.track, name: draft.name,
        startTime: start, stopTime: stop
      };
    });
  }

  function draftTimes(draft) {
    const start = draft.start === draft.originalStart ? Number(draft.track.startTime) || 0 : parseTime(draft.start);
    const stop = draft.stop === draft.originalStop ? Number(draft.track.stopTime) || 0 : parseTime(draft.stop);
    if (stop && stop <= start) throw new Error('Stop must be later than start.');
    return { start, stop };
  }

  function savePersonalCategory(entry) {
    const track = state.playlists[entry.key]?.[entry.index];
    if (track !== entry.original || track.startTime !== entry.draft.track.startTime
      || track.stopTime !== entry.draft.track.stopTime) {
      say('This board entry changed elsewhere. Discard the draft and reopen it before editing.', true);
      return;
    }
    let times;
    try {
      times = draftTimes(entry.draft);
    } catch (error) {
      say(error.message, true);
      return;
    }
    const previousStart = track.startTime;
    const previousStop = track.stopTime;
    track.startTime = times.start;
    track.stopTime = times.stop;
    try {
      savePlaylists();
    } catch (error) {
      track.startTime = previousStart;
      track.stopTime = previousStop;
      console.error('Could not save board timings.', error);
      say('Could not save board timings. Check browser storage and try again.', true);
      return;
    }
    personalDrafts.delete(`${entry.key}:${entry.index}`);
    renderBoard();
    renderDetails();
    say('Board timing saved. Shared templates were not changed.');
  }

  function discardCategory(category) {
    category.draft = category.tracks.map(makeDraft);
    category.dirty = false;
    renderCategories();
    renderDetails();
    say('Category changes discarded.');
  }

  async function saveCategory(category) {
    if (busy) return;
    let tracks;
    try {
      tracks = categoryPayload(category);
    } catch (error) {
      say(error.message, true);
      return;
    }
    setBusy(true);
    try {
      const result = await request('PUT', '/api/admin/local-categories', {
        id: category.id, updated: category.updated, tracks
      });
      category.tracks = result.tracks;
      category.updated = result.updated;
      category.draft = result.tracks.map(makeDraft);
      category.dirty = false;
      say(`${category.name} saved. Existing personal boards were not changed.`);
      document.dispatchEvent(new Event('managed-playlists-changed'));
    } catch (error) {
      say(error.message, true);
    } finally {
      setBusy(false);
      renderLibrary();
      renderCategories();
      renderDetails();
    }
  }

  function renderCategories() {
    const targetValue = updateTarget.value;
    const templateValue = updateTemplate.value;
    updateTarget.replaceChildren(new Option('Choose my category', ''));
    Object.keys(state.playlists).filter((key) => key !== 'built-in-sounds').forEach((key) => {
      updateTarget.add(new Option(formatCategoryTitle(key), key));
    });
    updateTarget.value = targetValue;
    if (updateTarget.selectedIndex < 0) updateTarget.value = '';
    updateTemplate.replaceChildren(new Option('Choose a template', ''));
    categories.forEach((category) => updateTemplate.add(new Option(category.name, String(category.id))));
    updateTemplate.value = templateValue;
    if (updateTemplate.selectedIndex < 0) updateTemplate.value = '';
    categoryList.replaceChildren();
    categories.forEach((category) => {
      const section = el('details', undefined, 'local-song-category');
      section.open = category.expanded;
      section.addEventListener('toggle', () => { category.expanded = section.open; });
      const heading = el('summary', `${category.name} (${category.draft.length})${category.dirty ? ' — unsaved' : ''}`);
      section.append(heading);
      if (admin) {
        section.addEventListener('dragover', (event) => {
          if (Array.from(event.dataTransfer.types).includes('application/x-soundboard-song')) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }
        });
        section.addEventListener('drop', (event) => {
          const songId = event.dataTransfer.getData('application/x-soundboard-song');
          if (songId) {
            event.preventDefault();
            addSong(category, songId);
          }
        });
        const controls = el('div', undefined, 'local-song-category-controls');
        const select = document.createElement('select');
        select.setAttribute('aria-label', `Song to add to ${category.name}`);
        select.add(new Option('Choose a song', ''));
        songs.forEach((song) => {
          const option = new Option(song.name, song.id);
          option.disabled = !song.available || category.draft.some((entry) => entry.track.audioUrl === song.audioUrl);
          select.add(option);
        });
        const add = button('Add song', `Add selected song to ${category.name}`);
        add.addEventListener('click', () => {
          if (!select.value) return say('Choose an available song first.', true);
          addSong(category, select.value);
        });
        const save = button('Save category', `Save ${category.name}`);
        save.disabled = !category.dirty || busy;
        const discard = button('Discard changes', `Discard changes to ${category.name}`);
        discard.disabled = !category.dirty || busy;
        discard.addEventListener('click', () => discardCategory(category));
        save.addEventListener('click', () => saveCategory(category));
        controls.append(window.SongPicker.create(select, `Search songs to add to ${category.name}`), add, save, discard);
        section.append(controls);
      }
      const wrap = el('div', undefined, 'local-song-table-wrap');
      const table = el('table', undefined, 'local-song-table');
      const thead = document.createElement('thead');
      const header = document.createElement('tr');
      ['Name', 'Category', 'Start', 'Stop', 'Actions'].forEach((label) => header.append(el('th', label)));
      thead.append(header);
      const tbody = document.createElement('tbody');
      category.draft.forEach((draft, index) => {
        const row = document.createElement('tr');
        const markDirty = () => {
          category.dirty = true;
          heading.textContent = `${category.name} (${category.draft.length}) — unsaved`;
          const save = section.querySelector('.local-song-category-controls button:nth-of-type(2)');
          const discard = section.querySelector('.local-song-category-controls button:nth-of-type(3)');
          if (save) save.disabled = false;
          if (discard) discard.disabled = false;
        };
        [
          ['name', 160, 'Name'],
          ['start', 16, 'Start'], ['stop', 16, 'Stop']
        ].forEach(([key, maxLength, label], fieldIndex) => {
          if (fieldIndex === 1) cell(row, category.name);
          const field = input(draft[key], `${label} for ${draft.name} in ${category.name}`, maxLength);
          if (admin && key !== 'name') configureTimeInput(field);
          if (key === 'stop' && draft.automaticEnd) {
            field.placeholder = 'Unknown';
            field.title = 'End of file; changing this value sets an explicit stop time.';
          }
          field.addEventListener('input', () => { draft[key] = field.value; markDirty(); });
          cell(row, field);
        });
        const actions = cell(row, '');
        if (admin) {
          const remove = button('Remove', `Remove ${draft.name} from ${category.name}`);
          remove.addEventListener('click', () => {
            category.draft.splice(index, 1);
            category.dirty = true;
            renderCategories();
            renderDetails();
            say('Song removed from the draft. Save the category to publish the change.');
          });
          actions.append(remove);
        }
        tbody.append(row);
      });
      table.append(thead, tbody);
      wrap.append(table);
      section.append(wrap);
      categoryList.append(section);
    });
    if (!categories.length) categoryList.append(el('p', 'No category templates yet.'));
  }

  async function load(preserveExpanded = false) {
    const expanded = new Set(categories.filter((category) => category.expanded).map((category) => category.id));
    const data = await request('GET', '/api/local-song-management');
    const selectedId = selectedSong?.id;
    songs = data.songs.map((song) => ({ ...song, draftName: song.name }));
    categories = data.categories.map(prepareCategory);
    selectedSong = songs.find((song) => song.id === selectedId) || null;
    if (preserveExpanded) categories.forEach((category) => { category.expanded = expanded.has(category.id); });
    else if (categories.length) categories[0].expanded = true;
    renderLibrary();
    renderCategories();
    renderDetails();
  }

  function upload(file, index, total) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/shared-audio?name=${encodeURIComponent(file.name)}`);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.upload.onprogress = (event) => {
        const progress = event.lengthComputable ? ` (${Math.round(event.loaded / event.total * 100)}%)` : '';
        say(`Uploading ${index} of ${total}: ${file.name}${progress}`);
      };
      xhr.onerror = () => reject(new Error(`Network error uploading ${file.name}.`));
      xhr.onload = () => {
        let result;
        try { result = JSON.parse(xhr.responseText); }
        catch { reject(new Error(`Invalid server response uploading ${file.name}.`)); return; }
        if (xhr.status < 200 || xhr.status >= 300) reject(new Error(`${file.name}: ${result.error || `HTTP ${xhr.status}`}`));
        else resolve(result);
      };
      xhr.send(file);
    });
  }

  async function uploadFiles(fileList) {
    const files = Array.from(fileList);
    if (!files.length || busy || !admin) return;
    if (isDirty()) {
      say('Save or discard your edits before uploading files.', true);
      return;
    }
    setBusy(true);
    filesInput.disabled = true;
    let completed = 0;
    try {
      for (const file of files) {
        await upload(file, completed + 1, files.length);
        completed += 1;
      }
      await load();
      say(`Uploaded ${completed} ${completed === 1 ? 'song' : 'songs'}. New songs are in To Sort.`);
    } catch (error) {
      try {
        await load();
        say(`${error.message} ${completed} of ${files.length} files uploaded.`, true);
      } catch (reloadError) {
        say(`${error.message} ${completed} files uploaded; could not refresh: ${reloadError.message}`, true);
      }
    } finally {
      filesInput.value = '';
      filesInput.disabled = false;
      setBusy(false);
      if (completed) document.dispatchEvent(new Event('managed-playlists-changed'));
    }
  }

  openButton.addEventListener('click', async () => {
    if (busy) return;
    document.getElementById('sideMenuList').classList.add('hidden');
    document.querySelector('.side-menu-toggle').setAttribute('aria-expanded', 'false');
    dialog.classList.remove('hidden');
    showTab(songsTab);
    clearSelection();
    closeButton.focus();
    admin = Boolean(window.SOUNDBOARD_USER && window.SOUNDBOARD_USER.isAdmin);
    uploadArea.classList.toggle('hidden', !admin);
    document.getElementById('localSongCreateCategory').classList.toggle('hidden', !admin);
    say('Loading shared songs and category templates...');
    songs = [];
    categories = [];
    personalDrafts.clear();
    renderLibrary();
    renderCategories();
    setBusy(true);
    try {
      await load();
      say(admin ? 'Select a song to preview and edit its category timings.' : 'You can edit your board timings and update your categories from templates. Shared templates are read-only.');
    } catch (error) {
      say(`${error.message} Local Song Management requires a connection.`, true);
    } finally {
      setBusy(false);
    }
  });
  closeButton.addEventListener('click', () => {
    if (busy) return say('Please wait for the current operation to finish.', true);
    if (isDirty() && !confirm('Discard unsaved Local Song Management changes?')) return;
    clearSelection();
    dialog.classList.add('hidden');
    document.querySelector('.side-menu-toggle').focus();
  });
  search.addEventListener('input', renderLibrary);
  filter.addEventListener('change', renderLibrary);
  updateButton.addEventListener('click', async () => {
    if (busy) return;
    const key = updateTarget.value;
    const templateId = updateTemplate.value;
    const target = state.playlists[key];
    if (!key || !templateId || !Array.isArray(target)) {
      return say('Choose your category and a template first.', true);
    }
    if (isDirty()) return say('Save or discard your edits before updating from a template.', true);
    setBusy(true);
    try {
      const data = await request('GET', '/api/local-song-management');
      const template = data.categories.find((category) => String(category.id) === templateId);
      if (!template) throw new Error('That template no longer exists. Reopen Local Song Management to refresh.');
      if (state.playlists[key] !== target) throw new Error('Your category changed. Choose it again and retry.');
      if (template.tracks.some((track) => !track.audioUrl)) {
        throw new Error('A template song has no shared audio source. No songs were added.');
      }
      const existing = new Set(target.map((track) => track.audioUrl).filter(Boolean));
      const additions = [];
      template.tracks.forEach((track) => {
        if (!existing.has(track.audioUrl)) {
          existing.add(track.audioUrl);
          additions.push({ ...track, played: false });
        }
      });
      if (!additions.length) return say('Your category already has all songs from that template.');
      target.push(...additions);
      try {
        savePlaylists();
      } catch (error) {
        target.splice(target.length - additions.length, additions.length);
        console.error('Could not update board from template.', error);
        throw new Error('Could not save your category. Check browser storage and try again.');
      }
      renderBoard();
      renderDetails();
      say(`Added ${additions.length} ${additions.length === 1 ? 'song' : 'songs'} to ${formatCategoryTitle(key)} from ${template.name}.`);
    } catch (error) {
      say(error.message, true);
    } finally {
      setBusy(false);
    }
  });
  filesInput.addEventListener('change', () => uploadFiles(filesInput.files));
  uploadArea.addEventListener('dragover', (event) => {
    if (Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault();
  });
  uploadArea.addEventListener('drop', (event) => {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    uploadFiles(event.dataTransfer.files);
  });
  createButton.addEventListener('click', async () => {
    if (busy) return;
    setBusy(true);
    createButton.disabled = true;
    try {
      const category = prepareCategory(await request('POST', '/api/admin/local-categories', { name: categoryName.value }));
      category.expanded = true;
      categories.push(category);
      categories.sort((a, b) => a.name.localeCompare(b.name));
      categoryName.value = '';
      renderCategories();
      say(`${category.name} created.`);
      document.dispatchEvent(new Event('managed-playlists-changed'));
    } catch (error) {
      say(error.message, true);
    } finally {
      setBusy(false);
      createButton.disabled = false;
      renderCategories();
    }
  });
  document.addEventListener('shared-audio-names-refreshed', async (event) => {
    if (dialog.classList.contains('hidden') || busy) return;
    const changed = event.detail.some((rename) => {
      const song = songs.find((entry) => entry.id === rename.id);
      return song && rename.version > (song.nameVersion || 0);
    });
    if (changed && isDirty()) {
      say('Shared song names changed elsewhere. Reopen Local Song Management to refresh; unsaved category edits may conflict.', true);
    } else if (changed) {
      setBusy(true);
      try {
        await load(true);
        say('Shared song names refreshed.');
      } catch (error) {
        say(`Could not refresh shared song names: ${error.message}`, true);
      } finally {
        setBusy(false);
      }
    }
  });
})();
