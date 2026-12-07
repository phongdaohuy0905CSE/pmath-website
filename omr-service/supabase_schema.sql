-- Schema chuẩn PostgreSQL / Supabase cho hệ thống chấm bài OMR PMATH
-- Lưu ý: omr-service tự động chạy CREATE TABLE IF NOT EXISTS khi khởi động có DATABASE_URL,
-- anh KHÔNG bắt buộc phải chạy tay file này trong Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS students (
    code TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    class_name TEXT NOT NULL DEFAULT '',
    grade TEXT NOT NULL DEFAULT '12',
    active INTEGER NOT NULL DEFAULT 1,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    template_id TEXT NOT NULL DEFAULT 'PMATH-12-BGD-V2',
    structure_json TEXT NOT NULL DEFAULT '{}',
    answer_key_json TEXT NOT NULL DEFAULT '{}',
    max_score DOUBLE PRECISION NOT NULL DEFAULT 10.0,
    reveal_threshold DOUBLE PRECISION NOT NULL DEFAULT 0.70,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scan_sessions (
    token TEXT PRIMARY KEY,
    exam_id TEXT,
    student_code TEXT,
    template_id TEXT NOT NULL,
    scan_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    student_code TEXT NOT NULL REFERENCES students(code) ON DELETE RESTRICT,
    attempt_no INTEGER NOT NULL DEFAULT 1,
    score_i DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    score_ii DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    score_iii DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    score_tl DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    total_score DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    max_score DOUBLE PRECISION NOT NULL DEFAULT 10.0,
    pct DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    unlocked_key INTEGER NOT NULL DEFAULT 0,
    has_manual_edit INTEGER NOT NULL DEFAULT 0,
    reviewed INTEGER NOT NULL DEFAULT 0,
    preview_image TEXT NOT NULL DEFAULT '',
    stats_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sub_student ON submissions(student_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sub_exam ON submissions(exam_id, created_at DESC);

CREATE TABLE IF NOT EXISTS submission_items (
    id BIGSERIAL PRIMARY KEY,
    submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    part INTEGER NOT NULL,
    q INTEGER NOT NULL,
    sub TEXT NOT NULL DEFAULT '',
    omr_value TEXT NOT NULL DEFAULT '',
    student_value TEXT NOT NULL DEFAULT '',
    correct_value TEXT NOT NULL DEFAULT '',
    is_correct INTEGER NOT NULL DEFAULT 0,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    flag TEXT NOT NULL DEFAULT '',
    edited_by_student INTEGER NOT NULL DEFAULT 0,
    crop_b64 TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_items_sub ON submission_items(submission_id);
