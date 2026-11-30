async function runScorekeeperBrowserTests() {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const sheetKey = 'hockey-soundboard-score-sheet-v1';
  const historyKey = 'hockey-soundboard-score-sheet-history-v1';
  const rosterKey = 'hockey-soundboard-roster-v1';
  const savedSheet = localStorage.getItem(sheetKey);
  const savedHistory = localStorage.getItem(historyKey);
  const savedRoster = localStorage.getItem(rosterKey);
  const originalConfirm = window.confirm;
  const wait = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const sheetDialog = document.querySelector('.score-sheet-editor');
  const sheet = sheetDialog.querySelector('.game-score-sheet');
  const panel = sheetDialog.querySelector('.score-sheet-quick-controls');
  const goalieDialog = document.querySelector('[aria-labelledby="goalieSwapHeading"]');
  const goalieForm = goalieDialog.querySelector('form');
  const field = (team, row, column) =>
    sheet.querySelector(`[aria-label="${team.toUpperCase()} GOALTENDERS, row ${row + 1}, ${column}"]`);
  const textButton = (root, text) => {
    const result = [...root.querySelectorAll('button')].find((button) => button.textContent === text);
    assert(result, `Missing ${text} button`);
    return result;
  };
  const chooseGoalie = (team, number, fromRoster = false) => {
    textButton(panel, 'Goalie Swap').click();
    assert(!goalieDialog.classList.contains('hidden'), 'Goalie swap did not open');
    const [teamSelect, choice] = goalieForm.querySelectorAll('select');
    teamSelect.value = team;
    teamSelect.dispatchEvent(new Event('change'));
    if (fromRoster) {
      assert([...choice.options].some((option) => option.value === number), 'Sheet goalie was not offered');
      choice.value = number;
    } else {
      choice.value = 'new';
      choice.dispatchEvent(new Event('change'));
      goalieForm.querySelector('input').value = number;
    }
    goalieForm.requestSubmit();
  };
  const clickPanel = (text) => textButton(panel, text).click();
  try {
    window.confirm = () => true;
    localStorage.setItem(rosterKey, JSON.stringify({ players: [
      { name: 'Starter', number: '30', position: 'G' },
      { name: 'Backup', number: '31', position: 'G' },
      { name: 'Extra goalie', number: '32', position: 'G' },
      ...Array.from({ length: 16 }, (_, index) => ({ name: `Player ${index + 1}`, number: String(index + 1), position: 'F' }))
    ] }));
    setViewingMode('scorekeeper');
    await wait();
    textButton(sheetDialog, 'Reset Score Sheet').click();
    window.SoundboardScoreSheet.open();
    const rosterDialog = document.querySelector('[aria-labelledby="gameRosterHeading"]');
    const rosterForm = rosterDialog.querySelector('form');
    textButton(sheetDialog, 'Load Home Roster').click();
    assert(!rosterDialog.classList.contains('hidden'), 'Game roster selector did not open');
    rosterForm.requestSubmit();
    assert(rosterForm.textContent.includes('between 1 and 17'), 'Oversized roster was accepted');
    const rosterCheckboxes = [...rosterForm.querySelectorAll('input[type="checkbox"]')];
    rosterCheckboxes.forEach((checkbox) => { checkbox.checked = checkbox.parentElement.textContent.includes('goalie')
      || checkbox.parentElement.textContent.includes('Starter') || checkbox.parentElement.textContent.includes('Backup'); });
    rosterCheckboxes[0].dispatchEvent(new Event('change', { bubbles: true }));
    rosterForm.requestSubmit();
    assert(rosterForm.textContent.includes('at most two goalies'), 'Third goalie was accepted');
    rosterCheckboxes.find((checkbox) => checkbox.parentElement.textContent.includes('Extra goalie')).checked = false;
    const selectedPlayer = rosterCheckboxes.find((checkbox) => checkbox.parentElement.textContent.includes('Player 1 ('));
    selectedPlayer.checked = true;
    selectedPlayer.dispatchEvent(new Event('change', { bubbles: true }));
    rosterForm.requestSubmit();
    assert(rosterForm.textContent.includes('Choose the starting goalie'), 'Two goalies did not require a starter');
    const starterSelect = rosterForm.querySelector('[aria-label="Starting goalie"]');
    starterSelect.value = [...starterSelect.options].find((option) => option.textContent.includes('Backup')).value;
    const originalSetItem = Storage.prototype.setItem;
    try {
      Storage.prototype.setItem = function () { throw new Error('test storage failure'); };
      rosterForm.requestSubmit();
      assert(!rosterDialog.classList.contains('hidden') && rosterForm.textContent.includes('Could not save')
        && field('home', 0, 'No').value === '', 'Failed roster save did not roll back');
    } finally {
      Storage.prototype.setItem = originalSetItem;
    }
    rosterForm.requestSubmit();
    assert(rosterDialog.classList.contains('hidden')
      && sheet.querySelector('[aria-label="HOME ROSTER, row 1, Player"]').value === 'Player 1'
      && sheet.querySelector('[aria-label="HOME ROSTER, row 2, Player"]').value === 'Starter'
      && sheet.querySelector('[aria-label="HOME ROSTER, row 3, Player"]').value === 'Backup'
      && field('home', 0, 'No').value === '30' && field('home', 1, 'No').value === '30'
      && field('home', 2, 'No').value === '31' && field('home', 3, 'No').value === '31',
      'Selected roster or goalie rows were not loaded');
    assert(JSON.parse(localStorage.getItem(sheetKey))['active-goalie-home'] === '1', 'Starting goalie was not persisted');
    clickPanel('Home Save');
    assert(field('home', 2, '1').value === '1' && field('home', 3, '1').value === '1'
      && field('home', 0, '1').value === '', 'Save did not use the selected starting goalie');
    clickPanel('Undo');
    textButton(sheetDialog, 'Load Home Roster').click();
    assert(rosterDialog.classList.contains('hidden') && sheetDialog.querySelector('.score-sheet-status').textContent.includes('blank'),
      'Roster loading was allowed on a nonblank score sheet');
    textButton(sheetDialog, 'Reset Score Sheet').click();
    window.SoundboardScoreSheet.open();
    textButton(sheetDialog, 'Load Home Roster').click();
    const singleSelection = [...rosterForm.querySelectorAll('input[type="checkbox"]')];
    singleSelection.forEach((checkbox) => { checkbox.checked = false; });
    singleSelection[0].dispatchEvent(new Event('change', { bubbles: true }));
    rosterForm.requestSubmit();
    assert(rosterForm.textContent.includes('between 1 and 17'), 'Empty roster selection was accepted');
    singleSelection.find((checkbox) => checkbox.parentElement.textContent.includes('Starter')).checked = true;
    singleSelection[0].dispatchEvent(new Event('change', { bubbles: true }));
    rosterForm.requestSubmit();
    assert(rosterDialog.classList.contains('hidden') && field('home', 0, 'No').value === '30',
      'A single goalie was not automatically selected as starter');
    clickPanel('Undo');
    assert(field('home', 0, 'No').value === '' && sheet.querySelector('[aria-label="HOME ROSTER, row 1, Player"]').value === '',
      'Undo did not clear the loaded roster and goalies');
    sheet.querySelector('[aria-label="Date"]').value = 'Today';
    textButton(sheetDialog, 'Load Home Roster').click();
    assert(rosterDialog.classList.contains('hidden'), 'Roster loading was allowed with game details on the sheet');
    sheet.querySelector('[aria-label="Date"]').value = '';
    assert(panel.querySelector('.sheet-score').textContent.includes('0 - 0'), 'Scorekeeper mode lacks the combined score');
    for (const text of ['Goal', 'Penalty', 'Home Save', 'Visitor Save', 'Goalie Swap', 'Undo', 'Game History']) {
      assert(textButton(panel, text).getClientRects().length, `Scorekeeper mode lacks ${text}`);
    }
    assert(![...panel.querySelectorAll('button')].some((button) => ['Home Shot', 'Visitor Shot'].includes(button.textContent)),
      'Scorekeeper mode still has separate shot buttons');
    clickPanel('Home Save');
    assert(field('home', 0, '1').value === '1' && field('home', 1, '1').value === '1',
      'Unnumbered first goalie did not retain existing quick-entry behavior');
    const rosterNumber = sheet.querySelector('[aria-label="HOME ROSTER, row 1, No"]');
    const rosterPosition = sheet.querySelector('[aria-label="HOME ROSTER, row 1, Pos"]');
    rosterNumber.value = '31';
    rosterPosition.value = 'G';
    rosterPosition.dispatchEvent(new Event('input'));
    chooseGoalie('home', '31', true);
    assert(goalieDialog.classList.contains('hidden'), 'Roster goalie was not selected');
    assert(field('home', 0, 'No').value === '31' && field('home', 1, 'No').value === '31'
      && field('home', 0, '1').value === '1' && field('home', 1, '1').value === '1',
      'First goalie did not inherit existing unnumbered first-row stats');
    const period = [...panel.querySelectorAll('label')].find((label) => label.textContent.startsWith('Period')).querySelector('select');
    period.value = '2';
    period.dispatchEvent(new Event('change'));
    clickPanel('Home Save');
    assert(field('home', 0, '2').value === '1' && field('home', 1, '2').value === '1', 'First goalie period 2 save is incorrect');
    chooseGoalie('home', '30');
    assert(goalieDialog.classList.contains('hidden') && field('home', 2, 'No').value === '30'
      && field('home', 3, 'No').value === '30', 'Second goalie was not assigned both rows');
    clickPanel('Undo');
    assert(field('home', 2, 'No').value === '' && panel.querySelector('.scorekeeper-goalies').textContent.includes('#31'),
      'Undo did not restore the previous goalie and rows');
    chooseGoalie('home', '30');
    clickPanel('Home Save');
    clickPanel('Home Save');
    assert(field('home', 2, '2').value === '2' && field('home', 3, '2').value === '2'
      && field('home', 0, '2').value === '1' && field('home', 1, '2').value === '1',
      'New goalie stats were not isolated from the first goalie');
    assert(field('home', 2, 'Total').value === '2' && field('home', 3, 'Total').value === '2',
      'Second goalie totals are incorrect');
    clickPanel('Undo');
    assert(field('home', 2, '2').value === '1' && field('home', 3, '2').value === '1'
      && field('home', 2, 'Total').value === '1' && field('home', 3, 'Total').value === '1',
      'Undo did not reverse both the save and shot');
    const nativeSetItem = Storage.prototype.setItem;
    try {
      Storage.prototype.setItem = function () { throw new Error('test storage failure'); };
      chooseGoalie('home', '31', true);
      assert(!goalieDialog.classList.contains('hidden') && goalieForm.textContent.includes('Could not save'),
        'Goalie swap did not report a storage failure');
    } finally {
      Storage.prototype.setItem = nativeSetItem;
    }
    textButton(goalieForm, 'Cancel').click();
    clickPanel('Home Save');
    assert(field('home', 2, '2').value === '2' && field('home', 0, '2').value === '1',
      'Failed swap changed the active goalie');
    clickPanel('Undo');
    chooseGoalie('visitor', '44');
    clickPanel('Visitor Save');
    assert(field('visitor', 0, '2').value === '1' && field('visitor', 1, '2').value === '1',
      'Visitor save and shot went to the wrong goalie or period');
    clickPanel('Goal');
    const eventForm = document.querySelector('.score-sheet-entry-editor:not(.hidden) form');
    const eventSelects = eventForm.querySelectorAll('select');
    eventSelects[0].value = 'home';
    eventSelects[1].value = '3';
    eventForm.querySelector('[placeholder="Player #"]').value = '12';
    eventForm.requestSubmit();
    assert(field('visitor', 0, '3').value === '1' && field('visitor', 0, 'Total').value === '2'
      && field('visitor', 1, 'Total').value === '1'
      && sheet.querySelector('[aria-label="Home final score"]').value === '1',
      'Goal was not charged to the defending active goalie');
    clickPanel('Undo');
    assert(field('visitor', 0, '3').value === '' && field('visitor', 0, 'Total').value === '1'
      && field('visitor', 1, 'Total').value === '1'
      && sheet.querySelector('[aria-label="Home final score"]').value === '', 'Undo did not restore goal and goalie stats');
    clickPanel('Goal');
    const visitorGoal = document.querySelector('.score-sheet-entry-editor:not(.hidden) form');
    const visitorGoalSelects = visitorGoal.querySelectorAll('select');
    visitorGoalSelects[0].value = 'visitor';
    visitorGoalSelects[1].value = '3';
    visitorGoal.querySelector('[placeholder="Player #"]').value = '12';
    visitorGoal.requestSubmit();
    assert(field('home', 2, '3').value === '1' && field('home', 2, 'Total').value === '2'
      && field('home', 3, '3').value === '' && field('home', 3, 'Total').value === '1',
      'Visitor goal did not add only a shot to the active home goalie');
    clickPanel('Undo');
    assert(field('home', 2, '3').value === '' && field('home', 2, 'Total').value === '1'
      && field('home', 3, 'Total').value === '1', 'Undo did not restore the home goalie after a visitor goal');
    clickPanel('Goal');
    const emptyNetForm = document.querySelector('.score-sheet-entry-editor:not(.hidden) form');
    const emptyNetSelects = emptyNetForm.querySelectorAll('select');
    emptyNetSelects[0].value = 'home';
    emptyNetSelects[2].value = 'EN';
    emptyNetForm.querySelector('[placeholder="Player #"]').value = '12';
    emptyNetForm.requestSubmit();
    assert(field('visitor', 0, 'Total').value === '1', 'Empty-net goal was incorrectly charged to a goalie');
    clickPanel('Undo');
    clickPanel('Goal');
    const nextGoal = document.querySelector('.score-sheet-entry-editor:not(.hidden) form');
    const nextSelects = nextGoal.querySelectorAll('select');
    assert(nextSelects[2].value === '', 'Empty-net setting leaked into the next goal');
    nextSelects[0].value = 'home';
    nextGoal.querySelector('[placeholder="Player #"]').value = '12';
    nextGoal.requestSubmit();
    assert(field('visitor', 0, 'Total').value === '2', 'Goal after an empty-net goal was not charged to the goalie');
    clickPanel('Undo');
    chooseGoalie('home', '31', true);
    clickPanel('Home Save');
    assert(field('home', 0, '3').value === '1' && field('home', 2, '3').value === '',
      'Switching back did not restore the first goalie or selected period');
    clickPanel('Undo');
    chooseGoalie('home', '55');
    assert(!goalieDialog.classList.contains('hidden') && goalieForm.textContent.includes('already has two goalies'),
      'A third goalie was not rejected');
    textButton(goalieForm, 'Cancel').click();
    const savedNumber = field('home', 3, 'No');
    savedNumber.value = '33';
    savedNumber.dispatchEvent(new Event('input'));
    clickPanel('Home Save');
    assert(sheetDialog.querySelector('.score-sheet-status').textContent.includes('different numbers')
      && field('home', 0, '3').value === '', 'Conflicting goalie numbers were silently assigned stats');
    savedNumber.value = '30';
    savedNumber.dispatchEvent(new Event('input'));
    chooseGoalie('home', '30', true);
    field('home', 2, '3').value = 'bad';
    clickPanel('Home Save');
    assert(field('home', 2, '3').value === 'bad'
      && sheetDialog.querySelector('.score-sheet-status').textContent.includes('whole number'),
      'Invalid goalie statistics were overwritten');
    field('home', 2, '3').value = '';
    const beforeFailure = field('home', 2, '3').value;
    const setItem = Storage.prototype.setItem;
    try {
      Storage.prototype.setItem = function () { throw new Error('test storage failure'); };
      clickPanel('Home Save');
      assert(field('home', 2, '3').value === beforeFailure
        && sheetDialog.querySelector('.score-sheet-status').textContent.includes('Could not save'),
        'Failed stat save did not roll back and report an error');
    } finally {
      Storage.prototype.setItem = setItem;
    }
    const persisted = JSON.parse(localStorage.getItem(sheetKey));
    assert(persisted['active-goalie-home'] === '1' && persisted['active-goalie-visitor'] === '0'
      && persisted['current-period'] === '3', 'Active goalies or period were not persisted with the sheet');
    textButton(sheetDialog, 'Save Game & Start New').click();
    assert(field('home', 2, 'No').value === '', 'Starting a new game did not clear goalie slots');
    clickPanel('Game History');
    const historyDialog = document.querySelector('.score-sheet-history-editor');
    textButton(historyDialog, 'Edit / Resume').click();
    assert(field('home', 2, 'No').value === '30', 'Game history did not restore goalie rows');
    clickPanel('Home Save');
    assert(field('home', 2, '3').value === '1', 'Game history did not restore the active goalie');
    sheetDialog.querySelector('[aria-label="Close score sheet"]').click();
    setViewingMode('combined');
    const combined = document.querySelector('.scorekeeper-category-buttons');
    textButton(combined, 'Home Save').click();
    assert(field('home', 2, '3').value === '2' && field('home', 3, '3').value === '2',
      'G/S quick action did not use the same goalie and period');
    assert(![...combined.querySelectorAll('button')].some((button) => ['Home Shot', 'Visitor Shot'].includes(button.textContent)),
      'G/S mode still has separate shot buttons');
    assert(combined.querySelector('[aria-label="Scorekeeper period"]').value === '3',
      'G/S did not show the current period');
    textButton(combined, 'Goalie Swap').click();
    const [swapTeam, swapChoice] = goalieForm.querySelectorAll('select');
    swapTeam.value = 'home';
    swapTeam.dispatchEvent(new Event('change'));
    swapChoice.value = '31';
    goalieForm.requestSubmit();
    textButton(combined, 'Home Save').click();
    assert(field('home', 0, '3').value === '1' && field('home', 1, '3').value === '1',
      'Goalie swap did not work from G/S mode');
    return { passed: true };
  } finally {
    window.confirm = originalConfirm;
    if (savedSheet === null) localStorage.removeItem(sheetKey);
    else localStorage.setItem(sheetKey, savedSheet);
    if (savedHistory === null) localStorage.removeItem(historyKey);
    else localStorage.setItem(historyKey, savedHistory);
    if (savedRoster === null) localStorage.removeItem(rosterKey);
    else localStorage.setItem(rosterKey, savedRoster);
    goalieDialog.classList.add('hidden');
    sheetDialog.classList.add('hidden');
    document.querySelector('.score-sheet-history-editor').classList.add('hidden');
    setViewingMode('normal');
  }
}
