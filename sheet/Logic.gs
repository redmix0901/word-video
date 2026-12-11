// Names used in the sheet, and small helpers with no side effects.
var WORDS_SHEET = 'Words';
var SETTINGS_SHEET = 'Settings';
var HEADERS = ['Từ', 'Hán Việt', 'Cách đọc', 'Nghĩa', 'Caption', 'Trạng thái', 'Video', 'Gửi nháp'];
var DEFAULT_SETTINGS = [
  ['API URL', ''],
  ['Voice ID', ''],
  ['Model giọng', 'eleven_multilingual_v2'],
  ['Model AI', 'gpt-6.1-terra'],
  ['Ảnh nền (link Drive)', ''],
  ['Nhạc nền (link Drive)', ''],
  ['Thư mục video (link Drive)', ''],
  ['Giờ chạy lịch (0-23)', '8'],
  ['Số video mỗi ngày', '1'],
];

function dailyLimit_(value) {
  var n = parseInt(value, 10);
  if (!n || n < 1) return 1;
  return Math.min(n, 5);
}

function driveId_(link) {
  var match = String(link || '').match(/[-\w]{25,}/);
  return match ? match[0] : '';
}

function hasKanji_(text) {
  return /[㐀-䶿一-鿿豈-﫿々]/.test(text);
}

/** Text from outside must never become a sheet formula. */
function safeCell_(value) {
  var text = String(value || '').trim();
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}

function aiPrompt_(word) {
  return 'Từ tiếng Nhật: ' + word + '\n' +
    'Trả về JSON với đúng 4 khoá:\n' +
    '- "han_viet": âm Hán Việt của các chữ kanji, viết hoa chữ đầu (ví dụ 命 → "Mệnh"). Từ không có kanji thì để "".\n' +
    '- "reading": cách đọc bằng hiragana (từ ngoại lai thì katakana).\n' +
    '- "meaning": nghĩa tiếng Việt thông dụng nhất, ngắn, tối đa 12 từ.\n' +
    '- "caption": caption TikTok tiếng Việt 1 câu, có romaji, kèm 3-4 hashtag học tiếng Nhật.';
}
