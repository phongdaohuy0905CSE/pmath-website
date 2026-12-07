export interface StudentInfo {
  code: string;
  full_name: string;
  class_name: string;
  grade?: string;
  active?: number | boolean;
  note?: string;
  submission_count?: number;
  avg_score?: number | null;
  last_submitted_at?: string | null;
}

export interface ExamItem {
  id: string;
  code: string;
  title: string;
  template_id: string;
  max_score: number;
  reveal_threshold: number;
  status: 'open' | 'closed' | string;
  question_counts?: { part1: number; part2: number; part3: number };
  answer_key?: {
    part1: Record<string, string>;
    part2: Record<string, Record<string, string>>;
    part3: Record<string, { value: string; alt?: string[] } | string>;
  };
  submission_count?: number;
  avg_score?: number | null;
}

export interface FlaggedItem {
  id: string;
  part: 1 | 2 | 3;
  q: number;
  sub: string;
  label: string;
  omr_value: string;
  flag: string;
  reason: string;
  crop_b64: string;
}

export interface ScanResponse {
  scan_token: string;
  template_id: string;
  quality: { blur_variance: number; is_blurry: boolean };
  detected_student_code: string;
  detected_student: StudentInfo | null;
  detected_exam_code: string;
  detected_exam: { id: string; code: string; title: string } | null;
  answers: {
    part1: Record<string, { value: string; flag: string }>;
    part2: Record<string, Record<string, { value: string; flag: string }>>;
    part3: Record<string, { value: string; flag: string }>;
  };
  flagged_items: FlaggedItem[];
  preview_image: string;
}

export interface GradedPublicItem {
  part: 1 | 2 | 3;
  q: number;
  sub: string;
  student_value: string;
  flag: string;
  edited_by_student: boolean;
  correct_value?: string;
  is_correct?: boolean;
}

export interface SubmitResponse {
  submission_id: string;
  attempt_no: number;
  created_at: string;
  student: StudentInfo;
  exam: { id: string; code: string; title: string };
  summary: {
    score_I: number;
    score_II: number;
    score_III: number;
    score_TL: number;
    total_score: number;
    max_score: number;
    pct: number;
    reveal_threshold: number;
    unlocked_key: boolean;
    stats: {
      part1_correct: number;
      part1_total: number;
      part2_subs_correct: number;
      part2_subs_total: number;
      part3_correct: number;
      part3_total: number;
    };
  };
  items: GradedPublicItem[];
}

export interface SubmissionSummaryRow {
  id: string;
  exam_id: string;
  exam_code: string;
  exam_title: string;
  student_code: string;
  student_name: string;
  class_name: string;
  attempt_no: number;
  score_I: number;
  score_II: number;
  score_III: number;
  score_TL: number;
  total_score: number;
  max_score: number;
  pct: number;
  unlocked_key: number;
  has_manual_edit: number;
  reviewed: number;
  created_at: string;
}
