export const GRADE_VALUES = ['lop-10', 'lop-11', 'lop-12', 'luyen-thi', 'chung'] as const;
export type GradeValue = (typeof GRADE_VALUES)[number];

export const GRADES: ReadonlyArray<{ value: GradeValue; label: string }> = [
  { value: 'lop-10', label: 'Lớp 10' },
  { value: 'lop-11', label: 'Lớp 11' },
  { value: 'lop-12', label: 'Lớp 12' },
  { value: 'luyen-thi', label: 'Luyện thi' },
  { value: 'chung', label: 'Tổng hợp' },
];

export const GRADE_LABELS: Record<GradeValue, string> = {
  'lop-10': 'Lớp 10',
  'lop-11': 'Lớp 11',
  'lop-12': 'Lớp 12',
  'luyen-thi': 'Luyện thi',
  chung: 'Tổng hợp',
};

export const CATEGORY_VALUES = ['ly-thuyet', 'bai-tap', 'de-thi', 'loi-giai'] as const;
export type CategoryValue = (typeof CATEGORY_VALUES)[number];

export const CATEGORIES: ReadonlyArray<{ value: CategoryValue; label: string }> = [
  { value: 'ly-thuyet', label: 'Lý thuyết' },
  { value: 'bai-tap', label: 'Bài tập' },
  { value: 'de-thi', label: 'Đề thi' },
  { value: 'loi-giai', label: 'Lời giải' },
];

export const CATEGORY_LABELS: Record<CategoryValue, string> = {
  'ly-thuyet': 'Lý thuyết',
  'bai-tap': 'Bài tập',
  'de-thi': 'Đề thi',
  'loi-giai': 'Lời giải',
};

export const ACCESS_VALUES = ['free', 'students-only'] as const;
export type AccessValue = (typeof ACCESS_VALUES)[number];

export const ACCESS_LABELS: Record<AccessValue, string> = {
  free: 'Miễn phí',
  'students-only': 'Dành cho học viên',
};

export const COURSE_STATUS_VALUES = ['open', 'upcoming', 'full'] as const;
export type CourseStatusValue = (typeof COURSE_STATUS_VALUES)[number];

export const COURSE_STATUS_LABELS: Record<CourseStatusValue, string> = {
  open: 'Đang mở lớp',
  upcoming: 'Sắp khai giảng',
  full: 'Đã đủ chỗ',
};

/**
 * Định dạng ngày theo chuẩn Việt Nam (dd/mm/yyyy).
 */
export function formatVietnameseDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}
