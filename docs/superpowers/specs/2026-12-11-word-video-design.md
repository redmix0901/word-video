# Tool tạo video từ vựng tiếng Nhật — thiết kế

## Mục đích

Gõ một từ vào Google Sheet, nhận về video hoàn chỉnh giống mẫu:
https://www.tiktok.com/@minh.hng.nguyn3985/video/7512271507221957906

Dự án chạy riêng, không nằm trong ERP.

## Phạm vi

Làm:
- Một API dựng video, deploy lên server.
- Một Google Sheet kèm Apps Script làm toàn bộ phần còn lại.
- Thay được ảnh nền, nhập được key ElevenLabs và các cài đặt khác.
- Chạy nhiều dòng một lượt.

- Lịch chạy hằng ngày: tạo video cho từ mới và gửi vào nháp TikTok.

Không làm: app desktop, giao diện web, tự bấm đăng công khai trên TikTok, database, tài khoản người dùng.

## Các hướng đã xét

| Hướng | Đánh đổi | Kết quả |
|---|---|---|
| App Windows (Electron) | Giao diện đẹp, có xem thử; phải cài trên từng máy | Bỏ |
| Script chạy trên máy | Làm nhanh; phải cài Python, ffmpeg | Bỏ |
| API trên server + Google Sheet + Apps Script | Không cài gì trên máy, dùng được từ bất cứ đâu; cần một server | **Đã chọn** |

## Cách dùng

Sheet `Words`:

| Từ | Hán Việt | Cách đọc | Nghĩa | Trạng thái | Video |
|---|---|---|---|---|---|
| 命 | Mệnh | いのち | Vận mệnh, mạng sống | Xong | link Drive |

1. Dán từ vào cột `Từ`.
2. Chọn dòng → menu **Video → Điền thông tin**. AI điền ba cột Hán Việt, Cách đọc, Nghĩa. Ô đã có chữ thì giữ nguyên.
3. Xem lại, sửa nếu sai.
4. Menu **Video → Tạo video**. Link video hiện ở cột `Video`.

Sheet `Words` có thêm hai cột: `Caption` (AI viết cùng lúc điền thông tin, kèm hashtag) và `Gửi nháp` (ngày giờ đã gửi).

## Lịch hằng ngày

Bật bằng menu **Video → Bật lịch hằng ngày**. Đến giờ đã đặt, script lấy các dòng có `Từ` mà `Gửi nháp` còn trống, theo thứ tự từ trên xuống, tối đa N dòng (mặc định 1). Với mỗi dòng:

1. Thiếu thông tin thì AI điền.
2. Chưa có video thì tạo.
3. Gửi video vào nháp TikTok, ghi ngày giờ vào `Gửi nháp`.

Dòng lỗi ghi lỗi vào `Trạng thái`, hôm sau thử lại. Dòng đã gửi không bao giờ gửi lại.

Lịch chạy không chờ ai xem lại chữ AI điền. Chỗ kiểm tra là lúc mở nháp trên điện thoại: sai thì xoá nháp, sửa ô trong sheet, xoá cột `Video` và `Gửi nháp` để làm lại.

## Gửi nháp TikTok

- Chọn "đẩy vào nháp": video vào hộp thư TikTok, người dùng mở app, dán caption từ sheet, bấm Đăng. Lý do: app chưa được TikTok duyệt chỉ đăng được video riêng tư. Dịch vụ đăng hộ trả phí bị loại ở bản này.
- Dùng Content Posting API, quyền `video.upload`, tải file trực tiếp (không dùng kéo từ URL).
- Người dùng tạo app trên TikTok for Developers, nhập Client key và Client secret qua menu **Video → Nhập key**.
- Đăng nhập một lần bằng menu **Video → Kết nối TikTok**: TikTok chuyển về trang `GET /tiktok/callback` trên API (server cần HTTPS), trang đó hiện mã để dán vào sheet. Apps Script giữ token và tự gia hạn.
- TikTok giới hạn số nháp chưa xử lý trong 24 giờ (khoảng 5), nên N tối đa là 5.
- Script không biết được nháp đã được đăng hay chưa.
- Phần này dựa trên tài liệu, chưa chạy thử. Bước đầu khi code là xác nhận app ở chế độ sandbox gửi được nháp.

## Chia việc

**Apps Script**
- Gọi OpenAI để điền thông tin.
- Gọi API dựng video, lưu MP4 vào thư mục Drive, ghi link và trạng thái.
- Lỗi dòng nào ghi lỗi vào `Trạng thái` của dòng đó, chạy tiếp dòng sau.
- Apps Script chỉ chạy được 6 phút một lần: dừng trước giới hạn, lần bấm sau làm tiếp các dòng chưa xong.

**API** (không lưu gì giữa các lần gọi)
- `POST /videos`: nhận từ, Hán Việt, cách đọc, nghĩa, ảnh nền, key và giọng ElevenLabs, nhạc nền (tuỳ chọn). Trả về file MP4.
- `GET /health`.
- `GET /tiktok/callback`: chỉ hiện mã đăng nhập TikTok, không lưu. Trang này không cần token.
- Chặn người lạ bằng một token đặt trên server.
- Gọi ElevenLabs đọc từ (đọc theo cột Cách đọc), vẽ chữ, ghép bằng ffmpeg.
- Python (FastAPI), đóng gói Docker, có sẵn ffmpeg và font tiếng Nhật, tiếng Việt.

## Cài đặt

- Sheet `Settings`: địa chỉ API, giọng ElevenLabs, model AI, link ảnh nền trên Drive, link nhạc nền, thư mục lưu video, giờ chạy lịch, số video mỗi ngày.
- Key (ElevenLabs, OpenAI, token API, TikTok): nhập qua menu **Video → Nhập key**, lưu trong Script Properties, không hiện trên sheet. Người có quyền sửa script vẫn đọc được.
- Không chọn ảnh thì dùng nền mặc định tự vẽ, không lấy từ video mẫu.

## Video xuất ra

MP4, 1080×1920, khoảng 8 giây.

| Thời gian | Hiện gì |
|---|---|
| 0 – 2,7s | Ô bo góc giữa màn hình, lần lượt あ い う え お |
| 2,7 – 3,2s | Ô trống |
| 3,2 – 4,2s | Hán Việt, cách đọc, nghĩa hiện dần, sau đó đến kanji trong ô |
| 4,2s – hết | Giữ nguyên, giọng đọc từ phát hai lần |

Chữ dài thì tự thu nhỏ hoặc xuống dòng. Từ không có kanji thì ô hiện chữ kana, bỏ dòng Hán Việt.

## Kiểm tra là xong

- Gọi API với từ 命 ra video mở được, đúng kích thước, có tiếng, bố cục giống mẫu.
- Từ dài và từ không có kanji không bị tràn chữ.
- Sai token bị từ chối; key ElevenLabs sai trả về lỗi đọc hiểu được.
- Lịch chạy đúng số dòng, không gửi lại dòng đã gửi, dòng lỗi không chặn dòng sau.
- Một video thật vào được nháp TikTok.
- Có file hướng dẫn deploy API, cài script vào sheet và tạo app TikTok.

## Phần người code tự quyết

Cấu trúc thư mục, thư viện vẽ chữ, prompt cho AI, hình nền mặc định.
