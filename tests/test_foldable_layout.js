const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const browser = process.env.SOUNDBOARD_TEST_BROWSER || [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
].find((file) => fs.existsSync(file));
assert(browser, 'Set SOUNDBOARD_TEST_BROWSER to an Edge/Chromium executable.');
const compactKey = 'hockey-soundboard-category-grid-mobile-v1';
const expandedKey = 'hockey-soundboard-category-grid-expanded-v1';
const desktopKey = 'hockey-soundboard-category-grid-v2';
const laptopKey = 'hockey-soundboard-category-grid-laptop-v1';
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'soundboard-foldable-'));
const syncRequests = [];
const integrations = {
  enabled: { spotify: false, youtube: false, appleMusic: false },
  spotifyClientId: '', youtubeConfigured: false, oneDriveClientId: ''
};
const fixtures = {
  '/api/me': { id: 2, username: 'layout-test', emailVerified: true, isAdmin: false },
  '/api/data': { data: {} },
  '/api/integrations': integrations,
  '/api/shared-categories': { categories: [] },
  '/api/shared-audio-renames': { renames: [] },
  '/api/shared-audio': { files: [] }
};
const server = http.createServer(async (request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (Object.hasOwn(fixtures, pathname)) {
    if (pathname === '/api/data' && request.method === 'PUT') {
      let body = '';
      for await (const chunk of request) body += chunk;
      syncRequests.push(JSON.parse(body));
    }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(fixtures[pathname]));
    return;
  }
  const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!file.startsWith(`${root}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    response.writeHead(404);
    response.end('Not found');
    return;
  }
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg' };
  if (request.headers.range && path.extname(file) === '.mp3') {
    const size = fs.statSync(file).size;
    const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range);
    if (!match) {
      response.writeHead(416, { 'Content-Range': `bytes */${size}` });
      response.end();
      return;
    }
    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    response.writeHead(206, { 'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(response);
    return;
  }
  const headers = { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' };
  if (path.extname(file) === '.mp3') {
    headers['Content-Length'] = fs.statSync(file).size;
    headers['Accept-Ranges'] = 'bytes';
  }
  response.writeHead(200, headers);
  fs.createReadStream(file).pipe(response);
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(read, message) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await sleep(50);
  }
  throw new Error(message);
}

async function main() {
  let process;
  let socket;
  let cdp;
  const errors = [];
  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${server.address().port}`;
    process = spawn(browser, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required',
      '--enable-experimental-web-platform-features',
      '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
    process.on('error', (error) => errors.push(error.message));
    const portFile = path.join(profile, 'DevToolsActivePort');
    const port = await until(() => fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').split('\n')[0], 'Browser debugging port did not start.');
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    let sequence = 0;
    const pending = new Map();
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.method === 'Runtime.exceptionThrown') {
        errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
      }
      if (!message.id) return;
      const callbacks = pending.get(message.id);
      pending.delete(message.id);
      if (!callbacks) return;
      if (message.error) callbacks.reject(new Error(message.error.message));
      else callbacks.resolve(message.result);
    });
    cdp = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      const timeout = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Browser command timed out: ${method} ${params.expression?.slice(0, 160) || ''}`));
      }, 30000);
      pending.set(id, {
        resolve: (result) => { clearTimeout(timeout); resolve(result); },
        reject: (error) => { clearTimeout(timeout); reject(error); }
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async (expression) => {
      const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
      return result.result.value;
    };
    const check = (body) => evaluate(`(() => {
      const assert = (value, message) => { if (!value) throw new Error(message); };
      const assertAutoTextInside = (button) => {
        const label = button.querySelector('.playlist-autoplay-label') || button;
        const original = label.textContent;
        try {
          for (const text of ['Auto On', 'Auto Off']) {
            label.textContent = text;
            const range = document.createRange();
            range.selectNodeContents(label);
            const textRect = range.getBoundingClientRect();
            const bounds = button.getBoundingClientRect();
            assert(textRect.left >= bounds.left - 0.5 && textRect.right <= bounds.right + 0.5
              && textRect.top >= bounds.top - 0.5 && textRect.bottom <= bounds.bottom + 0.5,
              text + ' overflows its button: ' + JSON.stringify({button: bounds.toJSON(), text: textRect.toJSON()}));
          }
        } finally {
          label.textContent = original;
        }
      };
      ${body}
    })()`);
    const metrics = async (width, height, screenWidth = width, screenHeight = height, touch = true) => {
      await cdp('Emulation.setTouchEmulationEnabled', { enabled: touch });
      await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'any-pointer', value: touch ? 'coarse' : 'fine' }] });
      await cdp('Emulation.setDeviceMetricsOverride', {
        width, height, screenWidth, screenHeight, deviceScaleFactor: touch ? 3 : 1, mobile: touch
      });
      await evaluate("if (typeof state !== 'undefined') updateCategoryGridLayout()");
      await sleep(100);
    };
    const ready = () => until(() => evaluate("typeof state !== 'undefined' && document.querySelectorAll('.playlist-column').length > 1"), 'Soundboard did not load.');
    await cdp('Runtime.enable');
    await cdp('Network.enable');
    await cdp('Network.setBlockedURLs', { urls: ['https://*'] });
    await metrics(393, 852);
    await cdp('Page.navigate', { url });
    await ready();
    await check(`assert(document.getElementById('laptopModeToggle').hidden, 'Normal phone exposes Laptop mode');
      assert(document.getElementById('laptopModePreferenceRow').hidden, 'Normal phone exposes Laptop settings');`);
    await check(`const builtin = document.getElementById('builtinSoundToggle');
      const visibility = document.querySelector('.category-visibility-picker');
      assert(builtin.textContent === '+' && builtin.getAttribute('aria-label') === 'Expand Built-in sounds'
        && builtin.getBoundingClientRect().width >= 44 && builtin.getBoundingClientRect().height >= 44,
        'Built-in sounds does not have an accessible compact touch control');
      assert(Math.abs(builtin.getBoundingClientRect().top - visibility.getBoundingClientRect().top) < 2,
        'Board options are not on the same line');
      assert(!document.querySelector('.tips-box'), 'Good vibe tips remain on the board');
      window.headerTop = document.querySelector('.normal-header').getBoundingClientRect().top;
      boardScroller.scrollTop = 400;`);
    await sleep(100);
    await check(`assert(boardScroller.scrollTop > 0 && Math.abs(document.querySelector('.normal-header').getBoundingClientRect().top - window.headerTop) < 1,
      'Normal header did not remain visible while scrolling the categories');
      boardScroller.scrollTop = 0;
      const before = boardElement.getBoundingClientRect().top;
      setStatus('Temporary feedback fixture');
      assert(getComputedStyle(document.getElementById('status')).opacity === '1'
        && Math.abs(boardElement.getBoundingClientRect().top - before) < 1,
        'Feedback was not displayed without taking board space');`);
    await sleep(4200);
    await check(`assert(getComputedStyle(document.getElementById('status')).opacity === '0',
      'Feedback did not disappear');
      boardScroller.style.setProperty('--board-inset-right', '80px');
      updateCategoryGridLayout();
      const board = boardScroller.getBoundingClientRect();
      assert(board.left <= 1 && board.right >= innerWidth - 1
        && [...boardElement.querySelectorAll('.playlist-column')].every((card) =>
          card.getBoundingClientRect().right <= board.right - 79),
        'The board did not extend into the safe-area gutter while keeping cards clear');`);
    const gutterSwipe = await evaluate(`(() => {
      const rect = boardScroller.getBoundingClientRect();
      return {start: {x: rect.right - 15, y: rect.bottom - 50},
        end: {x: rect.right - 15, y: rect.bottom - 180}, scale: visualViewport.scale};
    })()`);
    await cdp('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [gutterSwipe.start]});
    await cdp('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [gutterSwipe.end]});
    await cdp('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await sleep(1000);
    await check(`assert(boardScroller.scrollTop > 0, 'Swiping in the right gutter did not scroll the board');
      assert(visualViewport.scale === ${gutterSwipe.scale}, 'Swiping in the right gutter changed page zoom');`);
    await cdp('Page.reload');
    await ready();
    await check(`boardScroller.scrollTop = 0;
      state.hiddenCategories = new Set(Object.keys(state.playlists).filter((key) => !['our-goal', 'their-goal'].includes(key)));
      state.mobileCategoryLayouts.compact = {
        'our-goal': {w: 0.5, h: 3, col: 0, row: 0},
        'their-goal': {w: 0.5, h: 3, col: 0, row: 4}
      };
      renderBoard();
      boardScroller.scrollTop = 0;`);
    await sleep(100);
    const phoneMove = await evaluate(`(() => {
      const card = boardElement.querySelector('[data-category-key="our-goal"]');
      const grip = card.querySelector('.category-grab-bar').getBoundingClientRect();
      return {start: {x: grip.left + grip.width / 2, y: grip.top + grip.height / 2},
        end: {x: grip.left + grip.width / 2 + 2 * (categoryGrid.cellWidth + 10), y: grip.top + grip.height / 2},
        hit: document.elementFromPoint(grip.left + grip.width / 2, grip.top + grip.height / 2)?.outerHTML.slice(0, 250),
        scrollTop: boardScroller.scrollTop, url: location.href};
    })()`);
    await cdp('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [phoneMove.start]});
    await cdp('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [phoneMove.end]});
    const phoneMoveState = await evaluate(`({key: state.categoryDragKey, slot: boardElement.querySelector('.category-drop-slot')?.outerHTML,
      board: boardElement.getBoundingClientRect().toJSON(), placement: [...categoryGrid.placement]})`);
    await cdp('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    const afterPhoneMove = await evaluate(`({url: location.href, gridType: typeof categoryGrid})`);
    assert.equal(afterPhoneMove.gridType, 'object', `Page changed after drag: ${JSON.stringify({phoneMove, phoneMoveState, afterPhoneMove})}`);
    await check(`assert(categoryGrid.placement.get('our-goal').col === 2
        && categoryGrid.placement.get('their-goal').row === 4,
      'Normal phone touch drag did not move freely without reflow: ' + ${JSON.stringify(JSON.stringify({phoneMove, phoneMoveState}))}
        + ' after=' + JSON.stringify([...categoryGrid.placement]));
      moveCategoryWithKeyboard(new KeyboardEvent('keydown', {key: 'ArrowLeft'}), 'our-goal');
      assert(categoryGrid.placement.get('our-goal').col === 1, 'Phone keyboard movement did not use the free grid');
      moveCategoryWithKeyboard(new KeyboardEvent('keydown', {key: 'ArrowRight'}), 'our-goal');
      moveCategoryWithKeyboard(new KeyboardEvent('keydown', {key: 'ArrowRight'}), 'our-goal');
      assert(categoryGrid.placement.get('our-goal').col === 2, 'Phone category moved outside the grid');
      assert(JSON.parse(localStorage.getItem('${compactKey}'))['our-goal'].col === 0.5,
        'Phone grid position was not saved');`);
    const scrollDrag = await evaluate(`(() => {
      const grip = boardElement.querySelector('[data-category-key="our-goal"] .category-grab-bar').getBoundingClientRect();
      const board = boardScroller.getBoundingClientRect();
      return {start: {x: grip.left + grip.width / 2, y: grip.top + grip.height / 2},
        bottom: {x: grip.left + grip.width / 2, y: board.bottom - 10},
        top: {x: grip.left + grip.width / 2, y: board.top + 10}};
    })()`);
    await cdp('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [scrollDrag.start]});
    await cdp('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [scrollDrag.bottom]});
    await sleep(250);
    const scrolledDown = await evaluate('boardScroller.scrollTop');
    assert(scrolledDown > 0, 'Dragging near the bottom did not scroll the board');
    await cdp('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [scrollDrag.top]});
    await sleep(250);
    assert(await evaluate('boardScroller.scrollTop') < scrolledDown, 'Dragging near the top did not scroll the board back');
    await cdp('Input.dispatchTouchEvent', {type: 'touchCancel', touchPoints: []});
    await cdp('Page.reload');
    await ready();
    await check(`assert(categoryGrid.placement.get('our-goal').col === 2
        && categoryGrid.placement.get('their-goal').row === 4,
      'Phone grid positions were not restored after reload');
      state.hiddenCategories = new Set();
      state.mobileCategoryLayouts.compact = {};
      localStorage.removeItem('${compactKey}');
      renderBoard();`);
    await metrics(320, 700);
    await check(`const builtin = document.getElementById('builtinSoundToggle');
      const summary = document.querySelector('.category-visibility-picker summary');
      const bounds = (element) => { const range = document.createRange(); range.selectNodeContents(element); return range; };
      assert(builtin.getBoundingClientRect().right <= summary.getBoundingClientRect().left
        && bounds(summary).getClientRects().length === 1
        && bounds(summary).getBoundingClientRect().right <= summary.getBoundingClientRect().right + 1,
        'Board options do not fit on one line on a narrow phone');`);
    for (const [width, height] of [[320, 700], [393, 852], [768, 1024], [1280, 900]]) {
      await metrics(width, height);
      await check(`const toggle = document.getElementById('builtinSoundToggle');
        const content = document.getElementById('builtinSoundContent');
        const options = document.querySelector('.board-options');
        const beforeScale = visualViewport.scale;
        toggle.click();
        assert(toggle.getAttribute('aria-expanded') === 'true' && !content.classList.contains('hidden'),
          'Built-in sounds did not expand');
        const buttons = [...content.querySelectorAll('.builtin-sound-button')];
        assert(buttons.length > 0, 'Built-in sounds are missing');
        const longName = buttons[0].cloneNode(true);
        longName.textContent = 'LongSoundName'.repeat(12);
        buttons[0].parentElement.appendChild(longName);
        try {
          assert(content.clientWidth >= options.clientWidth - 2 && content.scrollWidth <= content.clientWidth + 1,
            'Built-in sounds require horizontal scrolling at ${width}px: ' + JSON.stringify({
              contentWidth: content.clientWidth, scrollWidth: content.scrollWidth, optionsWidth: options.clientWidth}));
          const contentBounds = content.getBoundingClientRect();
          assert([...buttons, longName].every((button) => {
            const rect = button.getBoundingClientRect();
            return rect.left >= contentBounds.left - 1 && rect.right <= contentBounds.right + 1
              && button.scrollWidth <= button.clientWidth + 1 && rect.height >= 42;
          }), 'Built-in sound buttons overflow or are too small at ${width}px');
          if (content.scrollHeight > content.clientHeight) {
            content.scrollTop = content.scrollHeight;
            assert(content.scrollTop > 0, 'Built-in sounds cannot be scrolled vertically');
          }
          assert(visualViewport.scale === beforeScale, 'Expanding built-in sounds changed page zoom');
        } finally {
          longName.remove();
          toggle.click();
        }
        assert(toggle.getAttribute('aria-expanded') === 'false' && content.classList.contains('hidden'),
          'Built-in sounds did not collapse');`);
    }
    await metrics(393, 852);
    await evaluate(`state.hiddenCategories = new Set(Object.keys(state.playlists).filter((key) => !['our-goal', 'their-goal'].includes(key)));
      state.mobileCategoryLayouts.compact = {
        'our-goal': {w: 0.25, h: 3, col: 0, row: 0},
        'their-goal': {w: 0.25, h: 3, col: 0, row: 3},
        'scorekeeper': {w: 1, h: 4, col: 1, row: 8}
      };
      state.playlists['our-goal'] = [{name: 'Song one', mood: 'neutral', played: false}];
      state.playlists['their-goal'] = [{name: 'Song two', mood: 'neutral', played: false}];
      saveCategorySizes(true, 'compact');
      renderBoard();
      window.savedBeforeRotation = localStorage.getItem('${compactKey}');`);
    await metrics(764, 535);
    await evaluate(`(async () => {
      document.documentElement.style.minHeight = '200vh';
      window.scrollTo(0, 100);
      if (window.scrollY < 1) throw new Error('Could not simulate a displaced document');
      window.screen.orientation.dispatchEvent(new Event('change'));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (window.scrollY !== 0) throw new Error('Rotation did not restore the document position');
      document.documentElement.style.minHeight = '';
    })()`);
    await check(`assert(localStorage.getItem('${compactKey}') === window.savedBeforeRotation,
        'Rotation overwrote a saved category layout');
      assert(document.querySelector('.team-logo').getBoundingClientRect().height <= 48,
        'Landscape logo did not shrink');
      assert(document.querySelector('.team-logo').getBoundingClientRect().left >= document.querySelector('.side-menu-toggle').getBoundingClientRect().right,
        'Landscape logo is obscured by the menu');
      const options = document.querySelector('.board-options');
      assert(boardScroller.contains(options), 'Board options are not in the board scroller');
      const first = boardElement.querySelector('[data-category-key="our-goal"]');
      const second = boardElement.querySelector('[data-category-key="their-goal"]');
      assert(resizeCategoryCard('our-goal', 1, 2), 'First category could not shrink');
      assert(resizeCategoryCard('their-goal', 1, 2), 'Second category could not shrink');
      moveCategoryWithKeyboard(new KeyboardEvent('keydown', {key: 'ArrowUp'}), 'their-goal');
      boardScroller.scrollTop = options.getBoundingClientRect().height + 12;
      const visible = boardScroller.getBoundingClientRect();
      for (const card of [first, second]) {
        const rect = card.getBoundingClientRect();
        const list = card.querySelector('.track-list').getBoundingClientRect();
        const song = card.querySelector('.track-button').getBoundingClientRect();
        const footer = card.querySelector('.playlist-footer').getBoundingClientRect();
        assert(rect.top >= visible.top - 1 && rect.bottom <= visible.bottom + 1,
          'Two short landscape cards do not fit: ' + JSON.stringify({card: rect.toJSON(), visible: visible.toJSON()}));
        assert(song.top >= list.top - 1 && song.bottom <= list.bottom + 1 && footer.bottom <= rect.bottom,
          'A short landscape card clips its song or controls: ' + JSON.stringify({card: rect.toJSON(), list: list.toJSON(), song: song.toJSON(), footer: footer.toJSON()}));
      }
      assert(options.getBoundingClientRect().bottom <= visible.top + 1,
        'Board options did not scroll away');`);
    await cdp('Page.reload');
    await ready();
    await check(`assert(state.mobileCategorySizes['our-goal'].h === 2 && state.mobileCategorySizes['their-goal'].h === 2,
      'Short category heights were not restored after reload');`);
    await metrics(1024, 600);
    await check(`state.hiddenCategories = new Set(Object.keys(state.playlists).filter((key) => key !== 'our-goal'));
      state.mobileCategoryLayouts.expanded = {'our-goal': {w: 0.25, h: 2, col: 0, row: 0}};
      state.playlists['our-goal'] = [{name: 'Song one', mood: 'neutral', played: false}];
      renderBoard();
      const card = boardElement.querySelector('[data-category-key="our-goal"]');
      const rect = card.getBoundingClientRect();
      const list = card.querySelector('.track-list').getBoundingClientRect();
      const song = card.querySelector('.track-button').getBoundingClientRect();
      const footer = card.querySelector('.playlist-footer').getBoundingClientRect();
      assert(rect.width < 96, 'Narrow landscape fixture is too wide');
      assert(song.top >= list.top - 1 && song.bottom <= list.bottom + 1 && footer.bottom <= rect.bottom,
        'Narrow short category clips its song or controls: ' + JSON.stringify({card: rect.toJSON(), list: list.toJSON(), song: song.toJSON(), footer: footer.toJSON()}));
      const scorekeeper = boardElement.querySelector('.scorekeeper-category-actions');
      assert(scorekeeper.scrollHeight > scorekeeper.clientHeight, 'Scorekeeper overflow fixture is not tall enough');
      scorekeeper.scrollTop = scorekeeper.scrollHeight;
      assert(scorekeeper.scrollTop > 0, 'Scorekeeper controls cannot scroll in landscape');`);
    if (globalThis.process.env.SOUNDBOARD_LAYOUT_QUICK === '1') {
      assert.deepEqual(errors, [], 'Browser JavaScript errors');
      console.log('PASS: focused normal-mode scrolling, touch movement, responsive sounds, landscape short cards, and reload.');
      return;
    }
    await cdp('Page.reload');
    await ready();
    await metrics(393, 852);
    await evaluate(`localStorage.setItem('${compactKey}', JSON.stringify({'our-goal': {w: 0.5, h: 5, order: 0}}));
      localStorage.setItem('${desktopKey}', JSON.stringify({'our-goal': {w: 1, h: 6, col: 0, row: 0}}));`);
    await cdp('Page.reload');
    await ready();
    await check(`assert(isMobileBoardLayout() && state.mobileLayoutProfile === 'compact', 'Front screen profile');
      assert(state.mobileCategorySizes['our-goal'].w === 0.5, 'Existing compact layout was lost');
      assert(resizeCategoryCard('our-goal', 1, 5), 'Compact resize failed');
      assert(moveMobileCategory('our-goal', 'their-goal', true), 'Compact reorder failed');`);
    const compact = await evaluate(`localStorage.getItem('${compactKey}')`);
    const desktop = await evaluate(`localStorage.getItem('${desktopKey}')`);
    const songs = await evaluate('JSON.stringify(state.playlists)');
    await metrics(768, 1024);
    await check(`assert(state.mobileLayoutProfile === 'expanded', 'Inside screen profile');
      assert(Object.keys(state.mobileCategorySizes).length === 0, 'Inside inherited compact changes');
      assert(categoryGrid.columns >= 8, 'Inside screen did not use multiple columns');
      assert(resizeCategoryCard('our-goal', 2, 3), 'Inside resize failed');
      assert(moveMobileCategory('our-goal', 'clock-stops', true), 'Inside reorder failed');`);
    const expanded = await evaluate(`localStorage.getItem('${expandedKey}')`);
    const insideOrder = await evaluate('mobileCategoryOrder()');
    await evaluate(`boardElement.style.display = 'none'; renderBoard();
      boardElement.style.display = '';`);
    await until(() => evaluate(`!!boardElement.querySelector('[data-category-key="our-goal"]').style.gridColumn`),
      'Categories did not recover when the temporarily hidden board became measurable');
    assert.equal(await evaluate(`localStorage.getItem('${expandedKey}')`), expanded,
      'Recovering a hidden board altered the saved inside layout');
    await evaluate("boardElement.style.width = '50%'");
    await until(() => evaluate('categoryGrid.columns === 4'),
      'Board width change without a window resize did not update the grid');
    await evaluate("boardElement.style.width = ''");
    await until(() => evaluate('categoryGrid.columns >= 8'),
      'Board did not restore its grid after width recovered');
    await check(`setViewingMode('combined');
      const toolbar = document.querySelector('.topbar');
      const originalRect = toolbar.getBoundingClientRect;
      try {
        toolbar.getBoundingClientRect = () => ({ top: boardElement.getBoundingClientRect().top, height: 100 });
        updateCategoryGridLayout();
        assert(boardElement.getBoundingClientRect().height >= 80, 'Transient toolbar geometry collapsed the game board');
      } finally {
        toolbar.getBoundingClientRect = originalRect;
      }
      boardElement.style.height = '80px';
      toolbar.style.paddingBottom = '14px';`);
    await until(() => evaluate('boardElement.getBoundingClientRect().height > 100'),
      'Game board did not recover after toolbar geometry settled');
    await evaluate("document.querySelector('.topbar').style.paddingBottom = ''; setViewingMode('normal');");
    await metrics(669, 902, 393, 852);
    await check("assert(state.mobileLayoutProfile === 'expanded', 'Stale outer-screen metrics selected compact layout after unfolding');");
    assert.equal(await evaluate('JSON.stringify(state.mobileCategorySizes)'), expanded, 'Stale screen metrics lost inner layout');
    await evaluate(`document.getElementById('soundboardTitleEditor').classList.remove('hidden');
      document.getElementById('soundboardTitleInput').focus();`);
    await metrics(669, 400, 393, 852);
    await check("assert(state.mobileLayoutProfile === 'expanded', 'Keyboard with stale screen metrics changed inner profile');");
    await evaluate("document.activeElement.blur(); document.getElementById('soundboardTitleEditor').classList.add('hidden');");
    await metrics(669, 902, 393, 852);
    await metrics(393, 852, 669, 902);
    assert.equal(await evaluate('JSON.stringify(state.mobileCategorySizes)'), compact, 'Stale inner-screen metrics lost outer layout');
    await metrics(768, 1024);
    await metrics(1024, 768);
    assert.equal(await evaluate(`JSON.stringify(state.mobileCategorySizes)`), expanded, 'Rotation changed inside layout');
    await metrics(1024, 400, 1024, 768);
    await check("assert(state.mobileLayoutProfile === 'expanded', 'Keyboard switched screen profiles');");
    assert.equal(await evaluate(`localStorage.getItem('${compactKey}')`), compact);
    await metrics(852, 393);
    await check("assert(state.mobileLayoutProfile === 'compact', 'Rotated front screen used inside profile');");
    assert.equal(await evaluate('JSON.stringify(state.mobileCategorySizes)'), compact);
    await metrics(393, 852);
    assert.equal(await evaluate('JSON.stringify(state.mobileCategorySizes)'), compact, 'Front layout did not restore');
    await check(`const card = boardElement.querySelector('[data-category-key="our-goal"]');
      const rect = card.getBoundingClientRect();
      beginCategoryCardResize(new PointerEvent('pointerdown', {button: 0, clientX: rect.right, clientY: rect.bottom}), 'our-goal', card);`);
    await metrics(768, 1024);
    await evaluate("document.dispatchEvent(new PointerEvent('pointermove', {clientX: 500, clientY: 600}));");
    assert.equal(await evaluate('JSON.stringify(state.mobileCategorySizes)'), expanded, 'Cross-screen resize altered inside layout');
    await metrics(393, 852);
    const grab = await evaluate(`(() => {
      const handle = boardElement.querySelector('[data-category-key="our-goal"] .category-grab-bar');
      handle.scrollIntoView({block: 'center'});
      const rect = handle.getBoundingClientRect();
      return {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2};
    })()`);
    await cdp('Input.dispatchMouseEvent', {type: 'mousePressed', ...grab, button: 'left', clickCount: 1});
    await cdp('Input.dispatchMouseEvent', {type: 'mouseMoved', x: grab.x + 10, y: grab.y + 10, button: 'left', buttons: 1});
    await check("assert(state.categoryDragKey === 'our-goal', 'Drag fixture did not start');");
    await metrics(768, 1024);
    await cdp('Input.dispatchMouseEvent', {type: 'mouseReleased', ...grab, button: 'left', clickCount: 1});
    await check("assert(state.categoryDragKey === null, 'Cross-screen drag was not cancelled');");
    assert.equal(await evaluate(`localStorage.getItem('${compactKey}')`), compact, 'Cross-screen drag altered front layout');
    assert.equal(await evaluate(`localStorage.getItem('${expandedKey}')`), expanded, 'Cross-screen drag altered inside layout');
    await check(`window.scrollTo(0, 0);
      state.gameMode = true; document.body.classList.add('game-mode'); renderBoard();
      const cards = [...boardElement.querySelectorAll('.playlist-column')].sort((a, b) => Number(a.style.order) - Number(b.style.order));
      assert(cards.map((card) => card.dataset.categoryKey).join() === ${JSON.stringify(insideOrder.join())}, 'Game mode displayed wrong inside order');
      assert(cards.every((card) => !card.querySelector('.playlist-footer') || getComputedStyle(card.querySelector('.playlist-footer')).display === 'none'), 'Game mode footer regression');
      assert(!boardElement.classList.contains('board-mobile'), 'Game mode grid regression');
      state.gameMode = false; document.body.classList.remove('game-mode'); renderBoard();`);
    await evaluate(`for (let index = 0; index < 6; index++) state.playlists['layout-stress-' + index] = [];
      state.playlists['layout-stress-0'] = [{name: 'Play button fixture', played: false}];
      state.gameMode = true; document.body.classList.add('game-mode'); renderBoard();`);
    for (const [width, height, touch = true] of [[300, 568], [320, 568], [393, 852], [669, 902], [951, 620], [1280, 900, false]]) {
      await metrics(width, height, width, height, touch);
      await check(`const boardRect = boardElement.getBoundingClientRect();
        const cards = [...boardElement.querySelectorAll('.playlist-column')];
        const scoreCard = boardElement.querySelector('.scorekeeper-category');
        const regular = cards.filter((card) => card !== scoreCard);
        const columns = getComputedStyle(boardElement).gridTemplateColumns.split(' ').length;
        const scoreRect = scoreCard.getBoundingClientRect();
        const regularRect = regular[0].getBoundingClientRect();
        const gap = parseFloat(getComputedStyle(boardElement).columnGap);
        assert(Math.abs(scoreRect.width - (regularRect.width * Math.min(2, columns) + (columns > 1 ? gap : 0))) < 1,
          'Scorekeeper did not span two category slots at ${width}x${height}');
        assert(cards.every((card) => {
          const rect = card.getBoundingClientRect();
          return rect.top >= boardRect.top - 1 && rect.bottom <= boardRect.bottom + 1
            && rect.left >= boardRect.left - 1 && rect.right <= boardRect.right + 1;
        }), 'A category is outside the visible game board at ${width}x${height}');
        assert(boardElement.scrollHeight <= boardElement.clientHeight + 1, 'Game board unexpectedly scrolls at ${width}x${height}');
        for (const card of regular) {
          const rect = card.getBoundingClientRect();
          const play = card.querySelector('.playlist-play');
          const title = play.querySelector('.playlist-play-title');
          const titleRect = title.getBoundingClientRect();
          const grip = card.querySelector('.category-grab-bar');
          const gripRect = grip.getBoundingClientRect();
          assert(gripRect.left <= rect.left + 2 && gripRect.right >= rect.right - 2
            && Math.abs(gripRect.top - rect.top) <= 1 && getComputedStyle(grip, '::after').top === '0px',
            'Game mode grip does not span the card: ' + JSON.stringify({card: rect.toJSON(), grip: gripRect.toJSON()}));
          assert(getComputedStyle(card).userSelect === 'none', 'Game category text can be selected');
          const playRect = play.getBoundingClientRect();
          assert(document.elementFromPoint((playRect.left + playRect.right) / 2, (playRect.top + playRect.bottom) / 2) === play,
            'Grab target blocks the play button');
          assertAutoTextInside(card.querySelector('.playlist-autoplay'));
          const icon = getComputedStyle(play, '::before');
          assert(title.textContent === formatCategoryTitle(card.dataset.categoryKey)
            && getComputedStyle(card.querySelector('.playlist-header h2')).display === 'none'
            && icon.borderLeftColor === 'rgb(255, 255, 255)'
            && parseFloat(icon.borderLeftWidth) > 0 && Number(icon.opacity) >= 0.5 && Number(icon.opacity) < 1
            && Math.abs(parseFloat(icon.left) - play.clientWidth / 2) < 1
            && play.getAttribute('aria-label').startsWith('Play '),
            'Category play button lacks its title or white, accessible play triangle');
          assert(getComputedStyle(title).textAlign === 'center'
            && Math.abs((titleRect.left + titleRect.right) / 2 - (playRect.left + playRect.right) / 2) < 1
            && titleRect.left >= playRect.left && titleRect.right <= playRect.right
            && titleRect.top >= playRect.top && titleRect.bottom <= playRect.bottom,
            'Game category title is not centered within Play');
          for (const button of card.querySelectorAll('.playlist-play, .playlist-autoplay, .playlist-reset, .playlist-shuffle')) {
            const bounds = button.getBoundingClientRect();
            assert(bounds.width > 0 && bounds.height > 0 && bounds.left >= rect.left - 0.5
              && bounds.right <= rect.right + 0.5 && bounds.top >= rect.top - 0.5 && bounds.bottom <= rect.bottom + 0.5,
              'Category action clipped at ${width}x${height}: ' + button.className + JSON.stringify({card: rect.toJSON(), button: bounds.toJSON()}));
          }
        }
        const titleButton = regular[0].querySelector('.playlist-play');
        const longTitle = titleButton.querySelector('.playlist-play-title');
        const originalTitle = longTitle.textContent;
        try {
          for (const text of ['W'.repeat(60), 'A very long category name with lots of words and numbers 1234567890', 'Hockey 🏒 Goal 🚨'.repeat(8)]) {
            longTitle.textContent = text;
            updateCategoryGridLayout();
            const range = document.createRange();
            range.selectNodeContents(longTitle);
            const textRect = range.getBoundingClientRect();
            const bounds = titleButton.getBoundingClientRect();
            assert(textRect.width > 0 && textRect.left >= bounds.left - 0.5 && textRect.right <= bounds.right + 0.5
              && textRect.top >= bounds.top - 0.5 && textRect.bottom <= bounds.bottom + 0.5
              && longTitle.scrollWidth <= longTitle.clientWidth + 1,
              'Full category title does not fit at ${width}x${height}: '
                + JSON.stringify({text, button: bounds.toJSON(), title: textRect.toJSON()}));
          }
        } finally {
          longTitle.textContent = originalTitle;
          updateCategoryGridLayout();
        }
        const actions = scoreCard.querySelector('.scorekeeper-category-buttons');
        const buttons = [...actions.querySelectorAll('button')];
        assert(buttons.every((button) => getComputedStyle(button).display !== 'none'), 'Game mode hid a scorekeeper action');
        const firstRect = buttons[0].getBoundingClientRect();
        assert(firstRect.bottom <= actions.getBoundingClientRect().bottom + 1,
          'First scorekeeper action is not visible at ${width}x${height}');
        actions.scrollTop = actions.scrollHeight;
        const actionRect = actions.getBoundingClientRect();
        const lastRect = buttons.at(-1).getBoundingClientRect();
        assert(actions.clientHeight > 0 && lastRect.bottom <= actionRect.bottom + 1 && lastRect.top >= actionRect.top - 1,
          'Last scorekeeper action cannot be reached by scrolling at ${width}x${height}: '
            + JSON.stringify({ actions: actionRect.toJSON(), last: lastRect.toJSON(), scrollHeight: actions.scrollHeight, clientHeight: actions.clientHeight, scrollTop: actions.scrollTop }));
        actions.scrollTop = 0;
        const sides = [...scoreCard.querySelectorAll('.scorekeeper-score-side')];
        assert(sides.map((side) => getComputedStyle(side, '::before').content).join() === '"V","H"',
          'Scorekeeper watermarks are missing');
        assert(getComputedStyle(scoreCard.querySelector('.scorekeeper-score-full')).display === 'none', 'Full score labels are visible in game mode');`);
      if (width === 393) {
        await check(`const button = boardElement.querySelector('[data-category-key="layout-stress-0"] .playlist-play');
          const rect = button.getBoundingClientRect();
          const originalStart = startCategoryTrack;
          const paused = state.isPaused;
          const started = [];
          try {
            state.isPaused = false;
            startCategoryTrack = (...args) => started.push(args);
            for (const x of [rect.left + 3, rect.right - 3]) {
              const target = document.elementFromPoint(x, (rect.top + rect.bottom) / 2);
              assert(target === button, 'The green edge of the play button is not tappable');
              target.click();
            }
            assert(started.length === 2 && started.every(([key]) => key === 'layout-stress-0'),
              'Tapping the green play area did not start its category');
          } finally {
            startCategoryTrack = originalStart;
            state.isPaused = paused;
          }`);
        await check(`const getAuto = () => boardElement.querySelector('[data-category-key="layout-stress-0"] .playlist-autoplay');
          getAuto().click();
          assert(getAuto().textContent === 'Auto On' && getAuto().getAttribute('aria-pressed') === 'true',
            'Autoplay did not turn on');
          assertAutoTextInside(getAuto());
          getAuto().click();
          assert(getAuto().textContent === 'Auto Off' && getAuto().getAttribute('aria-pressed') === 'false',
            'Autoplay did not turn off');
          assertAutoTextInside(getAuto());
          delete state.categorySettings['layout-stress-0'];
          saveCategorySettings();`);
        const savedCompact = await evaluate(`localStorage.getItem('${compactKey}')`);
        const compactState = await evaluate('JSON.stringify(state.mobileCategorySizes)');
        const points = await evaluate(`(() => {
          const source = boardElement.querySelector('[data-category-key="layout-stress-0"]');
          const target = boardElement.querySelector('[data-category-key="layout-stress-1"]');
          const grip = source.querySelector('.category-grab-bar').getBoundingClientRect();
          const destination = target.getBoundingClientRect();
          return {
            start: {x: grip.left + 2, y: grip.top + Math.max(0.5, grip.height / 2)},
            end: {x: destination.right - 4, y: (destination.top + destination.bottom) / 2}
          };
        })()`);
        await cdp('Input.dispatchMouseEvent', {type: 'mousePressed', ...points.start, button: 'left', clickCount: 1});
        await cdp('Input.dispatchMouseEvent', {type: 'mouseMoved', ...points.end, button: 'left', buttons: 1});
        await cdp('Input.dispatchMouseEvent', {type: 'mouseReleased', ...points.end, button: 'left', clickCount: 1});
        await check(`const order = mobileCategoryOrder();
          assert(order.indexOf('layout-stress-0') > order.indexOf('layout-stress-1'),
            'Dragging a game category from the edge did not update its order');`);
        const touchPoints = await evaluate(`(() => {
          const source = boardElement.querySelector('[data-category-key="layout-stress-0"]');
          const grip = source.querySelector('.category-grab-bar').getBoundingClientRect();
          const target = boardElement.querySelector('[data-category-key="layout-stress-1"]').getBoundingClientRect();
          return {
            start: {x: grip.right - 4, y: (grip.top + grip.bottom) / 2},
            end: {x: target.left + 4, y: (target.top + target.bottom) / 2}
          };
        })()`);
        await cdp('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [touchPoints.start]});
        await cdp('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [touchPoints.end]});
        await cdp('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
        await check(`const order = mobileCategoryOrder();
          assert(order.indexOf('layout-stress-0') < order.indexOf('layout-stress-1'),
            'Touch-dragging the grip did not update the game category order');`);
        await evaluate(`state.mobileCategorySizes = JSON.parse(${JSON.stringify(compactState)});
          state.mobileCategoryLayouts.compact = state.mobileCategorySizes;
          if (${JSON.stringify(savedCompact)} === null) localStorage.removeItem('${compactKey}');
          else localStorage.setItem('${compactKey}', ${JSON.stringify(savedCompact)});
          renderBoard();`);
      }
    }
    await check(`const visitor = document.querySelector('[aria-label="Visitor final score"]');
      const home = document.querySelector('[aria-label="Home final score"]');
      visitor.value = '3'; home.value = '2'; visitor.dispatchEvent(new Event('input'));
      const score = document.querySelector('.scorekeeper-score');
      assert([...score.querySelectorAll('.scorekeeper-score-side')].map((side) => side.textContent).join('-') === '3-2',
        'Watermarked score did not update');
      assert(score.getAttribute('aria-label').startsWith('Visitor 3 - 2 Home,'), 'Accessible score lost full team names');
      visitor.value = ''; home.value = ''; visitor.dispatchEvent(new Event('input'));
      for (let index = 0; index < 6; index++) delete state.playlists['layout-stress-' + index];
      state.gameMode = false; document.body.classList.remove('game-mode'); renderBoard();
      assert(getComputedStyle(document.querySelector('.scorekeeper-score-full')).display !== 'none',
        'Normal mode no longer shows full team labels');
      const card = boardElement.querySelector('[data-category-key="our-goal"]');
      assert(getComputedStyle(card.querySelector('.playlist-header h2')).display !== 'none'
        && getComputedStyle(card.querySelector('.playlist-play-title')).display === 'none',
        'Normal editor category heading changed');`);
    await check(`const actions = document.querySelector('.scorekeeper-category-buttons');
      const feedback = document.querySelector('.scorekeeper-feedback');
      const click = (text) => [...actions.querySelectorAll('button')].find((button) => button.textContent === text).click();
      for (const text of ['Home Save', 'Visitor Save']) {
        click(text);
        assert(feedback.textContent === '+1 ' + text && feedback.classList.contains('visible'), 'Missing action feedback: ' + text);
        click('Undo');
        assert(feedback.textContent === '-1 ' + text, 'Missing undo feedback: ' + text);
      }
      click('Undo');
      assert(feedback.classList.contains('is-error') && feedback.textContent.includes('no quick entry'), 'Empty undo failed silently');
      for (const type of ['Goal', 'Penalty']) {
        click(type);
        const form = document.querySelector('.score-sheet-entry-card');
        form.querySelector('select').value = 'home';
        form.querySelector('[placeholder="Player #"]').value = '42';
        if (type === 'Penalty') form.querySelector('[placeholder="Penalty type"]').value = 'Tripping';
        form.requestSubmit();
        assert(feedback.textContent === '+1 Home ' + type, 'Missing submitted entry feedback: ' + type);
        click('Undo');
        assert(feedback.textContent === '-1 Home ' + type, 'Missing entry undo feedback: ' + type);
      }
      const originalSet = Storage.prototype.setItem;
      try {
        Storage.prototype.setItem = function () { throw new Error('test storage failure'); };
        click('Home Save');
        assert(feedback.classList.contains('is-error') && feedback.textContent.includes('Could not save'),
          'Storage failure reported a successful quick action');
      } finally {
        Storage.prototype.setItem = originalSet;
      }
      click('Undo');`);
    await sleep(1900);
    await metrics(393, 852);
    await check(`assert(document.querySelector('.scorekeeper-feedback').textContent === '',
      'Scorekeeper feedback did not disappear');
      assert(!/user-scalable\\s*=\\s*no|maximum-scale\\s*=\\s*1(?:\\D|$)/i.test(document.querySelector('meta[name="viewport"]').content),
        'Manual viewport zoom was disabled');
      assert(getComputedStyle(document.querySelector('.side-menu-toggle')).touchAction === 'manipulation',
        'Menu button still permits double-tap zoom');`);
    await metrics(768, 1024);
    const normalizedExpanded = await evaluate(`JSON.stringify(loadCategorySizes('${expandedKey}'))`);
    await cdp('Page.reload');
    await ready();
    assert.equal(await evaluate('JSON.stringify(state.mobileCategorySizes)'), normalizedExpanded, 'Reload lost inside layout');
    assert.equal(await evaluate(`localStorage.getItem('${desktopKey}')`), desktop, 'Touch changes altered desktop layout');
    assert.equal(await evaluate('JSON.stringify(state.playlists)'), songs, 'Layout changes altered songs');
    await sleep(1200);
    assert(syncRequests.every(({ changes }) => !Object.keys(changes).some((key) => [compactKey, expandedKey, desktopKey, laptopKey].includes(key))), 'Device layouts leaked into account sync');
    for (const [file, run] of [['clip-playback-browser.js', 'runClipPlaybackBrowserTests'], ['stop-playback-browser.js', 'runStopPlaybackBrowserTests'], ['autoplay-browser.js', 'runAutoplayBrowserTests'], ['laptop-browser.js', 'runLaptopBrowserTests'], ['dialog-browser.js', 'runDialogBrowserTests']]) {
      await evaluate(fs.readFileSync(path.join(__dirname, file), 'utf8'));
      assert.equal((await evaluate(`${run}()`)).passed, true, `${file} failed`);
    }
    await evaluate(fs.readFileSync(path.join(__dirname, 'local-song-management-browser.js'), 'utf8'));
    for (const [width, height] of [[393, 852], [951, 620]]) {
      await metrics(width, height);
      assert.equal((await evaluate('runLocalSongManagementTests()')).passed, true, `Local song management failed at ${width}x${height}`);
    }
    for (const [width, height] of [[320, 568], [382, 618], [600, 900], [669, 902], [720, 900], [951, 620], [1280, 900], [385, 609]]) {
      await metrics(width, height);
      assert.equal((await evaluate('runGameControlsBrowserTests()')).passed, true, `Game controls failed at ${width}x${height}`);
      assert.equal((await evaluate('runLaptopBrowserTests()')).passed, true, `Laptop layout failed at ${width}x${height}`);
      assert.equal((await evaluate('runDialogBrowserTests()')).passed, true, `Dialogs failed at ${width}x${height}`);
    }
    await evaluate(fs.readFileSync(path.join(__dirname, 'scorekeeper-browser.js'), 'utf8'));
    await metrics(393, 852);
    assert.equal((await evaluate('runScorekeeperBrowserTests()')).passed, true, 'Goalie swap and scorekeeper actions failed');
    await evaluate(fs.readFileSync(path.join(__dirname, 'timeline-browser.js'), 'utf8'));
    assert.equal((await evaluate('runTimelineBrowserTests()')).passed, true, 'Clock and play history failed');
    await cdp('Page.reload');
    await ready();
    const originalScoreSheet = await evaluate("localStorage.getItem('hockey-soundboard-score-sheet-v1')");
    await evaluate(`localStorage.setItem('hockey-soundboard-score-sheet-v1', JSON.stringify({
      'home-goalies-0-0': '31', 'home-goalies-1-0': '31',
      'home-goalies-0-3': '1', 'home-goalies-1-3': '1',
      'home-goalies-0-6': '1', 'home-goalies-1-6': '1',
      'active-goalie-home': '0', 'current-period': '2',
      initialGoalies: { home: 0 }, gameClock: { remaining: 660000, startedAt: null },
      plays: [{ id: 'reload-fixture', type: 'save', team: 'home', period: '2', seconds: 670,
        recordedAt: '2026-01-01T12:00:00.000Z', assignedSlot: 0 }]
    }))`);
    await cdp('Page.reload');
    await ready();
    await check(`setViewingMode('scorekeeper');
      const panel = document.querySelector('.score-sheet-quick-controls');
      assert(panel.querySelector('[aria-label="Game clock"]').value === '11:00', 'Reload lost the game clock');
      [...panel.querySelectorAll('button')].find((button) => button.textContent === 'Home Save').click();
      const values = JSON.parse(localStorage.getItem('hockey-soundboard-score-sheet-v1'));
      assert(values.plays.length === 2 && values.plays[0].recordedAt === '2026-01-01T12:00:00.000Z'
        && values['home-goalies-0-3'] === '2' && values['home-goalies-1-3'] === '2',
        'Reload lost play history or goalie assignments');`);
    await evaluate(`localStorage.setItem('hockey-soundboard-score-sheet-v1', JSON.stringify({
      'home-goalies-0-0': '31', 'home-goalies-1-0': '31',
      'home-goalies-2-0': '30', 'home-goalies-3-0': '30',
      'active-goalie-home': '1', 'current-period': '2'
    }))`);
    await cdp('Page.reload');
    await ready();
    await check(`setViewingMode('scorekeeper');
      const panel = document.querySelector('.score-sheet-quick-controls');
      [...panel.querySelectorAll('button')].find((button) => button.textContent === 'Home Save').click();
      const second = document.querySelector('[aria-label="HOME GOALTENDERS, row 3, 2"]');
      const secondSaves = document.querySelector('[aria-label="HOME GOALTENDERS, row 4, 2"]');
      const first = document.querySelector('[aria-label="HOME GOALTENDERS, row 1, 2"]');
      assert(second.value === '1' && secondSaves.value === '1' && first.value === '',
        'Reload lost active goalie or period for save and shot');`);
    await evaluate(`const values = JSON.parse(localStorage.getItem('hockey-soundboard-score-sheet-v1'));
      delete values['active-goalie-home'];
      delete values.plays;
      delete values.initialGoalies;
      delete values.gameClock;
      localStorage.setItem('hockey-soundboard-score-sheet-v1', JSON.stringify(values));`);
    await cdp('Page.reload');
    await ready();
    await check(`setViewingMode('scorekeeper');
      const panel = document.querySelector('.score-sheet-quick-controls');
      [...panel.querySelectorAll('button')].find((button) => button.textContent === 'Home Save').click();
      assert(document.querySelector('.score-sheet-status').textContent.includes('Choose the active Home goalie'),
        'Legacy sheet with two goalies silently guessed the active goalie');
      assert(document.querySelector('[aria-label="HOME GOALTENDERS, row 3, 2"]').value === '1'
        && document.querySelector('[aria-label="HOME GOALTENDERS, row 4, 2"]').value === '1',
        'Ambiguous goalie entry changed saved statistics');`);
    await evaluate(`if (${JSON.stringify(originalScoreSheet)} === null) localStorage.removeItem('hockey-soundboard-score-sheet-v1');
      else localStorage.setItem('hockey-soundboard-score-sheet-v1', ${JSON.stringify(originalScoreSheet)});`);
    await cdp('Page.reload');
    await ready();
    await metrics(393, 852);
    await evaluate("window.SoundboardScoreSheet.open(); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))");
    const sheetPinch = await evaluate(`(() => {
      const scroll = document.querySelector('.score-sheet-scroll');
      const rect = scroll.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,
        scale: Number(scroll.style.getPropertyValue('--score-sheet-scale')), pageScale: visualViewport.scale };
    })()`);
    await cdp('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [
      {x: sheetPinch.x - 20, y: sheetPinch.y, id: 1}, {x: sheetPinch.x + 20, y: sheetPinch.y, id: 2}]});
    await cdp('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [
      {x: sheetPinch.x - 40, y: sheetPinch.y, id: 1}, {x: sheetPinch.x + 40, y: sheetPinch.y, id: 2}]});
    await cdp('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await check(`assert(Number(document.querySelector('.score-sheet-scroll').style.getPropertyValue('--score-sheet-scale')) > ${sheetPinch.scale},
      'Physical-style pinch did not zoom the sheet');
      assert(visualViewport.scale === ${sheetPinch.pageScale}, 'Sheet pinch zoomed the whole page');
      document.querySelector('[aria-label="Close score sheet"]').click();`);
    await metrics(951, 620);
    await check(`const override = document.getElementById('foldableDevice');
      override.checked = true; override.dispatchEvent(new Event('change'));
      assert(!document.getElementById('laptopModeToggle').hidden, 'Override did not expose Laptop mode');`);
    await evaluate("SoundboardLaptopLayout.setPreference('on')");
    await check(`assert(state.mobileLayoutProfile === 'laptop', 'Laptop reused an inner or outer profile');
      assert(resizeCategoryCard('our-goal', 2, 7), 'Laptop resize failed');
      assert(moveMobileCategory('our-goal', 'power-play', true), 'Laptop reorder failed');`);
    const laptop = await evaluate(`localStorage.getItem('${laptopKey}')`);
    const innerBeforeLaptop = await evaluate(`localStorage.getItem('${expandedKey}')`);
    const outerBeforeLaptop = await evaluate(`localStorage.getItem('${compactKey}')`);
    const innerLayout = await evaluate('JSON.stringify(state.mobileCategoryLayouts.expanded)');
    const outerLayout = await evaluate('JSON.stringify(state.mobileCategoryLayouts.compact)');
    await evaluate("SoundboardLaptopLayout.setPreference('off')");
    assert.equal(await evaluate('JSON.stringify(state.mobileCategorySizes)'), innerLayout, 'Laptop edits overwrote inner layout');
    assert.equal(await evaluate(`localStorage.getItem('${expandedKey}')`), innerBeforeLaptop, 'Laptop edits overwrote saved inner layout');
    await metrics(393, 852);
    assert.equal(await evaluate('JSON.stringify(state.mobileCategorySizes)'), outerLayout, 'Laptop edits overwrote outer layout');
    assert.equal(await evaluate(`localStorage.getItem('${compactKey}')`), outerBeforeLaptop, 'Laptop edits overwrote saved outer layout');
    await metrics(951, 620);
    await evaluate("SoundboardLaptopLayout.setPreference('on')");
    assert.equal(await evaluate('JSON.stringify(state.mobileCategorySizes)'), laptop, 'Laptop layout did not restore');
    await cdp('Page.reload');
    await ready();
    await check("assert(state.laptopMode && document.getElementById('laptopModePreference').value === 'on', 'Reload lost manual preference');");
    assert.equal(await evaluate('JSON.stringify(state.mobileCategorySizes)'),
      await evaluate(`JSON.stringify(loadCategorySizes('${laptopKey}'))`), 'Reload lost Laptop layout');
    await evaluate("SoundboardLaptopLayout.setPreference('auto')");
    await cdp('Emulation.setDeviceMetricsOverride', {width: 951, height: 620, screenWidth: 951, screenHeight: 620,
      deviceScaleFactor: 3, mobile: true, screenOrientation: {type: 'portraitPrimary', angle: 0},
      displayFeature: {orientation: 'horizontal', offset: 300, maskLength: 20}});
    await cdp('Emulation.setDevicePostureOverride', { posture: {type: 'folded'} });
    const nativeDetection = await evaluate(`({posture: navigator.devicePosture?.type, folded: matchMedia('(device-posture: folded)').matches,
      vertical: matchMedia('(vertical-viewport-segments: 2)').matches, segments: window.viewport?.segments})`);
    await until(() => evaluate('state.laptopMode'), `Native folded posture did not activate laptop mode: ${JSON.stringify(nativeDetection)}`);
    await check(`assert(window.matchMedia('(vertical-viewport-segments: 2)').matches, 'Native viewport segment query failed');
      assert(boardElement.getBoundingClientRect().bottom <= 300 && document.getElementById('laptopControls').getBoundingClientRect().top >= 320,
        'Native segment geometry overlaps hinge');
      const postureDescriptor = Object.getOwnPropertyDescriptor(navigator, 'devicePosture');
      const viewportDescriptor = Object.getOwnPropertyDescriptor(window, 'viewport');
      try {
        Object.defineProperty(navigator, 'devicePosture', {configurable: true, value: undefined});
        Object.defineProperty(window, 'viewport', {configurable: true, value: undefined});
        SoundboardLaptopLayout.sync();
        assert(state.laptopMode, 'CSS-only posture detection failed');
        assert(boardElement.getBoundingClientRect().bottom <= 300 && document.getElementById('laptopControls').getBoundingClientRect().top >= 320,
          'CSS environment variables overlap hinge');
      } finally {
        if (postureDescriptor) Object.defineProperty(navigator, 'devicePosture', postureDescriptor);
        else delete navigator.devicePosture;
        if (viewportDescriptor) Object.defineProperty(window, 'viewport', viewportDescriptor);
        else delete window.viewport;
        SoundboardLaptopLayout.sync();
      }`);
    await cdp('Emulation.setDevicePostureOverride', { posture: {type: 'continuous'} });
    await until(() => evaluate('!state.laptopMode'), 'Native continuous posture did not exit laptop mode');
    await evaluate("SoundboardLaptopLayout.setPreference('off')");
    await cdp('Page.reload');
    await ready();
    await cdp('Emulation.setDevicePostureOverride', { posture: {type: 'folded'} });
    await sleep(100);
    await check("assert(!state.laptopMode && document.getElementById('laptopModePreference').value === 'off', 'Reload lost manual Off override');");
    await cdp('Emulation.clearDisplayFeaturesOverride');
    await cdp('Emulation.clearDevicePostureOverride');
    await evaluate("SoundboardLaptopLayout.setPreference('auto')");
    await sleep(1000);
    assert(syncRequests.every(({changes}) => !Object.hasOwn(changes, 'hs-laptop-mode-v1')
      && !Object.hasOwn(changes, laptopKey) && !Object.hasOwn(changes, 'hs-foldable-device-v1')), 'Laptop preferences or layout synced across devices');
    await evaluate(`state.playlists['our-goal'] = Array.from({length: 12}, (_, index) => ({name: 'Layout song ' + index, mood: 'neutral', played: false}));
      renderBoard();
      boardElement.querySelectorAll('.playlist-column').forEach((card) => {
        if (card.dataset.categoryKey !== 'our-goal') card.remove();
      }); updateCategoryGridLayout();`);

    const touchFooterSizes = [];
    for (const [width, height, touch] of [[382, 618, true], [393, 852, true], [768, 1024, true], [1024, 768, true], [1280, 900, false]]) {
      await metrics(width, height, width, height, touch);
      for (const [units, rows] of [1, 2, 4, 8].flatMap((units) => [3, 4, 5].map((rows) => [units, rows]))) {
        await check(`assert(resizeCategoryCard('our-goal', ${units}, ${rows}), 'Footer fixture resize failed');
          assert(categoryGrid.placement.get('our-goal').w === Math.min(${units}, categoryGrid.columns), 'Footer fixture width is incorrect');`);
        const footerSize = await check(`const card = boardElement.querySelector('[data-category-key="our-goal"]');
          const footer = card.querySelector('.playlist-footer');
          const cardRect = card.getBoundingClientRect();
          const grabBar = card.querySelector('.playlist-resize-handle');
          const handle = grabBar.getBoundingClientRect();
          const buttons = [...footer.querySelectorAll('button:not(.playlist-resize-handle)')].map((button) => button.getBoundingClientRect());
          const overlaps = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
          const contentWidth = footer.getBoundingClientRect().width;
          const cornerStyle = getComputedStyle(grabBar, '::after');
          const topGripThickness = getComputedStyle(card.querySelector('.category-grab-bar'), '::after').height;
          assert(grabBar.parentElement === footer && handle.width === 20 && handle.height === 20, 'Corner grip size changed');
          assert(cornerStyle.content === '\"\"' && cornerStyle.borderRightWidth === '5px' && cornerStyle.borderBottomWidth === '5px'
            && cornerStyle.transform === 'none', 'Grip is not a backwards L');
          assert(cornerStyle.borderRightWidth === topGripThickness, 'Corner grip thickness does not match the top grab bar');
          assert(Math.abs(handle.right - (cardRect.right - 1)) < 0.5 && Math.abs(handle.bottom - (cardRect.bottom - 1)) < 0.5, 'Grip is not at the very edge');
          assert(buttons.every((button) => Math.abs(button.top - buttons[0].top) < 0.5), 'Footer did not fit in one row');
          assert(footer.getBoundingClientRect().height <= (contentWidth < 96 ? 30 : 38), 'Single-row footer is too tall');
          const list = card.querySelector('.track-list');
          assert(!card.querySelector('.playlist-fade-control'), 'Fade control still visible');
          assert(!list.style.maxHeight && Math.abs(list.getBoundingClientRect().bottom - footer.getBoundingClientRect().top) < 1, 'Song list does not fill down to footer');
          assert(list.scrollHeight > list.clientHeight, 'Overflow song list is not scrollable');
          if (${rows} >= 4) {
            const thirdSong = list.querySelectorAll('.track-button')[2].getBoundingClientRect();
            assert(thirdSong.bottom <= list.getBoundingClientRect().bottom, 'Tall card still only shows two songs');
          }
          if (card.classList.contains('category-narrow')) {
            const auto = card.querySelector('.playlist-autoplay').getBoundingClientRect();
            assert(auto.height === 24, 'Narrow Auto control is not thinner');
            assert(auto.width >= Math.min(56, list.getBoundingClientRect().width), 'Narrow Auto control is not wider');
          }
          assertAutoTextInside(card.querySelector('.playlist-autoplay'));
          for (const [index, button] of buttons.entries()) {
            assert(button.left >= cardRect.left && button.right <= cardRect.right + 0.5 && button.bottom <= cardRect.bottom,
              'Footer clipped at ${width}x${height}, ${units} units, ${rows} rows');
            assert(!overlaps(button, handle), 'Footer overlaps resize handle at ${width}, ${units} units, ${rows} rows: '
              + JSON.stringify({button: button.toJSON(), handle: handle.toJSON(), card: cardRect.toJSON()}));
            assert(!buttons.slice(index + 1).some((other) => overlaps(button, other)), 'Footer buttons overlap');
            assert(button.height === (contentWidth < 96 ? 24 : 32)
              && button.width >= (contentWidth < 96 ? Math.min(24, (contentWidth - 20) / 3) - 0.5 : 24), 'Footer target is not compact');
          }
          return buttons[0].width;`);
        if (touch) touchFooterSizes.push(footerSize);
      }
    }
    assert(Math.max(...touchFooterSizes) > Math.min(...touchFooterSizes), 'Footer sizes did not adapt to available width');
    await metrics(768, 1024);
    await check(`const card = boardElement.querySelector('[data-category-key="our-goal"]');
      const footer = card.querySelector('.playlist-footer');
      card.style.boxSizing = 'content-box';
      for (const width of [60, 70, 80, 95, 95.5, 96, 96.5]) {
        card.style.width = width + 'px';
        assert(footer.getBoundingClientRect().height === (width < 96 ? 30 : 38), 'Footer row-count threshold failed at ' + width);
        const buttons = [...footer.querySelectorAll('button:not(.playlist-resize-handle)')];
        const rectangles = buttons.map((button) => button.getBoundingClientRect());
        assert(rectangles.every((rect) => rect.top === rectangles[0].top), 'Tiny footer wrapped at ' + width);
        assert(buttons.every((button) => button.scrollWidth <= button.clientWidth), 'Tiny footer icon clipped at ' + width
          + JSON.stringify(buttons.map((button) => ({icon: button.textContent, scroll: button.scrollWidth, client: button.clientWidth, font: getComputedStyle(button).fontSize}))));
      }
      card.style.width = ''; card.style.boxSizing = '';`);
    await check(`const bar = boardElement.querySelector('[data-category-key="our-goal"] .playlist-resize-handle');
      resizeCategoryCard('our-goal', 4, 4);
      bar.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));
      assert(categoryGrid.placement.get('our-goal').w === 5, 'Grab bar keyboard resizing failed');`);
    const barPoint = await evaluate(`(() => {
      const bar = boardElement.querySelector('[data-category-key="our-goal"] .playlist-resize-handle');
      bar.scrollIntoView({block: 'center'});
      const rect = bar.getBoundingClientRect();
      return {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2};
    })()`);
    await cdp('Input.dispatchMouseEvent', {type: 'mousePressed', ...barPoint, button: 'left', clickCount: 1});
    await cdp('Input.dispatchMouseEvent', {type: 'mouseMoved', x: barPoint.x, y: barPoint.y + 120, button: 'left', buttons: 1});
    await cdp('Input.dispatchMouseEvent', {type: 'mouseReleased', x: barPoint.x, y: barPoint.y + 120, button: 'left', clickCount: 1});
    await check("assert(categoryGrid.placement.get('our-goal').h === 5, 'Grab bar pointer resizing failed');");
    await check(`assert(renameCategory('our-goal', 'Duo Goal'), 'Rename failed');
      for (const layout of Object.values(state.mobileCategoryLayouts)) {
        assert(layout['duo-goal'] && !layout['our-goal'], 'Rename lost a screen layout');
      }
      window.confirm = () => true;
      boardElement.querySelector('[data-category-key="duo-goal"] .playlist-delete').click();
      for (const layout of Object.values(state.mobileCategoryLayouts)) assert(!layout['duo-goal'], 'Delete retained stale screen layout');`);
    await metrics(599, 900);
    await check("assert(state.mobileLayoutProfile === 'compact', '599px threshold regression');");
    await metrics(600, 900);
    await check("assert(state.mobileLayoutProfile === 'expanded', '600px threshold regression');");
    await check(`assert(document.querySelector('link[rel="manifest"]').getAttribute('href') === 'manifest.webmanifest',
      'Production-style origin received the test manifest');
      assert(!document.querySelector('link[rel="apple-touch-icon"]'), 'Production-style origin received the test icon');`);
    await check(`const doc = document.implementation.createHTMLDocument();
      doc.head.innerHTML = '<link rel="manifest" href="manifest.webmanifest">';
      const script = [...document.scripts].find((item) => item.textContent.includes('hockey-soundboard-test.fly.dev'));
      assert(script, 'Test branding script is missing');
      new Function('location', 'document', script.textContent)({ hostname: 'hockey-soundboard-test.fly.dev' }, doc);
      assert(doc.querySelector('link[rel="manifest"]').getAttribute('href') === 'manifest.test.webmanifest',
        'Test origin did not receive the test manifest');
      assert(doc.querySelector('link[rel="apple-touch-icon"]').getAttribute('href') === 'test-icon-180.png',
        'Test origin did not receive the iPhone icon');
      assert(doc.querySelector('meta[name="apple-mobile-web-app-title"]').content === 'Soundboard TEST',
        'Test home-screen name is missing');`);
    await evaluate(`(async () => {
      const manifest = await (await fetch('manifest.test.webmanifest')).json();
      if (manifest.short_name !== 'Soundboard TEST') throw new Error('Test manifest name is incorrect');
      for (const size of [180, 512]) {
        const image = new Image();
        image.src = 'test-icon-' + size + '.png';
        await image.decode();
        if (image.naturalWidth !== size || image.naturalHeight !== size) throw new Error('Wrong test icon dimensions');
      }
    })()`);
    assert.deepEqual(errors, [], 'Browser JavaScript errors');
    console.log('PASS: independent front/inside layouts, rotation, keyboard, cross-screen resizing, reload, game mode, local-only sync, footer bounds/touch targets, rename/delete, and 600px breakpoint.');
    console.log('PASS: automatic/manual laptop mode, native and CSS-only posture detection, hinge geometry, lower game controls and upper dialogs, independent scrolling, persistent On/Off, and unchanged playback/scores.');
    console.log('PASS: keyboard-free bounds for app dialogs, complete 300px goal form, reachable long-form actions, preserved input/focus, viewport panning, and single-row playback beneath the title at expanded widths.');
    console.log('PASS: distinct test-only install name and iPhone/web app icons, without changing production branding.');
  } catch (error) {
    console.error('Foldable regression failed:', error);
    throw error;
  } finally {
    if (cdp && socket.readyState === WebSocket.OPEN) {
      await cdp('Browser.close').catch((error) => console.warn('Could not close the test browser gracefully:', error.message));
      socket.close();
    }
    if (process && process.exitCode === null) {
      await Promise.race([new Promise((resolve) => process.once('exit', resolve)), sleep(3000)]);
      if (process.exitCode === null) process.kill();
    }
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
