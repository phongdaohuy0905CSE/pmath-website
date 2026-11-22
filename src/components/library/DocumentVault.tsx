import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CATEGORY_VALUES,
  GRADE_LABELS,
  GRADE_VALUES,
  GRADES,
  type CategoryValue,
  type GradeValue,
} from '../../lib/taxonomy';
import { normalizeVietnamese } from '../../lib/vietnamese';
import PdfPreviewModal from './PdfPreviewModal';
import type { SerializedDocument } from './types';

interface DocumentVaultProps {
  documents: SerializedDocument[];
}

type GradeFilter = 'all' | GradeValue;
type CategoryFilter = 'all' | CategoryValue;

function isValidGrade(value: string | null): value is GradeValue {
  return value !== null && (GRADE_VALUES as readonly string[]).includes(value);
}

function isValidCategory(value: string | null): value is CategoryValue {
  return value !== null && (CATEGORY_VALUES as readonly string[]).includes(value);
}

export default function DocumentVault({ documents }: DocumentVaultProps) {
  const [query, setQuery] = useState('');
  const [grade, setGrade] = useState<GradeFilter>('all');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [activeTag, setActiveTag] = useState('');
  const [urlHydrated, setUrlHydrated] = useState(false);

  const [previewDoc, setPreviewDoc] = useState<SerializedDocument | null>(null);
  const triggerBtnRef = useRef<HTMLElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Đọc tham số bộ lọc từ URL sau khi hydrate để tránh lệch SSR/Client
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const qParam = params.get('q');
    const gradeParam = params.get('grade');
    const categoryParam = params.get('category');
    const tagParam = params.get('tag');

    if (qParam) setQuery(qParam);
    if (isValidGrade(gradeParam)) setGrade(gradeParam);
    if (isValidCategory(categoryParam)) setCategory(categoryParam);
    if (tagParam) setActiveTag(tagParam);

    setUrlHydrated(true);
  }, []);

  // Đồng bộ URL query khi người dùng đổi tìm kiếm / bộ lọc
  useEffect(() => {
    if (!urlHydrated) return;

    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (grade !== 'all') params.set('grade', grade);
    if (category !== 'all') params.set('category', category);
    if (activeTag) params.set('tag', activeTag);

    const searchStr = params.toString();
    const nextUrl = searchStr
      ? `${window.location.pathname}?${searchStr}`
      : window.location.pathname;

    window.history.replaceState(null, '', nextUrl);
  }, [query, grade, category, activeTag, urlHydrated]);

  // Phím tắt `/` để focus vào ô tìm kiếm
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (previewDoc) return;

      const target = event.target as HTMLElement | null;
      const tagName = target?.tagName;
      if (
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      event.preventDefault();
      searchInputRef.current?.focus();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewDoc]);

  const indexedDocuments = useMemo(
    () =>
      documents.map((doc) => ({
        doc,
        searchable: normalizeVietnamese(
          [
            doc.title,
            doc.description,
            GRADE_LABELS[doc.grade],
            CATEGORY_LABELS[doc.category],
            ...doc.tags,
          ].join(' ')
        ),
        normalizedTags: doc.tags.map((t) => normalizeVietnamese(t)),
      })),
    [documents]
  );

  const filteredDocuments = useMemo(() => {
    const normalizedQuery = normalizeVietnamese(query);
    const normalizedActiveTag = normalizeVietnamese(activeTag);

    return indexedDocuments
      .filter(({ doc, searchable, normalizedTags }) => {
        if (grade !== 'all' && doc.grade !== grade) return false;
        if (category !== 'all' && doc.category !== category) return false;
        if (normalizedActiveTag && !normalizedTags.includes(normalizedActiveTag)) {
          return false;
        }
        if (normalizedQuery && !searchable.includes(normalizedQuery)) {
          return false;
        }
        return true;
      })
      .map(({ doc }) => doc);
  }, [indexedDocuments, query, grade, category, activeTag]);

  const hasActiveFilters =
    query.trim() !== '' || grade !== 'all' || category !== 'all' || activeTag !== '';

  const clearAllFilters = () => {
    setQuery('');
    setGrade('all');
    setCategory('all');
    setActiveTag('');
    searchInputRef.current?.focus();
  };

  const handleClosePreview = useCallback(() => {
    setPreviewDoc(null);
  }, []);

  return (
    <div className="space-y-8">
      <div className="space-y-5 border border-line bg-surface p-5 sm:p-6">
        <div>
          <label htmlFor="vault-search-input" className="block text-sm font-medium text-ink">
            Tìm nhanh theo tên tài liệu, chuyên đề hoặc từ khóa (nhấn / để gõ nhanh)
          </label>
          <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
            <input
              ref={searchInputRef}
              id="vault-search-input"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ví dụ: ham so, dao ham, de thi thu..."
              className="field-input flex-1"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                className="btn btn-ghost shrink-0"
              >
                Xóa từ khóa
              </button>
            )}
          </div>
        </div>

        <div className="space-y-4 border-t border-line pt-4">
          <div className="space-y-2">
            <span className="block text-sm font-medium text-ink">Khối lớp</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc theo khối lớp">
              <button
                type="button"
                aria-pressed={grade === 'all'}
                onClick={() => setGrade('all')}
                className={`btn ${grade === 'all' ? 'btn-primary' : 'btn-ghost'}`}
              >
                Tất cả
              </button>
              {GRADES.map((item) => {
                const selected = grade === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setGrade(selected ? 'all' : item.value)}
                    className={`btn ${selected ? 'btn-primary' : 'btn-ghost'}`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-sm font-medium text-ink">Phân loại</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Lọc theo phân loại">
              <button
                type="button"
                aria-pressed={category === 'all'}
                onClick={() => setCategory('all')}
                className={`btn ${category === 'all' ? 'btn-primary' : 'btn-ghost'}`}
              >
                Tất cả
              </button>
              {CATEGORIES.map((item) => {
                const selected = category === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setCategory(selected ? 'all' : item.value)}
                    className={`btn ${selected ? 'btn-primary' : 'btn-ghost'}`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {activeTag && (
            <div className="flex flex-wrap items-center gap-3 pt-1 text-sm">
              <span className="text-ink-soft">
                Đang lọc theo chủ đề: <strong className="text-ink">{activeTag}</strong>
              </span>
              <button
                type="button"
                onClick={() => setActiveTag('')}
                className="btn btn-ghost"
              >
                Bỏ lọc chủ đề
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft" aria-live="polite">
          Hiển thị <strong className="text-ink">{filteredDocuments.length}</strong> /{' '}
          {documents.length} tài liệu
        </p>

        {hasActiveFilters && (
          <button type="button" onClick={clearAllFilters} className="btn btn-ghost">
            Xóa bộ lọc
          </button>
        )}
      </div>

      {filteredDocuments.length === 0 ? (
        <div className="border border-line bg-surface p-6 sm:p-8">
          <h3>Không tìm thấy tài liệu phù hợp</h3>
          <p className="mt-2 text-sm text-ink-soft">
            Không có tài liệu nào khớp với từ khóa hoặc bộ lọc hiện tại. Thử xóa bớt điều kiện
            lọc hoặc gõ từ khóa ngắn hơn (ví dụ: hàm số, lượng giác, đề thi).
          </p>
          <button type="button" onClick={clearAllFilters} className="btn btn-primary mt-5">
            Xóa bộ lọc
          </button>
        </div>
      ) : (
        <div className="border-t border-line">
          {filteredDocuments.map((doc) => {
            const isInternal = doc.access === 'students-only' || !doc.fileUrl;
            const hasDemo = doc.demoPages.length > 0;
            return (
              <article
                key={doc.slug}
                className="flex flex-col justify-between gap-5 border-b border-line px-2 py-6 hover:bg-surface-hover lg:flex-row lg:items-center lg:px-4"
              >
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl sm:text-2xl">
                    <a href={`/tai-lieu/${doc.slug}`} className="no-underline hover:underline">
                      {doc.title}
                    </a>
                  </h2>

                  <p className="mt-2 text-sm text-ink-soft">{doc.description}</p>

                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-soft">
                    <span>{GRADE_LABELS[doc.grade]}</span>
                    <span>{CATEGORY_LABELS[doc.category]}</span>
                    <span>{doc.pages} trang</span>
                    <span>{doc.fileSize}</span>
                    <span>Cập nhật {doc.publishedLabel}</span>
                    {isInternal && <span className="font-medium text-ink">Tài liệu nội bộ</span>}
                  </div>

                  {doc.tags.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {doc.tags.map((tagItem) => {
                        const isSelected =
                          normalizeVietnamese(tagItem) === normalizeVietnamese(activeTag);
                        return (
                          <button
                            key={tagItem}
                            type="button"
                            onClick={() => setActiveTag(isSelected ? '' : tagItem)}
                            aria-pressed={isSelected}
                            className={`inline-flex min-h-[44px] items-center rounded-control border px-3 text-sm ${
                              isSelected
                                ? 'border-accent bg-surface-hover font-medium text-ink'
                                : 'border-line bg-surface text-ink-soft hover:border-line-strong hover:text-ink'
                            }`}
                          >
                            {tagItem}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap gap-3">
                  {hasDemo || (!isInternal && doc.fileUrl) ? (
                    <button
                      type="button"
                      onClick={(event) => {
                        triggerBtnRef.current = event.currentTarget;
                        setPreviewDoc(doc);
                      }}
                      className="btn btn-ghost"
                    >
                      {hasDemo ? `Đọc thử ${doc.demoPages.length} trang` : 'Xem nhanh'}
                    </button>
                  ) : (
                    <a href={`/tai-lieu/${doc.slug}`} className="btn btn-ghost">
                      Xem chi tiết
                    </a>
                  )}
                  {!isInternal && doc.fileUrl ? (
                    <a
                      href={doc.fileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-primary"
                    >
                      Tải về
                    </a>
                  ) : (
                    <a href="/#lien-he" className="btn btn-primary">
                      Nhận bản đầy đủ
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <PdfPreviewModal
        document={previewDoc}
        onClose={handleClosePreview}
        returnFocusEl={triggerBtnRef.current}
      />
    </div>
  );
}
