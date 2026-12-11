// Settings, keys, OpenAI, the video API and Drive.
function settings_() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(SETTINGS_SHEET);
  var result = {};
  DEFAULT_SETTINGS.forEach(function (pair) { result[pair[0]] = pair[1]; });
  sheet.getRange(1, 1, sheet.getLastRow(), 2).getDisplayValues().forEach(function (row) {
    if (row[0] && row[1].trim()) result[row[0].trim()] = row[1].trim();
  });
  return result;
}

function apiUrl_() {
  var url = (settings_()['API URL'] || '').replace(/\/+$/, '');
  if (!url) throw new Error('Chưa điền "API URL" trong tab Settings.');
  return url;
}

function secret_(name) {
  var value = PropertiesService.getScriptProperties().getProperty(name);
  if (!value) throw new Error('Thiếu ' + name + '. Vào menu Video → Nhập key.');
  return value;
}

function parseJson_(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

/** Sends one prompt to OpenAI and returns the JSON it answers with (or null if it is not JSON). */
function openAiJson_(prompt) {
  var response = UrlFetchApp.fetch('https://api.openai.com/v1/chat/completions', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + secret_('OPENAI_API_KEY') },
    payload: JSON.stringify({
      model: settings_()['Model AI'],
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content: prompt }],
    }),
    muteHttpExceptions: true,
  });
  var body = parseJson_(response.getContentText());
  if (response.getResponseCode() !== 200) {
    var reason = body && body.error ? body.error.message : response.getContentText().slice(0, 200);
    throw new Error('OpenAI ' + response.getResponseCode() + ': ' + reason);
  }
  return parseJson_(body.choices[0].message.content);
}

/** Returns {han_viet, reading, meaning, caption} for a word. */
function askAi_(word) {
  var answer = openAiJson_(aiPrompt_(word));
  if (!answer || !answer.meaning) throw new Error('OpenAI trả lời sai định dạng.');
  return answer;
}

/** Returns a list of {word, han_viet, reading, meaning, caption}. */
function askNewWords_(topic, count, existing) {
  var answer = openAiJson_(newWordsPrompt_(topic, count, existing));
  if (!answer || !Array.isArray(answer.words)) throw new Error('OpenAI trả lời sai định dạng.');
  return answer.words;
}

function driveBase64_(link) {
  var id = driveId_(link);
  return id ? Utilities.base64Encode(DriveApp.getFileById(id).getBlob().getBytes()) : '';
}

/** card: {word, han_viet, reading, meaning}. Returns the MP4 as a Blob. */
function createVideo_(card) {
  var settings = settings_();
  if (!settings['Voice ID']) throw new Error('Chưa điền "Voice ID" trong tab Settings.');
  var payload = {
    word: card.word,
    han_viet: card.han_viet,
    reading: card.reading,
    meaning: card.meaning,
    eleven_api_key: secret_('ELEVEN_API_KEY'),
    voice_id: settings['Voice ID'],
    model_id: settings['Model giọng'],
    background_base64: driveBase64_(settings['Ảnh nền (link Drive)']),
    music_base64: driveBase64_(settings['Nhạc nền (link Drive)']),
  };
  var response = UrlFetchApp.fetch(apiUrl_() + '/videos', {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + secret_('API_TOKEN') },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  if (response.getResponseCode() !== 200) {
    var body = parseJson_(response.getContentText());
    var detail = body && body.detail ? body.detail : response.getContentText();
    if (typeof detail !== 'string') detail = JSON.stringify(detail);
    throw new Error('API ' + response.getResponseCode() + ': ' + detail.slice(0, 300));
  }
  return response.getBlob().setName(card.word + '.mp4');
}

function videoFolder_() {
  var id = driveId_(settings_()['Thư mục video (link Drive)']);
  var props = PropertiesService.getScriptProperties();
  id = id || props.getProperty('FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  var folder = DriveApp.createFolder('Word Video');
  props.setProperty('FOLDER_ID', folder.getId());
  return folder;
}
