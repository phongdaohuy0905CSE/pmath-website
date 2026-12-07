"""
Dual-backend persistence layer (PostgreSQL / Supabase + SQLite fallback) for PMATH OMR Grading Service.
- When DATABASE_URL (postgresql://... or postgres://...) is set -> uses PostgreSQL via psycopg 3
  (compatible with Supabase Session & Transaction Pooler, auto-creates schema on boot).
- Otherwise -> uses local SQLite file (OMR_DB_PATH).

Supports:
  - students (code like 261101 -> full_name, class_name, active, note)
  - exams (code, title, template_id, answer_key_json, structure_json, reveal_threshold, status)
  - scan_sessions (temporary server-side storage of OMR scan result before student confirms submit)
  - submissions & submission_items (full history linked to student_code & exam_id)
"""
from __future__ import annotations

import json
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any


def utcnow_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# Map PostgreSQL lowercased column names back to exact camel/mixed-case API keys
_PG_KEY_MAP = {
    "score_i": "score_I",
    "score_ii": "score_II",
    "score_iii": "score_III",
    "score_tl": "score_TL",
}


def _normalize_row(row: Any) -> dict[str, Any]:
    if row is None:
        return {}
    raw = dict(row)
    out: dict[str, Any] = {}
    for k, v in raw.items():
        nk = _PG_KEY_MAP.get(k, k)
        if isinstance(v, Decimal):
            v = float(v)
        elif isinstance(v, datetime):
            v = v.isoformat(timespec="seconds")
        out[nk] = v
    return out


class _DBCursorAdapter:
    def __init__(self, cur: Any, is_pg: bool):
        self._cur = cur
        self._is_pg = is_pg

    @property
    def rowcount(self) -> int:
        return int(self._cur.rowcount or 0)

    def fetchone(self) -> dict[str, Any] | None:
        row = self._cur.fetchone()
        if row is None:
            return None
        return _normalize_row(row)

    def fetchall(self) -> list[dict[str, Any]]:
        return [_normalize_row(r) for r in self._cur.fetchall()]

    def fetchscalar(self, default: Any = 0) -> Any:
        row = self._cur.fetchone()
        if row is None:
            return default
        if isinstance(row, dict):
            val = next(iter(row.values()), default)
        else:
            val = row[0]
        if isinstance(val, Decimal):
            return float(val)
        return val


class _DBConnAdapter:
    def __init__(self, conn: Any, is_pg: bool):
        self._conn = conn
        self._is_pg = is_pg

    def _adapt_sql(self, sql: str) -> str:
        return sql.replace("?", "%s") if self._is_pg else sql

    def execute(self, sql: str, params: Any = ()) -> _DBCursorAdapter:
        q = self._adapt_sql(sql)
        if self._is_pg:
            cur = self._conn.cursor()
            cur.execute(q, params)
            return _DBCursorAdapter(cur, True)
        cur = self._conn.execute(q, params)
        return _DBCursorAdapter(cur, False)

    def executemany(self, sql: str, seq_of_params: list[Any]) -> None:
        if not seq_of_params:
            return
        q = self._adapt_sql(sql)
        if self._is_pg:
            with self._conn.cursor() as cur:
                cur.executemany(q, seq_of_params)
        else:
            self._conn.executemany(q, seq_of_params)


