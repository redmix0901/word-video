// Runs the .gs files in Node with fake Google services: node --test sheet/tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const HEADERS = ['Từ', 'Hán Việt', 'Cách đọc', 'Nghĩa', 'Caption', 'Duyệt', 'Làm ngay', 'Trạng thái', 'Video', 'Gửi nháp'];

function fakeSheet(name, rows) {
  const data = rows;
  // A cell holds plain text, or {text, link} for a rich text link.
  const text = (v) => String((v && typeof v === 'object' && 'link' in v ? v.text : v) ?? '');
  const at = (r, c) => (data[r - 1] || [])[c - 1];
  const put = (r, c, v) => {
    while (data.length < r) data.push(data[0].map(() => ''));
    data[r - 1][c - 1] = v;
  };
  const range = (r, c, nr = 1, nc = 1) => ({
    getDisplayValue: () => text(at(r, c)),
    getDisplayValues: () => Array.from({ length: nr }, (_, i) =>
      Array.from({ length: nc }, (_, j) => text(at(r + i, c + j)))),
    setValue: (v) => put(r, c, v),
    getRichTextValue: () => ({ getLinkUrl: () => (typeof at(r, c) === 'object' ? at(r, c).link : null) }),
    setRichTextValue: (v) => put(r, c, v),
  });
  const sheet = {
    name, data, getRange: range, getLastRow: () => data.length, getLastColumn: () => data[0].length,
    getMaxRows: () => 1000, insertRowsAfter: () => {},
    getName: () => sheet.name,
    setName: (n) => { sheet.name = n; return sheet; },
    deleteRow: (r) => { data.splice(r - 1, 1); },
    copyTo: (book) => {
      const copy = fakeSheet(`Copy of ${sheet.name}`, data.map((row) => row.slice()));
      book.sheets.push(copy);
      return copy;
    },
  };
  return sheet;
}

function response(code, body, blob) {
  return {
    getResponseCode: () => code,
    getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)),
    getBlob: () => blob,
  };
}

function fakeBlob(name) {
  return { name, setName(n) { this.name = n; return this; }, getBytes: () => [1, 2, 3] };
}

/** rows: list of objects keyed by header, approved unless 'Duyệt' says otherwise.
 *  options.fail(url, payload) may return a response to override. newWords is what the AI suggests. */
