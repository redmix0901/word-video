# Word Video

Gõ từ tiếng Nhật vào Google Sheet → ra video dọc → gửi vào nháp TikTok.

- `api/`: API dựng video, chạy trên server.
- `sheet/`: code Apps Script dán vào Google Sheet.

## 1. Deploy API

Cần: server Linux có Docker và một tên miền trỏ về server.

```bash
cp .env.example .env
```

Mở `.env`, điền `API_TOKEN` (tạo bằng `openssl rand -hex 32`).

```bash
docker compose up -d --build
```

API chỉ nghe ở `127.0.0.1:8000`. Đặt nginx phía trước để có HTTPS:

```nginx
server {
    server_name video.tenmien.com;
    client_max_body_size 30m;

    location / {
        proxy_pass http://127.0.0.1:8000;
        proxy_read_timeout 90s;
    }
}
```

```bash
sudo certbot --nginx -d video.tenmien.com
```

Kiểm tra: mở `https://video.tenmien.com/health`, thấy `{"ok":true}`.

## 2. Cài vào Google Sheet

1. Tạo một Google Sheet mới → **Tiện ích mở rộng → Apps Script**.
2. Tạo 7 file `Actions`, `Code`, `Logic`, `Month`, `Services`, `Style`, `Tiktok`, dán nội dung các file `.gs` trong `sheet/` vào. Xoá code mẫu.
3. Trong **Cài đặt dự án**, đặt múi giờ `Asia/Ho_Chi_Minh`.
4. Lưu, tải lại sheet. Menu **Video** hiện ra (lần đầu bấm sẽ hỏi cấp quyền).
5. **Video → Tạo các tab**. Bản cũ nâng cấp cũng chạy mục này để thêm cột và cài đặt mới.
6. Tab `Settings`:

| Tên | Điền gì |
|---|---|
| API URL | `https://video.tenmien.com` |
| Voice ID | ID giọng trong ElevenLabs (nên chọn giọng đọc tiếng Nhật) |
| Ảnh nền | Link file ảnh trên Drive, tỉ lệ 9:16, dưới 10 MB. Để trống thì dùng nền có sẵn |
| Nhạc nền | Link file nhạc trên Drive. Để trống thì không có nhạc |
| Thư mục video | Link thư mục Drive. Để trống thì tự tạo thư mục `Word Video` |

7. **Video → Nhập key**: `API_TOKEN` (giống trong `.env`), key ElevenLabs, key OpenAI. Hai key TikTok để sau cũng được.

Thử: gõ `命` vào cột `Từ`, chọn **Duyệt**, chọn dòng đó → **Video → Tạo video**.

## 3. Nối TikTok

1. Vào https://developers.tiktok.com → **Manage apps → Connect an app**.
2. Thêm hai sản phẩm **Login Kit** và **Content Posting API** (không cần bật Direct Post). Quyền cần: `user.info.basic`, `video.upload`.
3. Ở Login Kit, thêm Redirect URI: `https://video.tenmien.com/tiktok/callback`.
4. Dùng chế độ **Sandbox** và thêm tài khoản TikTok của mình vào danh sách target users.
5. Chép Client key và Client secret (của sandbox) vào **Video → Nhập key**.
6. **Video → Kết nối TikTok** → đăng nhập → chép mã → dán → **Kết nối**.

Tên các mục trên trang TikTok có thể đã đổi.

## 4. Dùng hằng ngày

Chỉ từ có cột `Duyệt` là **Duyệt** mới được làm video.

1. AI tự thêm từ mới mỗi lần lịch chạy (hoặc bấm **Video → Tìm từ mới**). Chủ đề và số từ chờ sẵn chỉnh trong `Settings`. Cũng có thể tự dán từ vào cột `Từ` rồi bấm **Điền thông tin**.
2. Xem lại chữ, chọn **Duyệt** hoặc **Bỏ**.
3. **Video → Bật lịch hằng ngày** (chỉ cần một lần). Giờ chạy và số video mỗi ngày chỉnh trong `Settings`, đổi giờ thì bật lại lịch.
4. Mở TikTok trên điện thoại, vào thông báo hộp thư, mở nháp, dán caption từ cột `Caption`, bấm Đăng.

**Làm ngay một dòng:** chọn ở cột `Làm ngay`: **Tạo video** (lưu vào Drive để xem trước), **Gửi TikTok** (đẩy vào nháp) hoặc **Điền thông tin**. Hai việc đầu cần dòng đã `Duyệt`. Dùng được cả trên app Google Sheets ở điện thoại.

**Làm lại một video:** sửa chữ, xoá ô `Video` và `Gửi nháp` của dòng đó.

**Sang tháng mới:** lần chạy lịch đầu tiên của tháng đổi tab `Words` thành `Words 2026-12` (ví dụ) và tạo tab `Words` mới. Từ chưa gửi được chuyển sang tab mới; từ đã gửi và đã `Bỏ` ở lại tab cũ. AI không đề xuất lại từ của các tháng trước.

## Chạy test

```bash
cd api && python3 -m unittest discover -s tests -t .
```

```bash
node --test sheet/tests/*.test.js
```
