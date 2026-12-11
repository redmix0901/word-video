// Menu, row processing and the daily schedule.
var TIME_BUDGET_MS = 4 * 60 * 1000; // Apps Script stops a run after 6 minutes
var MAX_FAILURES = 5;

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Video')
    .addItem('Tìm từ mới', 'findWordsNow')
    .addItem('Điền thông tin (dòng đang chọn)', 'fillSelected')
    .addItem('Tạo video (dòng đang chọn)', 'createSelected')
    .addItem('Chạy lịch ngay', 'runDailyNow')
    .addSeparator()
    .addItem('Bật lịch hằng ngày', 'enableSchedule')
    .addItem('Tắt lịch hằng ngày', 'disableSchedule')
    .addSeparator()
    .addItem('Tạo các tab', 'setupSheets')
    .addItem('Nhập key', 'enterKeys')
    .addItem('Kết nối TikTok', 'connectTiktok')
    .addToUi();
}

function table_() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(WORDS_SHEET);
  if (!sheet) throw new Error('Chưa có tab Words. Vào menu Video → Tạo các tab.');
  var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  var columns = {};
  HEADERS.forEach(function (name) {
    var index = header.indexOf(name);
    if (index < 0) throw new Error('Tab Words thiếu cột "' + name + '".');
    columns[name] = index + 1;
  });
  return {
    sheet: sheet,
    column: function (name) { return columns[name]; },
    get: function (row, name) { return sheet.getRange(row, columns[name]).getDisplayValue().trim(); },
    set: function (row, name, value) { sheet.getRange(row, columns[name]).setValue(value); },
    // The address behind a cell: a "▶ Xem" link, or a bare URL from an older version.
    link: function (row, name) {
      var cell = sheet.getRange(row, columns[name]);
      var rich = cell.getRichTextValue();
      return (rich && rich.getLinkUrl()) || cell.getDisplayValue().trim();
    },
    setLink: function (row, name, url) {
      sheet.getRange(row, columns[name])
        .setRichTextValue(SpreadsheetApp.newRichTextValue().setText('▶ Xem').setLinkUrl(url).build());
    },
  };
}

/** Asks the AI only when something is missing, and only fills empty cells. */
function fillRow_(table, row) {
  var word = table.get(row, 'Từ');
  var needed = ['Cách đọc', 'Nghĩa', 'Caption'].concat(hasKanji_(word) ? ['Hán Việt'] : []);
  var missing = needed.filter(function (name) { return !table.get(row, name); });
  if (!missing.length) return;
  var answer = askAi_(word);
  var values = {
    'Hán Việt': answer.han_viet, 'Cách đọc': answer.reading,
    'Nghĩa': answer.meaning, 'Caption': answer.caption,
  };
  missing.forEach(function (name) { table.set(row, name, safeCell_(values[name])); });
}

/** Fills the row, makes the video if there is none, and sends it to TikTok when send is true. */
function processRow_(table, row, send) {
  table.set(row, 'Trạng thái', 'Đang làm…');
  SpreadsheetApp.flush();
  fillRow_(table, row);

  var blob;
  var link = table.link(row, 'Video');
  if (!link) {
    blob = createVideo_({
      word: table.get(row, 'Từ'),
      han_viet: table.get(row, 'Hán Việt'),
      reading: table.get(row, 'Cách đọc'),
      meaning: table.get(row, 'Nghĩa'),
    });
    table.setLink(row, 'Video', videoFolder_().createFile(blob).getUrl());
    SpreadsheetApp.flush();
  }

  if (!send || table.get(row, 'Gửi nháp')) {
    table.set(row, 'Trạng thái', 'Đã tạo video');
    return;
  }
  try {
    tiktokSendDraft_(blob || DriveApp.getFileById(driveId_(link)).getBlob());
  } catch (error) {
    error.stopRun = true; // the next row would fail the same way
    throw error;
  }
  table.set(row, 'Gửi nháp', new Date());
  table.set(row, 'Trạng thái', 'Đã gửi nháp');
  SpreadsheetApp.flush();
}

/** Runs work on each row, writing errors into the row. Stops at `limit` successes. */
function eachRow_(table, rows, limit, work) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return { done: 0, failed: 0, busy: true };
  var started = Date.now();
  var done = 0;
  var failed = 0;
  try {
    for (var i = 0; i < rows.length && done < limit && failed < MAX_FAILURES; i++) {
      if (Date.now() - started > TIME_BUDGET_MS) break;
      try {
        work(rows[i]);
        done++;
      } catch (error) {
        failed++;
        table.set(rows[i], 'Trạng thái', safeCell_('Lỗi: ' + error.message));
        if (error.stopRun) break;
      }
      SpreadsheetApp.flush();
    }
  } finally {
    lock.releaseLock();
  }
  return { done: done, failed: failed, busy: false };
}