function setup(rows, { settings = {}, fail, locked = false, newWords = [], selected, month, archive } = {}) {
  const words = fakeSheet('Words', [HEADERS.slice(),
    ...rows.map((r) => HEADERS.map((h) => ({ 'Duyệt': 'Duyệt', ...r })[h] ?? ''))]);
  const allSettings = {
    'API URL': 'https://api.test/', 'Voice ID': 'v1', 'Số video mỗi ngày': '1', 'Số từ chờ duyệt': '0', ...settings,
  };
  const toasts = [];
  const settingsSheet = fakeSheet('Settings', [['Tên', 'Giá trị'], ...Object.entries(allSettings)]);
  const props = {
    ELEVEN_API_KEY: 'e', OPENAI_API_KEY: 'o', API_TOKEN: 't',
    TIKTOK_CLIENT_KEY: 'ck', TIKTOK_CLIENT_SECRET: 'cs',
    TIKTOK_ACCESS: 'at', TIKTOK_ACCESS_EXPIRES: String(Date.now() + 3600e3), TIKTOK_REFRESH: 'rt',
    ...(month ? { WORDS_MONTH: month } : {}),
  };
  const book = { sheets: [words, settingsSheet] };
  if (archive) {
    book.sheets.push(fakeSheet('Words 2000-01',
      [HEADERS.slice(), ...archive.map((word) => HEADERS.map((h) => (h === 'Từ' ? word : '')))]));
  }
  Object.assign(book, {
    getSheetByName: (n) => book.sheets.find((sheet) => sheet.name === n) ?? null,
    getSheets: () => book.sheets,
    toast: (message) => toasts.push(message),
    setActiveSheet: () => {},
    moveActiveSheet: () => {},
  });
  const calls = [];
  const files = {};
  const folder = {
    getId: () => 'folder0000000000000000000',
    createFile: (blob) => {
      const id = `file${String(Object.keys(files).length).padStart(24, '0')}`;
      files[id] = blob;
      return { getUrl: () => `https://drive.google.com/file/d/${id}/view` };
    },
  };
  const context = {
    console,
    SpreadsheetApp: {
      getActive: () => book,
      newRichTextValue: () => {
        const value = {};
        const builder = {
          setText: (t) => { value.text = t; return builder; },
          setLinkUrl: (u) => { value.link = u; return builder; },
          build: () => value,
        };
        return builder;
      },
      getActiveRange: () => ({
        getSheet: () => ({ getName: () => 'Words' }),
        getRow: () => selected[0],
        getLastRow: () => selected[1],
      }),
      flush: () => {},
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => props[k] ?? null,
        setProperty: (k, v) => { props[k] = v; },
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => !locked, releaseLock: () => {} }) },
    DriveApp: {
      createFolder: () => folder,
      getFolderById: () => folder,
      getFileById: (id) => ({ getBlob: () => files[id] }),
    },
    Utilities: { base64Encode: () => 'AAA=' },
    UrlFetchApp: {
      fetch: (url, options = {}) => {
        calls.push({ url, options });
        const override = fail && fail(url, options);
        if (override) return override;
        if (url.includes('openai.com') && JSON.parse(options.payload).messages[0].content.includes('"words"')) {
          return response(200, { choices: [{ message: { content: JSON.stringify({ words: newWords }) } }] });
        }
        if (url.includes('openai.com')) {
          return response(200, { choices: [{ message: { content: JSON.stringify(
            { han_viet: 'Mệnh', reading: 'いのち', meaning: 'Mạng sống', caption: '=cap' }) } }] });
        }
        if (url.endsWith('/videos')) return response(200, '', fakeBlob('x'));
        if (url.includes('/inbox/video/init/')) {
          return response(200, { data: { upload_url: 'https://upload.test/u' }, error: { code: 'ok' } });
        }
        if (url.startsWith('https://upload.test')) return response(201, '');
        throw new Error(`unexpected ${url}`);
      },
    },
  };
  vm.createContext(context);
  const dir = path.join(__dirname, '..');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.gs'))) {
    vm.runInContext(fs.readFileSync(path.join(dir, file), 'utf8'), context, { filename: file });
  }
  const cell = (row, header) => book.getSheetByName('Words').data[row - 1][HEADERS.indexOf(header)];
  const column = (name) => book.getSheetByName(name).data.slice(1).map((r) => r[0]);
  const count = (part) => calls.filter((c) => c.url.includes(part)).length;
  return { context, cell, column, count, calls, toasts, props, book, rows: words.data };
}

test('daily limit is kept between 1 and 5', () => {
  const { context } = setup([]);
  for (const [input, expected] of [['', 1], ['0', 1], ['abc', 1], ['3', 3], ['99', 5]]) {
    assert.strictEqual(context.dailyLimit_(input), expected, input);
  }
});

test('drive id is read from links and bare ids', () => {
  const { context } = setup([]);
  const id = '1AbCdEfGhIjKlMnOpQrStUvWxYz_-12';
  assert.strictEqual(context.driveId_(`https://drive.google.com/file/d/${id}/view?usp=sharing`), id);
  assert.strictEqual(context.driveId_(`https://drive.google.com/drive/folders/${id}`), id);
  assert.strictEqual(context.driveId_(`https://drive.google.com/open?id=${id}`), id);
  assert.strictEqual(context.driveId_(id), id);
  assert.strictEqual(context.driveId_(''), '');
});

