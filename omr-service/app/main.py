"""
PMATH OMR Grading FastAPI Backend.
Endpoints:
  Public (Student):
    GET  /health
    GET  /api/students/lookup/{code}
    GET  /api/exams?q=...
    POST /api/scan
    POST /api/submit
  Admin (Operator — requires X-Admin-Secret matching ADMIN_UPLOAD_SECRET):
    GET/POST       /api/admin/students
    POST           /api/admin/students/bulk
    DELETE         /api/admin/students/{code}
    GET            /api/admin/students/{code}/history
    GET/POST       /api/admin/exams
    GET/PUT/DELETE /api/admin/exams/{exam_id}
    GET            /api/admin/exams/{exam_id}/analytics
    GET            /api/admin/submissions
    GET/PATCH      /api/admin/submissions/{submission_id}
    GET            /api/admin/export.csv
"""
from __future__ import annotations

import copy
import csv
import hmac
import io
import os
import re
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .db import Database
from .grader import grade_submission, is_valid_tln_syntax
from .omr import OMREngine

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.environ.get("OMR_DB_PATH", str(BASE_DIR / "data" / "pmath_omr.db")))
DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
TEMPLATES_DIR = Path(os.environ.get("OMR_TEMPLATES_DIR", str(BASE_DIR / "templates")))

db = Database(DB_PATH, database_url=DATABASE_URL)
engine = OMREngine(TEMPLATES_DIR)

app = FastAPI(title="PMATH OMR Grading API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def verify_admin(x_admin_secret: str = Header(default="")):
    expected = os.environ.get("ADMIN_GRADING_SECRET") or os.environ.get("ADMIN_UPLOAD_SECRET") or "pmath-dev-secret"
    if not x_admin_secret or not hmac.compare_digest(x_admin_secret.encode("utf-8"), expected.encode("utf-8")):
        raise HTTPException(status_code=401, detail="Mã bí mật quản trị không đúng.")
    return True


# ---------------- SCHEMAS ----------------

class StudentIn(BaseModel):
    code: str = ""
    full_name: str = Field(..., min_length=1)
    class_name: str = ""
    grade: str = "12"
    active: bool = True
    note: str = ""


class BulkStudentsIn(BaseModel):
    raw_text: str = Field(..., min_length=1)
    prefix: str = "2611"
    default_class: str = ""
    default_grade: str = "12"


class ExamIn(BaseModel):
    code: str = Field(..., min_length=1)
    title: str = Field(..., min_length=1)
    template_id: str = "PMATH-12-BGD-V2"
    reveal_threshold: float = Field(default=0.70, ge=0.0, le=1.0)
    status: str = "open"
    answer_key: dict[str, Any] | None = None
    # Quick shorthand fields for fast operator entry
    quick_part1: str | None = None
    quick_part2: list[str] | None = None
    quick_part3: list[str] | None = None
    structure: dict[str, Any] | None = None


class SubmitIn(BaseModel):
    scan_token: str
    exam_id: str
    student_code: str
    manual_overrides: dict[str, str] = Field(default_factory=dict)


class ReviewSubmissionIn(BaseModel):
    score_TL: float | None = None
    reviewed: bool | None = None


def parse_quick_answer_key(payload: ExamIn) -> dict[str, Any]:
    if payload.answer_key and (
        payload.answer_key.get("part1") or payload.answer_key.get("part2") or payload.answer_key.get("part3")
    ):
        return payload.answer_key

    part1: dict[str, str] = {}
    if payload.quick_part1:
        letters = re.findall(r"[ABCDabcd]", payload.quick_part1)
        for idx, ch in enumerate(letters, start=1):
            part1[str(idx)] = ch.upper()

    part2: dict[str, dict[str, str]] = {}
    if payload.quick_part2:
        for idx, line in enumerate(payload.quick_part2, start=1):
            chars = re.findall(r"[ĐDđdSs]", line)
            if chars:
                part2[str(idx)] = {
                    sub: ("Đ" if ch.upper() in ("Đ", "D") else "S")
                    for sub, ch in zip(["a", "b", "c", "d"], chars)
                }

    part3: dict[str, Any] = {}
    if payload.quick_part3:
        for idx, val in enumerate(payload.quick_part3, start=1):
            cleaned = val.strip()
            if cleaned:
                alts = [x.strip() for x in cleaned.split("|") if x.strip()]
                part3[str(idx)] = {"value": alts[0], "alt": alts[1:]}

    return {"part1": part1, "part2": part2, "part3": part3}


# ---------------- PUBLIC ENDPOINTS ----------------

@app.get("/health")
def health():
    return {
        "ok": True,
        "db_backend": db.backend,
        "templates": list(engine.templates.keys()),
        "db_path": str(DB_PATH) if not db.is_pg else "postgresql",
    }


@app.get("/api/students/lookup/{code}")
def lookup_student(code: str):
    cleaned = code.strip()
    stu = db.get_student(cleaned)
    if not stu or not stu.get("active"):
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy mã học sinh '{cleaned}'. Vui lòng kiểm tra lại với thầy/cô.",
        )
    return {
        "code": stu["code"],
        "full_name": stu["full_name"],
        "class_name": stu["class_name"],
        "grade": stu["grade"],
    }


