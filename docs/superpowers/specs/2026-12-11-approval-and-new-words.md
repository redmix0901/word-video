# Duyệt từ và tự tìm từ mới — thiết kế ngắn (đã duyệt 2026-12-11)

**Vì sao:** muốn AI tự đề xuất từ, nhưng chỉ làm video cho từ người đã xem và đồng ý.

**Cách làm:** thêm vào Apps Script, API không đổi. Việc tìm từ chạy chung trong lịch hằng ngày; tách một lịch riêng không được gì thêm.

- Cột `Duyệt` (sau `Caption`), ô chọn `Chờ duyệt` / `Duyệt` / `Bỏ`. Ô trống tính là chưa duyệt.
- Lịch và menu **Tạo video** chỉ làm dòng `Duyệt`, kể cả từ gõ tay. **Điền thông tin** không cần duyệt.
- Mỗi lần lịch chạy: nếu số từ chờ duyệt ít hơn `Số từ chờ duyệt` (mặc định 10, 0 là tắt) thì AI thêm cho đủ, theo `Chủ đề từ mới` (mặc định `JLPT N3`), điền sẵn mọi cột chữ, đánh dấu `Chờ duyệt`.
- Không đề xuất từ đã có trong sheet, kể cả từ đã `Bỏ`.
- Menu **Video → Tìm từ mới** làm việc đó bằng tay.
- Tìm từ bị lỗi thì vẫn gửi video các từ đã duyệt.
- Sheet đang dùng: chạy **Video → Tạo các tab** để thêm cột và cài đặt mới, dữ liệu cũ giữ nguyên.
