import { collection, config, fields, singleton } from '@keystatic/core';
import { slugifyVietnamese } from './src/lib/vietnamese';

const githubRepo = import.meta.env.PUBLIC_KEYSTATIC_GITHUB_REPO || 'owner/repo';
const [repoOwner, repoName] = githubRepo.split('/');
const pathPrefix = import.meta.env.PUBLIC_KEYSTATIC_PATH_PREFIX?.trim();

const storage = import.meta.env.DEV
  ? ({ kind: 'local' } as const)
  : ({
      kind: 'github',
      repo: {
        owner: repoOwner || 'owner',
        name: repoName || 'repo',
      },
      ...(pathPrefix ? { pathPrefix } : {}),
    } as const);

export default config({
  storage,
  ui: {
    brand: {
      name: 'Quản trị Kho Tài liệu',
    },
    navigation: {
      'Nội dung học tập': ['documents', 'courses', 'gallery', 'feedback'],
      'Cài đặt': ['siteSettings'],
    },
  },
  collections: {
    courses: collection({
      label: 'Khóa học',
      slugField: 'title',
      path: 'src/content/courses/*',
      format: { contentField: 'content' },
      columns: ['title', 'status', 'order'],
      schema: {
        title: fields.slug({
          name: {
            label: 'Tên khóa học',
            validation: { isRequired: true },
          },
          slug: {
            label: 'Đường dẫn URL',
            generate: (name) => slugifyVietnamese(name, 'khoa-hoc'),
          },
        }),
        summary: fields.text({
          label: 'Tóm tắt ngắn',
          description: 'Hiển thị ở thẻ khóa học ngoài trang chủ (1–2 câu).',
          multiline: true,
          validation: { isRequired: true },
        }),
        targetAudience: fields.text({
          label: 'Đối tượng học sinh',
          validation: { isRequired: true },
        }),
        format: fields.text({
          label: 'Hình thức học',
          description: 'Ví dụ: Kèm 1-1 hoặc nhóm nhỏ tối đa 5 bạn (Online / Offline).',
          validation: { isRequired: true },
        }),
        classTuition: fields.text({
          label: 'Học phí theo lớp riêng (tùy chọn)',
          description: 'Để trống nếu dùng mức học phí lớp cố định chung trong Cài đặt.',
        }),
        schedule: fields.text({
          label: 'Lịch học dự kiến',
          validation: { isRequired: true },
        }),
        status: fields.select({
          label: 'Trạng thái tuyển sinh',
          options: [
            { label: 'Đang mở lớp', value: 'open' },
            { label: 'Sắp khai giảng', value: 'upcoming' },
            { label: 'Đã đủ chỗ', value: 'full' },
          ],
          defaultValue: 'open',
        }),
        order: fields.integer({
          label: 'Thứ tự hiển thị',
          defaultValue: 1,
          validation: { isRequired: true, min: 0 },
        }),
        highlights: fields.array(
          fields.text({ label: 'Điểm nổi bật' }),
          {
            label: 'Giá trị học viên nhận được',
            itemLabel: (props) => props.value || 'Mục mới',
          }
        ),
        content: fields.mdx({
          label: 'Lộ trình chi tiết',
          extension: 'mdx',
        }),
      },
    }),
    documents: collection({
      label: 'Tài liệu PDF',
      slugField: 'title',
      path: 'src/content/documents/*',
      format: { contentField: 'content' },
      columns: ['title', 'grade', 'category', 'publishedAt'],
      schema: {
        title: fields.slug({
          name: {
            label: 'Tên tài liệu',
            validation: { isRequired: true },
          },
          slug: {
            label: 'Đường dẫn URL',
            generate: (name) => slugifyVietnamese(name, 'tai-lieu'),
          },
        }),
        description: fields.text({
          label: 'Mô tả nội dung',
          description: 'Hiển thị ở danh sách tài liệu và thẻ mô tả SEO.',
          multiline: true,
          validation: { isRequired: true },
        }),
        grade: fields.select({
          label: 'Khối lớp',
          options: [
            { label: 'Lớp 10', value: 'lop-10' },
            { label: 'Lớp 11', value: 'lop-11' },
            { label: 'Lớp 12', value: 'lop-12' },
            { label: 'Luyện thi', value: 'luyen-thi' },
            { label: 'Tổng hợp', value: 'chung' },
          ],
          defaultValue: 'lop-12',
        }),
        category: fields.select({
          label: 'Phân loại',
          options: [
            { label: 'Lý thuyết', value: 'ly-thuyet' },
            { label: 'Bài tập', value: 'bai-tap' },
            { label: 'Đề thi', value: 'de-thi' },
            { label: 'Lời giải', value: 'loi-giai' },
          ],
          defaultValue: 'ly-thuyet',
        }),
        tags: fields.array(
          fields.text({ label: 'Từ khóa' }),
          {
            label: 'Thẻ chủ đề (Tags)',
            itemLabel: (props) => props.value || 'Thẻ mới',
          }
        ),
        fileUrl: fields.url({
          label: 'Link tải PDF công khai (Cloudflare R2 / Drive)',
          description: 'Để trống nếu là tài liệu lưu hành nội bộ chỉ mở đọc thử.',
        }),
        previewUrl: fields.url({
          label: 'Link xem trước nhúng (tùy chọn)',
          description: 'Để trống nếu dùng trực tiếp Link tải PDF ở trên để xem trước.',
        }),
        demoPages: fields.array(
          fields.text({ label: 'Đường dẫn ảnh trang xem thử' }),
          {
            label: 'Ảnh các trang đọc thử (Tài liệu nội bộ)',
            itemLabel: (props) => props.value || 'Trang mới',
          }
        ),
        fileSize: fields.text({
          label: 'Dung lượng tệp',
          description: 'Ví dụ: 2.4 MB',
          validation: { isRequired: true },
        }),
        pages: fields.integer({
          label: 'Số trang',
          defaultValue: 10,
          validation: { isRequired: true, min: 1 },
        }),
        publishedAt: fields.date({
          label: 'Ngày đăng',
          defaultValue: { kind: 'today' },
          validation: { isRequired: true },
        }),
        featured: fields.checkbox({
          label: 'Hiển thị nổi bật ở trang chủ',
          defaultValue: false,
        }),
        access: fields.select({
          label: 'Quyền truy cập',
          options: [
            { label: 'Miễn phí công khai', value: 'free' },
            { label: 'Dành cho học viên', value: 'students-only' },
          ],
          defaultValue: 'free',
        }),
        content: fields.mdx({
          label: 'Ghi chú học tập',
          extension: 'mdx',
        }),
      },
    }),
    gallery: collection({
      label: 'Hình ảnh lớp & Tài liệu',
      slugField: 'title',
      path: 'src/content/gallery/*',
      format: { data: 'json' },
      columns: ['title', 'category', 'order'],
      schema: {
        title: fields.slug({
          name: {
            label: 'Tiêu đề hình ảnh',
            validation: { isRequired: true },
          },
          slug: {
            label: 'Đường dẫn tệp',
            generate: (name) => slugifyVietnamese(name, 'hinh-anh'),
          },
        }),
        category: fields.select({
          label: 'Nhóm nội dung',
          options: [
            { label: 'Lớp học & Sửa bài', value: 'lop-hoc' },
            { label: 'Kho tài liệu & Đề thi', value: 'tai-lieu' },
            { label: 'Kho video bài giảng', value: 'bai-giang' },
          ],
          defaultValue: 'tai-lieu',
        }),
        caption: fields.text({
          label: 'Mô tả ngắn',
          multiline: true,
          validation: { isRequired: true },
        }),
        image: fields.image({
          label: 'Ảnh hiển thị',
          directory: 'public/images/gallery',
          publicPath: '/images/gallery/',
          validation: { isRequired: true },
        }),
        order: fields.integer({
          label: 'Thứ tự hiển thị',
          defaultValue: 1,
          validation: { isRequired: true, min: 0 },
        }),
      },
    }),
    feedback: collection({
      label: 'Phản hồi học sinh & Phụ huynh',
      slugField: 'title',
      path: 'src/content/feedback/*',
      format: { data: 'json' },
      columns: ['title', 'role', 'order'],
      schema: {
        title: fields.slug({
          name: {
            label: 'Tiêu đề phản hồi',
            validation: { isRequired: true },
          },
          slug: {
            label: 'Đường dẫn tệp',
            generate: (name) => slugifyVietnamese(name, 'phan-hoi'),
          },
        }),
        role: fields.select({
          label: 'Người gửi',
          options: [
            { label: 'Phụ huynh học sinh', value: 'phu-huynh' },
            { label: 'Học sinh theo học', value: 'hoc-sinh' },
          ],
          defaultValue: 'hoc-sinh',
        }),
        caption: fields.text({
          label: 'Tóm tắt nội dung phản hồi',
          multiline: true,
          validation: { isRequired: true },
        }),
        image: fields.image({
          label: 'Ảnh chụp tin nhắn phản hồi',
          directory: 'public/images/feedback',
          publicPath: '/images/feedback/',
          validation: { isRequired: true },
        }),
        orientation: fields.select({
          label: 'Bố cục ảnh',
          options: [
            { label: 'Khung dọc (2:3 / 3:4)', value: 'portrait' },
            { label: 'Khung ngang (16:9 / 4:3)', value: 'landscape' },
          ],
          defaultValue: 'portrait',
        }),
        order: fields.integer({
          label: 'Thứ tự hiển thị',
          defaultValue: 1,
          validation: { isRequired: true, min: 0 },
        }),
      },
    }),
  },
  singletons: {
    siteSettings: singleton({
      label: 'Cài đặt trang chủ & Liên hệ',
      path: 'src/content/settings/site',
      format: { data: 'json' },
      schema: {
        brandName: fields.text({
          label: 'Tên thương hiệu / Gia sư',
          validation: { isRequired: true },
        }),
        heroHeadline: fields.text({
          label: 'Tiêu đề chính trang chủ',
          validation: { isRequired: true },
        }),
        heroSubheadline: fields.text({
          label: 'Mô tả ngắn trang chủ',
          multiline: true,
          validation: { isRequired: true },
        }),
        zaloUrl: fields.url({
          label: 'Đường dẫn Zalo',
          validation: { isRequired: true },
        }),
        messengerUrl: fields.url({
          label: 'Đường dẫn Messenger',
          validation: { isRequired: true },
        }),
        facebookUrl: fields.url({
          label: 'Đường dẫn Facebook cá nhân (tùy chọn)',
        }),
        youtubeUrl: fields.url({
          label: 'Đường dẫn kênh YouTube (tùy chọn)',
        }),
        phone: fields.text({
          label: 'Số điện thoại / Zalo hiển thị',
          defaultValue: '0366 116 144',
          validation: { isRequired: true },
        }),
        email: fields.text({
          label: 'Email liên hệ',
          validation: { isRequired: true },
        }),
        acceptingStudents: fields.checkbox({
          label: 'Đang nhận học viên mới',
          defaultValue: true,
        }),
        statusNote: fields.text({
          label: 'Ghi chú trạng thái nhận lớp',
          validation: { isRequired: true },
        }),
        classTuition: fields.text({
          label: 'Học phí cố định theo lớp',
          defaultValue: '1.000.000đ / tháng',
          validation: { isRequired: true },
        }),
        oneOnOneTuition: fields.text({
          label: 'Học phí kèm 1-1',
          defaultValue: 'Từ 120.000đ / giờ',
          validation: { isRequired: true },
        }),
        tuitionNote: fields.text({
          label: 'Ghi chú học phí & hỗ trợ',
          defaultValue: 'Học phí thấp, có chính sách hỗ trợ cho các bạn học sinh gặp khó khăn.',
          validation: { isRequired: true },
        }),
        mainTutorPhoto: fields.image({
          label: 'Ảnh chân dung gia sư chính (tùy chọn)',
          description: 'Ảnh chân dung Đào Huy Phong (khuyến nghị tỉ lệ 4:5 hoặc vuông).',
          directory: 'public/images/tutors',
          publicPath: '/images/tutors/',
        }),
        coTutorPhoto: fields.image({
          label: 'Ảnh chân dung gia sư hỗ trợ (tùy chọn)',
          description: 'Ảnh chân dung Nguyễn Trung Nghĩa (khuyến nghị tỉ lệ 4:5 hoặc vuông).',
          directory: 'public/images/tutors',
          publicPath: '/images/tutors/',
        }),
      },
    }),
  },
});
