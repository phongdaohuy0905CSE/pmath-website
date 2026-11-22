import { getEntry } from 'astro:content';

export interface SiteSettings {
  brandName: string;
  heroHeadline: string;
  heroSubheadline: string;
  zaloUrl: string;
  messengerUrl: string;
  facebookUrl?: string;
  youtubeUrl?: string;
  phone: string;
  email: string;
  acceptingStudents: boolean;
  statusNote: string;
  classTuition: string;
  oneOnOneTuition: string;
  tuitionNote: string;
  mainTutorPhoto?: string;
  coTutorPhoto?: string;
}

const FALLBACK_SITE_SETTINGS: SiteSettings = {
  brandName: 'PMATH EDUCATION',
  heroHeadline: 'Học Toán hiểu gốc, tự ôn vững vàng.',
  heroSubheadline:
    'Kèm Toán 1-1 và nhóm nhỏ cùng gia sư Đào Huy Phong (4 năm kinh nghiệm). Có video ghi lại buổi học, kiểm tra sửa bài hàng tuần và tặng tài liệu bản in khi học.',
  zaloUrl: 'https://zalo.me/0366116144',
  messengerUrl: 'https://m.me/huyphongk28',
  facebookUrl: 'https://www.facebook.com/huyphongk28/',
  youtubeUrl: 'https://www.youtube.com/@toanhocpmath',
  phone: '0366 116 144',
  email: 'lienhe@giasutoan.vn',
  acceptingStudents: true,
  statusNote: 'Đang nhận thêm 1 suất kèm 1-1 và 3 nhóm nhỏ lớp 12 trong tháng này',
  classTuition: '1.000.000đ / tháng',
  oneOnOneTuition: 'Từ 120.000đ / giờ',
  tuitionNote: 'Học phí thấp, có chính sách hỗ trợ cho các bạn học sinh gặp khó khăn.',
};

/**
 * Đọc cấu hình trang chủ và thông tin liên hệ từ singleton `settings/site`.
 */
export async function getSiteSettings(): Promise<SiteSettings> {
  const entry = await getEntry('settings', 'site');
  return entry?.data ?? FALLBACK_SITE_SETTINGS;
}
