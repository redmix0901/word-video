# Word Video Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** Gõ từ tiếng Nhật vào Google Sheet, nhận video 9:16 và tự gửi vào nháp TikTok theo lịch.

**Architecture:** API FastAPI không lưu trạng thái, chỉ đọc từ (ElevenLabs) và dựng MP4 (Pillow + ffmpeg). Apps Script giữ toàn bộ dữ liệu, key, lịch, gọi OpenAI và TikTok.

**Tech Stack:** Python 3.11+, FastAPI, Pillow, ffmpeg, Docker; Google Apps Script; test bằng `unittest` và `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-11-word-video-design.md`

## Global Constraints

- MP4 1080×1920, khoảng 8 giây, 30 fps, H.264 + AAC.
- 0–2,7s あいうえお; 2,7–3,2s trống; 3,2–4,2s hiện dần chữ rồi kanji; 4,2s đọc từ hai lần.
- API không lưu gì; mọi `POST` cần `Authorization: Bearer $API_TOKEN`; `/health`, `/tiktok/callback` không cần.
- Cột sheet `Words`: `Từ | Hán Việt | Cách đọc | Nghĩa | Caption | Trạng thái | Video | Gửi nháp`.
- Key nằm trong Script Properties, không nằm trên sheet.
- Mỗi ngày mặc định 1 video, tối đa 5. Dòng đã gửi không gửi lại.
- Không commit git (cần người dùng đồng ý).

## Review Focus

- Nghĩa rất dài, hoặc từ nhiều kanji: chữ phải nằm trong khung hình.
- Từ toàn kana: không hiện Hán Việt, không lặp cách đọc.
- Dòng lỗi ở đầu sheet: không được chiếm suất của ngày, dòng sau vẫn chạy.
- Gửi TikTok lỗi sau khi đã tạo video: hôm sau dùng lại video, không tạo lại.
- Hai lần chạy cùng lúc (lịch + bấm tay): không gửi trùng.

---

### Task 1: Dựng video

**Files:** Create `api/app/render.py`, `api/tests/test_render.py`

**Interfaces — Produces:**
`Card(word: str, han_viet: str = "", reading: str = "", meaning: str = "")`;
`render_video(card, out_path: Path, voice: Path | None = None, background: bytes | None = None, music: Path | None = None) -> None`;
`fit_text(text, font_path, max_size, max_width, max_lines) -> (font, lines)`;
`RenderError`.

- [ ] Test: ffprobe báo 1080×1920, h264, aac, dài 7,9–8,2s; chữ dài vừa `max_width`/`max_lines`; từ toàn kana không có dòng Hán Việt; ảnh nền hỏng → `RenderError`; giọng dài 4s → video dài hơn 8s.
- [ ] Chạy `python3 -m unittest discover -s tests` trong `api/`: FAIL.
- [ ] Viết `render.py`.
- [ ] Chạy lại: PASS. Xem khung hình thật so với mẫu.

### Task 2: API và ElevenLabs

**Files:** Create `api/app/tts.py`, `api/app/main.py`, `api/tests/test_api.py`

**Interfaces — Consumes:** Task 1. **Produces:**
`synthesize(text, api_key, voice_id, model_id) -> bytes`, `TtsError`;
`POST /videos` JSON `{word, han_viet, reading, meaning, eleven_api_key, voice_id, model_id?, background_base64?, music_base64?}` → `video/mp4`; lỗi `{"detail": str}` với 401 / 422 / 502.

- [ ] Test (giả `synthesize`): thiếu/sai token → 401; server chưa đặt `API_TOKEN` → 500; đủ dữ liệu → 200 `video/mp4`; đọc theo `reading`, trống thì `word`; `TtsError` → 502 kèm lời nhắn; base64 hỏng → 422; callback escape HTML.
- [ ] FAIL → viết code → PASS.

### Task 3: Apps Script

**Files:** Create `sheet/Logic.gs`, `sheet/Services.gs`, `sheet/Tiktok.gs`, `sheet/Code.gs`, `sheet/tests/sheet.test.js`

**Interfaces — Consumes:** hợp đồng `POST /videos` ở Task 2.
**Produces:** `runDaily()`, `processRow_(ctx, row, {send})`, `driveId_(link)`, `dailyLimit_(value)`.

- [ ] Test `node --test` với Google API giả: `dailyLimit_` kẹp 1–5; `driveId_` đọc được link và id; `runDaily` bỏ qua dòng đã gửi, dòng lỗi không tính vào suất; gửi lỗi thì giữ `Video`, lần sau không tạo lại; không lấy được lock thì không làm gì; AI không ghi đè ô đã có.
- [ ] FAIL → viết code → PASS.

### Task 4: Đóng gói và hướng dẫn

**Files:** Create `api/Dockerfile`, `api/requirements.txt`, `docker-compose.yml`, `.env.example`, `.gitignore`, `README.md`

- [ ] Viết file; `docker compose config` chạy không lỗi.
- [ ] Chạy API bằng uvicorn trên máy, `curl /health` trả `{"ok":true}`.