function wordRows_(table) {
  var rows = [];
  for (var row = 2; row <= table.sheet.getLastRow(); row++) {
    if (table.get(row, 'Từ')) rows.push(row);
  }
  return rows;
}

function isApproved_(table, row) {
  return table.get(row, 'Duyệt') === APPROVED;
}

/** Adds AI-suggested words, marked as waiting, until enough are waiting. Returns how many were added. */
function findWords_(table) {
  var target = waitingTarget_(settings_()['Số từ chờ duyệt']);
  if (!target) return 0;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return 0;
  try {
    var rows = wordRows_(table);
    var waiting = rows.filter(function (row) {
      var state = table.get(row, 'Duyệt');
      return state !== APPROVED && state !== SKIPPED && !table.get(row, 'Gửi nháp');
    });
    var need = target - waiting.length;
    if (need <= 0) return 0;

    var existing = allWords_();
    var found = askNewWords_(settings_()['Chủ đề từ mới'], need, existing);
    var added = 0;
    var next = table.sheet.getLastRow() + 1;
    for (var i = 0; i < found.length && added < need; i++) {
      var item = found[i] || {};
      var word = String(item.word || '').trim();
      if (!word || word.length > 40 || !item.meaning || existing.indexOf(word) >= 0) continue;
      existing.push(word);
      if (next > table.sheet.getMaxRows()) table.sheet.insertRowsAfter(table.sheet.getMaxRows(), 50);
      table.set(next, 'Từ', safeCell_(word));
      table.set(next, 'Hán Việt', safeCell_(item.han_viet));
      table.set(next, 'Cách đọc', safeCell_(item.reading));
      table.set(next, 'Nghĩa', safeCell_(item.meaning));
      table.set(next, 'Caption', safeCell_(item.caption));
      table.set(next, 'Duyệt', WAITING);
      next++;
      added++;
    }
    SpreadsheetApp.flush();
    return added;
  } finally {
    lock.releaseLock();
  }
}

function findWordsNow() {
  var added = findWords_(table_());
  SpreadsheetApp.getActive().toast(added
    ? 'Đã thêm ' + added + ' từ. Xem lại rồi chọn "Duyệt".'
    : 'Không thêm từ nào: đã đủ từ chờ duyệt, hoặc đang có một lượt khác chạy.');
}

/** The time trigger calls this, so it must not touch the UI. */
function runDaily() {
  rollMonth_();
  var table = table_();
  var searchError = null;
  try {
    findWords_(table);
  } catch (error) {
    searchError = error; // approved words must still go out
  }
  var result = sendApproved_(table);
  if (searchError) throw new Error('Tìm từ mới lỗi: ' + searchError.message);
  return result;
}

function sendApproved_(table) {
  var waiting = wordRows_(table).filter(function (row) {
    return isApproved_(table, row) && !table.get(row, 'Gửi nháp');
  });
  if (!waiting.length) return { done: 0, failed: 0, busy: false };
  // Check the TikTok login first, so a broken login does not cost AI and voice credits.
  tiktokAccessToken_();
  var limit = dailyLimit_(settings_()['Số video mỗi ngày']);
  return eachRow_(table, waiting, limit, function (row) { processRow_(table, row, true); });
}

function report_(result) {
  var message = result.busy
    ? 'Đang có một lượt khác chạy, thử lại sau.'
    : 'Xong ' + result.done + ' dòng, lỗi ' + result.failed + ' dòng.';
  SpreadsheetApp.getActive().toast(message);
}

function selectedRows_(table) {
  var range = SpreadsheetApp.getActiveRange();
  if (range.getSheet().getName() !== WORDS_SHEET) throw new Error('Hãy chọn dòng trong tab Words.');
  var first = range.getRow();
  var last = range.getLastRow();
  return wordRows_(table).filter(function (row) { return row >= first && row <= last; });
}

function fillSelected() {
  var table = table_();
  report_(eachRow_(table, selectedRows_(table), Infinity, function (row) {
    fillRow_(table, row);
    table.set(row, 'Trạng thái', 'Đã điền, xem lại');
  }));
}

function createSelected() {
  var table = table_();
  var selected = selectedRows_(table);
  var approved = selected.filter(function (row) { return isApproved_(table, row); });
  var result = eachRow_(table, approved, Infinity, function (row) { processRow_(table, row, false); });
  var skipped = selected.length - approved.length;
  if (!skipped) return report_(result);
  SpreadsheetApp.getActive().toast('Xong ' + result.done + ' dòng, lỗi ' + result.failed +
    ' dòng. Bỏ qua ' + skipped + ' dòng chưa duyệt.');
}

function runDailyNow() {
  report_(runDaily());
}

