-- Schema chuẩn PostgreSQL / Supabase cho hệ thống chấm bài OMR PMATH
-- (Bản mặc định chạy SQLite ngay lập tức; dùng file này khi nâng cấp lên Supabase Postgres)

CREATE TABLE IF NOT EXISTS students (
    code TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    class_name TEXT NOT NULL DEFAULT '',
    grade TEXT NOT NULL DEFAULT '12',
    active BOOLEAN NOT NULL DEFAULT TRUE,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    template_id TEXT NOT NULL DEFAULT 'PMATH-12-BGD-V2',
    structure_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    answer_key_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    max_score NUMERIC(5,2) NOT NULL DEFAULT 10.00,
    reveal_threshold NUMERIC(4,2) NOT NULL DEFAULT 0.70,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    student_code TEXT NOT NULL REFERENCES students(code) ON DELETE RESTRICT,
    attempt_no INTEGER NOT NULL DEFAULT 1,
    score_I NUMERIC(5,2) NOT NULL DEFAULT 0,
    score_II NUMERIC(5,2) NOT NULL DEFAULT 0,
    score_III NUMERIC(5,2) NOT NULL DEFAULT 0,
    score_TL NUMERIC(5,2) NOT NULL DEFAULT 0,
    total_score NUMERIC(5,2) NOT NULL DEFAULT 0,
    max_score NUMERIC(5,2) NOT NULL DEFAULT 10,
    pct NUMERIC(5,4) NOT NULL DEFAULT 0,
    unlocked_key BOOLEAN NOT NULL DEFAULT FALSE,
    has_manual_edit BOOLEAN NOT NULL DEFAULT FALSE,
    reviewed BOOLEAN NOT NULL DEFAULT FALSE,
    preview_image_url TEXT NOT NULL DEFAULT '',
    stats_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sub_student ON submissions(student_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sub_exam ON submissions(exam_id, created_at DESC);

CREATE TABLE IF NOT EXISTS submission_items (
    id BIGSERIAL PRIMARY KEY,
    submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    part SMALLINT NOT NULL,
    q SMALLINT NOT NULL,
    sub TEXT NOT NULL DEFAULT '',
    omr_value TEXT NOT NULL DEFAULT '',
    student_value TEXT NOT NULL DEFAULT '',
    correct_value TEXT NOT NULL DEFAULT '',
    is_correct BOOLEAN NOT NULL DEFAULT FALSE,
    confidence REAL NOT NULL DEFAULT 0,
    flag TEXT NOT NULL DEFAULT '',
    edited_by_student BOOLEAN NOT NULL DEFAULT FALSE,
    crop_url TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_items_sub ON submission_items(submission_id);
