#!/usr/bin/env python3
"""
Seed real PMATH Toán 12 THPTQG exams (parsed directly from projects/12_THPTQG_De*/main_gv.tex)
and sample students (261101..261105) into the local SQLite database.
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVICE_DIR))

from app.db import Database


def parse_main_gv_tex(tex_path: Path) -> dict | None:
    text = tex_path.read_text(encoding="utf-8", errors="ignore")

    m1 = re.search(r"\\thanhphan\{PHẦN I\}", text)
    m2 = re.search(r"\\thanhphan\{PHẦN II\}", text)
    m3 = re.search(r"\\thanhphan\{PHẦN III\}", text)
    if not (m1 and m2 and m3):
        return None

    sec1 = text[m1.start():m2.start()]
    sec2 = text[m2.start():m3.start()]
    sec3 = text[m3.start():]

    # Part I: \dapan{Chọn đáp án (B).} or \dapan{Chọn A}
    p1_matches = re.findall(r"\\dapan\{[^}]*?\(?([ABCD])\)?\.?\s*\}", sec1)
    part1 = {str(i + 1): ch for i, ch in enumerate(p1_matches[:12])}

    # Part II: 16 occurrences of \dsdapan{Đúng} or \dsdapan{Sai}
    ds_all = re.findall(r"\\dsdapan\{(Đúng|Sai|Đ|S)\}", sec2, flags=re.I)
    part2 = {}
    if len(ds_all) >= 16:
        for q_idx in range(4):
            chunk = ds_all[q_idx * 4:(q_idx + 1) * 4]
            part2[str(q_idx + 1)] = {
                s: ("Đ" if v.lower().startswith("đ") else "S")
                for s, v in zip(["a", "b", "c", "d"], chunk)
            }

    # Part III: \dapan{Đáp số: 14} or \dapan{0{,}71}
    p3_raw = re.findall(r"\\dapan\{([^}]+)\}", sec3)
    part3 = {}
    for idx, raw in enumerate(p3_raw[:6], start=1):
        cleaned = raw.replace("{,}", ",").replace("$", "").strip()
        cleaned = re.sub(r"^Đáp\s*(?:số|án)\s*:\s*", "", cleaned, flags=re.I).strip()
        m_num = re.search(r"-?\d+(?:[.,]\d+)?", cleaned)
        if m_num:
            val = m_num.group(0).replace(".", ",")
            part3[str(idx)] = {"value": val, "alt": []}

    if len(part1) == 12 and len(part2) == 4 and len(part3) == 6:
        return {"part1": part1, "part2": part2, "part3": part3}
    return None


def main():
    db_path = Path(os.environ.get("OMR_DB_PATH", str(SERVICE_DIR / "data" / "pmath_omr.db")))
    db = Database(db_path)

    # 1. Seed sample students (261101..261105)
    sample_students = [
        ("261101", "Nguyễn Minh Anh", "12.1 XPS"),
        ("261102", "Trần Gia Bảo", "12.1 XPS"),
        ("261103", "Lê Hoàng Khánh Chi", "12.1 XPS"),
        ("261104", "Phạm Đức Duy", "12.2 XPS"),
        ("261105", "Võ Ngọc Hân", "12.2 XPS"),
    ]
    for code, name, cls in sample_students:
        if not db.get_student(code):
            db.upsert_student(code=code, full_name=name, class_name=cls, grade="12")

    # 2. Seed real exams from /home/antigravity/projects/12_THPTQG_De*
    projects_root = Path("/home/antigravity/projects")
    seeded = 0
    if projects_root.exists():
        dirs = sorted(
            [d for d in projects_root.iterdir() if d.is_dir() and re.match(r"^12_THPTQG_De\d+$", d.name)],
            key=lambda p: int(re.search(r"\d+$", p.name).group(0)),
        )
        for d in dirs:
            gv_tex = d / "main_gv.tex"
            if not gv_tex.exists():
                continue
            num = int(re.search(r"\d+$", d.name).group(0))
            key = parse_main_gv_tex(gv_tex)
            if not key:
                continue
            code = str(200 + num)  # De01->201 ... De60->260 ... De100->300 (matches Sheet!)
            title = f"Đề thi thử THPTQG Toán 12 — Đề số {num:02d}"
            db.upsert_exam(
                code=code,
                title=title,
                answer_key=key,
                template_id="PMATH-12-BGD-V2",
                reveal_threshold=0.70,
                status="open",
            )
            seeded += 1

    # Also ensure a demo exam with code 260 exists matching our synthetic test sheet
    if not db.get_exam("999"):
        db.upsert_exam(
            code="999",
            title="Đề mẫu thử nghiệm OMR — Phiếu chuẩn BGD v2",
            answer_key={
                "part1": {
                    "1": "A", "2": "B", "3": "C", "4": "D", "5": "A", "6": "C",
                    "7": "D", "8": "B", "9": "A", "10": "D", "11": "B", "12": "C",
                },
                "part2": {
                    "1": {"a": "Đ", "b": "S", "c": "Đ", "d": "Đ"},
                    "2": {"a": "S", "b": "Đ", "c": "S", "d": "Đ"},
                    "3": {"a": "Đ", "b": "Đ", "c": "S", "d": "S"},
                    "4": {"a": "S", "b": "S", "c": "Đ", "d": "Đ"},
                },
                "part3": {
                    "1": {"value": "14", "alt": []},
                    "2": {"value": "2496", "alt": []},
                    "3": {"value": "-3,5", "alt": []},
                    "4": {"value": "0,71", "alt": []},
                    "5": {"value": "95", "alt": []},
                    "6": {"value": "-12", "alt": []},
                },
            },
            template_id="PMATH-12-BGD-V2",
            reveal_threshold=0.70,
            status="open",
        )

    print(f"Seeded {len(sample_students)} sample students and {seeded} real PMATH exams (+ demo exam 999) into {db_path}")


if __name__ == "__main__":
    main()
