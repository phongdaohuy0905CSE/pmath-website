# PMATH OMR Service (FastAPI + OpenCV)

Microservice chấm phiếu trả lời trắc nghiệm **Phiếu v2 chuẩn BGD&ĐT** (100% OMR cho Mã HS `2611xx`, Mã đề, Phần I, Phần II và Phần III TLN).

## Chạy nhanh tại máy (Local)

```bash
cd omr-service
pip install -r requirements.txt
python3 scripts/seed_exams.py           # Nạp 5 HS mẫu (261101..261105) + đề THPTQG
ADMIN_UPLOAD_SECRET=pmath-dev-secret uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Sau đó ở thư mục gốc `pmath-website/`:
```bash
OMR_SERVICE_URL=http://127.0.0.1:8000 npm run dev
```
- Trang học sinh: `http://localhost:4321/cham-bai`
- Trang quản trị Operator: `http://localhost:4321/admin/cham-bai` (nhập `ADMIN_UPLOAD_SECRET`)

## Deploy Production (Fly.io / Render / Railway / VPS)

1. Deploy thư mục `omr-service/` bằng `Dockerfile` sẵn có, gắn persistent volume vào `/data` (để giữ file SQLite `/data/pmath_omr.db`).
2. Cấu hình biến môi trường trên container OMR:
   - `ADMIN_UPLOAD_SECRET` (trùng với mã bí mật đang dùng trên Vercel)
   - `OMR_DB_PATH=/data/pmath_omr.db`
3. Trên Vercel (`pmath-website`), thêm biến môi trường:
   - `OMR_SERVICE_URL=https://<domain-omr-service-cua-ban>`
4. Redeploy Vercel → `/cham-bai` và `/admin/cham-bai` hoạt động ngay lập tức.

## Kiểm thử tự động

```bash
python3 scripts/test_omr_synthetic.py
```
Kiểm tra: nhận diện 4 góc ArUco kể cả xoay 180°, nghiêng phối cảnh, bóng đổ, nhiễu; bắt lỗi tô nhiều ô / sai cú pháp TLN kèm ảnh crop; kiểm tra khóa đáp án phía server khi điểm dưới 70 %.
