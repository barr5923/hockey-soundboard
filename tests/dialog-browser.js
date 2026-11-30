async function runDialogBrowserTests() {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const layout = window.SoundboardLaptopLayout;
  const original = {
    viewport: Object.getOwnPropertyDescriptor(window, 'visualViewport'),
    preference: localStorage.getItem('hs-laptop-mode-v1'),
    focus: document.activeElement
  };
  const nativeViewport = window.visualViewport;
  const visible = {offsetTop: 0, offsetLeft: 0, width: innerWidth, height: innerHeight, scale: 1};
  const dialogs = [...document.querySelectorAll('.song-editor, .settings-panel')];
  const hidden = dialogs.map((dialog) => dialog.classList.contains('hidden'));
  const entry = document.querySelector('.score-sheet-entry-editor');
  const values = new Map([...entry.querySelectorAll('input, select')].map((input) => [input, input.value]));
  const pause = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const resize = async (top, height) => {
    visible.offsetTop = top;
    visible.height = height;
    nativeViewport.dispatchEvent(new Event('resize'));
    await pause();
  };
  const checkDialog = (dialog, top, bottom) => {
    const rect = dialog.getBoundingClientRect();
    const card = dialog.firstElementChild;
    const cardRect = card.getBoundingClientRect();
    assert(rect.top >= top - 1 && rect.bottom <= bottom + 1 && rect.left >= 0 && rect.right <= innerWidth + 1,
      'Dialog exceeded keyboard-free bounds: ' + dialog.className + JSON.stringify({rect: rect.toJSON(), top, bottom}));
    assert(cardRect.top >= rect.top && cardRect.bottom <= rect.bottom + 1
      && cardRect.left >= rect.left && cardRect.right <= rect.right + 1,
      'Form exceeded its dialog: ' + dialog.className);
    const buttons = [...card.querySelectorAll('button')].filter((button) => button.getClientRects().length);
    const last = buttons.at(-1);
    if (last) {
      last.scrollIntoView({block: 'nearest', inline: 'nearest'});
      const buttonRect = last.getBoundingClientRect();
      assert(buttonRect.top >= cardRect.top - 1 && buttonRect.bottom <= cardRect.bottom + 1,
        'Last form action is unreachable: ' + dialog.className + JSON.stringify({card: cardRect.toJSON(), button: buttonRect.toJSON(), text: last.textContent}));
    }
    card.scrollTop = 0;
  };
  try {
    Object.defineProperty(window, 'visualViewport', {configurable: true, value: visible});
    dialogs.forEach((dialog) => dialog.classList.add('hidden'));
    for (const laptop of [false, true]) {
      layout.setPreference(laptop ? 'on' : 'off');
      for (const [offset, height] of [[0, innerHeight], [0, 300], [20, 240]]) {
        await resize(offset, height);
        const bottom = laptop ? Math.min(innerHeight / 2, offset + height) : offset + height;
        for (const dialog of dialogs) {
          dialog.classList.remove('hidden');
          if (dialog.getClientRects().length) {
            checkDialog(dialog, offset, dialog.id === 'localSongManagement' ? offset + height : bottom);
            if (matchMedia('(any-pointer: coarse)').matches) {
              const inputs = [...dialog.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="file"]), select, textarea')]
                .filter((input) => input.getClientRects().length);
              assert(inputs.every((input) => parseFloat(getComputedStyle(input).fontSize) >= 16),
                'Small editable control can trigger focus zoom: ' + dialog.className
                  + JSON.stringify(inputs.filter((input) => parseFloat(getComputedStyle(input).fontSize) < 16).map((input) => input.outerHTML)));
            }
          }
          dialog.classList.add('hidden');
        }
      }
      await resize(0, innerHeight);
      window.SoundboardScoreSheet.open();
      await pause();
      const sheetDialog = document.querySelector('.score-sheet-editor');
      const sheet = sheetDialog.querySelector('.game-score-sheet');
      const sheetCard = sheetDialog.firstElementChild;
      const sheetRect = sheet.getBoundingClientRect();
      const sheetCardRect = sheetCard.getBoundingClientRect();
      assert(sheetRect.left >= sheetCardRect.left - 1 && sheetRect.right <= sheetCardRect.right + 1
        && sheetRect.top >= sheetCardRect.top - 1 && sheetRect.bottom <= sheetCardRect.bottom + 1,
        'Full score sheet does not fit initially: ' + JSON.stringify({sheet: sheetRect.toJSON(), card: sheetCardRect.toJSON()}));
      const scroll = sheetDialog.querySelector('.score-sheet-scroll');
      const initialScale = scroll.style.getPropertyValue('--score-sheet-scale');
      assert(Number(initialScale) > 0 && Number(initialScale) <= 1, 'Sheet fit scale was not applied');
      const scrollRect = scroll.getBoundingClientRect();
      assert(sheetRect.width <= scrollRect.width + 1 && sheetRect.height <= scrollRect.height + 1,
        'Score sheet does not fit its independent viewport');
      assert(scroll.scrollWidth <= scroll.clientWidth + 1 && scroll.scrollHeight <= scroll.clientHeight + 1,
        'The fitted sheet still scrolls outside its viewport');
      const hiddenSections = ['visitor-coaches', 'home-coaches', 'officials', 'visitor-contact', 'home-contact'];
      assert(hiddenSections.every((key) => getComputedStyle(sheet.querySelector(`[data-section="${key}"]`)).display === 'none'),
        'Print-only sections are visible in the editor');
      const penaltyBounds = sheet.querySelector('[data-section="visitor-penalties"]').getBoundingClientRect();
      const rosterBounds = sheet.querySelector('[data-section="visitor-roster"]').getBoundingClientRect();
      assert(penaltyBounds.bottom <= sheetRect.bottom + 1 && penaltyBounds.top < sheetRect.top + sheetRect.height * 0.7,
        'Penalties were not moved into the space left by print-only sections: '
        + JSON.stringify({ penalty: penaltyBounds.toJSON(), sheet: sheetRect.toJSON() }));
      assert(penaltyBounds.top >= rosterBounds.bottom - 1, 'Penalty and roster tables overlap');
      const checkGoalieOverlap = () => {
        for (const team of ['visitor', 'home']) {
          const scoring = sheet.querySelector(`[data-section="${team}-scoring"]`).getBoundingClientRect();
          const goalies = sheet.querySelector(`[data-section="${team}-goalies"]`).getBoundingClientRect();
          assert(scoring.bottom <= goalies.top + 0.5,
            `${team} scoring table overlaps the goalie records: ${JSON.stringify({ scoring: scoring.toJSON(), goalies: goalies.toJSON() })}`);
        }
      };
      checkGoalieOverlap();
      const checkPdf = () => {
        const official = sheet.querySelector('[data-section="officials"] input');
        const oldOfficial = official.value;
        const oldFillText = CanvasRenderingContext2D.prototype.fillText;
        const oldAnchorClick = HTMLAnchorElement.prototype.click;
        const pdfText = [];
        try {
          official.value = 'PDF official fixture';
          CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
            pdfText.push(text);
            return oldFillText.call(this, text, ...args);
          };
          HTMLAnchorElement.prototype.click = function () {};
          sheetDialog.querySelector('.score-sheet-actions button').click();
          assert(pdfText.includes('GAME OFFICIALS') && pdfText.includes('PDF official fixture')
            && pdfText.includes('VISITOR STAFF') && pdfText.includes('HOME TEAM DETAILS'),
            'PDF lost print-only sections or their saved values');
        } finally {
          official.value = oldOfficial;
          CanvasRenderingContext2D.prototype.fillText = oldFillText;
          HTMLAnchorElement.prototype.click = oldAnchorClick;
        }
      };
      const zoomIn = sheetDialog.querySelector('[aria-label="Zoom in score sheet"]');
      const zoomOut = sheetDialog.querySelector('[aria-label="Zoom out score sheet"]');
      assert(zoomOut.disabled, 'Fit is not the maximum zoom out');
      zoomIn.click();
      const zoomedScale = Number(scroll.style.getPropertyValue('--score-sheet-scale'));
      assert(zoomedScale > Number(initialScale)
        && (scroll.scrollWidth > scroll.clientWidth || scroll.scrollHeight > scroll.clientHeight),
        'Manual sheet zoom did not enlarge the scrollable sheet');
      checkGoalieOverlap();
      const sheetInput = sheet.querySelector('input');
      sheetInput.focus({ preventScroll: true });
      await pause();
      assert(Number(scroll.style.getPropertyValue('--score-sheet-scale')) === zoomedScale,
        'Focusing a field changed the sheet zoom');
      zoomOut.click();
      assert(Math.abs(Number(scroll.style.getPropertyValue('--score-sheet-scale')) - Number(initialScale)) < 0.00001
        && zoomOut.disabled, 'Zoom out went past the fitted sheet');
      const touch = (id, x, y) => new Touch({ identifier: id, target: scroll, clientX: x, clientY: y });
      const x = scrollRect.left + scrollRect.width / 2;
      const y = scrollRect.top + scrollRect.height / 2;
      scroll.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true,
        touches: [touch(1, x - 20, y), touch(2, x + 20, y)] }));
      scroll.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true,
        touches: [touch(1, x - 40, y), touch(2, x + 40, y)] }));
      assert(Number(scroll.style.getPropertyValue('--score-sheet-scale')) > Number(initialScale),
        'Pinching did not zoom the sheet');
      scroll.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [] }));
      const pinchScale = scroll.style.getPropertyValue('--score-sheet-scale');
      visible.scale = 2;
      await resize(0, Math.min(300, innerHeight));
      assert(scroll.style.getPropertyValue('--score-sheet-scale') === pinchScale,
        'Sheet was refitted during manual pinch zoom');
      visible.scale = 1;
      checkPdf();
      await pause();
      assert(scroll.style.getPropertyValue('--score-sheet-scale') === pinchScale,
        'Status or viewport changes automatically changed sheet zoom');
      sheetDialog.querySelector('[aria-label="Close score sheet"]').click();
      await resize(0, 300);
      const actions = document.querySelector('.scorekeeper-category-buttons');
      const goal = [...actions.querySelectorAll('button')].find((button) => button.textContent === 'Goal');
      goal.click();
      await pause();
      const card = entry.firstElementChild;
      assert(!entry.classList.contains('hidden') && card.querySelector('h3').textContent === 'Add Goal', 'Goal action did not open form');
      checkDialog(entry, 0, laptop ? Math.min(innerHeight / 2, 300) : 300);
      if (!laptop || innerHeight >= 600) {
        assert(card.scrollHeight <= card.clientHeight + 1, 'Complete goal form does not fit in 300px'
          + JSON.stringify({scroll: card.scrollHeight, client: card.clientHeight, children: [...card.children].map((child) => ({tag: child.tagName, rect: child.getBoundingClientRect().toJSON()}))}));
      }
      const fields = [...card.querySelectorAll('input, select')];
      assert(fields.length === 7, 'Goal form lost fields');
      assert(fields.filter((field) => field.tagName === 'INPUT').every((field) => getComputedStyle(field).fontSize === '16px'),
        'Goal inputs trigger iOS text zoom');
      const player = card.querySelector('input[placeholder="Player #"]');
      player.value = '42';
      const focused = card.querySelector('input[placeholder="Assist 2"]');
      focused.focus();
      await resize(20, 220);
      assert(player.value === '42' && document.activeElement === focused, 'Keyboard resize lost input or focus');
      const focusRect = focused.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      assert(focusRect.top >= cardRect.top && focusRect.bottom <= cardRect.bottom, 'Focused field was hidden by keyboard resize');
      visible.offsetTop = 30;
      nativeViewport.dispatchEvent(new Event('scroll'));
      await pause();
      assert(entry.getBoundingClientRect().top === 30, 'iOS visual viewport panning was ignored');
      await resize(20, 220);
      checkDialog(entry, 20, laptop ? Math.min(innerHeight / 2, 240) : 240);
      card.querySelector('button[type="button"]').click();
      for (const id of ['scoreDialog', 'scoreTeamsDialog']) {
        await resize(0, 300);
        const scoreDialog = document.getElementById(id);
        scoreDialog.classList.remove('hidden');
        await pause();
        const scoreCard = scoreDialog.firstElementChild;
        if (!laptop || innerHeight >= 600) {
          assert(scoreCard.scrollHeight <= scoreCard.clientHeight + 1,
            id + ' does not fit when the keyboard is open: ' + JSON.stringify({scroll: scoreCard.scrollHeight, client: scoreCard.clientHeight}));
        }
        await resize(20, 220);
        checkDialog(scoreDialog, 20, laptop ? Math.min(innerHeight / 2, 240) : 240);
        scoreDialog.classList.add('hidden');
      }
      const penalty = [...actions.querySelectorAll('button')].find((button) => button.textContent === 'Penalty');
      penalty.click();
      await pause();
      assert(card.querySelector('h3').textContent === 'Add Penalty' && card.querySelectorAll('input, select').length === 9,
        'Penalty action lost fields');
      checkDialog(entry, 20, laptop ? Math.min(innerHeight / 2, 240) : 240);
      card.querySelector('button[type="button"]').click();
    }
    await resize(0, innerHeight);
    layout.setPreference('off');
    assert(Math.abs(settingsPanel.getBoundingClientRect().height) < 1, 'Closed settings retained a visible overlay');
    return {passed: true};
  } finally {
    values.forEach((value, input) => { input.value = value; });
    dialogs.forEach((dialog, index) => dialog.classList.toggle('hidden', hidden[index]));
    if (original.viewport) Object.defineProperty(window, 'visualViewport', original.viewport);
    else delete window.visualViewport;
    layout.setPreference(original.preference || 'auto');
    if (original.preference === null) localStorage.removeItem('hs-laptop-mode-v1');
    nativeViewport?.dispatchEvent(new Event('resize'));
    original.focus?.focus({preventScroll: true});
  }
}