_SQLITE_DDL_STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS students (
        code TEXT PRIMARY KEY,
        full_name TEXT NOT NULL,
        class_name TEXT NOT NULL DEFAULT '',
        grade TEXT NOT NULL DEFAULT '12',
        active INTEGER NOT NULL DEFAULT 1,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS exams (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        template_id TEXT NOT NULL DEFAULT 'PMATH-12-BGD-V2',
        structure_json TEXT NOT NULL DEFAULT '{}',
        answer_key_json TEXT NOT NULL DEFAULT '{}',
        max_score REAL NOT NULL DEFAULT 10.0,
        reveal_threshold REAL NOT NULL DEFAULT 0.70,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS scan_sessions (
        token TEXT PRIMARY KEY,
        exam_id TEXT,
        student_code TEXT,
        template_id TEXT NOT NULL,
        scan_json TEXT NOT NULL,
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS submissions (
        id TEXT PRIMARY KEY,
        exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        student_code TEXT NOT NULL REFERENCES students(code) ON DELETE RESTRICT,
        attempt_no INTEGER NOT NULL DEFAULT 1,
        score_I REAL NOT NULL DEFAULT 0.0,
        score_II REAL NOT NULL DEFAULT 0.0,
        score_III REAL NOT NULL DEFAULT 0.0,
        score_TL REAL NOT NULL DEFAULT 0.0,
        total_score REAL NOT NULL DEFAULT 0.0,
        max_score REAL NOT NULL DEFAULT 10.0,
        pct REAL NOT NULL DEFAULT 0.0,
        unlocked_key INTEGER NOT NULL DEFAULT 0,
        has_manual_edit INTEGER NOT NULL DEFAULT 0,
        reviewed INTEGER NOT NULL DEFAULT 0,
        preview_image TEXT NOT NULL DEFAULT '',
        stats_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_sub_student ON submissions(student_code, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_sub_exam ON submissions(exam_id, created_at DESC)",
    """
    CREATE TABLE IF NOT EXISTS submission_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
        part INTEGER NOT NULL,
        q INTEGER NOT NULL,
        sub TEXT NOT NULL DEFAULT '',
        omr_value TEXT NOT NULL DEFAULT '',
        student_value TEXT NOT NULL DEFAULT '',
        correct_value TEXT NOT NULL DEFAULT '',
        is_correct INTEGER NOT NULL DEFAULT 0,
        confidence REAL NOT NULL DEFAULT 0.0,
        flag TEXT NOT NULL DEFAULT '',
        edited_by_student INTEGER NOT NULL DEFAULT 0,
        crop_b64 TEXT NOT NULL DEFAULT ''
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_items_sub ON submission_items(submission_id)",
]

_POSTGRES_DDL_STATEMENTS = [
    """
    CREATE TABLE IF NOT EXISTS students (
        code TEXT PRIMARY KEY,
        full_name TEXT NOT NULL,
        class_name TEXT NOT NULL DEFAULT '',
        grade TEXT NOT NULL DEFAULT '12',
        active INTEGER NOT NULL DEFAULT 1,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )
    """,
    """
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
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS scan_sessions (
        token TEXT PRIMARY KEY,
        exam_id TEXT,
        student_code TEXT,
        template_id TEXT NOT NULL,
        scan_json TEXT NOT NULL,
        created_at TEXT NOT NULL
    )
    """,
    """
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
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_sub_student ON submissions(student_code, created_at DESC)",
    "CREATE INDEX IF NOT EXISTS idx_sub_exam ON submissions(exam_id, created_at DESC)",
    """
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
    )
    """,
    "CREATE INDEX IF NOT EXISTS idx_items_sub ON submission_items(submission_id)",
]


class Database:
    def __init__(self, db_path: str | Path, database_url: str = ""):
        raw_url = (database_url or "").strip()
        self.is_pg = raw_url.startswith(("postgres://", "postgresql://"))
        self.backend = "postgres" if self.is_pg else "sqlite"
        self.database_url = self._normalize_pg_url(raw_url) if self.is_pg else ""
        self.db_path = Path(db_path)
        if not self.is_pg:
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    @staticmethod
    def _normalize_pg_url(url: str) -> str:
        if url.startswith("postgres://"):
            url = "postgresql://" + url[len("postgres://"):]
        if "sslmode=" not in url and "localhost" not in url and "127.0.0.1" not in url:
            sep = "&" if "?" in url else "?"
            url = f"{url}{sep}sslmode=require"
        return url

    @contextmanager
    def connect(self):
        if self.is_pg:
            import psycopg
            from psycopg.rows import dict_row

            # prepare_threshold=None ensures full compatibility with Supabase Transaction Pooler (port 6543)
            conn = psycopg.connect(
                self.database_url,
                row_factory=dict_row,
                connect_timeout=15,
                prepare_threshold=None,
            )
            try:
                yield _DBConnAdapter(conn, True)
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()
        else:
            conn = sqlite3.connect(str(self.db_path), timeout=15)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA foreign_keys=ON;")
            try:
                yield _DBConnAdapter(conn, False)
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    def _init_schema(self):
        ddl = _POSTGRES_DDL_STATEMENTS if self.is_pg else _SQLITE_DDL_STATEMENTS
        with self.connect() as conn:
            for stmt in ddl:
                conn.execute(stmt)

    # ---------------- STUDENTS ----------------

    def get_student(self, code: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            return conn.execute("SELECT * FROM students WHERE code = ?", (code.strip(),)).fetchone()

    def list_students(self, q: str = "", class_name: str = "") -> list[dict[str, Any]]:
        # Tính điểm TB dựa trên lần làm bài có điểm cao nhất ở mỗi đề thi (chuẩn SQL cho cả SQLite & Postgres)
        sql = """
            SELECT s.*,
                   (SELECT COUNT(*) FROM submissions sub WHERE sub.student_code = s.code) AS submission_count,
                   (SELECT AVG(b.best_score) FROM (
                       SELECT MAX(sub.total_score) AS best_score
                       FROM submissions sub
                       WHERE sub.student_code = s.code
                       GROUP BY sub.exam_id
                   ) AS b) AS avg_score,
                   (SELECT MAX(sub.created_at) FROM submissions sub WHERE sub.student_code = s.code) AS last_submitted_at
            FROM students s
            WHERE 1=1
        """
        params: list[Any] = []
        if q.strip():
            like = f"%{q.strip()}%"
            op = "ILIKE" if self.is_pg else "LIKE"
            sql += f" AND (s.code {op} ? OR s.full_name {op} ? OR s.class_name {op} ?)"
            params.extend([like, like, like])
        if class_name.strip():
            sql += " AND s.class_name = ?"
            params.append(class_name.strip())
        sql += " ORDER BY s.code ASC"
        with self.connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        for r in rows:
            if r.get("avg_score") is not None:
                r["avg_score"] = round(float(r["avg_score"]), 2)
        return rows

    def next_student_code(self, prefix: str = "2611") -> str:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT code FROM students WHERE code LIKE ? ORDER BY code DESC LIMIT 1",
                (f"{prefix}%",),
            ).fetchall()
            if not rows:
                return f"{prefix}01"
            last = rows[0]["code"]
            suffix = last[len(prefix):]
            if suffix.isdigit():
                num = int(suffix) + 1
                width = max(2, len(suffix))
                return f"{prefix}{num:0{width}d}"
            return f"{prefix}01"

    def upsert_student(
        self,
        code: str,
        full_name: str,
        class_name: str = "",
        grade: str = "12",
        active: bool = True,
        note: str = "",
    ) -> dict[str, Any]:
        now = utcnow_iso()
        code = code.strip()
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO students (code, full_name, class_name, grade, active, note, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(code) DO UPDATE SET
                    full_name = excluded.full_name,
                    class_name = excluded.class_name,
                    grade = excluded.grade,
                    active = excluded.active,
                    note = excluded.note,
                    updated_at = excluded.updated_at
                """,
                (code, full_name.strip(), class_name.strip(), grade.strip(), 1 if active else 0, note.strip(), now, now),
            )
            row = conn.execute("SELECT * FROM students WHERE code = ?", (code,)).fetchone()
            return row or {}

    def delete_student(self, code: str) -> bool:
        with self.connect() as conn:
            sub_cnt = int(
                conn.execute("SELECT COUNT(*) FROM submissions WHERE student_code = ?", (code,)).fetchscalar(0)
            )
            if sub_cnt > 0:
                conn.execute("UPDATE students SET active = 0, updated_at = ? WHERE code = ?", (utcnow_iso(), code))
                return True
            cur = conn.execute("DELETE FROM students WHERE code = ?", (code,))
            return cur.rowcount > 0

    def get_student_history(self, code: str) -> dict[str, Any] | None:
        stu = self.get_student(code)
        if not stu:
            return None
        with self.connect() as conn:
            history = conn.execute(
                """
                SELECT sub.id, sub.exam_id, e.code AS exam_code, e.title AS exam_title,
                       sub.attempt_no, sub.score_I, sub.score_II, sub.score_III, sub.score_TL,
                       sub.total_score, sub.max_score, sub.pct, sub.unlocked_key,
                       sub.has_manual_edit, sub.reviewed, sub.created_at
                FROM submissions sub
                JOIN exams e ON e.id = sub.exam_id
                WHERE sub.student_code = ?
                ORDER BY sub.created_at DESC
                """,
                (code,),
            ).fetchall()
        # Mỗi đề lấy lần nộp có điểm cao nhất để tính điểm trung bình
        best_by_exam: dict[str, float] = {}
        for h in history:
            eid = h["exam_id"]
            if eid not in best_by_exam or h["total_score"] > best_by_exam[eid]:
                best_by_exam[eid] = h["total_score"]
        best_scores = list(best_by_exam.values())
        return {
            "student": stu,
            "summary": {
                "total_submissions": len(history),
                "unique_exams": len(best_by_exam),
                "avg_score": round(sum(best_scores) / len(best_scores), 2) if best_scores else 0.0,
                "best_score": max(best_scores) if best_scores else 0.0,
            },
            "submissions": history,
        }

    # ---------------- EXAMS ----------------

    def _row_to_exam(self, row: dict[str, Any], include_key: bool = False) -> dict[str, Any]:
        d = dict(row)
        if d.get("avg_score") is not None:
            d["avg_score"] = round(float(d["avg_score"]), 2)
        d["structure"] = json.loads(d.pop("structure_json") or "{}")
        key = json.loads(d.pop("answer_key_json") or "{}")
        if include_key:
            d["answer_key"] = key
        else:
            d["question_counts"] = {
                "part1": len(key.get("part1", {})),
                "part2": len(key.get("part2", {})),
                "part3": len(key.get("part3", {})),
            }
        return d

    def list_exams(self, q: str = "", only_open: bool = False, include_key: bool = False) -> list[dict[str, Any]]:
        sql = """
            SELECT e.*,
                   (SELECT COUNT(*) FROM submissions s WHERE s.exam_id = e.id) AS submission_count,
                   (SELECT AVG(best_sub.best_score) FROM (
                       SELECT MAX(s.total_score) AS best_score
                       FROM submissions s
                       WHERE s.exam_id = e.id
                       GROUP BY s.student_code
                   ) AS best_sub) AS avg_score
            FROM exams e
            WHERE 1=1
        """
        params: list[Any] = []
        if only_open:
            sql += " AND e.status = 'open'"
        if q.strip():
            like = f"%{q.strip()}%"
            op = "ILIKE" if self.is_pg else "LIKE"
            sql += f" AND (e.title {op} ? OR e.code {op} ?)"
            params.extend([like, like])
        sql += " ORDER BY e.code ASC"
        with self.connect() as conn:
            return [self._row_to_exam(r, include_key=include_key) for r in conn.execute(sql, params).fetchall()]

    def get_exam(self, exam_id: str, include_key: bool = False) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM exams WHERE id = ? OR code = ?", (exam_id, exam_id)).fetchone()
            return self._row_to_exam(row, include_key=include_key) if row else None

    def upsert_exam(
        self,
        code: str,
        title: str,
        answer_key: dict[str, Any],
        template_id: str = "PMATH-12-BGD-V2",
        structure: dict[str, Any] | None = None,
        reveal_threshold: float = 0.70,
        status: str = "open",
        exam_id: str | None = None,
    ) -> dict[str, Any]:
        now = utcnow_iso()
        code = code.strip()
        struct = structure or {
            "part1_points_per_q": 0.25,
            "part2_scale": {"0": 0.0, "1": 0.1, "2": 0.25, "3": 0.5, "4": 1.0},
            "part3_points_per_q": 0.5,
        }
        max_score = round(
            len(answer_key.get("part1", {})) * float(struct.get("part1_points_per_q", 0.25))
            + len(answer_key.get("part2", {})) * float(struct.get("part2_scale", {}).get("4", 1.0))
            + len(answer_key.get("part3", {})) * float(struct.get("part3_points_per_q", 0.5)),
            2,
        ) or 10.0

        with self.connect() as conn:
            existing = None
            if exam_id:
                existing = conn.execute("SELECT id FROM exams WHERE id = ?", (exam_id,)).fetchone()
            if not existing:
                existing = conn.execute("SELECT id FROM exams WHERE code = ?", (code,)).fetchone()

            if existing:
                eid = existing["id"]
                conn.execute(
                    """
                    UPDATE exams SET code=?, title=?, template_id=?, structure_json=?,
                                     answer_key_json=?, max_score=?, reveal_threshold=?, status=?, updated_at=?
                    WHERE id=?
                    """,
                    (
                        code,
                        title.strip(),
                        template_id,
                        json.dumps(struct, ensure_ascii=False),
                        json.dumps(answer_key, ensure_ascii=False),
                        max_score,
                        float(reveal_threshold),
                        status,
                        now,
                        eid,
                    ),
                )
            else:
                eid = exam_id or f"ex_{uuid.uuid4().hex[:10]}"
                conn.execute(
                    """
                    INSERT INTO exams (id, code, title, template_id, structure_json, answer_key_json,
                                       max_score, reveal_threshold, status, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        eid,
                        code,
                        title.strip(),
                        template_id,
                        json.dumps(struct, ensure_ascii=False),
                        json.dumps(answer_key, ensure_ascii=False),
                        max_score,
                        float(reveal_threshold),
                        status,
                        now,
                        now,
                    ),
                )
            row = conn.execute("SELECT * FROM exams WHERE id = ?", (eid,)).fetchone()
            return self._row_to_exam(row, include_key=True) if row else {}

    def delete_exam(self, exam_id: str) -> bool:
        with self.connect() as conn:
            cur = conn.execute("DELETE FROM exams WHERE id = ?", (exam_id,))
            return cur.rowcount > 0

    # ---------------- SCAN SESSIONS ----------------

    def create_scan_session(
        self, template_id: str, scan_data: dict[str, Any], exam_id: str | None = None, student_code: str | None = None
    ) -> str:
        token = f"scan_{uuid.uuid4().hex[:16]}"
        with self.connect() as conn:
            conn.execute(
                """
                INSERT INTO scan_sessions (token, exam_id, student_code, template_id, scan_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (token, exam_id, student_code, template_id, json.dumps(scan_data, ensure_ascii=False), utcnow_iso()),
            )
            conn.execute(
                """
                DELETE FROM scan_sessions
                WHERE token NOT IN (SELECT token FROM scan_sessions ORDER BY created_at DESC LIMIT 500)
                """
            )
        return token

    def get_scan_session(self, token: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM scan_sessions WHERE token = ?", (token,)).fetchone()
            if not row:
                return None
            row["scan"] = json.loads(row.pop("scan_json"))
            return row

    # ---------------- SUBMISSIONS ----------------

    def save_submission(
        self,
        exam_id: str,
        student_code: str,
        graded: dict[str, Any],
        preview_image: str = "",
    ) -> dict[str, Any]:
        sub_id = f"sub_{uuid.uuid4().hex[:12]}"
        summary = graded["summary"]
        items_full = graded["items_full"]
        has_manual = any(it["edited_by_student"] for it in items_full)
        now = utcnow_iso()

        with self.connect() as conn:
            prev_cnt = int(
                conn.execute(
                    "SELECT COUNT(*) FROM submissions WHERE exam_id = ? AND student_code = ?",
                    (exam_id, student_code),
                ).fetchscalar(0)
            )
            attempt_no = prev_cnt + 1

            conn.execute(
                """
                INSERT INTO submissions (
                    id, exam_id, student_code, attempt_no,
                    score_I, score_II, score_III, score_TL, total_score, max_score, pct,
                    unlocked_key, has_manual_edit, reviewed, preview_image, stats_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
                """,
                (
                    sub_id,
                    exam_id,
                    student_code,
                    attempt_no,
                    summary["score_I"],
                    summary["score_II"],
                    summary["score_III"],
                    summary["score_TL"],
                    summary["total_score"],
                    summary["max_score"],
                    summary["pct"],
                    1 if summary["unlocked_key"] else 0,
                    1 if has_manual else 0,
                    preview_image,
                    json.dumps(summary["stats"], ensure_ascii=False),
                    now,
                ),
            )

            conn.executemany(
                """
                INSERT INTO submission_items (
                    submission_id, part, q, sub, omr_value, student_value, correct_value,
                    is_correct, confidence, flag, edited_by_student, crop_b64
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (
                        sub_id,
                        it["part"],
                        it["q"],
                        it["sub"],
                        str(it["omr_value"]),
                        str(it["student_value"]),
                        str(it["correct_value"]),
                        1 if it["is_correct"] else 0,
                        float(it["confidence"]),
                        str(it["flag"]),
                        1 if it["edited_by_student"] else 0,
                        str(it.get("crop_b64", "")),
                    )
                    for it in items_full
                ],
            )

        return {
            "submission_id": sub_id,
            "attempt_no": attempt_no,
            "has_manual_edit": has_manual,
            "created_at": now,
        }

    def list_submissions(
        self,
        exam_id: str = "",
        student_code: str = "",
        only_edited: bool = False,
        limit: int = 200,
    ) -> list[dict[str, Any]]:
        sql = """
            SELECT sub.id, sub.exam_id, e.code AS exam_code, e.title AS exam_title,
                   sub.student_code, s.full_name AS student_name, s.class_name,
                   sub.attempt_no, sub.score_I, sub.score_II, sub.score_III, sub.score_TL,
                   sub.total_score, sub.max_score, sub.pct, sub.unlocked_key,
                   sub.has_manual_edit, sub.reviewed, sub.created_at
            FROM submissions sub
            JOIN exams e ON e.id = sub.exam_id
            JOIN students s ON s.code = sub.student_code
            WHERE 1=1
        """
        params: list[Any] = []
        if exam_id.strip():
            sql += " AND (sub.exam_id = ? OR e.code = ?)"
            params.extend([exam_id.strip(), exam_id.strip()])
        if student_code.strip():
            sql += " AND sub.student_code = ?"
            params.append(student_code.strip())
        if only_edited:
            sql += " AND sub.has_manual_edit = 1"
        sql += " ORDER BY sub.created_at DESC LIMIT ?"
        params.append(limit)
        with self.connect() as conn:
            return conn.execute(sql, params).fetchall()

    def get_submission_detail(self, submission_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute(
                """
                SELECT sub.*, e.code AS exam_code, e.title AS exam_title,
                       s.full_name AS student_name, s.class_name
                FROM submissions sub
                JOIN exams e ON e.id = sub.exam_id
                JOIN students s ON s.code = sub.student_code
                WHERE sub.id = ?
                """,
                (submission_id,),
            ).fetchone()
            if not row:
                return None
            items = conn.execute(
                "SELECT * FROM submission_items WHERE submission_id = ? ORDER BY part, q, sub",
                (submission_id,),
            ).fetchall()
            row["stats"] = json.loads(row.pop("stats_json") or "{}")
            row["items"] = items
            return row

    def update_submission_review(
        self, submission_id: str, score_tl: float | None = None, reviewed: bool | None = None
    ) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute("SELECT * FROM submissions WHERE id = ?", (submission_id,)).fetchone()
            if not row:
                return None
            new_tl = float(score_tl) if score_tl is not None else float(row["score_TL"])
            new_total = round(float(row["score_I"]) + float(row["score_II"]) + float(row["score_III"]) + new_tl, 2)
            new_rev = (1 if reviewed else 0) if reviewed is not None else int(row["reviewed"])
            conn.execute(
                "UPDATE submissions SET score_TL = ?, total_score = ?, reviewed = ? WHERE id = ?",
                (new_tl, new_total, new_rev, submission_id),
            )
        return self.get_submission_detail(submission_id)

    def get_exam_analytics(self, exam_id: str) -> dict[str, Any] | None:
        exam = self.get_exam(exam_id, include_key=False)
        if not exam:
            return None
        eid = exam["id"]
        with self.connect() as conn:
            subs = conn.execute(
                "SELECT student_code, total_score, pct, unlocked_key, has_manual_edit FROM submissions WHERE exam_id = ?",
                (eid,),
            ).fetchall()
            q_stats = conn.execute(
                """
                SELECT si.part, si.q, si.sub,
                       COUNT(*) AS total,
                       SUM(si.is_correct) AS correct_cnt,
                       SUM(si.edited_by_student) AS edited_cnt
                FROM submission_items si
                JOIN submissions s ON s.id = si.submission_id
                WHERE s.exam_id = ?
                GROUP BY si.part, si.q, si.sub
                ORDER BY si.part, si.q, si.sub
                """,
                (eid,),
            ).fetchall()
            wrong_stu_rows = conn.execute(
                """
                SELECT DISTINCT si.part, si.q, si.sub, s.student_code, st.full_name
                FROM submission_items si
                JOIN submissions s ON s.id = si.submission_id
                LEFT JOIN students st ON st.code = s.student_code
                WHERE s.exam_id = ? AND si.is_correct = 0
                ORDER BY si.part, si.q, si.sub, s.student_code
                """,
                (eid,),
            ).fetchall()

        wrong_students_map: dict[tuple[int, int, str], list[dict[str, str]]] = {}
        for wr in wrong_stu_rows:
            k = (int(wr["part"]), int(wr["q"]), str(wr["sub"] or ""))
            wrong_students_map.setdefault(k, []).append(
                {"code": str(wr["student_code"]), "full_name": str(wr["full_name"] or wr["student_code"])}
            )

        def _format_q_label(part: int, q: int, sub: str) -> str:
            part_roman = {1: "I", 2: "II", 3: "III"}.get(part, str(part))
            return f"Phần {part_roman} - Câu {q}{sub}"

        all_scores = [r["total_score"] for r in subs]
        best_by_student: dict[str, float] = {}
        for r in subs:
            sc = r["student_code"]
            if sc not in best_by_student or r["total_score"] > best_by_student[sc]:
                best_by_student[sc] = r["total_score"]
        best_scores = list(best_by_student.values())
        avg_score = round(sum(best_scores) / len(best_scores), 2) if best_scores else 0.0
        max_score = max(all_scores) if all_scores else 0.0
        min_score = min(all_scores) if all_scores else 0.0
        unlocked_rate = round(sum(r["unlocked_key"] for r in subs) / len(subs), 3) if subs else 0.0

        question_accuracy: list[dict[str, Any]] = []
        for r in q_stats:
            part = int(r["part"])
            q_num = int(r["q"])
            sub_lbl = str(r["sub"] or "")
            total = int(r["total"])
            correct = int(r["correct_cnt"] or 0)
            wrong_count = max(0, total - correct)
            wrong_rate = round(wrong_count / total, 3) if total else 0.0
            wrong_students = wrong_students_map.get((part, q_num, sub_lbl), [])
            question_accuracy.append(
                {
                    "part": part,
                    "q": q_num,
                    "sub": sub_lbl,
                    "label": _format_q_label(part, q_num, sub_lbl),
                    "total": total,
                    "correct": correct,
                    "wrong_count": wrong_count,
                    "wrong_student_count": len(wrong_students),
                    "wrong_rate": wrong_rate,
                    "accuracy": round(correct / total, 3) if total else 0.0,
                    "edited_count": int(r["edited_cnt"] or 0),
                    "wrong_students": wrong_students,
                }
            )

        wrong_questions = sorted(
            [q for q in question_accuracy if q["wrong_count"] >= 1],
            key=lambda x: (-x["wrong_count"], -x["wrong_rate"], x["part"], x["q"], x["sub"]),
        )

        # Tổng hợp nhận xét & hướng ôn tập cho người dạy
        focus_areas: list[str] = []
        if not subs:
            overview_comment = "Chưa có bài nộp nào cho đề thi này."
        else:
            overview_comment = (
                f"Đã chấm {len(subs)} lượt nộp ({len(best_by_student)} học sinh). "
                f"Điểm trung bình (tính theo lần cao nhất): {avg_score}/{exam.get('max_score', 10)} đ, "
                f"cao nhất {max_score} đ, thấp nhất {min_score} đ; "
                f"{round(unlocked_rate * 100)}% lượt nộp đạt ngưỡng mở đáp án."
            )
            if not wrong_questions:
                focus_areas.append("Tất cả các câu đều đạt 100% chính xác, có thể tăng độ khó ở đề tiếp theo.")
            else:
                top_wrong = wrong_questions[:5]
                top_labels = ", ".join(
                    f"{item['label']} ({item['wrong_student_count']} HS sai, {round(item['wrong_rate'] * 100)}%)"
                    for item in top_wrong
                )
                focus_areas.append(f"Nhóm câu cần ưu tiên sửa đầu buổi tới: {top_labels}.")

                for part_num, part_name, advice in [
                    (
                        1,
                        "Phần I (Trắc nghiệm nhiều lựa chọn)",
                        "Củng cố kiến thức nền tảng, dấu hiệu nhận biết nhanh và thao tác bấm máy kiểm tra lại.",
                    ),
                    (
                        2,
                        "Phần II (Đúng/Sai)",
                        "Rèn kỹ thuật kiểm tra từng mệnh đề độc lập và phản ví dụ để tránh mất điểm dây chuyền.",
                    ),
                    (
                        3,
                        "Phần III (Trả lời ngắn)",
                        "Ôn lại bước biến đổi cuối, điều kiện bài toán và quy ước làm tròn/ghi đáp án số.",
                    ),
                ]:
                    part_items = [q for q in question_accuracy if q["part"] == part_num]
                    part_wrong = [q for q in part_items if q["wrong_count"] >= 1]
                    if part_wrong:
                        avg_wrong_rate = sum(q["wrong_rate"] for q in part_items) / len(part_items)
                        if avg_wrong_rate >= 0.35:
                            focus_areas.append(
                                f"{part_name} có tỉ lệ sai cao ({round(avg_wrong_rate * 100)}%): {advice}"
                            )
                        else:
                            sample = ", ".join(q["label"].replace(f"Phần { {1:'I',2:'II',3:'III'}[part_num] } - ", "") for q in part_wrong[:3])
                            focus_areas.append(
                                f"{part_name} sai rải rác ở {sample}: {advice}"
                            )

                if avg_score < 6.0:
                    focus_areas.append(
                        "Điểm trung bình dưới 6.0: nên dành 15–20 phút đầu giờ ôn lại công thức cốt lõi và cho làm lại các câu mức Nhận biết/Thông hiểu."
                    )

        return {
            "exam": exam,
            "summary": {
                "submission_count": len(subs),
                "unique_students": len(best_by_student),
                "avg_score": avg_score,
                "max_score": max_score,
                "min_score": min_score,
                "unlocked_rate": unlocked_rate,
                "manual_edit_count": sum(r["has_manual_edit"] for r in subs),
                "wrong_question_count": len(wrong_questions),
            },
            "question_accuracy": question_accuracy,
            "wrong_questions": wrong_questions,
            "review_guidance": {
                "overview_comment": overview_comment,
                "focus_areas": focus_areas,
            },
        }
