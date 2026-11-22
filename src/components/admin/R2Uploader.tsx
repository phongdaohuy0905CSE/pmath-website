import { useEffect, useRef, useState } from 'react';
import { formatFileSize } from '../../lib/vietnamese';

const SECRET_STORAGE_KEY = 'r2_admin_secret';
const MAX_PDF_BYTES = 50 * 1024 * 1024;

interface UploadResult {
  publicUrl: string;
  formattedSize: string;
  objectKey: string;
  originalName: string;
}

type UploadStatus = 'idle' | 'requesting' | 'uploading' | 'done' | 'error';

export default function R2Uploader() {
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [status, setStatus] = useState<UploadStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState<UploadResult | null>(null);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(SECRET_STORAGE_KEY);
      if (saved) setSecret(saved);
    } catch {
      // Bỏ qua nếu sessionStorage bị chặn
    }
  }, []);

  const handleSecretChange = (value: string) => {
    setSecret(value);
    try {
      if (value) {
        sessionStorage.setItem(SECRET_STORAGE_KEY, value);
      } else {
        sessionStorage.removeItem(SECRET_STORAGE_KEY);
      }
    } catch {
      // Bỏ qua
    }
  };

  const validateAndSelectFile = (file: File | null) => {
    setErrorMsg('');
    setResult(null);
    setCopied(false);
    setProgress(0);
    setStatus('idle');

    if (!file) {
      setSelectedFile(null);
      return;
    }

    const looksLikePdf =
      file.type === 'application/pdf' ||
      (file.type === '' && file.name.toLowerCase().endsWith('.pdf'));

    if (!looksLikePdf) {
      setSelectedFile(null);
      setStatus('error');
      setErrorMsg('Chỉ hỗ trợ tệp PDF (.pdf). Vui lòng chọn lại đúng định dạng.');
      return;
    }

    if (file.size <= 0 || file.size > MAX_PDF_BYTES) {
      setSelectedFile(null);
      setStatus('error');
      setErrorMsg(
        `Dung lượng tệp (${formatFileSize(file.size)}) vượt quá giới hạn 50 MB.`
      );
      return;
    }

    setSelectedFile(file);
  };

  const uploadViaXhr = (uploadUrl: string, file: File) =>
    new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', uploadUrl);
      xhr.setRequestHeader('Content-Type', 'application/pdf');

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
          setProgress(pct);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          setProgress(100);
          resolve();
        } else {
          reject(
            new Error(
              `Kho lưu trữ R2 trả về mã lỗi ${xhr.status}. Kiểm tra lại cấu hình CORS của bucket.`
            )
          );
        }
      };

      xhr.onerror = () => {
        reject(
          new Error(
            'Không thể kết nối trực tiếp tới Cloudflare R2. Kiểm tra lại kết nối mạng hoặc quy tắc CORS (cho phép PUT).'
          )
        );
      };

      xhr.send(file);
    });

  const handleUpload = async () => {
    if (!secret.trim()) {
      setStatus('error');
      setErrorMsg('Vui lòng nhập mã bí mật quản trị trước khi tải tệp lên.');
      return;
    }
    if (!selectedFile) {
      setStatus('error');
      setErrorMsg('Vui lòng chọn một tệp PDF để tải lên.');
      return;
    }

    setErrorMsg('');
    setResult(null);
    setCopied(false);
    setProgress(0);
    setStatus('requesting');

    try {
      const presignRes = await fetch('/api/r2-presign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: selectedFile.name,
          contentType: 'application/pdf',
          fileSize: selectedFile.size,
          secret: secret.trim(),
        }),
      });

      const presignData = (await presignRes.json()) as {
        error?: string;
        uploadUrl?: string;
        publicUrl?: string;
        formattedSize?: string;
        objectKey?: string;
      };

      if (!presignRes.ok || !presignData.uploadUrl || !presignData.publicUrl) {
        throw new Error(
          presignData.error || `Không lấy được liên kết tải lên (mã ${presignRes.status}).`
        );
      }

      setStatus('uploading');
      await uploadViaXhr(presignData.uploadUrl, selectedFile);

      setStatus('done');
      setResult({
        publicUrl: presignData.publicUrl,
        formattedSize: presignData.formattedSize || formatFileSize(selectedFile.size),
        objectKey: presignData.objectKey || '',
        originalName: selectedFile.name,
      });
    } catch (err) {
      setStatus('error');
      setErrorMsg(
        err instanceof Error ? err.message : 'Đã xảy ra lỗi không xác định khi tải tệp.'
      );
    }
  };

  const handleCopy = async () => {
    if (!result?.publicUrl) return;
    try {
      await navigator.clipboard.writeText(result.publicUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setErrorMsg('Trình duyệt chặn sao chép tự động. Vui lòng chọn và sao chép thủ công.');
    }
  };

  const handleReset = () => {
    setSelectedFile(null);
    setResult(null);
    setErrorMsg('');
    setProgress(0);
    setCopied(false);
    setStatus('idle');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const isBusy = status === 'requesting' || status === 'uploading';

  return (
    <div className="space-y-6">
      <div className="border border-line bg-surface p-5 sm:p-6">
        <label htmlFor="admin-secret" className="block text-sm font-medium text-ink">
          Mã bí mật tải tệp
        </label>
        <p className="mt-1 text-sm text-ink-soft">
          Lưu tạm trong phiên trình duyệt này để tiện tải nhiều tài liệu liên tiếp.
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            id="admin-secret"
            type={showSecret ? 'text' : 'password'}
            value={secret}
            onChange={(e) => handleSecretChange(e.target.value)}
            placeholder="Nhập ADMIN_UPLOAD_SECRET..."
            className="field-input flex-1"
            autoComplete="current-password"
            disabled={isBusy}
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowSecret((prev) => !prev)}
              className="btn btn-ghost"
            >
              {showSecret ? 'Ẩn mã' : 'Hiện mã'}
            </button>
            {secret && (
              <button
                type="button"
                onClick={() => handleSecretChange('')}
                className="btn btn-ghost"
                disabled={isBusy}
              >
                Xóa mã
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="border border-line bg-surface p-5 sm:p-6">
        <span className="block text-sm font-medium text-ink">Chọn tệp tài liệu PDF</span>
        <div
          role="button"
          tabIndex={0}
          onClick={() => !isBusy && fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isBusy) {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isBusy) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (isBusy) return;
            const file = e.dataTransfer.files?.[0] ?? null;
            validateAndSelectFile(file);
          }}
          className={`mt-3 flex min-h-[140px] cursor-pointer flex-col items-center justify-center border border-dashed px-4 py-6 text-center ${
            isDragging ? 'border-accent bg-surface-hover' : 'border-line-strong bg-canvas'
          }`}
          aria-label="Kéo thả hoặc nhấn để chọn tệp PDF"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="sr-only"
            disabled={isBusy}
            onChange={(e) => validateAndSelectFile(e.target.files?.[0] ?? null)}
          />
          {selectedFile ? (
            <div className="space-y-1">
              <p className="font-medium text-ink break-all">{selectedFile.name}</p>
              <p className="text-sm text-ink-soft">
                Dung lượng: {formatFileSize(selectedFile.size)}
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              <p className="font-medium text-ink">Nhấn để chọn hoặc kéo thả tệp PDF vào đây</p>
              <p className="text-sm text-ink-soft">Chỉ nhận định dạng .pdf, tối đa 50 MB</p>
            </div>
          )}
        </div>

        {isBusy && (
          <div className="mt-4 space-y-2" aria-live="polite">
            <div className="flex items-center justify-between text-sm text-ink-soft">
              <span>
                {status === 'requesting'
                  ? 'Đang tạo đường dẫn tải an toàn...'
                  : 'Đang tải trực tiếp lên Cloudflare R2...'}
              </span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden bg-canvas border border-line">
              <div
                className="h-full w-full bg-accent transition-transform duration-150 ease-editorial"
                style={{
                  transform: `scaleX(${progress / 100})`,
                  transformOrigin: 'left center',
                }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <p role="alert" className="mt-4 text-sm text-status-danger">
            {errorMsg}
          </p>
        )}

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleUpload}
            disabled={isBusy || !selectedFile}
            className="btn btn-primary disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isBusy ? 'Đang tải lên...' : 'Tải lên Cloudflare R2'}
          </button>
          {selectedFile && !isBusy && (
            <button type="button" onClick={handleReset} className="btn btn-ghost">
              Chọn lại tệp
            </button>
          )}
        </div>
      </div>

      {status === 'done' && result && (
        <div className="border border-line bg-surface p-5 sm:p-6 space-y-4" aria-live="polite">
          <div className="flex items-center gap-2 text-sm font-medium text-status-open">
            <span className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
            <span>Tải tệp lên thành công</span>
          </div>

          <div className="space-y-3 text-sm">
            <div>
              <span className="block text-ink-soft">Đường dẫn công khai (dán vào mục Link tải PDF):</span>
              <input
                type="text"
                readOnly
                value={result.publicUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Đường dẫn công khai tệp PDF"
                className="field-input mt-1.5"
              />
            </div>
            <p className="text-ink-soft">
              Dung lượng ghi nhận: <strong className="text-ink">{result.formattedSize}</strong>
            </p>
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <button type="button" onClick={handleCopy} className="btn btn-primary">
              {copied ? 'Đã sao chép link PDF' : 'Sao chép link PDF'}
            </button>
            <a
              href="/keystatic/collection/documents/create"
              className="btn btn-ghost"
            >
              Mở Keystatic tạo tài liệu
            </a>
            <button type="button" onClick={handleReset} className="btn btn-ghost">
              Tải tệp khác
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
