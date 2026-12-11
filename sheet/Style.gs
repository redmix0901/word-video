// How the two tabs look. Run from the "Tạo các tab" menu item.
var HEADER_COLOR = '#2f5d62';
var COLUMN_WIDTHS = {
  'Từ': 120, 'Hán Việt': 140, 'Cách đọc': 140, 'Nghĩa': 220, 'Caption': 340,
  'Duyệt': 130, 'Làm ngay': 150, 'Trạng thái': 190, 'Video': 80, 'Gửi nháp': 110,
};

function styleHeader_(sheet, columns) {
  sheet.getRange(1, 1, 1, columns)
    .setBackground(HEADER_COLOR).setFontColor('#ffffff').setFontWeight('bold').setHorizontalAlignment('center');
  sheet.setRowHeight(1, 34);
  sheet.setFrozenRows(1);
}

function styleWords_(sheet) {
  var header = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
  var rows = sheet.getMaxRows();
  var column = function (name) { return sheet.getRange(2, header.indexOf(name) + 1, rows - 1, 1); };

  styleHeader_(sheet, header.length);
  sheet.setFrozenColumns(1);
  sheet.getRange(1, 1, rows, header.length).setVerticalAlignment('middle');
  header.forEach(function (name, i) {
    if (COLUMN_WIDTHS[name]) sheet.setColumnWidth(i + 1, COLUMN_WIDTHS[name]);
  });
  column('Từ').setFontSize(16).setFontWeight('bold').setHorizontalAlignment('center');
  ['Hán Việt', 'Cách đọc', 'Duyệt', 'Làm ngay', 'Video', 'Gửi nháp'].forEach(function (name) {
    column(name).setHorizontalAlignment('center');
  });
  ['Nghĩa', 'Caption', 'Trạng thái'].forEach(function (name) { column(name).setWrap(true); });
  column('Gửi nháp').setNumberFormat('dd/MM HH:mm');

  var rule = function (name) {
    return SpreadsheetApp.newConditionalFormatRule().setRanges([column(name)]);
  };
  sheet.setConditionalFormatRules([
    rule('Duyệt').whenTextEqualTo(APPROVED).setBackground('#d9ead3').setFontColor('#274e13').build(),
    rule('Duyệt').whenTextEqualTo(WAITING).setBackground('#fff2cc').setFontColor('#7f6000').build(),
    rule('Duyệt').whenTextEqualTo(SKIPPED).setBackground('#efefef').setFontColor('#999999').build(),
    rule('Trạng thái').whenTextStartsWith('Lỗi').setBackground('#f4cccc').setFontColor('#990000').build(),
  ]);
}

function styleSettings_(sheet) {
  var rows = sheet.getLastRow();
  styleHeader_(sheet, 2);
  sheet.setColumnWidth(1, 230).setColumnWidth(2, 460);
  sheet.getRange(1, 1, rows, 2).setVerticalAlignment('middle');
  sheet.getRange(2, 1, rows - 1, 1).setFontWeight('bold').setBackground('#eef3f3');
  sheet.getRange(2, 2, rows - 1, 1).setHorizontalAlignment('left').setWrap(true);
}