@app.get("/api/exams")
def public_list_exams(q: str = Query(default="")):
    exams = db.list_exams(q=q, only_open=True, include_key=False)
    return {"exams": exams}


@app.post("/api/scan")
async def scan_sheet(
    file: UploadFile = File(...),
    exam_id: str = Form(default=""),
    student_code: str = Form(default=""),
):
    content = await file.read()
    if not content or len(content) > 15 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="Ảnh không hợp lệ hoặc vượt quá 15 MB.")

    requested_tid = None
    if exam_id.strip():
        ex = db.get_exam(exam_id.strip(), include_key=False)
        if ex:
            requested_tid = ex.get("template_id")

    try:
        scan_result = engine.scan_image(content, requested_template_id=requested_tid)
    except ValueError as err:
        raise HTTPException(status_code=422, detail=str(err))

    # Auto-lookup student & exam if detected from bubbles
    detected_student = None
    det_sc = scan_result.get("detected_student_code", "")
    if det_sc:
        stu = db.get_student(det_sc)
        if stu and stu.get("active"):
            detected_student = {
                "code": stu["code"],
                "full_name": stu["full_name"],
                "class_name": stu["class_name"],
            }

    detected_exam = None
    det_ec = scan_result.get("detected_exam_code", "")
    if det_ec:
        ex = db.get_exam(det_ec, include_key=False)
        if ex and ex.get("status") == "open":
            detected_exam = {
                "id": ex["id"],
                "code": ex["code"],
                "title": ex["title"],
            }

    token = db.create_scan_session(
        template_id=scan_result["template_id"],
        scan_data=scan_result,
        exam_id=exam_id.strip() or (detected_exam["id"] if detected_exam else None),
        student_code=student_code.strip() or det_sc or None,
    )

    # Compact summary of detected answers for student preview
    compact_answers = {
        "part1": {q: {"value": d["value"], "flag": d["flag"]} for q, d in scan_result["answers"]["part1"].items()},
        "part2": {
            q: {s: {"value": sd["value"], "flag": sd["flag"]} for s, sd in subs.items()}
            for q, subs in scan_result["answers"]["part2"].items()
        },
        "part3": {q: {"value": d["value"], "flag": d["flag"]} for q, d in scan_result["answers"]["part3"].items()},
    }

    return {
        "scan_token": token,
        "template_id": scan_result["template_id"],
        "quality": scan_result["quality"],
        "detected_student_code": det_sc,
        "detected_student": detected_student,
        "detected_exam_code": det_ec,
        "detected_exam": detected_exam,
        "answers": compact_answers,
        "flagged_items": scan_result["flagged_items"],
        "preview_image": scan_result["preview_image"],
    }


