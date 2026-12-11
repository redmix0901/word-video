// At the first daily run of a new month, Words is archived as "Words yyyy-MM" and a new one takes its place.
var MONTH_PROPERTY = 'WORDS_MONTH';

function monthKey_(date) {
  return date.getFullYear() + '-' + ('0' + (date.getMonth() + 1)).slice(-2);
}

/** Every word in Words and in the archived months. */
function allWords_() {
  var words = [];
  SpreadsheetApp.getActive().getSheets().forEach(function (sheet) {
    if (!/^Words( \d{4}-\d{2}( \(\d+\))?)?$/.test(sheet.getName()) || sheet.getLastRow() < 2) return;
    var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
    var column = header.indexOf('Từ') + 1;
    if (!column) return;
    sheet.getRange(2, column, sheet.getLastRow() - 1, 1).getDisplayValues().forEach(function (row) {
      if (row[0].trim()) words.push(row[0].trim());
    });
  });
  return words;
}

/** Words not sent yet (and not skipped) move to the new sheet; the rest stay in the archive. */
function rollMonth_() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var now = monthKey_(new Date());
    var last = props.getProperty(MONTH_PROPERTY);
    if (!last) props.setProperty(MONTH_PROPERTY, now);
    if (!last || last === now) return;

    var table = table_();
    var rows = wordRows_(table);
    var carried = rows.filter(function (row) {
      return !table.get(row, 'Gửi nháp') && table.get(row, 'Duyệt') !== SKIPPED;
    });
    var book = SpreadsheetApp.getActive();
    var old = table.sheet;
    // The copy keeps the layout, colours and dropdowns.
    var fresh = old.copyTo(book);
    // A spare row, because a sheet refuses to delete its last unfrozen row.
    fresh.insertRowsAfter(fresh.getMaxRows(), 1);
    old.insertRowsAfter(old.getMaxRows(), 1);
    // Rows are deleted from the bottom so the numbers above stay right.
    rows.filter(function (row) { return carried.indexOf(row) < 0; }).reverse()
      .forEach(function (row) { fresh.deleteRow(row); });

    var name = WORDS_SHEET + ' ' + last;
    for (var n = 2; book.getSheetByName(name); n++) name = WORDS_SHEET + ' ' + last + ' (' + n + ')';
    old.setName(name);
    fresh.setName(WORDS_SHEET);
    props.setProperty(MONTH_PROPERTY, now);
    carried.slice().reverse().forEach(function (row) { old.deleteRow(row); });

    book.setActiveSheet(fresh);
    book.moveActiveSheet(1);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}
