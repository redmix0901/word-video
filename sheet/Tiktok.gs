// TikTok login and "send to inbox draft" (Content Posting API, scope video.upload).
var TIKTOK_API = 'https://open.tiktokapis.com/v2';

function tiktokRedirectUri_() {
  return apiUrl_() + '/tiktok/callback';
}

function tiktokAuthUrl_() {
  var query = {
    client_key: secret_('TIKTOK_CLIENT_KEY'),
    response_type: 'code',
    scope: 'user.info.basic,video.upload',
    redirect_uri: tiktokRedirectUri_(),
    state: String(Date.now()),
  };
  return 'https://www.tiktok.com/v2/auth/authorize/?' + Object.keys(query).map(function (key) {
    return key + '=' + encodeURIComponent(query[key]);
  }).join('&');
}

function tiktokToken_(params) {
  params.client_key = secret_('TIKTOK_CLIENT_KEY');
  params.client_secret = secret_('TIKTOK_CLIENT_SECRET');
  var response = UrlFetchApp.fetch(TIKTOK_API + '/oauth/token/', {
    method: 'post',
    payload: params,
    muteHttpExceptions: true,
  });
  var body = parseJson_(response.getContentText());
  if (!body || !body.access_token) {
    var reason = body ? body.error_description || body.error : response.getContentText().slice(0, 200);
    throw new Error('TikTok đăng nhập lỗi: ' + reason + '. Thử menu Video → Kết nối TikTok.');
  }
  var props = PropertiesService.getScriptProperties();
  props.setProperty('TIKTOK_ACCESS', body.access_token);
  props.setProperty('TIKTOK_ACCESS_EXPIRES', String(Date.now() + body.expires_in * 1000));
  props.setProperty('TIKTOK_REFRESH', body.refresh_token);
  return body.access_token;
}

/** Called from the login dialog with the code copied from the callback page. */
function finishTiktokLogin(code) {
  tiktokToken_({
    code: String(code).trim(),
    grant_type: 'authorization_code',
    redirect_uri: tiktokRedirectUri_(),
  });
  return 'Đã kết nối TikTok.';
}

function tiktokAccessToken_() {
  var props = PropertiesService.getScriptProperties();
  var expires = Number(props.getProperty('TIKTOK_ACCESS_EXPIRES') || 0);
  if (expires > Date.now() + 5 * 60 * 1000) return props.getProperty('TIKTOK_ACCESS');
  var refresh = props.getProperty('TIKTOK_REFRESH');
  if (!refresh) throw new Error('Chưa kết nối TikTok. Vào menu Video → Kết nối TikTok.');
  return tiktokToken_({ grant_type: 'refresh_token', refresh_token: refresh });
}

function tiktokSendDraft_(blob) {
  var bytes = blob.getBytes();
  var size = bytes.length;
  var init = UrlFetchApp.fetch(TIKTOK_API + '/post/publish/inbox/video/init/', {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    headers: { Authorization: 'Bearer ' + tiktokAccessToken_() },
    payload: JSON.stringify({
      source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: size, total_chunk_count: 1 },
    }),
    muteHttpExceptions: true,
  });
  var body = parseJson_(init.getContentText());
  if (!body || !body.data || !body.data.upload_url) {
    var error = body && body.error ? body.error.code + ' ' + body.error.message : init.getContentText().slice(0, 200);
    throw new Error('TikTok không nhận video: ' + error);
  }
  var upload = UrlFetchApp.fetch(body.data.upload_url, {
    method: 'put',
    contentType: 'video/mp4',
    headers: { 'Content-Range': 'bytes 0-' + (size - 1) + '/' + size },
    payload: bytes,
    muteHttpExceptions: true,
  });
  if (upload.getResponseCode() >= 300) {
    throw new Error('TikTok tải video lên lỗi ' + upload.getResponseCode());
  }
}