test('daily run fills, renders and sends the first unsent word only', () => {
  const t = setup([{ 'Từ': '本', 'Gửi nháp': 'hôm qua' }, { 'Từ': '命' }, { 'Từ': '山' }]);
  t.context.runDaily();
  assert.strictEqual(t.cell(3, 'Hán Việt'), 'Mệnh');
  assert.strictEqual(t.cell(3, 'Video').text, '▶ Xem');
  assert.match(t.cell(3, 'Video').link, /drive\.google\.com/);
  assert.ok(t.cell(3, 'Gửi nháp'));
  assert.strictEqual(t.cell(3, 'Trạng thái'), 'Đã gửi nháp');
  assert.strictEqual(t.cell(4, 'Video'), '');
  assert.strictEqual(t.count('/videos'), 1);
  const upload = t.calls.find((c) => c.url.startsWith('https://upload.test'));
  assert.strictEqual(upload.options.headers['Content-Range'], 'bytes 0-2/3');
});

test('AI keeps cells already typed and cannot write a formula', () => {
  const t = setup([{ 'Từ': '命', 'Nghĩa': 'của tôi' }]);
  t.context.runDaily();
  assert.strictEqual(t.cell(2, 'Nghĩa'), 'của tôi');
  assert.strictEqual(t.cell(2, 'Caption'), "'=cap");
});

test('a failing row does not use up the day', () => {
  const fail = (url, options) => url.endsWith('/videos') && JSON.parse(options.payload).word === '悪'
    ? response(502, { detail: 'ElevenLabs 401' }) : null;
  const t = setup([{ 'Từ': '悪' }, { 'Từ': '命' }], { fail });
  t.context.runDaily();
  assert.match(t.cell(2, 'Trạng thái'), /^Lỗi: .*ElevenLabs 401/);
  assert.ok(t.cell(3, 'Gửi nháp'));
});

test('when everything fails it stops after five rows', () => {
  const fail = (url) => (url.endsWith('/videos') ? response(500, 'boom') : null);
  const t = setup(Array.from({ length: 9 }, () => ({ 'Từ': '命' })), { fail });
  t.context.runDaily();
  assert.strictEqual(t.count('/videos'), 5);
});

test('TikTok failure stops the run, keeps the video and reuses it next time', () => {
  let broken = true;
  const fail = (url) => broken && url.includes('/inbox/video/init/')
    ? response(403, { error: { code: 'spam_risk_too_many_pending_share', message: 'too many' } }) : null;
  const t = setup([{ 'Từ': '命' }, { 'Từ': '山' }], { fail });
  t.context.runDaily();
  assert.match(t.cell(2, 'Trạng thái'), /too many/);
  assert.ok(t.cell(2, 'Video'));
  assert.strictEqual(t.cell(2, 'Gửi nháp'), '');
  assert.strictEqual(t.count('/videos'), 1);
  broken = false;
  t.context.runDaily();
  assert.ok(t.cell(2, 'Gửi nháp'));
  assert.strictEqual(t.count('/videos'), 1);
});

test('nothing happens while another run holds the lock', () => {
  const t = setup([{ 'Từ': '命' }], { locked: true });
  t.context.runDaily();
  assert.strictEqual(t.calls.length, 0);
});

test('an expired TikTok token is refreshed', () => {
  const fail = (url) => url.includes('/oauth/token/')
    ? response(200, { access_token: 'new', refresh_token: 'rt2', expires_in: 86400 }) : null;
  const t = setup([{ 'Từ': '命' }], { fail });
  t.context.PropertiesService.getScriptProperties().setProperty('TIKTOK_ACCESS_EXPIRES', '0');
  t.context.runDaily();
  const init = t.calls.find((c) => c.url.includes('/inbox/video/init/'));
  assert.strictEqual(init.options.headers.Authorization, 'Bearer new');
});

const suggestion = (word) => ({ word, han_viet: 'H', reading: 'r', meaning: 'nghĩa', caption: 'c' });

test('daily run only uses approved words', () => {
  const t = setup([
    { 'Từ': '一', 'Duyệt': '' }, { 'Từ': '二', 'Duyệt': 'Chờ duyệt' }, { 'Từ': '三', 'Duyệt': 'Bỏ' },
    { 'Từ': '命' },
  ], { settings: { 'Số video mỗi ngày': '5' } });
  t.context.runDaily();
  assert.strictEqual(t.count('/videos'), 1);
  assert.ok(t.cell(5, 'Gửi nháp'));
  for (const row of [2, 3, 4]) assert.strictEqual(t.cell(row, 'Trạng thái'), '');
});

