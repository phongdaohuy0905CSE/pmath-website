import type { AccessValue, CategoryValue, GradeValue } from '../../lib/taxonomy';

export interface SerializedDocument {
  slug: string;
  title: string;
  description: string;
  grade: GradeValue;
  category: CategoryValue;
  tags: string[];
  fileUrl?: string;
  previewUrl?: string;
  demoPages: string[];
  fileSize: string;
  pages: number;
  publishedAt: string;
  publishedLabel: string;
  featured: boolean;
  access: AccessValue;
}
