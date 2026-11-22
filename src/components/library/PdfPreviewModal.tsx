import { useEffect, useRef, useState } from 'react';
import type { SerializedDocument } from './types';

interface PdfPreviewModalProps {
  document: SerializedDocument | null;
  onClose: () => void;
  returnFocusEl?: HTMLElement | null;
}

export default function PdfPreviewModal({
  document: doc,
  onClose,
  returnFocusEl,
}: PdfPreviewModalProps) {
  const [loaded, setLoaded] = useState(false);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const returnTargetRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!doc) return;

    setLoaded(false);
    returnTargetRef.current =
      returnFocusEl ?? (window.document.activeElement as HTMLElement | null);

    const previousOverflow = window.document.body.style.overflow;
    window.document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
      const target = returnTargetRef.current;
      if (target && typeof target.focus === 'function') {
        requestAnimationFrame(() => target.focus());
      }
    };
  }, [doc, onClose, returnFocusEl]);

  if (!doc) return null;

  const hasDemo = doc.demoPages.length > 0;
  const isInternal = doc.access === 'students-only' || !doc.fileUrl;
  const embedUrl = !isInternal ? doc.previewUrl || doc.fileUrl : undefined;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-3 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex h-[88dvh] w-full max-w-5xl flex-col border border-line bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-6">
          <h2
            id="pdf-modal-title"
            className="min-w-0 flex-1 truncate font-serif text-lg font-medium text-ink sm:text-xl"
          >
            {doc.title}
          </h2>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {hasDemo || isInternal ? (
              <a href="/#lien-he" onClick={onClose} className="btn btn-primary">
                Nhận bản đầy đủ
              </a>
            ) : (
              embedUrl && (
                <>
                  <a
                    href={embedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost"
                  >
                    Mở tab mới
                  </a>
                  {doc.fileUrl && (
                    <a
                      href={doc.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary"
                    >
                      Tải về
                    </a>
                  )}
                </>
              )
            )}
            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              className="btn-icon"
              aria-label="Đóng khung xem trước"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18" />
                <path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
        </div>

        {hasDemo ? (
          <div className="flex-1 space-y-6 overflow-y-auto bg-canvas p-4 sm:p-6">
            {doc.demoPages.map((src, index) => (
              <figure key={src} className="mx-auto max-w-3xl border border-line bg-surface p-3 sm:p-4">
                <figcaption className="mb-2 text-xs text-ink-soft sm:text-sm">
                  Trang {index + 1} / {doc.demoPages.length}
                </figcaption>
                <div className="border border-line bg-logo-plate p-2">
                  <img
                    src={src}
                    alt={`${doc.title} — Trang ${index + 1}/${doc.demoPages.length}`}
                    className="mx-auto w-full object-contain select-none"
                    draggable={false}
                    onContextMenu={(event) => event.preventDefault()}
                  />
                </div>
              </figure>
            ))}

            <div className="mx-auto max-w-3xl border border-line bg-surface p-5">
              <p className="text-sm font-medium text-ink">
                Kết thúc {doc.demoPages.length} trang đọc thử
              </p>
              <p className="mt-1.5 text-sm text-ink-soft">
                Đây là tài liệu lưu hành nội bộ tại PMATH EDUCATION, không mở tải tệp PDF công
                khai. Học sinh theo học sẽ nhận miễn phí trọn bộ bản in.
              </p>
            </div>
          </div>
        ) : (
          <div className="relative flex-1 bg-canvas">
            {!loaded && (
              <div
                className="pointer-events-none absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-ink-soft"
                aria-live="polite"
              >
                Đang tải khung xem trước PDF...
              </div>
            )}
            {embedUrl && (
              <iframe
                key={embedUrl}
                src={embedUrl}
                title={`Xem trước: ${doc.title}`}
                className="relative z-10 h-full w-full border-0"
                onLoad={() => setLoaded(true)}
              />
            )}
          </div>
        )}

        <div className="border-t border-line bg-surface px-4 py-2.5 text-xs text-ink-soft sm:px-6 sm:text-sm">
          {hasDemo
            ? `Đang hiển thị ${doc.demoPages.length} trang đầu đọc thử (tài liệu lưu hành nội bộ, không mở tải công khai).`
            : 'Nếu trình duyệt không hiển thị trực tiếp nội dung PDF, hãy dùng nút Mở tab mới hoặc Tải về ở thanh phía trên.'}
        </div>
      </div>
    </div>
  );
}