test('nothing is spent when no word is approved', () => {
  const t = setup([{ 'Từ': '命', 'Duyệt': 'Chờ duyệt' }]);
  t.context.runDaily();
  assert.strictEqual(t.calls.length, 0);
});

test('create video skips selected rows that are not approved', () => {
  const t = setup([{ 'Từ': '一', 'Duyệt': '' }, { 'Từ': '命' }], { selected: [2, 3] });
  t.context.createSelected();
  assert.strictEqual(t.cell(2, 'Video'), '');
  assert.ok(t.cell(3, 'Video'));
  assert.match(t.toasts.at(-1), /1 dòng chưa duyệt/);
});

test('new words top up the waiting list without repeats', () => {
  const t = setup(
    [{ 'Từ': '命', 'Duyệt': 'Bỏ' }, { 'Từ': '山', 'Duyệt': 'Chờ duyệt' }],
    { settings: { 'Số từ chờ duyệt': '3' },
      newWords: [suggestion('命'), suggestion('川'), suggestion('川'), { word: '空' },
        { ...suggestion('=1+1') }, suggestion('海'), suggestion('森')] },
  );
  t.context.runDaily();
  assert.deepStrictEqual(t.rows.slice(3).map((r) => r[0]), ['川', "'=1+1"]);
  assert.strictEqual(t.cell(4, 'Duyệt'), 'Chờ duyệt');
  assert.strictEqual(t.cell(4, 'Nghĩa'), 'nghĩa');
  const prompt = JSON.parse(t.calls[0].options.payload).messages[0].content;
  assert.match(prompt, /JLPT N3/);
  assert.match(prompt, /命、山/);
  assert.strictEqual(t.count('/videos'), 0);
});

test('AI is not asked when enough words are waiting', () => {
  const t = setup([{ 'Từ': '山', 'Duyệt': '' }], { settings: { 'Số từ chờ duyệt': '1' } });
  t.context.runDaily();
  assert.strictEqual(t.calls.length, 0);
});

test('a failed word search still sends approved words, then reports the error', () => {
  const fail = (url) => (url.includes('openai.com') ? response(429, { error: { message: 'no credits' } }) : null);
  const t = setup([{ 'Từ': '命', 'Hán Việt': 'M', 'Cách đọc': 'i', 'Nghĩa': 'n', 'Caption': 'c' }],
    { settings: { 'Số từ chờ duyệt': '5' }, fail });
  assert.throws(() => t.context.runDaily(), /no credits/);
  assert.ok(t.cell(2, 'Gửi nháp'));
});

const monthRows = [
  { 'Từ': '送', 'Gửi nháp': 'x' },
  { 'Từ': '捨', 'Duyệt': 'Bỏ' },
  { 'Từ': '待', 'Duyệt': 'Chờ duyệt' },
  { 'Từ': '命' },
];

test('a new month archives the sheet and carries unsent words over', () => {
  const t = setup(monthRows, { month: '2000-01', settings: { 'Số video mỗi ngày': '1' } });
  t.context.runDaily();
  assert.deepStrictEqual(t.column('Words 2000-01'), ['送', '捨']);
  assert.deepStrictEqual(t.column('Words'), ['待', '命']);
  assert.ok(t.cell(3, 'Gửi nháp'));
  assert.match(t.props.WORDS_MONTH, /^20\d\d-\d\d$/);
  assert.notStrictEqual(t.props.WORDS_MONTH, '2000-01');
});

test('the sheet is left alone within the same month and on first use', () => {
  const t = setup(monthRows);
  t.context.runDaily();
  assert.strictEqual(t.book.sheets.length, 2);
  assert.ok(t.props.WORDS_MONTH);
  t.context.runDaily();
  assert.strictEqual(t.book.sheets.length, 2);
});

