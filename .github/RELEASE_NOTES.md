## Điểm mới

- **Chuột phải để Cắt / Sao chép / Dán / Chọn tất cả** trong bản desktop, kể cả trong trình đọc PDF. Không có bàn phím vẫn sao chép, dán được.
- **Dán ảnh bằng chuột phải**, ví dụ ảnh chụp màn hình vào Chat hoặc Sổ tay. Link có thêm mục **Sao chép liên kết**.
- **Thanh tiêu đề cửa sổ cùng màu giao diện**, đổi theo sáng / tối thay vì màu mặc định của Windows.

## Sửa lỗi

- **Tra arXiv không còn hỏng khi mạng chặn arxiv.org.** App lấy thông tin từ OpenAlex hoặc Semantic Scholar thay thế, và báo rõ nguyên nhân (lỗi SSL, hết thời gian chờ, proxy…).
- **Lỗi OpenAI 400 khi trích xuất:** app tự chỉnh yêu cầu theo đúng model đang dùng rồi gửi lại.
  Ví dụ: đổi tên tham số token, hạ giới hạn token đầu ra, cắt bớt paper quá dài so với ngữ cảnh của model.

## Cập nhật

Tải `PaperVault-Setup-1.3.7.exe` bên dưới và chạy. Bộ cài tự đóng app đang mở và cập nhật mà không động tới dữ liệu. Windows có thể hiện cảnh báo SmartScreen vì bộ cài chưa ký số: bấm **More info → Run anyway**.

Đang dùng bản zip 1.3.2 trở về trước thì nút **Tải bản mới** vẫn tải file zip. Hãy tải Setup ở trang này và chạy khi app cũ còn đang mở, để bộ cài tìm ra thư mục dữ liệu và lần mở đầu tiên app tự lấy lại thư viện.

Muốn dùng bản không cài đặt (chạy từ USB, thư mục đồng bộ…) thì tải `PaperVault-windows.zip`, giải nén đè lên thư mục cũ như trước.
