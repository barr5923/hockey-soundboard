(function () {
  const STORAGE_KEY = 'hockey-soundboard-score-sheet-v1';
  const HISTORY_KEY = 'hockey-soundboard-score-sheet-history-v1';
  const SHEET_WIDTH = 800;
  const SHEET_HEIGHT = 1040;
  const EDITOR_HEIGHT = 830;
  const fields = [];
  const sections = [];
  const metadata = [];
  let savedValues = {};
  let undoSnapshot = null;
  let undoGoalies = null;
  let undoTimeline = null;
  let undoFeedback = '';
  let previousUndo = null;
  let history = [];
  let activeGoalies = { visitor: '', home: '' };
  let plays = [];
  let initialGoalies = {};
  let gameClock = { remaining: 900000, startedAt: null };
  let loadError = null;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  }

  const dialog = el('div', 'song-editor score-sheet-editor hidden');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'scoreSheetHeading');
  const card = el('div', 'score-sheet-card');
  const toolbar = el('div', 'score-sheet-toolbar');
  const heading = el('h3', '', 'Game Score Sheet');
  heading.id = 'scoreSheetHeading';
  const actions = el('div', 'score-sheet-actions');
  const saveGame = el('button', 'source-button secondary', 'Save Game & Start New');
  saveGame.type = 'button';
  const loadRoster = el('button', 'source-button secondary', 'Load Home Roster');
  loadRoster.type = 'button';
  loadRoster.hidden = true;
  const download = el('button', 'source-button', 'Download PDF');
  download.type = 'button';
  const reset = el('button', 'source-button secondary', 'Reset Score Sheet');
  reset.type = 'button';
  const close = el('button', 'source-button ghost', 'Close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close score sheet');
  actions.append(download, loadRoster, saveGame, reset);
  const status = el('p', 'score-sheet-status');
  status.setAttribute('role', 'status');
  const hint = el('p', 'score-sheet-hint', 'Fill in the blank sheet below. Entries save on this browser. Download PDF exports the completed sheet; typed sign-offs are not digital signatures.');
  const zoomControls = el('div', 'score-sheet-zoom-controls');
  const zoomOut = el('button', 'source-button secondary', '−');
  const zoomIn = el('button', 'source-button secondary', '+');
  zoomOut.type = zoomIn.type = 'button';
  zoomOut.setAttribute('aria-label', 'Zoom out score sheet');
  zoomIn.setAttribute('aria-label', 'Zoom in score sheet');
  const zoomLevel = el('output', '', '100%');
  zoomControls.append(zoomOut, zoomLevel, zoomIn);
  const workspace = el('div', 'score-sheet-workspace');
  const quickControls = el('aside', 'score-sheet-quick-controls');
  quickControls.setAttribute('aria-label', 'Quick score sheet controls');
  const scroll = el('div', 'score-sheet-scroll');
  scroll.setAttribute('aria-label', 'Zoomable score sheet');
  scroll.tabIndex = 0;
  const sheetSizer = el('div', 'score-sheet-sizer');
  const sheet = el('div', 'game-score-sheet');
  sheet.setAttribute('aria-label', 'Blank hockey game score sheet');
  sheet.appendChild(el('h4', 'score-sheet-title', 'HOCKEY GAME SCORE SHEET'));
  sheetSizer.appendChild(sheet);
  scroll.appendChild(sheetSizer);
  workspace.append(quickControls, scroll);
  toolbar.append(heading, zoomControls, close, actions);
  card.append(toolbar, hint, status, workspace);
  dialog.appendChild(card);
  document.body.appendChild(dialog);

  let fitScale = 1;
  let sheetScale = 1;
  let sheetInitialized = false;
  function updateZoomControls() {
    zoomLevel.value = `${Math.round(sheetScale / fitScale * 100)}%`;
    zoomOut.disabled = sheetScale <= fitScale + 0.00001;
    zoomIn.disabled = sheetScale >= 4;
  }
  function applyZoom(scale, clientX, clientY) {
    const previous = sheetScale;
    sheetScale = Math.min(4, Math.max(fitScale, scale));
    const rect = scroll.getBoundingClientRect();
    const x = clientX === undefined ? rect.width / 2 : clientX - rect.left;
    const y = clientY === undefined ? rect.height / 2 : clientY - rect.top;
    const contentX = (scroll.scrollLeft + x) / previous;
    const contentY = (scroll.scrollTop + y) / previous;
    scroll.style.setProperty('--score-sheet-scale', String(sheetScale));
    scroll.scrollLeft = contentX * sheetScale - x;
    scroll.scrollTop = contentY * sheetScale - y;
    updateZoomControls();
  }
  function fitSheet() {
    if (dialog.classList.contains('hidden') || window.visualViewport?.scale > 1) return;
    if (card.contains(document.activeElement) && document.activeElement.matches('input, select, textarea')) return;
    if (scroll.clientWidth > 0 && scroll.clientHeight > 0) {
      fitScale = Math.min(1, scroll.clientWidth / SHEET_WIDTH, scroll.clientHeight / EDITOR_HEIGHT);
      if (!sheetInitialized) {
        sheetInitialized = true;
        applyZoom(fitScale);
        scroll.scrollLeft = 0;
        scroll.scrollTop = 0;
      } else updateZoomControls();
    }
  }
  new ResizeObserver(fitSheet).observe(scroll);
  card.addEventListener('focusout', () => requestAnimationFrame(fitSheet));
  zoomOut.addEventListener('click', () => applyZoom(sheetScale / 1.25));
  zoomIn.addEventListener('click', () => applyZoom(sheetScale * 1.25));
  let pinch = null;
  scroll.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 2) return;
    const [a, b] = event.touches;
    pinch = { distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), scale: sheetScale };
    event.preventDefault();
  }, { passive: false });
  scroll.addEventListener('touchmove', (event) => {
    if (!pinch || event.touches.length !== 2) return;
    const [a, b] = event.touches;
    if (pinch.distance > 0) {
      applyZoom(pinch.scale * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.distance,
        (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
    }
    event.preventDefault();
  }, { passive: false });
  scroll.addEventListener('touchend', (event) => { if (event.touches.length < 2) pinch = null; });
  scroll.addEventListener('touchcancel', () => { pinch = null; });

  function reportError(message, error) {
    console.error(message, error);
    status.textContent = message;
    status.classList.add('is-error');
  }

  function readTimeline(values) {
    const storedPlays = values.plays === undefined ? [] : values.plays;
    const storedGoalies = values.initialGoalies === undefined ? {} : values.initialGoalies;
    const clock = values.gameClock === undefined ? { remaining: 900000, startedAt: null } : values.gameClock;
    if (!Array.isArray(storedPlays) || !storedGoalies || typeof storedGoalies !== 'object'
      || Array.isArray(storedGoalies) || !clock || typeof clock !== 'object'
      || !Number.isFinite(clock.remaining) || clock.remaining < 0
      || (clock.startedAt !== null && !Number.isFinite(clock.startedAt))) {
      throw new Error('Invalid saved clock or play history.');
    }
    for (const teamKey of ['home', 'visitor']) {
      if (storedGoalies[teamKey] !== undefined && storedGoalies[teamKey] !== 0 && storedGoalies[teamKey] !== 1) {
        throw new Error('Invalid starting goalie in play history.');
      }
    }
    const ids = new Set();
    for (const play of storedPlays) {
      if (!play || typeof play.id !== 'string' || ids.has(play.id)
        || !['save', 'goal', 'penalty', 'swap'].includes(play.type)
        || !['home', 'visitor'].includes(play.team) || !['1', '2', '3', 'OT'].includes(play.period)
        || !Number.isInteger(play.seconds) || play.seconds < 0 || play.seconds > 5999
        || typeof play.recordedAt !== 'string' || !Number.isFinite(Date.parse(play.recordedAt))) {
        throw new Error('Invalid saved play.');
      }
      ids.add(play.id);
      if ((play.type === 'swap' && play.slot !== 0 && play.slot !== 1)
        || ((play.type === 'save' || (play.type === 'goal' && play.strength !== 'EN'))
          && play.assignedSlot !== 0 && play.assignedSlot !== 1)) {
        throw new Error('Invalid goalie in saved play.');
      }
      const goalieTeam = play.type === 'goal' ? (play.team === 'home' ? 'visitor' : 'home') : play.team;
      if ((play.type === 'save' || play.type === 'swap' || (play.type === 'goal' && play.strength !== 'EN'))
        && storedGoalies[goalieTeam] === undefined) throw new Error('Missing starting goalie in play history.');
      if (play.type === 'goal' || play.type === 'penalty') {
        const keys = play.type === 'goal' ? ['time', 'player', 'assistOne', 'assistTwo', 'strength']
          : ['time', 'player', 'penalty', 'minutes', 'off', 'start', 'on'];
        if (!Number.isInteger(play.row) || play.row < 0 || play.row >= (play.type === 'goal' ? 13 : 12)
          || keys.some((key) => typeof play[key] !== 'string')) throw new Error('Invalid saved scoring or penalty play.');
      }
    }
    return { plays: structuredClone(storedPlays), initialGoalies: { ...storedGoalies }, gameClock: { ...clock } };
  }

  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      throw new Error('Invalid saved score sheet.');
    }
    savedValues = stored;
    ({ plays, initialGoalies, gameClock } = readTimeline(stored));
    for (const teamKey of ['visitor', 'home']) {
      const active = stored[`active-goalie-${teamKey}`];
      activeGoalies[teamKey] = active === '0' || active === '1' ? active : '';
    }
  } catch (error) {
    loadError = error;
    reportError('The saved score sheet could not be loaded completely. Saving is disabled.', error);
  }
  try {
    const storedHistory = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    history = Array.isArray(storedHistory) ? storedHistory : [];
  } catch (error) {
    console.error('Could not load score sheet history.', error);
    history = [];
  }

  function save() {
    if (loadError) {
      reportError('Cannot save because the stored score sheet could not be loaded. Check the saved data before making changes.', loadError);
      return false;
    }
    const values = collectValues();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
      window.SoundboardScoreSheet?.refresh();
      status.textContent = 'Score sheet saved on this browser.';
      status.classList.remove('is-error');
      return true;
    } catch (error) {
      reportError('Could not save this score sheet. Download a PDF to keep your entries.', error);
      return false;
    }
  }

  function field(key, label, maxLength = 60) {
    const input = el('input', 'score-sheet-input');
    input.type = 'text';
    input.maxLength = maxLength;
    input.setAttribute('aria-label', label);
    input.autocomplete = 'off';
    input.value = typeof savedValues[key] === 'string' ? savedValues[key].slice(0, maxLength) : '';
    input.addEventListener('input', save);
    fields.push({ key, input });
    return input;
  }

  function meta(key, label, x, y, width, maxLength = 60) {
    const container = el('label', 'score-sheet-meta');
    Object.assign(container.style, { left: `${x}px`, top: `${y}px`, width: `${width}px` });
    container.appendChild(el('span', '', `${label}:`));
    const input = field(key, label, maxLength);
    container.appendChild(input);
    sheet.appendChild(container);
    metadata.push({ label, x, y, width, input });
  }

  meta('date', 'Date', 16, 35, 150, 20);
  meta('time', 'Time', 180, 35, 130, 20);
  meta('rink', 'Rink', 325, 35, 285);
  meta('game-number', 'Game #', 625, 35, 159, 20);
  meta('visitor-team', 'Visitor team', 16, 62, 374);
  meta('home-team', 'Home team', 410, 62, 374);

  function tableSection(key, title, x, y, width, columns, rowCount, rowHeight, presets = []) {
    const container = el('section', 'score-sheet-section');
    container.dataset.section = key;
    Object.assign(container.style, { left: `${x}px`, top: `${y}px`, width: `${width}px` });
    container.appendChild(el('h5', '', title));
    const table = el('table');
    const caption = el('caption', 'score-sheet-sr-only', title);
    const header = el('tr');
    columns.forEach(({ label, width: columnWidth }) => {
      const th = el('th', '', label);
      th.scope = 'col';
      th.style.width = `${columnWidth}%`;
      header.appendChild(th);
    });
    const thead = el('thead');
    thead.appendChild(header);
    const tbody = el('tbody');
    const rows = [];
    for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
      const row = el('tr');
      row.style.height = `${rowHeight}px`;
      const cells = columns.map(({ label, maxLength = 40 }, columnIndex) => {
        const td = el('td');
        const preset = presets[rowIndex] && presets[rowIndex][columnIndex];
        const input = preset === undefined
          ? field(`${key}-${rowIndex}-${columnIndex}`, `${title}, row ${rowIndex + 1}, ${label}`, maxLength)
          : null;
        td.appendChild(input || el('span', 'score-sheet-cell-label', preset));
        row.appendChild(td);
        return { input, preset };
      });
      rows.push(cells);
      tbody.appendChild(row);
    }
    table.append(caption, thead, tbody);
    container.appendChild(table);
    sheet.appendChild(container);
    sections.push({ title, x, y, width, columns, rows, rowHeight });
  }

  const rosterColumns = [
    { label: 'No', width: 16, maxLength: 3 },
    { label: 'Pos', width: 16, maxLength: 4 },
    { label: 'Player', width: 68, maxLength: 60 }
  ];
  const scoringColumns = [
    { label: 'Per', width: 12, maxLength: 3 },
    { label: 'Time', width: 25, maxLength: 8 },
    { label: 'G', width: 15, maxLength: 3 },
    { label: 'A1', width: 15, maxLength: 3 },
    { label: 'A2', width: 15, maxLength: 3 },
    { label: 'S/P', width: 18, maxLength: 4 }
  ];
  tableSection('visitor-roster', 'VISITOR ROSTER', 16, 96, 178, rosterColumns, 17, 20);
  tableSection('home-roster', 'HOME ROSTER', 606, 96, 178, rosterColumns, 17, 20);
  meta('visitor-score', 'Visitor final score', 200, 96, 194, 3);
  meta('home-score', 'Home final score', 406, 96, 194, 3);
  tableSection('visitor-scoring', 'VISITOR SCORING', 194, 123, 206, scoringColumns, 13, 17);
  tableSection('home-scoring', 'HOME SCORING', 400, 123, 206, scoringColumns, 13, 17);

  const goalieColumns = [
    { label: 'No', width: 12, maxLength: 3 },
    { label: 'Record', width: 28 },
    { label: '1', width: 12, maxLength: 3 },
    { label: '2', width: 12, maxLength: 3 },
    { label: '3', width: 12, maxLength: 3 },
    { label: 'OT', width: 12, maxLength: 3 },
    { label: 'Total', width: 12, maxLength: 4 }
  ];
  const goaliePresets = [
    [undefined, 'Shots'], [undefined, 'Saves'],
    [undefined, 'Shots'], [undefined, 'Saves']
  ];
  tableSection('visitor-goalies', 'VISITOR GOALTENDERS', 194, 386, 206, goalieColumns, 4, 16, goaliePresets);
  tableSection('home-goalies', 'HOME GOALTENDERS', 400, 386, 206, goalieColumns, 4, 16, goaliePresets);

  const coachColumns = [{ label: 'Role', width: 40 }, { label: 'Name / sign-off', width: 60, maxLength: 60 }];
  const coachPresets = [['Head coach'], ['Sign-off'], ['Asst. coach'], ['Sign-off'], ['Asst. coach'], ['Sign-off']];
  tableSection('visitor-coaches', 'VISITOR STAFF', 16, 492, 178, coachColumns, 6, 21, coachPresets);
  tableSection('home-coaches', 'HOME STAFF', 606, 492, 178, coachColumns, 6, 21, coachPresets);
  const officialColumns = [{ label: 'Role', width: 30 }, { label: 'Name / sign-off', width: 70, maxLength: 80 }];
  tableSection('officials', 'GAME OFFICIALS', 194, 492, 412, officialColumns, 6, 21,
    [['Referee 1'], ['Referee 2'], ['Linesperson 1'], ['Linesperson 2'], ['Sign-off'], ['Sign-off time']]);
  const contactColumns = [{ label: 'Detail', width: 32 }, { label: 'Value', width: 68, maxLength: 60 }];
  tableSection('visitor-contact', 'VISITOR TEAM DETAILS', 16, 662, 384, contactColumns, 3, 18,
    [['Roster #'], ['Manager'], ['Phone']]);
  tableSection('home-contact', 'HOME TEAM DETAILS', 400, 662, 384, contactColumns, 3, 18,
    [['Roster #'], ['Manager'], ['Phone']]);
  const penaltyColumns = [
    { label: 'Per', width: 8, maxLength: 3 },
    { label: 'Player', width: 10, maxLength: 3 },
    { label: 'Penalty', width: 38, maxLength: 60 },
    { label: 'Min', width: 8, maxLength: 4 },
    { label: 'Off', width: 12, maxLength: 8 },
    { label: 'Start', width: 12, maxLength: 8 },
    { label: 'On', width: 12, maxLength: 8 }
  ];
  tableSection('visitor-penalties', 'PENALTIES - VISITOR', 16, 764, 384, penaltyColumns, 12, 19);
  tableSection('home-penalties', 'PENALTIES - HOME', 400, 764, 384, penaltyColumns, 12, 19);

  const fieldsByKey = Object.fromEntries(fields.map((entry) => [entry.key, entry.input]));
  const teamNames = {
    visitor: 'Visitor',
    home: 'Home'
  };

  function quickControl(labelText, control) {
    const label = el('label', 'score-sheet-quick-field');
    label.append(el('span', '', labelText), control);
    return label;
  }

  quickControls.appendChild(el('h4', '', 'Live Game Entry'));
  quickControls.appendChild(el('p', 'score-sheet-quick-note',
    'Saves add a shot and a save; goals add a shot against the opposing goalie.'));

  const team = el('select');
  team.innerHTML = '<option value="visitor">Visitor</option><option value="home">Home</option>';
  const period = el('select');
  period.innerHTML = '<option value="1">Period 1</option><option value="2">Period 2</option><option value="3">Period 3</option><option value="OT">OT</option>';
  period.value = ['1', '2', '3', 'OT'].includes(savedValues['current-period']) ? savedValues['current-period'] : '1';
  const player = el('input');
  player.type = 'text';
  player.maxLength = 3;
  player.placeholder = 'Player #';
  player.autocomplete = 'off';
  const assistOne = el('input');
  assistOne.type = 'text';
  assistOne.maxLength = 3;
  assistOne.placeholder = 'Assist 1';
  assistOne.autocomplete = 'off';
  const assistTwo = el('input');
  assistTwo.type = 'text';
  assistTwo.maxLength = 3;
  assistTwo.placeholder = 'Assist 2';
  assistTwo.autocomplete = 'off';
  const penaltyName = el('input');
  penaltyName.type = 'text';
  penaltyName.maxLength = 60;
  penaltyName.placeholder = 'Penalty type';
  penaltyName.autocomplete = 'off';
  const penaltyMinutes = el('select');
  penaltyMinutes.innerHTML = '<option value="2">2 min</option><option value="4">4 min</option><option value="5">5 min</option><option value="10">10 min</option>';

  const sheetScore = el('p', 'scorekeeper-score sheet-score');
  sheetScore.setAttribute('role', 'status');
  const sheetGoalies = el('p', 'scorekeeper-goalies');
  quickControls.append(sheetScore, sheetGoalies, quickControl('Team for goal / penalty', team), quickControl('Period', period));

  const quickButtons = el('div', 'score-sheet-quick-buttons');
  quickControls.appendChild(quickButtons);

  const categoryActions = el('section', 'scorekeeper-category-actions');
  const categoryScore = el('p', 'scorekeeper-score');
  categoryScore.setAttribute('role', 'img');
  const fullScore = el('span', 'scorekeeper-score-full');
  const compactScore = el('span', 'scorekeeper-score-compact');
  compactScore.setAttribute('aria-hidden', 'true');
  const visitorScore = el('span', 'scorekeeper-score-side');
  visitorScore.dataset.team = 'V';
  const homeScore = el('span', 'scorekeeper-score-side');
  homeScore.dataset.team = 'H';
  compactScore.append(visitorScore, el('span', 'scorekeeper-score-separator', '-'), homeScore);
  categoryScore.append(fullScore, compactScore);
  categoryActions.append(
    el('h3', '', 'Scorekeeper'),
    categoryScore
  );
  const categoryButtons = el('div', 'scorekeeper-category-buttons');
  const categoryFeedback = el('div', 'scorekeeper-feedback');
  categoryFeedback.setAttribute('role', 'status');
  categoryFeedback.setAttribute('aria-live', 'polite');
  categoryFeedback.setAttribute('aria-atomic', 'true');
  const sheetFeedback = el('div', 'scorekeeper-feedback');
  sheetFeedback.setAttribute('role', 'status');
  sheetFeedback.setAttribute('aria-live', 'polite');
  sheetFeedback.setAttribute('aria-atomic', 'true');
  quickControls.appendChild(sheetFeedback);
  let feedbackTimer = 0;
  function showCategoryFeedback(message, error = false) {
    clearTimeout(feedbackTimer);
    [categoryFeedback, sheetFeedback].forEach((feedback) => {
      feedback.classList.remove('visible');
      feedback.textContent = message;
      feedback.classList.toggle('is-error', error);
      void feedback.offsetWidth;
      feedback.classList.add('visible');
    });
    feedbackTimer = window.setTimeout(() => {
      [categoryFeedback, sheetFeedback].forEach((feedback) => {
        feedback.classList.remove('visible');
        feedback.textContent = '';
      });
    }, 1800);
  }
  const categoryGoal = el('button', 'score-sheet-quick-button goal', 'Goal');
  const categoryPenalty = el('button', 'score-sheet-quick-button penalty', 'Penalty');
  const categoryHomeSave = el('button', 'score-sheet-quick-button', 'Home Save');
  const categoryVisitorSave = el('button', 'score-sheet-quick-button', 'Visitor Save');
  const categoryEdit = el('button', 'score-sheet-quick-button undo', 'Edit Sheet');
  const categoryHistory = el('button', 'score-sheet-quick-button undo', 'Game History');
  const categoryUndo = el('button', 'score-sheet-quick-button undo', 'Undo');
  const categorySwap = el('button', 'score-sheet-quick-button', 'Goalie Swap');
  const categoryGoalies = el('span', 'scorekeeper-goalies');
  categoryScore.appendChild(categoryGoalies);
  const categoryPeriod = period.cloneNode(true);
  categoryPeriod.value = period.value;
  categoryPeriod.setAttribute('aria-label', 'Scorekeeper period');
  const categoryPeriodLabel = quickControl('Period', categoryPeriod);
  categoryPeriodLabel.classList.add('scorekeeper-period');
  function changePeriod(value, previous) {
    const previousClock = { ...gameClock };
    const previousGoalies = { ...activeGoalies };
    pauseClock();
    period.value = categoryPeriod.value = value;
    syncActiveGoalies();
    if (!save()) {
      period.value = categoryPeriod.value = previous;
      gameClock = previousClock;
      activeGoalies = previousGoalies;
      updateScoreCategory();
    }
    updateClocks();
  }
  period.addEventListener('change', () => changePeriod(period.value, categoryPeriod.value));
  categoryPeriod.addEventListener('change', () => changePeriod(categoryPeriod.value, period.value));
  [categoryGoal, categoryPenalty, categoryHomeSave,
    categoryVisitorSave, categoryUndo, categoryEdit, categoryHistory, categorySwap]
    .forEach((button) => { button.type = 'button'; });
  categoryButtons.append(categoryGoal, categoryPenalty, categoryHomeSave, categoryVisitorSave,
    categorySwap, categoryUndo, categoryEdit, categoryHistory, categoryPeriodLabel);
  categoryActions.append(categoryButtons, categoryFeedback);

  const clockViews = [];
  function clockRemaining() {
    return Math.max(0, gameClock.remaining - (gameClock.startedAt === null ? 0 : Date.now() - gameClock.startedAt));
  }
  function formatClock(milliseconds) {
    const seconds = Math.ceil(milliseconds / 1000);
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  }
  function parseClock(value) {
    const match = /^(\d{1,2}):([0-5]\d)$/.exec(value.trim());
    if (!match) throw new Error('Enter a game time in MM:SS format.');
    return Number(match[1]) * 60 + Number(match[2]);
  }
  function pauseClock() {
    if (gameClock.startedAt !== null) {
      gameClock.remaining = clockRemaining();
      gameClock.startedAt = null;
    }
  }
  function updateClocks() {
    clockViews.forEach(({ input, toggle, preset }) => {
      if (document.activeElement !== input) input.value = formatClock(clockRemaining());
      toggle.textContent = gameClock.startedAt === null ? 'Start' : 'Pause';
      preset.disabled = period.value === 'OT';
    });
  }
  function updateClockAndSave(change) {
    const previous = { ...gameClock };
    const oldPeriod = period.value;
    const previousGoalies = { ...activeGoalies };
    change();
    syncActiveGoalies();
    if (!save()) {
      gameClock = previous;
      period.value = categoryPeriod.value = oldPeriod;
      activeGoalies = previousGoalies;
      updateScoreCategory();
    }
    updateClocks();
  }
  function clockControls() {
    const container = el('div', 'scorekeeper-clock');
    const input = el('input');
    input.type = 'text';
    input.setAttribute('aria-label', 'Game clock');
    input.maxLength = 5;
    const toggle = el('button', 'score-sheet-quick-button', 'Start');
    const next = el('button', 'score-sheet-quick-button', 'Next Period');
    const preset = el('button', 'score-sheet-quick-button', 'Period Preset');
    [toggle, next, preset].forEach((button) => { button.type = 'button'; });
    input.addEventListener('change', () => {
      try {
        const seconds = parseClock(input.value);
        updateClockAndSave(() => { pauseClock(); gameClock.remaining = seconds * 1000; });
      } catch (error) {
        failQuickAction(error.message);
        input.value = formatClock(clockRemaining());
      }
    });
    toggle.addEventListener('click', () => {
      if (gameClock.startedAt === null && gameClock.remaining <= 0) {
        failQuickAction('Set the game clock before starting it.');
        return;
      }
      updateClockAndSave(() => {
        if (gameClock.startedAt !== null) pauseClock();
        else gameClock.startedAt = Date.now();
      });
    });
    next.addEventListener('click', () => {
      if (period.value === 'OT') {
        failQuickAction('The game clock is already in overtime.');
        return;
      }
      updateClockAndSave(() => {
        pauseClock();
        const periods = ['1', '2', '3', 'OT'];
        const index = periods.indexOf(period.value);
        period.value = categoryPeriod.value = periods[index + 1];
      });
    });
    preset.addEventListener('click', () => updateClockAndSave(() => {
      pauseClock();
      gameClock.remaining = (period.value === '3' ? 12 : 15) * 60000;
    }));
    container.append(input, toggle, next, preset);
    clockViews.push({ input, toggle, preset });
    return container;
  }
  categoryButtons.appendChild(clockControls());
  quickControls.appendChild(clockControls());
  syncActiveGoalies();
  updateClocks();
  window.setInterval(() => {
    if (gameClock.startedAt === null) return;
    const previousGoalies = { ...activeGoalies };
    const goalieChanged = syncActiveGoalies();
    if (clockRemaining() === 0) {
      pauseClock();
      if (!save()) activeGoalies = previousGoalies;
    } else if (goalieChanged && !save()) {
      activeGoalies = previousGoalies;
    }
    updateClocks();
  }, 250);

  [categoryGoal, categoryPenalty, categoryHomeSave,
    categoryVisitorSave, categorySwap, categoryUndo, categoryHistory].forEach((source) => {
    const copy = el('button', source.className, source.textContent);
    copy.type = 'button';
    copy.addEventListener('click', () => source.click());
    quickButtons.appendChild(copy);
  });

  const eventDialog = el('div', 'song-editor score-sheet-entry-editor hidden');
  eventDialog.setAttribute('role', 'dialog');
  eventDialog.setAttribute('aria-modal', 'true');
  const eventCard = el('form', 'song-editor-card score-sheet-entry-card');
  const eventHeading = el('h3', '', 'Add Goal');
  const eventStatus = el('p', 'auth-error');
  eventStatus.setAttribute('role', 'status');
  const eventFields = el('div', 'editor-grid compact');
  const eventTeam = el('select');
  eventTeam.innerHTML = '<option value="visitor">Visitor</option><option value="home">Home</option>';
  const eventPeriod = el('select');
  eventPeriod.innerHTML = '<option value="1">Period 1</option><option value="2">Period 2</option><option value="3">Period 3</option><option value="OT">OT</option>';
  const eventTime = el('input');
  eventTime.placeholder = 'MM:SS';
  eventTime.maxLength = 8;
  const eventPlayer = el('input');
  eventPlayer.placeholder = 'Player #';
  eventPlayer.maxLength = 3;
  const eventAssistOne = el('input');
  eventAssistOne.placeholder = 'Assist 1';
  eventAssistOne.maxLength = 3;
  const eventAssistTwo = el('input');
  eventAssistTwo.placeholder = 'Assist 2';
  eventAssistTwo.maxLength = 3;
  const eventStrength = el('select');
  eventStrength.innerHTML = '<option value="">Even strength</option><option value="PP">Power play</option><option value="SH">Short-handed</option><option value="EN">Empty net</option><option value="PS">Penalty shot</option>';
  const eventPenalty = el('input');
  eventPenalty.placeholder = 'Penalty type';
  eventPenalty.maxLength = 60;
  const eventMinutes = el('select');
  eventMinutes.innerHTML = '<option value="2">2 min</option><option value="4">4 min</option><option value="5">5 min</option><option value="10">10 min</option>';
  const eventOff = el('input');
  const eventStart = el('input');
  const eventOn = el('input');
  [eventOff, eventStart, eventOn].forEach((input) => {
    input.placeholder = 'MM:SS';
    input.maxLength = 8;
  });
  const eventSubmit = el('button', 'source-button', 'Submit');
  eventSubmit.type = 'submit';
  const eventCancel = el('button', 'source-button ghost', 'Cancel');
  eventCancel.type = 'button';
  eventCard.append(eventHeading, eventStatus, eventFields, eventSubmit, eventCancel);
  eventDialog.appendChild(eventCard);
  document.body.appendChild(eventDialog);
  let eventType = 'goal';

  function entryLabel(text, control) {
    const label = el('label', 'editor-field');
    label.append(el('span', '', text), control);
    return label;
  }

  function closeEventDialog() {
    eventDialog.classList.add('hidden');
  }

  function openEventDialog(type) {
    eventType = type;
    eventHeading.textContent = type === 'goal' ? 'Add Goal' : 'Add Penalty';
    eventSubmit.textContent = type === 'goal' ? 'Add Goal' : 'Add Penalty';
    eventFields.replaceChildren(
      entryLabel('Team', eventTeam),
      entryLabel('Period', eventPeriod),
      entryLabel('Game time', eventTime),
      entryLabel('Player #', eventPlayer)
    );
    if (type === 'goal') {
      eventFields.append(
        entryLabel('Assist 1', eventAssistOne),
        entryLabel('Assist 2', eventAssistTwo),
        entryLabel('Goal type', eventStrength)
      );
    } else {
      eventFields.append(
        entryLabel('Penalty', eventPenalty),
        entryLabel('Minutes', eventMinutes),
        entryLabel('Off', eventOff),
        entryLabel('Start', eventStart),
        entryLabel('On', eventOn)
      );
    }
    eventTeam.value = team.value;
    eventPeriod.value = period.value;
    eventTime.value = formatClock(clockRemaining());
    eventPlayer.value = player.value;
    eventAssistOne.value = assistOne.value;
    eventAssistTwo.value = assistTwo.value;
    eventStrength.value = '';
    eventPenalty.value = penaltyName.value;
    eventMinutes.value = penaltyMinutes.value;
    eventOff.value = eventTime.value;
    eventStart.value = eventTime.value;
    eventOn.value = '';
    eventStatus.textContent = '';
    eventDialog.classList.remove('hidden');
    eventTime.focus();
  }

  eventCancel.addEventListener('click', closeEventDialog);
  eventDialog.addEventListener('click', (event) => {
    if (event.target === eventDialog) closeEventDialog();
  });

  const goalieDialog = el('div', 'song-editor score-sheet-entry-editor hidden');
  goalieDialog.setAttribute('role', 'dialog');
  goalieDialog.setAttribute('aria-modal', 'true');
  goalieDialog.setAttribute('aria-labelledby', 'goalieSwapHeading');
  const goalieForm = el('form', 'song-editor-card score-sheet-entry-card');
  const goalieHeading = el('h3', '', 'Goalie Swap');
  goalieHeading.id = 'goalieSwapHeading';
  const goalieStatus = el('p', 'auth-error');
  goalieStatus.setAttribute('role', 'status');
  const goalieFields = el('div', 'editor-grid compact');
  const goalieTeam = el('select');
  goalieTeam.innerHTML = '<option value="visitor">Visitor</option><option value="home">Home</option>';
  const goalieChoice = el('select');
  const goalieNumber = el('input');
  goalieNumber.type = 'text';
  goalieNumber.inputMode = 'numeric';
  goalieNumber.maxLength = 3;
  goalieNumber.placeholder = 'Goalie #';
  const goalieNumberLabel = entryLabel('New goalie number', goalieNumber);
  const goalieSubmit = el('button', 'source-button', 'Use goalie');
  goalieSubmit.type = 'submit';
  const goalieCancel = el('button', 'source-button ghost', 'Cancel');
  goalieCancel.type = 'button';
  goalieFields.append(entryLabel('Team', goalieTeam), entryLabel('Goalie', goalieChoice), goalieNumberLabel);
  goalieForm.append(goalieHeading, goalieStatus, goalieFields, goalieSubmit, goalieCancel);
  goalieDialog.appendChild(goalieForm);
  document.body.appendChild(goalieDialog);
  let goalieReturnFocus = null;

  function goalieSlots(teamKey) {
    const numbers = [0, 1].map((slot) => {
      const first = fieldsByKey[`${teamKey}-goalies-${slot * 2}-0`].value.trim();
      const second = fieldsByKey[`${teamKey}-goalies-${slot * 2 + 1}-0`].value.trim();
      if ((first && !/^\d{1,3}$/.test(first)) || (second && !/^\d{1,3}$/.test(second))) {
        throw new Error(`${teamNames[teamKey]} goalie numbers must contain one to three digits.`);
      }
      if (first && second && first !== second) {
        throw new Error(`${teamNames[teamKey]} goalie ${slot + 1} has different numbers in the shots and saves rows. Correct the sheet first.`);
      }
      return first || second;
    });
    if (numbers[0] && numbers[0] === numbers[1]) {
      throw new Error(`${teamNames[teamKey]} has the same goalie number in both slots. Correct the sheet first.`);
    }
    return numbers;
  }

  function activeGoalieSlot(teamKey) {
    const numbers = goalieSlots(teamKey);
    const selected = activeGoalies[teamKey];
    if (selected === '0' || selected === '1') {
      const slot = Number(selected);
      if (!numbers[slot] && numbers[1 - slot]) {
        throw new Error(`Choose the active ${teamNames[teamKey]} goalie before recording a shot or save.`);
      }
      return slot;
    }
    const known = numbers.map((number, slot) => number ? slot : -1).filter((slot) => slot >= 0);
    if (known.length === 2) throw new Error(`Choose the active ${teamNames[teamKey]} goalie before recording a shot or save.`);
    return known.length ? known[0] : 0;
  }

  function goalieSummary(teamKey) {
    try {
      const numbers = goalieSlots(teamKey);
      const slot = activeGoalieSlot(teamKey);
      return `${teamKey === 'visitor' ? 'V' : 'H'}: ${numbers[slot] ? `#${numbers[slot]}` : 'unassigned'}`;
    } catch (error) {
      return `${teamKey === 'visitor' ? 'V' : 'H'}: choose/check goalie`;
    }
  }

  function refreshGoalieChoices() {
    goalieStatus.textContent = '';
    goalieChoice.replaceChildren(new Option('Choose a goalie', ''));
    try {
      const numbers = goalieSlots(goalieTeam.value);
      const known = new Set(numbers.filter(Boolean));
      for (let row = 0; row < 17; row += 1) {
        const position = fieldsByKey[`${goalieTeam.value}-roster-${row}-1`].value.trim().toUpperCase();
        const number = fieldsByKey[`${goalieTeam.value}-roster-${row}-0`].value.trim();
        if (position === 'G' && /^\d{1,3}$/.test(number)) known.add(number);
      }
      known.forEach((number) => goalieChoice.add(new Option(`#${number}`, number)));
      goalieChoice.add(new Option('Enter a goalie number', 'new'));
      goalieChoice.value = known.size ? '' : 'new';
    } catch (error) {
      goalieStatus.textContent = error.message;
      goalieChoice.add(new Option('Enter a goalie number', 'new'));
    }
    goalieNumberLabel.hidden = goalieChoice.value !== 'new';
    goalieNumber.value = '';
  }

  function closeGoalieDialog() {
    goalieDialog.classList.add('hidden');
    goalieReturnFocus?.focus({ preventScroll: true });
  }
  categorySwap.addEventListener('click', () => {
    goalieReturnFocus = dialog.classList.contains('hidden') ? categorySwap
      : [...quickButtons.querySelectorAll('button')].find((item) => item.textContent === 'Goalie Swap');
    goalieTeam.value = team.value;
    refreshGoalieChoices();
    goalieDialog.classList.remove('hidden');
    goalieCancel.focus({ preventScroll: true });
  });
  goalieTeam.addEventListener('change', refreshGoalieChoices);
  goalieChoice.addEventListener('change', () => {
    goalieNumberLabel.hidden = goalieChoice.value !== 'new';
  });
  goalieCancel.addEventListener('click', closeGoalieDialog);
  goalieDialog.addEventListener('click', (event) => { if (event.target === goalieDialog) closeGoalieDialog(); });
  goalieDialog.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeGoalieDialog(); });
  goalieForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const number = goalieChoice.value === 'new' ? goalieNumber.value.trim() : goalieChoice.value;
    if (!/^\d{1,3}$/.test(number)) {
      goalieStatus.textContent = 'Choose a goalie or enter a one- to three-digit goalie number.';
      return;
    }
    try {
      const teamKey = goalieTeam.value;
      const numbers = goalieSlots(teamKey);
      let slot = numbers.indexOf(number);
      if (slot < 0) slot = numbers.indexOf('');
      if (slot < 0) throw new Error(`${teamNames[teamKey]} already has two goalies on this sheet.`);
      if (!numbers[slot] && slot === 1 && [2, 3].some((row) =>
        [2, 3, 4, 5, 6].some((column) => fieldsByKey[`${teamKey}-goalies-${row}-${column}`].value.trim()))) {
        throw new Error('The second goalie slot has unassigned statistics. Correct the sheet before assigning it.');
      }
      const shotsNumber = fieldsByKey[`${teamKey}-goalies-${slot * 2}-0`];
      const savesNumber = fieldsByKey[`${teamKey}-goalies-${slot * 2 + 1}-0`];
      if (activeGoalies[teamKey] === String(slot) && shotsNumber.value === number && savesNumber.value === number) {
        closeGoalieDialog();
        return;
      }
      snapshotValues(`Undo ${teamNames[teamKey]} goalie swap`);
      const current = activeGoalies[teamKey] === '0' || activeGoalies[teamKey] === '1'
        ? Number(activeGoalies[teamKey]) : (numbers.filter(Boolean).length === 1 ? numbers.findIndex(Boolean) : slot);
      rememberInitialGoalie(teamKey, current);
      shotsNumber.value = number;
      savesNumber.value = number;
      activeGoalies[teamKey] = String(slot);
      if (!addPlay(newPlay('swap', teamKey, period.value, Math.ceil(clockRemaining() / 1000), { slot }))) {
        goalieStatus.textContent = status.textContent;
        return;
      }
      if (!finishQuickAction(`${teamNames[teamKey]} goalie #${number} is active.`, `${teamNames[teamKey]} goalie #${number}`)) {
        goalieStatus.textContent = status.textContent;
        return;
      }
      team.value = teamKey;
      closeGoalieDialog();
    } catch (error) {
      goalieStatus.textContent = error.message;
    }
  });

  function currentPeriodColumn(value = period.value) {
    return value === 'OT' ? 5 : Number(value) + 1;
  }

  function snapshotValues(feedback) {
    previousUndo = { snapshot: undoSnapshot, goalies: undoGoalies, timeline: undoTimeline, feedback: undoFeedback };
    undoSnapshot = new Map(fields.map(({ input }) => [input, input.value]));
    undoGoalies = { ...activeGoalies };
    undoTimeline = { plays: structuredClone(plays), initialGoalies: { ...initialGoalies } };
    undoFeedback = feedback;
  }

  function rememberInitialGoalie(teamKey, slot) {
    if (initialGoalies[teamKey] === undefined) initialGoalies[teamKey] = slot;
  }

  function newPlay(type, teamKey, periodValue, seconds, details = {}) {
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
      type, team: teamKey, period: periodValue, seconds,
      recordedAt: new Date().toISOString(), ...details
    };
  }

  function playOrder(a, b) {
    const periods = ['1', '2', '3', 'OT'];
    return periods.indexOf(a.period) - periods.indexOf(b.period) || b.seconds - a.seconds;
  }

  function syncActiveGoalies() {
    const goalies = { ...initialGoalies };
    const now = { period: period.value, seconds: Math.ceil(clockRemaining() / 1000) };
    plays.slice().sort(playOrder).forEach((play) => {
      if (play.type === 'swap' && playOrder(play, now) <= 0) goalies[play.team] = play.slot;
    });
    let changed = false;
    for (const teamKey of ['visitor', 'home']) {
      if ((goalies[teamKey] === 0 || goalies[teamKey] === 1) && activeGoalies[teamKey] !== String(goalies[teamKey])) {
        activeGoalies[teamKey] = String(goalies[teamKey]);
        changed = true;
      }
    }
    return changed;
  }

  function reconcileGoalies(previousPlays = plays) {
    const next = structuredClone(plays);
    const goalies = { ...initialGoalies };
    const deltas = new Map();
    const tracked = new Map();
    const change = (teamKey, slot, stat, periodValue, amount) => {
      if (slot !== 0 && slot !== 1) throw new Error('The saved play history has an invalid goalie assignment.');
      const row = slot * 2 + (stat === 'shots' ? 0 : 1);
      for (const column of [currentPeriodColumn(periodValue), 6]) {
        const key = `${teamKey}-goalies-${row}-${column}`;
        deltas.set(key, (deltas.get(key) || 0) + amount);
        if (amount < 0) tracked.set(key, (tracked.get(key) || 0) - amount);
      }
    };
    previousPlays.forEach((play) => {
      if (play.type !== 'save' && !(play.type === 'goal' && play.strength !== 'EN')) return;
      const teamKey = play.type === 'save' ? play.team : (play.team === 'home' ? 'visitor' : 'home');
      change(teamKey, play.assignedSlot, 'shots', play.period, -1);
      if (play.type === 'save') change(teamKey, play.assignedSlot, 'saves', play.period, -1);
    });
    next.slice().sort(playOrder).forEach((play) => {
      if (play.type === 'swap') {
        goalies[play.team] = play.slot;
      } else if (play.type === 'save' || (play.type === 'goal' && play.strength !== 'EN')) {
        const teamKey = play.type === 'save' ? play.team : (play.team === 'home' ? 'visitor' : 'home');
        const slot = goalies[teamKey];
        if (slot !== 0 && slot !== 1) throw new Error(`Choose the starting ${teamNames[teamKey]} goalie first.`);
        change(teamKey, slot, 'shots', play.period, 1);
        if (play.type === 'save') {
          change(teamKey, slot, 'saves', play.period, 1);
        }
        play.assignedSlot = slot;
      }
    });
    for (const [key, delta] of deltas) {
      const input = fieldsByKey[key];
      const value = input.value.trim();
      if ((value && !/^\d+$/.test(value)) || Number(value || 0) < (tracked.get(key) || 0)
        || Number(value || 0) + delta < 0
        || !Number.isSafeInteger(Number(value || 0) + delta)) {
        throw new Error('Goalie totals conflict with the play history. Correct the score sheet before changing this play.');
      }
    }
    for (const [key, delta] of deltas) {
      if (!delta) continue;
      const input = fieldsByKey[key];
      input.value = String(Number(input.value || 0) + delta);
    }
    plays = next;
    syncActiveGoalies();
  }

  function abortQuickAction(error) {
    fields.forEach(({ input }) => { input.value = undoSnapshot.get(input); });
    activeGoalies = { ...undoGoalies };
    plays = undoTimeline.plays;
    initialGoalies = undoTimeline.initialGoalies;
    undoSnapshot = previousUndo.snapshot;
    undoGoalies = previousUndo.goalies;
    undoTimeline = previousUndo.timeline;
    undoFeedback = previousUndo.feedback;
    previousUndo = null;
    failQuickAction(error.message);
  }

  function addPlay(play) {
    plays.push(play);
    try {
      reconcileGoalies();
      return true;
    } catch (error) {
      abortQuickAction(error);
      return false;
    }
  }

  const rosterDialog = el('div', 'song-editor score-sheet-entry-editor hidden');
  rosterDialog.setAttribute('role', 'dialog');
  rosterDialog.setAttribute('aria-modal', 'true');
  rosterDialog.setAttribute('aria-labelledby', 'gameRosterHeading');
  const rosterForm = el('form', 'song-editor-card score-sheet-entry-card game-roster-card');
  const rosterHeading = el('h3', '', 'Select Home Players');
  rosterHeading.id = 'gameRosterHeading';
  const rosterStatus = el('p', 'auth-error');
  rosterStatus.setAttribute('role', 'status');
  const rosterHint = el('p', 'game-roster-hint', 'Select up to 17 players, including up to two goalies.');
  const rosterList = el('div', 'game-roster-list');
  const starter = el('select');
  starter.setAttribute('aria-label', 'Starting goalie');
  const starterLabel = entryLabel('Starting goalie', starter);
  starterLabel.classList.add('game-roster-starter');
  const rosterSubmit = el('button', 'source-button', 'Load selected players');
  rosterSubmit.type = 'submit';
  const rosterCancel = el('button', 'source-button ghost', 'Cancel');
  rosterCancel.type = 'button';
  rosterForm.append(rosterHeading, rosterStatus, rosterHint, rosterList, starterLabel, rosterSubmit, rosterCancel);
  rosterDialog.appendChild(rosterForm);
  document.body.appendChild(rosterDialog);
  let gameRoster = [];

  function blankScoreSheet() {
    return fields.every(({ input }) => !input.value.trim());
  }

  function selectedRoster() {
    return [...rosterList.querySelectorAll('input:checked')].map((input) => gameRoster[Number(input.value)]);
  }

  function refreshStarter() {
    const selected = starter.value;
    const goalies = selectedRoster().filter((player) => player.position.trim().toUpperCase() === 'G');
    starter.replaceChildren(new Option('Choose starting goalie', ''));
    goalies.forEach((player) => starter.add(new Option(`${player.name} #${player.number}`, String(gameRoster.indexOf(player)))));
    starterLabel.hidden = goalies.length === 0;
    if (goalies.length === 1) starter.value = String(gameRoster.indexOf(goalies[0]));
    else if (goalies.some((player) => String(gameRoster.indexOf(player)) === selected)) starter.value = selected;
  }

  function closeRosterDialog() {
    rosterDialog.classList.add('hidden');
    loadRoster.focus({ preventScroll: true });
  }

  loadRoster.addEventListener('click', () => {
    if (!blankScoreSheet()) {
      failQuickAction('Load a home roster only on a blank score sheet. Save or reset the current game first.');
      return;
    }
    try {
      const players = window.SoundboardRoster.getPlayers();
      if (!players.length) throw new Error('Add players to Team Roster first.');
      if (players.some((player) => !player || typeof player.name !== 'string'
        || (player.number != null && typeof player.number !== 'string')
        || (player.position != null && typeof player.position !== 'string'))) {
        throw new Error('The saved team roster has invalid player entries.');
      }
      gameRoster = players.map((player) => ({
        name: player.name, number: player.number || '', position: player.position || ''
      })).sort((a, b) => (Number(a.number) || 999) - (Number(b.number) || 999));
    } catch (error) {
      reportError('Could not load the team roster. Check Team Roster and try again.', error);
      return;
    }
    rosterList.replaceChildren();
    gameRoster.forEach((player, index) => {
      const label = el('label', 'game-roster-player');
      const checkbox = el('input');
      checkbox.type = 'checkbox';
      checkbox.value = String(index);
      checkbox.checked = true;
      label.append(checkbox, el('span', '', `${player.number ? `#${player.number} ` : ''}${player.name}${player.position ? ` (${player.position})` : ''}`));
      rosterList.appendChild(label);
    });
    rosterStatus.textContent = '';
    refreshStarter();
    rosterDialog.classList.remove('hidden');
    rosterCancel.focus({ preventScroll: true });
  });
  rosterList.addEventListener('change', refreshStarter);
  rosterCancel.addEventListener('click', closeRosterDialog);
  rosterDialog.addEventListener('click', (event) => { if (event.target === rosterDialog) closeRosterDialog(); });
  rosterDialog.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeRosterDialog(); });
  rosterForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!blankScoreSheet()) {
      rosterStatus.textContent = 'The score sheet must be blank before loading a roster.';
      return;
    }
    const players = selectedRoster();
    const goalies = players.filter((player) => player.position.trim().toUpperCase() === 'G');
    if (!players.length || players.length > 17) {
      rosterStatus.textContent = 'Select between 1 and 17 players.';
      return;
    }
    if (goalies.length > 2 || goalies.some((player) => !/^\d{1,3}$/.test(player.number.trim()))
      || new Set(goalies.map((player) => player.number.trim())).size !== goalies.length) {
      rosterStatus.textContent = 'Select at most two goalies, each with a different one- to three-digit number.';
      return;
    }
    if (goalies.length && starter.value === '') {
      rosterStatus.textContent = 'Choose the starting goalie.';
      return;
    }
    snapshotValues('Undo home roster load');
    players.forEach((player, row) => {
      fieldsByKey[`home-roster-${row}-0`].value = player.number.slice(0, 3);
      fieldsByKey[`home-roster-${row}-1`].value = player.position.slice(0, 4);
      fieldsByKey[`home-roster-${row}-2`].value = player.name.slice(0, 60);
    });
    goalies.forEach((goalie, slot) => {
      fieldsByKey[`home-goalies-${slot * 2}-0`].value = goalie.number.trim();
      fieldsByKey[`home-goalies-${slot * 2 + 1}-0`].value = goalie.number.trim();
    });
    activeGoalies.home = goalies.length
      ? String(goalies.findIndex((player) => String(gameRoster.indexOf(player)) === starter.value)) : '';
    if (!finishQuickAction('Home roster loaded.', 'Home roster loaded')) {
      rosterStatus.textContent = status.textContent;
      return;
    }
    closeRosterDialog();
  });

  function setNumericValue(input, value) {
    if (!input) return;
    input.value = String(Math.max(0, (Number.parseInt(input.value, 10) || 0) + value));
  }

  function validateCount(input, label) {
    const value = input.value.trim();
    if (value && (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) >= Number.MAX_SAFE_INTEGER)) {
      throw new Error(`${label} must be a non-negative whole number. Correct the sheet first.`);
    }
  }

  function validateGoalieStat(teamKey, slot, stat, periodValue) {
    const row = slot * 2 + (stat === 'shots' ? 0 : 1);
    for (const column of [currentPeriodColumn(periodValue), 6]) {
      validateCount(fieldsByKey[`${teamKey}-goalies-${row}-${column}`], `${teamNames[teamKey]} goalie ${stat}`);
    }
  }

  function firstEmptyRow(prefix, rowCount) {
    for (let row = 0; row < rowCount; row += 1) {
      const cells = fields.filter(({ key }) => key.startsWith(`${prefix}-${row}-`));
      if (cells.every(({ input }) => !input.value.trim())) return row;
    }
    return -1;
  }

  function recordGoalieStat(teamKey, slot, stat, amount = 1, periodValue = period.value) {
    const row = slot * 2 + (stat === 'shots' ? 0 : 1);
    setNumericValue(fieldsByKey[`${teamKey}-goalies-${row}-${currentPeriodColumn(periodValue)}`], amount);
    setNumericValue(fieldsByKey[`${teamKey}-goalies-${row}-6`], amount);
  }

  function failQuickAction(message) {
    status.textContent = message;
    status.classList.add('is-error');
    showCategoryFeedback(message, true);
  }

  function finishQuickAction(message, feedback) {
    if (!save()) {
      fields.forEach(({ input }) => { input.value = undoSnapshot.get(input); });
      activeGoalies = { ...undoGoalies };
      plays = undoTimeline.plays;
      initialGoalies = undoTimeline.initialGoalies;
      undoSnapshot = previousUndo.snapshot;
      undoGoalies = previousUndo.goalies;
      undoTimeline = previousUndo.timeline;
      undoFeedback = previousUndo.feedback;
      previousUndo = null;
      updateScoreCategory();
      showCategoryFeedback(status.textContent, true);
      return false;
    }
    previousUndo = null;
    status.textContent = message;
    showCategoryFeedback(feedback);
    return true;
  }

  function addGoal(teamKey, periodValue, timeValue, playerValue, assistOneValue, assistTwoValue, strengthValue = '') {
    const row = firstEmptyRow(`${teamKey}-scoring`, 13);
    if (row < 0) {
      failQuickAction(`${teamNames[teamKey]} scoring has no blank rows left.`);
      return false;
    }
    if (!playerValue.trim()) {
      failQuickAction('Enter the goal scorer number first.');
      return false;
    }
    const defendingTeam = teamKey === 'home' ? 'visitor' : 'home';
    let goalieSlot;
    let seconds;
    try {
      seconds = parseClock(timeValue);
      validateCount(fieldsByKey[`${teamKey}-score`], `${teamNames[teamKey]} score`);
      if (strengthValue !== 'EN') {
        goalieSlot = activeGoalieSlot(defendingTeam);
        validateGoalieStat(defendingTeam, goalieSlot, 'shots', periodValue);
      }
    } catch (error) {
      failQuickAction(error.message);
      return false;
    }
    snapshotValues(`-1 ${teamNames[teamKey]} Goal`);
    if (goalieSlot !== undefined) rememberInitialGoalie(defendingTeam, goalieSlot);
    fieldsByKey[`${teamKey}-scoring-${row}-0`].value = periodValue;
    fieldsByKey[`${teamKey}-scoring-${row}-1`].value = timeValue;
    fieldsByKey[`${teamKey}-scoring-${row}-2`].value = playerValue;
    fieldsByKey[`${teamKey}-scoring-${row}-3`].value = assistOneValue;
    fieldsByKey[`${teamKey}-scoring-${row}-4`].value = assistTwoValue;
    fieldsByKey[`${teamKey}-scoring-${row}-5`].value = strengthValue;
    setNumericValue(fieldsByKey[`${teamKey}-score`], 1);
    if (goalieSlot !== undefined) recordGoalieStat(defendingTeam, goalieSlot, 'shots', 1, periodValue);
    if (!addPlay(newPlay('goal', teamKey, periodValue, seconds, {
      row, time: timeValue, player: playerValue, assistOne: assistOneValue, assistTwo: assistTwoValue,
      strength: strengthValue, assignedSlot: goalieSlot
    }))) return false;
    return finishQuickAction(`Goal added for ${teamNames[teamKey]}.`, `+1 ${teamNames[teamKey]} Goal`);
  }

  function addPenalty(teamKey, periodValue, timeValue, playerValue, penaltyValue, minutesValue,
    offValue = timeValue, startValue = timeValue, onValue = '') {
    const row = firstEmptyRow(`${teamKey}-penalties`, 12);
    if (row < 0) {
      failQuickAction(`${teamNames[teamKey]} penalties have no blank rows left.`);
      return false;
    }
    let seconds;
    try {
      seconds = parseClock(timeValue);
    } catch (error) {
      failQuickAction(error.message);
      return false;
    }
    snapshotValues(`-1 ${teamNames[teamKey]} Penalty`);
    fieldsByKey[`${teamKey}-penalties-${row}-0`].value = periodValue;
    fieldsByKey[`${teamKey}-penalties-${row}-1`].value = playerValue;
    fieldsByKey[`${teamKey}-penalties-${row}-2`].value = penaltyValue;
    fieldsByKey[`${teamKey}-penalties-${row}-3`].value = minutesValue;
    fieldsByKey[`${teamKey}-penalties-${row}-4`].value = offValue;
    fieldsByKey[`${teamKey}-penalties-${row}-5`].value = startValue;
    fieldsByKey[`${teamKey}-penalties-${row}-6`].value = onValue;
    if (!addPlay(newPlay('penalty', teamKey, periodValue, seconds, {
      row, time: timeValue, player: playerValue, penalty: penaltyValue, minutes: minutesValue, off: offValue, start: startValue, on: onValue
    }))) return false;
    return finishQuickAction(`Penalty added for ${teamNames[teamKey]}.`, `+1 ${teamNames[teamKey]} Penalty`);
  }

  categoryGoal.addEventListener('click', () => openEventDialog('goal'));

  function addQuickSave(teamKey) {
    let slot;
    try {
      slot = activeGoalieSlot(teamKey);
      validateGoalieStat(teamKey, slot, 'shots', period.value);
      validateGoalieStat(teamKey, slot, 'saves', period.value);
    } catch (error) {
      failQuickAction(error.message);
      return;
    }
    snapshotValues(`-1 ${teamNames[teamKey]} Save`);
    rememberInitialGoalie(teamKey, slot);
    recordGoalieStat(teamKey, slot, 'saves');
    recordGoalieStat(teamKey, slot, 'shots');
    if (!addPlay(newPlay('save', teamKey, period.value, Math.ceil(clockRemaining() / 1000), { assignedSlot: slot }))) return;
    finishQuickAction(`Save added for ${teamNames[teamKey]}.`, `+1 ${teamNames[teamKey]} Save`);
  }
  categoryHomeSave.addEventListener('click', () => addQuickSave('home'));
  categoryVisitorSave.addEventListener('click', () => addQuickSave('visitor'));

  categoryPenalty.addEventListener('click', () => openEventDialog('penalty'));
  categoryEdit.addEventListener('click', () => document.dispatchEvent(new Event('open-game-score-sheet')));

  eventCard.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!eventPlayer.value.trim()) {
      eventStatus.textContent = 'Enter a player number.';
      eventPlayer.focus();
      return;
    }
    const previousPeriod = period.value;
    const previousClock = { ...gameClock };
    const previousGoalies = { ...activeGoalies };
    if (previousPeriod !== eventPeriod.value) pauseClock();
    period.value = categoryPeriod.value = eventPeriod.value;
    syncActiveGoalies();
    updateClocks();
    if (eventType === 'goal') {
      if (addGoal(eventTeam.value, eventPeriod.value, eventTime.value.trim(),
        eventPlayer.value.trim(), eventAssistOne.value.trim(), eventAssistTwo.value.trim(), eventStrength.value)) {
        team.value = eventTeam.value;
        period.value = categoryPeriod.value = eventPeriod.value;
        closeEventDialog();
      } else {
        period.value = categoryPeriod.value = previousPeriod;
        gameClock = previousClock;
        activeGoalies = previousGoalies;
        updateClocks();
        updateScoreCategory();
        eventStatus.textContent = status.textContent;
      }
    } else {
      if (!eventPenalty.value.trim()) {
        period.value = categoryPeriod.value = previousPeriod;
        gameClock = previousClock;
        activeGoalies = previousGoalies;
        updateClocks();
        updateScoreCategory();
        eventStatus.textContent = 'Enter a penalty type.';
        eventPenalty.focus();
        return;
      }
      if (addPenalty(eventTeam.value, eventPeriod.value, eventTime.value.trim(),
        eventPlayer.value.trim(), eventPenalty.value.trim(), eventMinutes.value,
        eventOff.value.trim(), eventStart.value.trim(), eventOn.value.trim())) {
        team.value = eventTeam.value;
        period.value = categoryPeriod.value = eventPeriod.value;
        closeEventDialog();
      } else {
        period.value = categoryPeriod.value = previousPeriod;
        gameClock = previousClock;
        activeGoalies = previousGoalies;
        updateClocks();
        updateScoreCategory();
        eventStatus.textContent = status.textContent;
      }
    }
  });

  categoryUndo.addEventListener('click', () => {
    if (!undoSnapshot) {
      failQuickAction('There is no quick entry to undo.');
      return;
    }
    const current = new Map(fields.map(({ input }) => [input, input.value]));
    const currentGoalies = { ...activeGoalies };
    const currentTimeline = { plays, initialGoalies };
    fields.forEach(({ input }) => {
      input.value = undoSnapshot.get(input) ?? input.value;
    });
    activeGoalies = { ...undoGoalies };
    plays = structuredClone(undoTimeline.plays);
    initialGoalies = { ...undoTimeline.initialGoalies };
    syncActiveGoalies();
    const feedback = undoFeedback || 'Undo';
    if (!save()) {
      fields.forEach(({ input }) => { input.value = current.get(input); });
      activeGoalies = currentGoalies;
      plays = currentTimeline.plays;
      initialGoalies = currentTimeline.initialGoalies;
      updateScoreCategory();
      showCategoryFeedback(status.textContent, true);
      return;
    }
    undoSnapshot = null;
    undoGoalies = null;
    undoTimeline = null;
    undoFeedback = '';
    status.textContent = 'Last quick entry undone.';
    showCategoryFeedback(feedback);
  });

  const historyDialog = el('div', 'song-editor score-sheet-history-editor hidden');
  historyDialog.setAttribute('role', 'dialog');
  const historyCard = el('div', 'song-editor-card score-sheet-history-card');
  const historyHeading = el('h3', '', 'Game History');
  const historyList = el('div', 'score-sheet-history-list');
  const historyStatus = el('p', 'auth-error');
  historyStatus.setAttribute('role', 'status');
  const historyClose = el('button', 'source-button ghost', 'Close');
  historyClose.type = 'button';
  historyCard.append(historyHeading, historyStatus, historyList, historyClose);
  historyDialog.appendChild(historyCard);
  document.body.appendChild(historyDialog);

  const editPlayDialog = el('div', 'song-editor score-sheet-entry-editor hidden');
  editPlayDialog.setAttribute('role', 'dialog');
  editPlayDialog.setAttribute('aria-modal', 'true');
  editPlayDialog.setAttribute('aria-labelledby', 'editPlayHeading');
  const editPlayForm = el('form', 'song-editor-card score-sheet-entry-card');
  const editPlayHeading = el('h3', '', 'Edit Play');
  editPlayHeading.id = 'editPlayHeading';
  const editPlayStatus = el('p', 'auth-error');
  editPlayStatus.setAttribute('role', 'status');
  const editPlayFields = el('div', 'editor-grid compact');
  const editPlaySubmit = el('button', 'source-button', 'Save Play');
  editPlaySubmit.type = 'submit';
  const editPlayCancel = el('button', 'source-button ghost', 'Cancel');
  editPlayCancel.type = 'button';
  editPlayForm.append(editPlayHeading, editPlayStatus, editPlayFields, editPlaySubmit, editPlayCancel);
  editPlayDialog.appendChild(editPlayForm);
  document.body.appendChild(editPlayDialog);
  let editingPlayId = '';

  function playField(name, label, value, options) {
    const control = el(options ? 'select' : 'input');
    control.name = name;
    if (options) options.forEach(([optionValue, text]) => control.add(new Option(text, optionValue)));
    else control.type = 'text';
    control.value = value;
    editPlayFields.appendChild(entryLabel(label, control));
    return control;
  }

  function openPlayEditor(play) {
    editingPlayId = play.id;
    editPlayStatus.textContent = '';
    editPlayHeading.textContent = `Edit ${play.type === 'swap' ? 'Goalie Swap' : play.type}`;
    editPlayFields.replaceChildren();
    const teamControl = playField('team', 'Team', play.team, [['home', 'Home'], ['visitor', 'Visitor']]);
    playField('period', 'Period', play.period, [['1', 'Period 1'], ['2', 'Period 2'], ['3', 'Period 3'], ['OT', 'OT']]);
    playField('time', 'Game time', formatClock(play.seconds * 1000));
    if (play.type === 'swap') {
      const goalie = playField('slot', 'Goalie', String(play.slot), []);
      const refresh = () => {
        goalie.replaceChildren();
        try {
          goalieSlots(teamControl.value).forEach((number, slot) => {
            if (number) goalie.add(new Option(`#${number}`, String(slot)));
          });
          if (teamControl.value === play.team) goalie.value = String(play.slot);
        } catch (error) {
          editPlayStatus.textContent = error.message;
        }
      };
      teamControl.addEventListener('change', refresh);
      refresh();
    } else if (play.type === 'goal') {
      playField('player', 'Scorer #', play.player);
      playField('assistOne', 'Assist 1', play.assistOne);
      playField('assistTwo', 'Assist 2', play.assistTwo);
      playField('strength', 'Goal type', play.strength,
        [['', 'Even strength'], ['PP', 'Power play'], ['SH', 'Short-handed'], ['EN', 'Empty net'], ['PS', 'Penalty shot']]);
    } else if (play.type === 'penalty') {
      playField('player', 'Player #', play.player);
      playField('penalty', 'Penalty', play.penalty);
      playField('minutes', 'Minutes', play.minutes);
      playField('off', 'Off', play.off);
      playField('start', 'Start', play.start);
      playField('on', 'On', play.on);
    }
    editPlayDialog.classList.remove('hidden');
    editPlayFields.querySelector('input, select').focus({ preventScroll: true });
  }

  function closePlayEditor() {
    editPlayDialog.classList.add('hidden');
    editingPlayId = '';
  }
  editPlayCancel.addEventListener('click', closePlayEditor);
  editPlayDialog.addEventListener('click', (event) => { if (event.target === editPlayDialog) closePlayEditor(); });
  editPlayDialog.addEventListener('keydown', (event) => { if (event.key === 'Escape') closePlayEditor(); });

  function playRowValues(play) {
    if (play.type === 'goal') return [play.period, play.time, play.player, play.assistOne, play.assistTwo, play.strength];
    return [play.period, play.player, play.penalty, play.minutes, play.off, play.start, play.on];
  }

  function updatePlayRow(oldPlay, newPlay) {
    if (oldPlay.type !== 'goal' && oldPlay.type !== 'penalty') return;
    const kind = oldPlay.type === 'goal' ? 'scoring' : 'penalties';
    const rowCount = oldPlay.type === 'goal' ? 13 : 12;
    const oldValues = playRowValues(oldPlay);
    const oldFields = oldValues.map((_, column) => fieldsByKey[`${oldPlay.team}-${kind}-${oldPlay.row}-${column}`]);
    if (oldFields.some((input, column) => input.value !== oldValues[column])) {
      throw new Error('This score-sheet row was edited separately. Restore it or correct the play on the sheet.');
    }
    let row = oldPlay.row;
    if (oldPlay.team !== newPlay.team) {
      row = firstEmptyRow(`${newPlay.team}-${kind}`, rowCount);
      if (row < 0) throw new Error(`The ${teamNames[newPlay.team]} ${kind} table is full.`);
      if (oldPlay.type === 'goal') {
        const oldScore = fieldsByKey[`${oldPlay.team}-score`];
        const newScore = fieldsByKey[`${newPlay.team}-score`];
        validateCount(oldScore, `${teamNames[oldPlay.team]} score`);
        validateCount(newScore, `${teamNames[newPlay.team]} score`);
        if (Number(oldScore.value || 0) < 1) throw new Error('The score conflicts with the play history.');
        oldScore.value = String(Number(oldScore.value) - 1);
        newScore.value = String(Number(newScore.value || 0) + 1);
      }
      oldFields.forEach((input) => { input.value = ''; });
    }
    newPlay.row = row;
    playRowValues(newPlay).forEach((value, column) => {
      fieldsByKey[`${newPlay.team}-${kind}-${row}-${column}`].value = value;
    });
  }

  function applyPlayChange(change) {
    snapshotValues('Undo play edit');
    const previous = structuredClone(plays);
    try {
      change();
      reconcileGoalies(previous);
    } catch (error) {
      abortQuickAction(error);
      return false;
    }
    return finishQuickAction('Play history updated.', 'Play updated');
  }

  editPlayForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const oldPlay = plays.find((play) => play.id === editingPlayId);
    if (!oldPlay) {
      editPlayStatus.textContent = 'This play is no longer available.';
      return;
    }
    const data = new FormData(editPlayForm);
    let seconds;
    try {
      seconds = parseClock(String(data.get('time') || ''));
    } catch (error) {
      editPlayStatus.textContent = error.message;
      return;
    }
    const updated = { ...oldPlay, team: String(data.get('team')), period: String(data.get('period')), seconds };
    if (updated.type === 'swap') {
      const slot = String(data.get('slot') ?? '');
      if (slot !== '0' && slot !== '1') {
        editPlayStatus.textContent = 'Choose a goalie already on the score sheet.';
        return;
      }
      updated.slot = Number(slot);
    }
    if (updated.type === 'goal' || updated.type === 'penalty') {
      updated.time = formatClock(seconds * 1000);
      updated.player = String(data.get('player') || '').trim();
      if (!updated.player) {
        editPlayStatus.textContent = 'Enter a player number.';
        return;
      }
      if (updated.type === 'goal') {
        updated.assistOne = String(data.get('assistOne') || '').trim();
        updated.assistTwo = String(data.get('assistTwo') || '').trim();
        updated.strength = String(data.get('strength') || '');
      } else {
        for (const key of ['penalty', 'minutes', 'off', 'start', 'on']) updated[key] = String(data.get(key) || '').trim();
        if (!updated.penalty) {
          editPlayStatus.textContent = 'Enter a penalty type.';
          return;
        }
      }
    }
    const applied = applyPlayChange(() => {
      const defendingTeam = updated.type === 'goal' ? (updated.team === 'home' ? 'visitor' : 'home') : updated.team;
      if ((updated.type === 'save' || updated.type === 'swap' || (updated.type === 'goal' && updated.strength !== 'EN'))
        && initialGoalies[defendingTeam] === undefined) {
        rememberInitialGoalie(defendingTeam, activeGoalieSlot(defendingTeam));
      }
      updatePlayRow(oldPlay, updated);
      plays[plays.findIndex((play) => play.id === oldPlay.id)] = updated;
    });
    if (!applied) {
      editPlayStatus.textContent = status.textContent;
      return;
    }
    closePlayEditor();
    renderHistory();
  });

  function collectValues() {
    return {
      ...Object.fromEntries(fields.map(({ key, input }) => [key, input.value])),
      'active-goalie-visitor': activeGoalies.visitor,
      'active-goalie-home': activeGoalies.home,
      'current-period': period.value,
      plays,
      initialGoalies,
      gameClock: { ...gameClock }
    };
  }

  function restoreValues(values) {
    const timeline = readTimeline(values);
    fields.forEach(({ key, input }) => {
      input.value = typeof values[key] === 'string' ? values[key] : '';
    });
    activeGoalies = Object.fromEntries(['visitor', 'home'].map((teamKey) => {
      const value = values[`active-goalie-${teamKey}`];
      return [teamKey, value === '0' || value === '1' ? value : ''];
    }));
    const savedPeriod = values['current-period'];
    period.value = categoryPeriod.value = ['1', '2', '3', 'OT'].includes(savedPeriod) ? savedPeriod : '1';
    ({ plays, initialGoalies, gameClock } = timeline);
    syncActiveGoalies();
    updateClocks();
    updateScoreCategory();
  }

  function renderHistory() {
    historyList.replaceChildren();
    historyList.appendChild(el('h4', '', 'Current game plays'));
    if (!plays.length) historyList.appendChild(el('p', '', 'No tracked plays yet. Existing sheet totals are preserved.'));
    const ordered = plays.slice().sort(playOrder);
    ordered.forEach((play, index) => {
      const row = el('div', 'play-history-row');
      const description = play.type === 'swap' ? `Goalie swap to #${fieldsByKey[`${play.team}-goalies-${play.slot * 2}-0`].value
        || fieldsByKey[`${play.team}-goalies-${play.slot * 2 + 1}-0`].value || '?'}`
        : play.type === 'goal' ? `Goal #${play.player}`
          : play.type === 'penalty' ? `Penalty #${play.player}: ${play.penalty}` : 'Save';
      row.appendChild(el('strong', '', `${teamNames[play.team]} ${description}`));
      row.appendChild(el('span', '', `P${play.period} ${formatClock(play.seconds * 1000)} · Added ${new Date(play.recordedAt).toLocaleString()}`));
      const actions = el('div', 'play-history-actions');
      const edit = el('button', 'source-button secondary', 'Edit');
      edit.type = 'button';
      edit.setAttribute('aria-label', `Edit ${teamNames[play.team]} ${description}`);
      edit.addEventListener('click', () => openPlayEditor(play));
      actions.appendChild(edit);
      for (const [direction, offset] of [['Earlier', -1], ['Later', 1]]) {
        const other = ordered[index + offset];
        if (!other || playOrder(play, other) !== 0) continue;
        const move = el('button', 'source-button secondary', direction);
        move.type = 'button';
        move.setAttribute('aria-label', `Move ${teamNames[play.team]} ${description} ${direction.toLowerCase()} among plays at the same time`);
        move.addEventListener('click', () => {
          if (applyPlayChange(() => {
            const first = plays.findIndex((entry) => entry.id === play.id);
            const second = plays.findIndex((entry) => entry.id === other.id);
            [plays[first], plays[second]] = [plays[second], plays[first]];
          })) renderHistory();
          else historyStatus.textContent = status.textContent;
        });
        actions.appendChild(move);
      }
      row.appendChild(actions);
      historyList.appendChild(row);
    });
    historyList.appendChild(el('h4', '', 'Saved games'));
    if (!history.length) {
      historyList.appendChild(el('p', '', 'No completed game sheets saved yet.'));
      return;
    }
    history.slice().reverse().forEach((entry) => {
      const row = el('div', 'score-sheet-history-row');
      const title = `${entry.values['visitor-team'] || 'Visitor'} ${entry.values['visitor-score'] || '0'} - `
        + `${entry.values['home-score'] || '0'} ${entry.values['home-team'] || 'Home'}`;
      row.appendChild(el('strong', '', title));
      row.appendChild(el('span', '', new Date(entry.savedAt).toLocaleString()));
      const open = el('button', 'source-button secondary', 'Edit / Resume');
      open.type = 'button';
      open.addEventListener('click', () => {
        if (!window.confirm('Load this saved game into the current editable score sheet? Save the current game first if needed.')) return;
        const previousValues = collectValues();
        try {
          restoreValues(entry.values);
        } catch (error) {
          console.error('Could not load saved game.', error);
          historyStatus.textContent = 'Could not load this saved game. Its play history or clock is invalid.';
          return;
        }
        if (!save()) {
          restoreValues(previousValues);
          historyStatus.textContent = status.textContent;
          return;
        }
        undoSnapshot = null;
        undoGoalies = null;
        undoTimeline = null;
        historyDialog.classList.add('hidden');
        document.dispatchEvent(new Event('open-game-score-sheet'));
      });
      row.appendChild(open);
      historyList.appendChild(row);
    });
  }

  categoryHistory.addEventListener('click', () => {
    historyStatus.textContent = '';
    renderHistory();
    historyDialog.classList.remove('hidden');
  });
  historyClose.addEventListener('click', () => historyDialog.classList.add('hidden'));
  historyDialog.addEventListener('click', (event) => {
    if (event.target === historyDialog) historyDialog.classList.add('hidden');
  });

  saveGame.addEventListener('click', () => {
    const values = collectValues();
    values.gameClock = { remaining: clockRemaining(), startedAt: null };
    const hasData = fields.some(({ input }) => input.value.trim());
    if (!hasData) {
      status.textContent = 'There is no game data to save.';
      status.classList.add('is-error');
      return;
    }
    const previousHistory = history;
    history = [...history, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, savedAt: Date.now(), values }].slice(-50);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch (error) {
      history = previousHistory;
      reportError('Could not save the game to history.', error);
      return;
    }
    fields.forEach(({ input }) => { input.value = ''; });
    activeGoalies = { visitor: '', home: '' };
    plays = [];
    initialGoalies = {};
    gameClock = { remaining: 900000, startedAt: null };
    period.value = categoryPeriod.value = '1';
    updateClocks();
    if (!save()) {
      restoreValues(values);
      status.textContent = 'Game saved to history, but the new sheet could not be saved. Check browser storage.';
      return;
    }
    undoSnapshot = null;
    undoGoalies = null;
    undoTimeline = null;
    status.textContent = 'Game saved to history. A blank score sheet is ready.';
  });

  function updateScoreCategory() {
    const visitor = fieldsByKey['visitor-score'].value || '0';
    const home = fieldsByKey['home-score'].value || '0';
    const label = `${teamName('visitor')} ${visitor} - ${home} ${teamName('home')}`;
    fullScore.textContent = label;
    visitorScore.textContent = visitor;
    homeScore.textContent = home;
    sheetScore.textContent = label;
    const goalies = `P${period.value}  ${goalieSummary('visitor')}  ${goalieSummary('home')}`;
    categoryScore.setAttribute('aria-label', `${label}, ${goalies}`);
    categoryGoalies.textContent = goalies;
    sheetGoalies.textContent = goalies;
  }

  function teamName(teamKey) {
    return fieldsByKey[`${teamKey}-team`].value.trim() || teamNames[teamKey];
  }

  window.SoundboardScoreSheet = {
    createCategory() {
      updateScoreCategory();
      return categoryActions;
    },
    open: () => document.dispatchEvent(new Event('open-game-score-sheet')),
    refresh: updateScoreCategory
  };

  function drawText(context, text, x, y, width, size = 11, bold = false) {
    context.font = `${bold ? 'bold ' : ''}${size}px Arial`;
    const measured = context.measureText(text).width;
    if (measured > width) {
      context.font = `${bold ? 'bold ' : ''}${Math.max(5, size * width / measured)}px Arial`;
    }
    context.fillStyle = '#111';
    context.fillText(text, x, y, width);
  }

  function renderCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = SHEET_WIDTH * 3;
    canvas.height = SHEET_HEIGHT * 3;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Canvas rendering is not available in this browser.');
    }
    context.scale(3, 3);
    context.fillStyle = '#fff';
    context.fillRect(0, 0, SHEET_WIDTH, SHEET_HEIGHT);
    context.strokeStyle = '#222';
    context.lineWidth = 0.6;
    drawText(context, 'HOCKEY GAME SCORE SHEET', 260, 23, 300, 16, true);
    metadata.forEach(({ label, x, y, width, input }) => {
      context.font = 'bold 11px Arial';
      const labelWidth = context.measureText(`${label}: `).width;
      drawText(context, `${label}:`, x, y + 15, labelWidth, 11, true);
      drawText(context, input.value, x + labelWidth + 3, y + 15, width - labelWidth - 4);
      context.beginPath();
      context.moveTo(x + labelWidth, y + 20);
      context.lineTo(x + width, y + 20);
      context.stroke();
    });
    sections.forEach(({ title, x, y, width, columns, rows, rowHeight }) => {
      context.fillStyle = '#e8edf2';
      context.fillRect(x, y, width, 22);
      context.strokeRect(x, y, width, 22);
      drawText(context, title, x + 5, y + 15, width - 10, 11, true);
      let cellX = x;
      columns.forEach(({ label, width: percent }, columnIndex) => {
        const cellWidth = width * percent / 100;
        context.fillStyle = '#f3f5f7';
        context.fillRect(cellX, y + 22, cellWidth, 18);
        context.strokeRect(cellX, y + 22, cellWidth, 18);
        drawText(context, label, cellX + 3, y + 35, cellWidth - 6, 9, true);
        rows.forEach((cells, rowIndex) => {
          const cellY = y + 40 + rowIndex * rowHeight;
          context.strokeRect(cellX, cellY, cellWidth, rowHeight);
          const { input, preset } = cells[columnIndex];
          drawText(context, input ? input.value : preset, cellX + 3, cellY + rowHeight * 0.7, cellWidth - 6, 10);
        });
        cellX += cellWidth;
      });
    });
    drawText(context, 'Game score sheet | Typed sign-offs are not digital signatures.', 16, 1039, 768, 7);
    return canvas;
  }

  function createPdf(canvas) {
    const jpeg = atob(canvas.toDataURL('image/jpeg', 0.95).split(',')[1]);
    const imageBytes = Uint8Array.from(jpeg, (character) => character.charCodeAt(0));
    const encoder = new TextEncoder();
    const chunks = [];
    const offsets = [0];
    let length = 0;
    const append = (value) => {
      const bytes = typeof value === 'string' ? encoder.encode(value) : value;
      chunks.push(bytes);
      length += bytes.length;
    };
    const object = (id, content) => {
      offsets[id] = length;
      append(`${id} 0 obj\n${content}\nendobj\n`);
    };
    append('%PDF-1.4\n');
    object(1, '<< /Type /Catalog /Pages 2 0 R >>');
    object(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    object(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Sheet 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4] = length;
    append(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imageBytes.length} >>\nstream\n`);
    append(imageBytes);
    append('\nendstream\nendobj\n');
    const content = 'q\n612 0 0 792 0 0 cm\n/Sheet Do\nQ\n';
    object(5, `<< /Length ${encoder.encode(content).length} >>\nstream\n${content}endstream`);
    const xrefOffset = length;
    append('xref\n0 6\n0000000000 65535 f \n');
    offsets.slice(1).forEach((offset) => append(`${String(offset).padStart(10, '0')} 00000 n \n`));
    append(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
    return new Blob(chunks, { type: 'application/pdf' });
  }

  download.addEventListener('click', () => {
    try {
      const pdf = createPdf(renderCanvas());
      const url = URL.createObjectURL(pdf);
      const anchor = el('a');
      anchor.href = url;
      anchor.download = 'game-score-sheet.pdf';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      if (!status.classList.contains('is-error')) {
        status.textContent = 'PDF download started.';
      }
    } catch (error) {
      reportError('Could not create the PDF. Please try again or use another browser.', error);
    }
  });

  reset.addEventListener('click', () => {
    if (!window.confirm('Reset the game score sheet? This will permanently clear all entries in this browser.')) {
      return;
    }
    const previousValues = collectValues();
    fields.forEach(({ input }) => {
      input.value = '';
    });
    activeGoalies = { visitor: '', home: '' };
    plays = [];
    initialGoalies = {};
    gameClock = { remaining: 900000, startedAt: null };
    period.value = categoryPeriod.value = '1';
    updateClocks();
    if (!save()) {
      restoreValues(previousValues);
      return;
    }
    undoSnapshot = null;
    undoGoalies = null;
    undoTimeline = null;
    status.textContent = 'Score sheet reset. All entries have been cleared.';
  });

  function closeDialog() {
    dialog.classList.add('hidden');
    const scorekeeperMode = document.body.classList.contains('scorekeeper-mode');
    document.dispatchEvent(new Event('game-score-sheet-closed'));
    if (!scorekeeperMode) {
      document.querySelector('.side-menu-toggle').focus();
    }
  }
  close.addEventListener('click', closeDialog);
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      closeDialog();
    }
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeDialog();
    }
    if (event.key === 'Tab') {
      const inputs = dialog.querySelectorAll('button, input');
      const first = inputs[0];
      const last = inputs[inputs.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
  document.addEventListener('open-game-score-sheet', () => {
    try {
      loadRoster.hidden = window.SoundboardRoster.getPlayers().length === 0;
    } catch (error) {
      loadRoster.hidden = false;
      reportError('Could not load the team roster. Check Team Roster and try again.', error);
    }
    dialog.classList.remove('hidden');
    card.scrollTop = 0;
    card.scrollLeft = 0;
    sheetInitialized = false;
    requestAnimationFrame(fitSheet);
    download.focus({ preventScroll: true });
  });
})();
