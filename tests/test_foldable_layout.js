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
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
  response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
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
    process = spawn(browser, ['--headless=new', '--no-first-run', '--no-default-browser-check',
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
      assert(resizeCategoryCard('our-goal', 4, 6), 'Inside resize failed');
      assert(moveMobileCategory('our-goal', 'clock-stops', true), 'Inside reorder failed');`);
    const expanded = await evaluate(`localStorage.getItem('${expandedKey}')`);
    const insideOrder = await evaluate('mobileCategoryOrder()');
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
    for (const [width, height] of [[320, 568], [382, 618], [669, 902], [951, 620], [385, 609]]) {
      await metrics(width, height);
      assert.equal((await evaluate('runGameControlsBrowserTests()')).passed, true, `Game controls failed at ${width}x${height}`);
      assert.equal((await evaluate('runLaptopBrowserTests()')).passed, true, `Laptop layout failed at ${width}x${height}`);
      assert.equal((await evaluate('runDialogBrowserTests()')).passed, true, `Dialogs failed at ${width}x${height}`);
    }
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
    assert.deepEqual(errors, [], 'Browser JavaScript errors');
    console.log('PASS: independent front/inside layouts, rotation, keyboard, cross-screen resizing, reload, game mode, local-only sync, footer bounds/touch targets, rename/delete, and 600px breakpoint.');
    console.log('PASS: automatic/manual laptop mode, native and CSS-only posture detection, hinge geometry, lower game controls and upper dialogs, independent scrolling, persistent On/Off, and unchanged playback/scores.');
    console.log('PASS: keyboard-free bounds for app dialogs, complete 300px goal form, reachable long-form actions, preserved input/focus, viewport panning, and single-row playback beneath the title at expanded widths.');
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
