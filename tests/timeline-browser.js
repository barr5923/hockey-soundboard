async function runTimelineBrowserTests() {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const sheetKey = 'hockey-soundboard-score-sheet-v1';
  const historyKey = 'hockey-soundboard-score-sheet-history-v1';
  const originalSheet = localStorage.getItem(sheetKey);
  const originalHistory = localStorage.getItem(historyKey);
  const originalConfirm = window.confirm;
  const originalNow = Date.now;
  const sheetDialog = document.querySelector('.score-sheet-editor');
  const sheet = sheetDialog.querySelector('.game-score-sheet');
  const panel = sheetDialog.querySelector('.score-sheet-quick-controls');
  const historyDialog = document.querySelector('.score-sheet-history-editor');
  const editor = document.querySelector('[aria-labelledby="editPlayHeading"]');
  const goalieForm = document.querySelector('[aria-labelledby="goalieSwapHeading"] form');
  const button = (root, label) => {
    const result = [...root.querySelectorAll('button')].find((item) => item.textContent === label);
    assert(result, `Missing ${label}`);
    return result;
  };
  const field = (row, column) => sheet.querySelector(`[aria-label="HOME GOALTENDERS, row ${row}, ${column}"]`);
  const clock = panel.querySelector('.scorekeeper-clock input');
  const setClock = (value) => { clock.value = value; clock.dispatchEvent(new Event('change')); };
  const swap = (number) => {
    button(panel, 'Goalie Swap').click();
    const [team, choice] = goalieForm.querySelectorAll('select');
    team.value = 'home';
    team.dispatchEvent(new Event('change'));
    if ([...choice.options].some((option) => option.value === number)) choice.value = number;
    else {
      choice.value = 'new';
      choice.dispatchEvent(new Event('change'));
      goalieForm.querySelector('input').value = number;
    }
    goalieForm.requestSubmit();
    assert(goalieForm.closest('[role="dialog"]').classList.contains('hidden'), 'Goalie swap failed');
  };
  const historyRow = (description) => {
    const row = [...historyDialog.querySelectorAll('.play-history-row')].find((item) => item.textContent.includes(description));
    assert(row, `Missing play ${description}`);
    return row;
  };
  const editSwapTime = (time) => {
    button(historyRow('Goalie swap to #31'), 'Edit').click();
    assert(!editor.classList.contains('hidden'), 'Play editor did not open');
    editor.querySelector('[name="time"]').value = time;
    editor.querySelector('form').requestSubmit();
    assert(editor.classList.contains('hidden'), `Play edit failed: ${editor.textContent}`);
  };
  try {
    window.confirm = () => true;
    setViewingMode('scorekeeper');
    await new Promise((resolve) => requestAnimationFrame(resolve));
    button(sheetDialog, 'Reset Score Sheet').click();
    assert(clock.value === '15:00', 'Initial clock was not 15:00');
    swap('30');
    for (const [row, value] of [[1, '4'], [2, '2']]) {
      field(row, '1').value = value;
      field(row, 'Total').value = value;
    }
    setClock('14:30');
    button(panel, 'Home Save').click();
    setClock('14:00');
    button(panel, 'Goal').click();
    const goal = document.querySelector('.score-sheet-entry-editor:not(.hidden) form');
    goal.querySelectorAll('select')[0].value = 'visitor';
    goal.querySelector('[placeholder="Player #"]').value = '12';
    goal.requestSubmit();
    setClock('13:30');
    swap('31');
    assert(field(1, '1').value === '6' && field(2, '1').value === '3',
      'Initial recorded plays did not preserve the untracked goalie totals');
    button(panel, 'Game History').click();
    const recorded = JSON.parse(localStorage.getItem(sheetKey)).plays;
    assert(recorded.length === 4 && recorded.every((play) => Number.isFinite(Date.parse(play.recordedAt))),
      'Plays or their real-world timestamps were not persisted');
    button(historyRow('Goalie swap to #31'), 'Edit').click();
    editor.querySelector('[name="time"]').value = '14:40';
    const originalSetItem = Storage.prototype.setItem;
    try {
      Storage.prototype.setItem = function () { throw new Error('test storage failure'); };
      editor.querySelector('form').requestSubmit();
      assert(!editor.classList.contains('hidden') && editor.textContent.includes('Could not save')
        && field(1, '1').value === '6' && field(3, '1').value === ''
        && JSON.parse(localStorage.getItem(sheetKey)).plays.at(-1).seconds === 810,
        'Failed history edit did not roll back and report an error');
    } finally {
      Storage.prototype.setItem = originalSetItem;
    }
    editor.querySelector('form').requestSubmit();
    assert(editor.classList.contains('hidden'), 'History edit could not be retried after a storage failure');
    assert(field(1, '1').value === '4' && field(2, '1').value === '2'
      && field(3, '1').value === '2' && field(4, '1').value === '1'
      && field(3, 'Total').value === '2' && field(4, 'Total').value === '1',
      'Moving a swap earlier did not reassign the save and goal while preserving untracked totals');
    button(historyDialog, 'Close').click();
    button(panel, 'Undo').click();
    assert(field(1, '1').value === '6' && field(2, '1').value === '3' && field(3, '1').value === '',
      'Undo did not restore goalie statistics after editing a swap');
    button(panel, 'Game History').click();
    editSwapTime('14:30');
    assert(field(1, '1').value === '5' && field(2, '1').value === '3'
      && field(3, '1').value === '1', 'Same-time plays did not keep recorded order');
    button(historyRow('Goalie swap to #31'), 'Earlier').click();
    assert(field(1, '1').value === '4' && field(2, '1').value === '2'
      && field(3, '1').value === '2' && field(4, '1').value === '1',
      'Reordering same-time plays did not reassign the save');
    button(historyRow('Visitor Goal #12'), 'Edit').click();
    editor.querySelector('[name="strength"]').value = 'EN';
    editor.querySelector('form').requestSubmit();
    assert(editor.classList.contains('hidden') && field(3, '1').value === '1' && field(4, '1').value === '1'
      && sheet.querySelector('[aria-label="Visitor final score"]').value === '1',
      'Editing an empty-net goal did not remove only its goalie shot');
    button(historyDialog, 'Close').click();
    button(panel, 'Undo').click();
    assert(field(3, '1').value === '2' && field(4, '1').value === '1', 'Undo did not restore the edited goal');
    button(panel, 'Game History').click();
    field(3, '1').value = '0';
    button(historyRow('Goalie swap to #31'), 'Edit').click();
    editor.querySelector('[name="time"]').value = '14:45';
    editor.querySelector('form').requestSubmit();
    assert(!editor.classList.contains('hidden') && editor.textContent.includes('conflict')
      && field(1, '1').value === '4' && field(3, '1').value === '0',
      'Conflicting manual totals were not protected');
    button(editor, 'Cancel').click();
    field(3, '1').value = '2';
    button(historyDialog, 'Close').click();
    let now = originalNow();
    Date.now = () => now;
    button(panel, 'Start').click();
    now += 2500;
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert(clock.value === '13:28', 'Running clock did not count down');
    button(panel, 'Next Period').click();
    now += 3000;
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert(clock.value === '13:28' && button(panel, 'Start'), 'Next Period did not pause and keep the clock');
    button(panel, 'Period Preset').click();
    assert(clock.value === '15:00', 'Second-period preset was incorrect');
    button(panel, 'Next Period').click();
    button(panel, 'Period Preset').click();
    assert(clock.value === '12:00', 'Third-period preset was incorrect');
    button(panel, 'Start').click();
    assert(button(panel, 'Pause'), 'Clock did not start');
    button(panel, 'Pause').click();
    Date.now = originalNow;
    button(sheetDialog, 'Save Game & Start New').click();
    button(panel, 'Game History').click();
    button(historyDialog, 'Edit / Resume').click();
    assert(JSON.parse(localStorage.getItem(sheetKey)).plays.length === 4 && field(3, '1').value === '2',
      'Saved game did not restore play history and goalie totals');
    return { passed: true };
  } finally {
    window.confirm = originalConfirm;
    Date.now = originalNow;
    if (originalSheet === null) localStorage.removeItem(sheetKey); else localStorage.setItem(sheetKey, originalSheet);
    if (originalHistory === null) localStorage.removeItem(historyKey); else localStorage.setItem(historyKey, originalHistory);
    editor.classList.add('hidden');
    historyDialog.classList.add('hidden');
    sheetDialog.classList.add('hidden');
    setViewingMode('normal');
  }
}