@app.post("/api/submit")
def submit_graded_sheet(payload: SubmitIn):
    session = db.get_scan_session(payload.scan_token)
    if not session:
        raise HTTPException(status_code=404, detail="Phiên quét đã hết hạn. Vui lòng chụp lại phiếu.")

    stu = db.get_student(payload.student_code.strip())
    if not stu or not stu.get("active"):
        raise HTTPException(status_code=404, detail="Mã học sinh không tồn tại hoặc đã bị khóa.")

    exam = db.get_exam(payload.exam_id.strip(), include_key=True)
    if not exam:
        raise HTTPException(status_code=404, detail="Không tìm thấy đề thi.")
    if exam["status"] != "open":
        raise HTTPException(status_code=403, detail="Đề thi này hiện đang đóng, không nhận bài nộp.")

    scan_data = session["scan"]
    answers = copy.deepcopy(scan_data["answers"])
    flagged_ids = {f["id"] for f in scan_data.get("flagged_items", [])}

    # Apply manual overrides — strictly allowed ONLY for flagged items OR blank/flagged TLN items!
    for item_id, new_val in payload.manual_overrides.items():
        val = str(new_val).strip()
        if item_id.startswith("p3_"):
            q = item_id.split("_", 1)[1]
            if q in answers["part3"]:
                orig_flag = answers["part3"][q]["flag"]
                if item_id in flagged_ids or orig_flag != "OK":
                    if val and not is_valid_tln_syntax(val.replace(".", ",")):
                        raise HTTPException(
                            status_code=400,
                            detail=f"Phần III Câu {q}: giá trị '{val}' không hợp lệ (chỉ gồm số, dấu '-' ở đầu và tối đa 1 dấu phẩy, tối đa 4 ký tự).",
                        )
                    answers["part3"][q]["value"] = val.replace(".", ",")
                    answers["part3"][q]["edited_by_student"] = True
                    answers["part3"][q]["flag"] = "MANUAL" if val else "BLANK"
        elif item_id.startswith("p1_") and item_id in flagged_ids:
            q = item_id.split("_", 1)[1]
            if q in answers["part1"] and val.upper() in ("", "A", "B", "C", "D"):
                answers["part1"][q]["value"] = val.upper()
                answers["part1"][q]["edited_by_student"] = True
                answers["part1"][q]["flag"] = "MANUAL" if val else "BLANK"
        elif item_id.startswith("p2_") and item_id in flagged_ids:
            parts = item_id.split("_")
            if len(parts) == 3:
                q, s = parts[1], parts[2]
                norm = "Đ" if val.upper() in ("Đ", "D") else ("S" if val.upper() == "S" else "")
                if q in answers["part2"] and s in answers["part2"][q]:
                    answers["part2"][q][s]["value"] = norm
                    answers["part2"][q][s]["edited_by_student"] = True
                    answers["part2"][q][s]["flag"] = "MANUAL" if norm else "BLANK"

    graded = grade_submission(
        detected=answers,
        answer_key=exam["answer_key"],
        structure=exam["structure"],
        reveal_threshold=exam["reveal_threshold"],
    )

    saved = db.save_submission(
        exam_id=exam["id"],
        student_code=stu["code"],
        graded=graded,
        preview_image=scan_data.get("preview_image", ""),
    )

    return {
        "submission_id": saved["submission_id"],
        "attempt_no": saved["attempt_no"],
        "created_at": saved["created_at"],
        "student": {
            "code": stu["code"],
            "full_name": stu["full_name"],
            "class_name": stu["class_name"],
        },
        "exam": {
            "id": exam["id"],
            "code": exam["code"],
            "title": exam["title"],
        },
        "summary": graded["summary"],
        "items": graded["items_public"],  # Server-side gated: NO answer keys if pct < 70%!
    }


# ---------------- ADMIN ENDPOINTS ----------------

@app.get("/api/admin/students", dependencies=[Depends(verify_admin)])
def admin_list_students(q: str = "", class_name: str = ""):
    return {
        "students": db.list_students(q=q, class_name=class_name),
        "next_code": db.next_student_code("2611"),
    }


@app.post("/api/admin/students", dependencies=[Depends(verify_admin)])
def admin_upsert_student(payload: StudentIn):
    code = payload.code.strip() or db.next_student_code("2611")
    stu = db.upsert_student(
        code=code,
        full_name=payload.full_name,
        class_name=payload.class_name,
        grade=payload.grade,
        active=payload.active,
        note=payload.note,
    )
    return {"student": stu}


@app.post("/api/admin/students/bulk", dependencies=[Depends(verify_admin)])
def admin_bulk_students(payload: BulkStudentsIn):
    """
    Accepts pasted lines from Excel/Google Sheet/CSV:
      - '261101, Nguyễn Văn A, 12A1' (tab, comma, or semicolon separated)
      - OR just 'Nguyễn Văn A, 12A1' (auto-generates next 2611xx code!)
    """
    imported = []
    for raw_line in payload.raw_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        # Skip header line
        if re.match(r"^(mã|code|stt|họ)", line, re.IGNORECASE):
            continue
        sep = "\t" if "\t" in line else (";" if ";" in line else ",")
        cols = [c.strip() for c in line.split(sep)]
        if len(cols) >= 2 and re.match(r"^\d{4,8}$", cols[0]):
            code = cols[0]
            full_name = cols[1]
            class_name = cols[2] if len(cols) >= 3 else payload.default_class
            note = cols[3] if len(cols) >= 4 else ""
        else:
            code = db.next_student_code(payload.prefix)
            full_name = cols[0]
            class_name = cols[1] if len(cols) >= 2 else payload.default_class
            note = cols[2] if len(cols) >= 3 else ""

        if not full_name:
            continue
        stu = db.upsert_student(
            code=code,
            full_name=full_name,
            class_name=class_name,
            grade=payload.default_grade,
            note=note,
        )
        imported.append(stu)
    return {"imported_count": len(imported), "students": imported}


