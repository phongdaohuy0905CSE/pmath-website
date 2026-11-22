import { useState } from 'react';

interface EbookDemoViewerProps {
  title: string;
  pages: string[];
  totalBookPages?: number;
  zaloUrl: string;
}

export default function EbookDemoViewer({
  title,
  pages,
  totalBookPages = 168,
  zaloUrl,
}: EbookDemoViewerProps) {
  const [viewMode, setViewMode] = useState<'single' | 'scroll'>('single');
  const [pageIndex, setPageIndex] = useState(0);

  if (pages.length === 0) return null;

  const currentPage = pageIndex + 1;
  const totalDemo = pages.length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 border border-line bg-surface p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="font-medium text-ink">
            Bản đọc thử nội bộ ({totalDemo} trang đầu / {totalBookPages} trang)
          </span>
          {viewMode === 'single' && (
            <span className="text-ink-soft" aria-live="polite">
              Đang xem trang {currentPage} / {totalDemo}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={viewMode === 'single'}
            onClick={() => setViewMode('single')}
            className={`btn ${viewMode === 'single' ? 'btn-primary' : 'btn-ghost'}`}
          >
            Xem từng trang
          </button>
          <button
            type="button"
            aria-pressed={viewMode === 'scroll'}
            onClick={() => setViewMode('scroll')}
            className={`btn ${viewMode === 'scroll' ? 'btn-primary' : 'btn-ghost'}`}
          >
            Cuộn cả {totalDemo} trang
          </button>
        </div>
      </div>

      {viewMode === 'single' ? (
        <div className="space-y-4">
          <div className="border border-line bg-surface p-3 sm:p-5">
            <div className="border border-line bg-logo-plate p-2 sm:p-4">
              <img
                src={pages[pageIndex]}
                alt={`${title} — Trang ${currentPage}/${totalDemo}`}
                className="mx-auto max-h-[78dvh] w-auto max-w-full object-contain select-none"
                draggable={false}
                onContextMenu={(event) => event.preventDefault()}
              />
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                disabled={pageIndex === 0}
                onClick={() => setPageIndex((prev) => Math.max(0, prev - 1))}
                className="btn btn-ghost disabled:cursor-not-allowed disabled:opacity-40"
              >
                Trang trước
              </button>

              <div
                className="flex flex-wrap justify-center gap-1.5"
                role="group"
                aria-label="Chọn nhanh trang đọc thử"
              >
                {pages.map((_, idx) => {
                  const active = idx === pageIndex;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setPageIndex(idx)}
                      aria-current={active ? 'page' : undefined}
                      aria-label={`Chuyển đến trang ${idx + 1}`}
                      className={`inline-flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-control border px-2 text-sm font-medium ${
                        active
                          ? 'border-cta bg-cta text-on-cta'
                          : 'border-line bg-canvas text-ink-soft hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={pageIndex === totalDemo - 1}
                onClick={() => setPageIndex((prev) => Math.min(totalDemo - 1, prev + 1))}
                className="btn btn-ghost disabled:cursor-not-allowed disabled:opacity-40"
              >
                Trang sau
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {pages.map((src, idx) => (
            <figure key={src} className="border border-line bg-surface p-3 sm:p-5">
              <figcaption className="mb-2 text-xs text-ink-soft sm:text-sm">
                Trang {idx + 1} / {totalDemo}
              </figcaption>
              <div className="border border-line bg-logo-plate p-2 sm:p-4">
                <img
                  src={src}
                  alt={`${title} — Trang ${idx + 1}/${totalDemo}`}
                  loading={idx === 0 ? 'eager' : 'lazy'}
                  className="mx-auto w-full max-w-3xl object-contain select-none"
                  draggable={false}
                  onContextMenu={(event) => event.preventDefault()}
                />
              </div>
            </figure>
          ))}
        </div>
      )}

      <div className="border border-line bg-surface p-5 sm:p-6">
        <p className="text-sm font-medium text-ink">
          Trọn bộ {totalBookPages} trang (1.019 câu hỏi) chỉ lưu hành nội bộ
        </p>
        <p className="mt-2 text-sm text-ink-soft">
          Bản web chỉ mở đọc thử {totalDemo} trang đầu để học sinh xem trước bố cục và chất lượng
          biên soạn, không cung cấp tệp tải công khai. Học sinh đăng ký theo học tại PMATH
          EDUCATION sẽ được tặng miễn phí trọn bộ tài liệu bản in.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a
            href={zaloUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary"
          >
            Nhắn Zalo đăng ký học và nhận tài liệu
          </a>
          <a href="/#khoa-hoc" className="btn btn-ghost">
            Xem các khóa học
          </a>
        </div>
      </div>
    </div>
  );
}
