async function runDialogBrowserTests() {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const layout = window.SoundboardLaptopLayout;
  const original = {
    viewport: Object.getOwnPropertyDescriptor(window, 'visualViewport'),
    preference: localStorage.getItem('hs-laptop-mode-v1'),
    focus: document.activeElement
  };
  const nativeViewport = window.visualViewport;
  const visible = {offsetTop: 0, offsetLeft: 0, width: innerWidth, height: innerHeight};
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
          if (dialog.getClientRects().length) checkDialog(dialog, offset, bottom);
          dialog.classList.add('hidden');
        }
      }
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