@app.delete("/api/admin/students/{code}", dependencies=[Depends(verify_admin)])
def admin_delete_student(code: str):
    ok = db.delete_student(code)
    if not ok:
        raise HTTPException(status_code=404, detail="Không tìm thấy học sinh.")
    return {"deleted": True}


@app.get("/api/admin/students/{code}/history", dependencies=[Depends(verify_admin)])
def admin_student_history(code: str):
    data = db.get_student_history(code)
    if not data:
        raise HTTPException(status_code=404, detail="Không tìm thấy học sinh.")
    return data


@app.get("/api/admin/exams", dependencies=[Depends(verify_admin)])
def admin_list_exams(q: str = ""):
    return {"exams": db.list_exams(q=q, only_open=False, include_key=True)}


@app.post("/api/admin/exams", dependencies=[Depends(verify_admin)])
def admin_create_exam(payload: ExamIn):
    key = parse_quick_answer_key(payload)
    exam = db.upsert_exam(
        code=payload.code,
        title=payload.title,
        answer_key=key,
        template_id=payload.template_id,
        structure=payload.structure,
        reveal_threshold=payload.reveal_threshold,
        status=payload.status,
    )
    return {"exam": exam}


@app.put("/api/admin/exams/{exam_id}", dependencies=[Depends(verify_admin)])
def admin_update_exam(exam_id: str, payload: ExamIn):
    key = parse_quick_answer_key(payload)
    exam = db.upsert_exam(
        exam_id=exam_id,
        code=payload.code,
        title=payload.title,
        answer_key=key,
        template_id=payload.template_id,
        structure=payload.structure,
        reveal_threshold=payload.reveal_threshold,
        status=payload.status,
    )
    return {"exam": exam}


@app.delete("/api/admin/exams/{exam_id}", dependencies=[Depends(verify_admin)])
def admin_delete_exam(exam_id: str):
    if not db.delete_exam(exam_id):
        raise HTTPException(status_code=404, detail="Không tìm thấy đề thi.")
    return {"deleted": True}


@app.get("/api/admin/exams/{exam_id}/analytics", dependencies=[Depends(verify_admin)])
def admin_exam_analytics(exam_id: str):
    data = db.get_exam_analytics(exam_id)
    if not data:
        raise HTTPException(status_code=404, detail="Không tìm thấy đề thi.")
    return data


@app.get("/api/admin/submissions", dependencies=[Depends(verify_admin)])
def admin_list_submissions(
    exam_id: str = "",
    student_code: str = "",
    only_edited: bool = False,
):
    return {
        "submissions": db.list_submissions(
            exam_id=exam_id,
            student_code=student_code,
            only_edited=only_edited,
        )
    }


@app.get("/api/admin/submissions/{submission_id}", dependencies=[Depends(verify_admin)])
def admin_get_submission(submission_id: str):
    detail = db.get_submission_detail(submission_id)
    if not detail:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài nộp.")
    return detail


@app.patch("/api/admin/submissions/{submission_id}", dependencies=[Depends(verify_admin)])
def admin_review_submission(submission_id: str, payload: ReviewSubmissionIn):
    detail = db.update_submission_review(
        submission_id=submission_id,
        score_tl=payload.score_TL,
        reviewed=payload.reviewed,
    )
    if not detail:
        raise HTTPException(status_code=404, detail="Không tìm thấy bài nộp.")
    return detail


@app.get("/api/admin/export.csv", dependencies=[Depends(verify_admin)])
def admin_export_csv(exam_id: str = "", student_code: str = ""):
    rows = db.list_submissions(exam_id=exam_id, student_code=student_code, limit=5000)
    buf = io.StringIO()
    buf.write("\ufeff")  # UTF-8 BOM for Vietnamese Excel compatibility
    writer = csv.writer(buf)
    writer.writerow([
        "Thời gian nộp",
        "Mã HS",
        "Họ và tên",
        "Lớp",
        "Mã đề",
        "Tên đề",
        "Lần nộp",
        "Phần I",
        "Phần II",
        "Phần III",
        "Tự luận",
        "Tổng điểm",
        "Tỉ lệ (%)",
        "Mở đáp án",
        "Có sửa tay TLN",
    ])
    for r in rows:
        writer.writerow([
            r["created_at"],
            r["student_code"],
            r["student_name"],
            r["class_name"],
            r["exam_code"],
            r["exam_title"],
            r["attempt_no"],
            r["score_I"],
            r["score_II"],
            r["score_III"],
            r["score_TL"],
            r["total_score"],
            round(float(r["pct"]) * 100, 1),
            "Có" if r["unlocked_key"] else "Không",
            "Có" if r["has_manual_edit"] else "Không",
        ])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="pmath_bang_diem.csv"'},
    )
