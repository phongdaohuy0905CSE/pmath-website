import { defineCollection, z } from 'astro:content';
import {
  ACCESS_VALUES,
  CATEGORY_VALUES,
  COURSE_STATUS_VALUES,
  GRADE_VALUES,
} from '../lib/taxonomy';

const courses = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string().min(1),
    summary: z.string().min(1),
    targetAudience: z.string().min(1),
    format: z.string().min(1),
    classTuition: z.preprocess(
      (value) => (value === '' || value === null ? undefined : value),
      z.string().min(1).optional()
    ),
    schedule: z.string().min(1),
    status: z.enum(COURSE_STATUS_VALUES),
    order: z.number().int().nonnegative(),
    highlights: z.array(z.string().min(1)).default([]),
  }),
});

const documents = defineCollection({
  type: 'content',
  schema: z.object({
    title: z.string().min(1),
    description: z.string().min(1),
    grade: z.enum(GRADE_VALUES),
    category: z.enum(CATEGORY_VALUES),
    tags: z.array(z.string().min(1)).default([]),
    fileUrl: z.preprocess(
      (value) => (value === '' || value === null ? undefined : value),
      z.string().url().optional()
    ),
    previewUrl: z.preprocess(
      (value) => (value === '' || value === null ? undefined : value),
      z.string().url().optional()
    ),
    demoPages: z.array(z.string().min(1)).default([]),
    fileSize: z.string().min(1),
    pages: z.number().int().positive(),
    publishedAt: z.coerce.date(),
    featured: z.boolean().default(false),
    access: z.enum(ACCESS_VALUES).default('free'),
  }),
});

const settings = defineCollection({
  type: 'data',
  schema: z.object({
    brandName: z.string().min(1),
    heroHeadline: z.string().min(1),
    heroSubheadline: z.string().min(1),
    zaloUrl: z.string().url(),
    messengerUrl: z.string().url(),
    facebookUrl: z.preprocess(
      (value) => (value === '' || value === null ? undefined : value),
      z.string().url().optional()
    ),
    youtubeUrl: z.preprocess(
      (value) => (value === '' || value === null ? undefined : value),
      z.string().url().optional()
    ),
    phone: z.string().min(1).default('0366 116 144'),
    email: z.string().email(),
    acceptingStudents: z.boolean(),
    statusNote: z.string().min(1),
    classTuition: z.string().default('1.000.000đ / tháng'),
    oneOnOneTuition: z.string().default('Từ 120.000đ / giờ'),
    tuitionNote: z
      .string()
      .default('Học phí thấp, có chính sách hỗ trợ cho các bạn học sinh gặp khó khăn.'),
    mainTutorPhoto: z.preprocess(
      (value) => (value === '' || value === null ? undefined : value),
      z.string().min(1).optional()
    ),
    coTutorPhoto: z.preprocess(
      (value) => (value === '' || value === null ? undefined : value),
      z.string().min(1).optional()
    ),
  }),
});

const gallery = defineCollection({
  type: 'data',
  schema: z.object({
    title: z.string().min(1),
    category: z.enum(['lop-hoc', 'tai-lieu', 'bai-giang']),
    caption: z.string().min(1),
    image: z.string().min(1),
    order: z.number().int().nonnegative(),
  }),
});

const feedback = defineCollection({
  type: 'data',
  schema: z.object({
    title: z.string().min(1),
    role: z.enum(['phu-huynh', 'hoc-sinh']),
    caption: z.string().min(1),
    image: z.string().min(1),
    orientation: z.enum(['portrait', 'landscape']).default('portrait'),
    order: z.number().int().nonnegative(),
  }),
});

export const collections = {
  courses,
  documents,
  settings,
  gallery,
  feedback,
};