function disableSchedule() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'runDaily') ScriptApp.deleteTrigger(trigger);
  });
}

function enableSchedule() {
  var hour = parseInt(settings_()['Giờ chạy lịch (0-23)'], 10);
  if (!(hour >= 0 && hour <= 23)) hour = 8;
  disableSchedule();
  ScriptApp.newTrigger('runDaily').timeBased().everyDays(1).atHour(hour).create();
  SpreadsheetApp.getActive().toast('Đã bật: mỗi ngày khoảng ' + hour + ' giờ.');
}

function setupSheets() {
  var book = SpreadsheetApp.getActive();
  var words = book.getSheetByName(WORDS_SHEET) || book.insertSheet(WORDS_SHEET);
  if (words.getLastRow() === 0) {
    words.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold');
    words.setFrozenRows(1);
  }
  var header = words.getRange(1, 1, 1, words.getLastColumn()).getDisplayValues()[0];
  // Columns that older sheets do not have yet, each added after its neighbour.
  [['Duyệt', 'Caption'], [ACTION_COLUMN, 'Duyệt']].forEach(function (pair) {
    if (header.indexOf(pair[0]) >= 0) return;
    var after = header.indexOf(pair[1]) + 1 || words.getLastColumn();
    words.insertColumnAfter(after);
    words.getRange(1, after + 1).setValue(pair[0]).setFontWeight('bold');
    header.splice(after, 0, pair[0]);
  });
  [['Duyệt', [WAITING, APPROVED, SKIPPED]], [ACTION_COLUMN, ACTIONS]].forEach(function (pair) {
    var choices = SpreadsheetApp.newDataValidation()
      .requireValueInList(pair[1], true)
      .setAllowInvalid(false)
      .build();
    words.getRange(2, header.indexOf(pair[0]) + 1, words.getMaxRows() - 1, 1).setDataValidation(choices);
  });
  var settings = book.getSheetByName(SETTINGS_SHEET) || book.insertSheet(SETTINGS_SHEET);
  if (settings.getLastRow() === 0) {
    settings.getRange(1, 1, 1, 2).setValues([['Tên', 'Giá trị']]).setFontWeight('bold');
    settings.getRange(2, 1, DEFAULT_SETTINGS.length, 2).setValues(DEFAULT_SETTINGS);
    settings.setColumnWidth(1, 220).setColumnWidth(2, 420);
  }
  var names = settings.getRange(1, 1, settings.getLastRow(), 1).getDisplayValues().map(function (row) {
    return row[0].trim();
  });
  var missing = DEFAULT_SETTINGS.filter(function (pair) { return names.indexOf(pair[0]) < 0; });
  if (missing.length) settings.getRange(settings.getLastRow() + 1, 1, missing.length, 2).setValues(missing);

  styleWords_(words);
  styleSettings_(settings);
  var table = table_();
  wordRows_(table).forEach(function (row) {
    var video = table.get(row, 'Video');
    if (/^https?:/.test(video)) table.setLink(row, 'Video', video);
  });
  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty(MONTH_PROPERTY)) props.setProperty(MONTH_PROPERTY, monthKey_(new Date()));
  enableRowActions_();
}

function enterKeys() {
  var ui = SpreadsheetApp.getUi();
  var names = ['API_TOKEN', 'ELEVEN_API_KEY', 'OPENAI_API_KEY', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'];
  var props = PropertiesService.getScriptProperties();
  for (var i = 0; i < names.length; i++) {
    var state = props.getProperty(names[i]) ? 'Đã có. Để trống để giữ nguyên.' : 'Chưa có.';
    var answer = ui.prompt(names[i], state, ui.ButtonSet.OK_CANCEL);
    if (answer.getSelectedButton() !== ui.Button.OK) return;
    var value = answer.getResponseText().trim();
    if (value) props.setProperty(names[i], value);
  }
}

function connectTiktok() {
  var url = tiktokAuthUrl_().replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  var page = HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif;font-size:14px">' +
    '<p>1. <a href="' + url + '" target="_blank">Đăng nhập TikTok</a></p>' +
    '<p>2. Dán mã vừa nhận được:</p>' +
    '<textarea id="code" rows="4" style="width:100%"></textarea>' +
    '<p><button onclick="send()">Kết nối</button> <span id="result"></span></p></div>' +
    '<script>function send(){var r=document.getElementById("result");r.textContent="Đang kết nối…";' +
    'google.script.run.withSuccessHandler(function(m){r.textContent=m})' +
    '.withFailureHandler(function(e){r.textContent=e.message})' +
    '.finishTiktokLogin(document.getElementById("code").value)}</script>'
  ).setWidth(460).setHeight(280);
  SpreadsheetApp.getUi().showModalDialog(page, 'Kết nối TikTok');
}
