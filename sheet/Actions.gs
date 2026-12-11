// The "Làm ngay" column: picking an action in a cell runs it on that row.
var ACTION_COLUMN = 'Làm ngay';
var ACTION_VIDEO = '▶ Tạo video';
var ACTION_SEND = '📤 Gửi TikTok';
var ACTION_FILL = '✏️ Điền thông tin';
var ACTIONS = [ACTION_VIDEO, ACTION_SEND, ACTION_FILL];

/** Runs on every edit. A simple onEdit may not call outside services, so this needs its own trigger. */
function onActionEdit(e) {
  var range = e.range;
  // A pasted block is ignored, so one paste cannot start many videos.
  if (range.getSheet().getName() !== WORDS_SHEET || range.getNumRows() !== 1 || range.getNumColumns() !== 1) return;
  var row = range.getRow();
  if (row < 2) return;
  var table = table_();
  if (range.getColumn() !== table.column(ACTION_COLUMN)) return;
  var action = table.get(row, ACTION_COLUMN);
  if (ACTIONS.indexOf(action) < 0) return;
  try {
    if (!table.get(row, 'Từ')) return;
    var result = eachRow_(table, [row], 1, function () { runAction_(table, row, action); });
    if (result.busy) table.set(row, 'Trạng thái', 'Đang có lượt khác chạy, chọn lại sau.');
  } finally {
    table.set(row, ACTION_COLUMN, '');
  }
}

function runAction_(table, row, action) {
  if (action === ACTION_FILL) {
    table.set(row, 'Trạng thái', 'Đang làm…');
    SpreadsheetApp.flush();
    fillRow_(table, row);
    table.set(row, 'Trạng thái', 'Đã điền, xem lại');
    return;
  }
  if (!isApproved_(table, row)) throw new Error('Dòng này chưa "Duyệt".');
  var send = action === ACTION_SEND;
  if (send) {
    if (table.get(row, 'Gửi nháp')) throw new Error('Đã gửi nháp rồi. Muốn gửi lại thì xoá ô "Gửi nháp".');
    tiktokAccessToken_(); // a broken login must not cost AI and voice credits
  }
  processRow_(table, row, send);
}

function enableRowActions_() {
  var installed = ScriptApp.getProjectTriggers().some(function (trigger) {
    return trigger.getHandlerFunction() === 'onActionEdit';
  });
  if (!installed) ScriptApp.newTrigger('onActionEdit').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
}