test('an archive name already taken gets a number', () => {
  const t = setup(monthRows, { month: '2000-01', archive: ['古'] });
  t.context.runDaily();
  assert.deepStrictEqual(t.column('Words 2000-01'), ['古']);
  assert.deepStrictEqual(t.column('Words 2000-01 (2)'), ['送', '捨']);
});

test('new words do not repeat words from archived months', () => {
  const t = setup([], {
    archive: ['古'], settings: { 'Số từ chờ duyệt': '2' }, newWords: [suggestion('古'), suggestion('新')],
  });
  t.context.runDaily();
  assert.deepStrictEqual(t.column('Words'), ['新']);
});

/** Picks an action in the "Làm ngay" cell of a row, as the edit trigger sees it. */
function choose(t, row, action, { column = HEADERS.indexOf('Làm ngay') + 1, sheet = 'Words', rows = 1 } = {}) {
  t.rows[row - 1][HEADERS.indexOf('Làm ngay')] = action;
  t.context.onActionEdit({ range: {
    getSheet: () => ({ getName: () => sheet }),
    getRow: () => row, getColumn: () => column, getNumRows: () => rows, getNumColumns: () => 1,
  } });
}

test('choosing create video makes it for that row only, without sending', () => {
  const t = setup([{ 'Từ': '一' }, { 'Từ': '命' }]);
  choose(t, 3, '▶ Tạo video');
  assert.ok(t.cell(3, 'Video'));
  assert.strictEqual(t.cell(3, 'Trạng thái'), 'Đã tạo video');
  assert.strictEqual(t.cell(3, 'Làm ngay'), '');
  assert.strictEqual(t.cell(2, 'Video'), '');
  assert.strictEqual(t.count('tiktok'), 0);
});

test('choosing send makes the video and sends it', () => {
  const t = setup([{ 'Từ': '命' }]);
  choose(t, 2, '📤 Gửi TikTok');
  assert.ok(t.cell(2, 'Gửi nháp'));
  assert.strictEqual(t.cell(2, 'Trạng thái'), 'Đã gửi nháp');
  assert.strictEqual(t.cell(2, 'Làm ngay'), '');
});

test('a sent word is not sent twice', () => {
  const t = setup([{ 'Từ': '命', 'Gửi nháp': 'hôm qua' }]);
  choose(t, 2, '📤 Gửi TikTok');
  assert.match(t.cell(2, 'Trạng thái'), /^Lỗi: Đã gửi nháp rồi/);
  assert.strictEqual(t.calls.length, 0);
});

test('video and send need approval, filling does not', () => {
  const t = setup([{ 'Từ': '命', 'Duyệt': 'Chờ duyệt' }]);
  for (const action of ['▶ Tạo video', '📤 Gửi TikTok']) {
    choose(t, 2, action);
    assert.match(t.cell(2, 'Trạng thái'), /chưa "Duyệt"/);
    assert.strictEqual(t.cell(2, 'Làm ngay'), '');
  }
  assert.strictEqual(t.calls.length, 0);
  choose(t, 2, '✏️ Điền thông tin');
  assert.strictEqual(t.cell(2, 'Nghĩa'), 'Mạng sống');
  assert.strictEqual(t.cell(2, 'Trạng thái'), 'Đã điền, xem lại');
});

test('other edits, other tabs and pasted blocks do nothing', () => {
  const t = setup([{ 'Từ': '命' }]);
  choose(t, 2, '▶ Tạo video', { column: 1 });
  choose(t, 2, '▶ Tạo video', { sheet: 'Words 2000-01' });
  choose(t, 2, '▶ Tạo video', { rows: 3 });
  assert.strictEqual(t.calls.length, 0);
});

test('a row picked while another run is busy says so and can be picked again', () => {
  const t = setup([{ 'Từ': '命' }], { locked: true });
  choose(t, 2, '▶ Tạo video');
  assert.match(t.cell(2, 'Trạng thái'), /lượt khác/);
  assert.strictEqual(t.cell(2, 'Làm ngay'), '');
});
