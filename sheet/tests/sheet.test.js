// Runs the .gs files in Node with fake Google services: node --test sheet/tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const HEADERS = ['Từ', 'Hán Việt', 'Cách đọc', 'Nghĩa', 'Caption', 'Trạng thái', 'Video', 'Gửi nháp'];

function fakeSheet(rows) {
  const data = rows;
  const range = (r, c, nr = 1, nc = 1) => ({
    getDisplayValue: () => String((data[r - 1] || [])[c - 1] ?? ''),
    getDisplayValues: () => Array.from({ length: nr }, (_, i) =>
      Array.from({ length: nc }, (_, j) => String((data[r - 1 + i] || [])[c - 1 + j] ?? ''))),
    setValue: (v) => { data[r - 1][c - 1] = v; },
  });
  return { data, getRange: range, getLastRow: () => data.length, getLastColumn: () => data[0].length };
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

/** rows: list of objects keyed by header. options.fail(url, payload) may return a response to override. */
function setup(rows, { settings = {}, fail, locked = false } = {}) {
  const words = fakeSheet([HEADERS.slice(), ...rows.map((r) => HEADERS.map((h) => r[h] ?? ''))]);
  const allSettings = { 'API URL': 'https://api.test/', 'Voice ID': 'v1', 'Số video mỗi ngày': '1', ...settings };
  const settingsSheet = fakeSheet([['Tên', 'Giá trị'], ...Object.entries(allSettings)]);
  const props = {
    ELEVEN_API_KEY: 'e', OPENAI_API_KEY: 'o', API_TOKEN: 't',
    TIKTOK_CLIENT_KEY: 'ck', TIKTOK_CLIENT_SECRET: 'cs',
    TIKTOK_ACCESS: 'at', TIKTOK_ACCESS_EXPIRES: String(Date.now() + 3600e3), TIKTOK_REFRESH: 'rt',
  };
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
      getActive: () => ({ getSheetByName: (n) => (n === 'Words' ? words : settingsSheet) }),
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
  const cell = (row, header) => words.data[row - 1][HEADERS.indexOf(header)];
  const count = (part) => calls.filter((c) => c.url.includes(part)).length;
  return { context, cell, count, calls };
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
  assert.match(t.cell(3, 'Video'), /drive\.google\.com/);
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
