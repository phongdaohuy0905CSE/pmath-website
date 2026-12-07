"""
PMATH THPTQG 2025 Scoring Engine + Server-side 70% Anti-Spam Answer Reveal Gate.
"""
from __future__ import annotations

import re
from typing import Any


def normalize_tln(value: str | None) -> str:
    """Normalize short-answer numeric strings for fair Vietnamese math comparison.
    Examples:
      '05' -> '5'
      '2.50' -> '2,5'
      '-0' -> '0'
      '-0,50' -> '-0,5'
      ' 12,0 ' -> '12'
    """
    if value is None:
        return ""
    s = str(value).strip().replace(" ", "").replace(".", ",")
    if not s:
        return ""

    neg = False
    if s.startswith("-"):
        neg = True
        s = s[1:]
    elif s.startswith("+"):
        s = s[1:]

    if "," in s:
        parts = s.split(",", 1)
        int_part = parts[0].lstrip("0") or "0"
        frac_part = parts[1].rstrip("0")
        norm = f"{int_part},{frac_part}" if frac_part else int_part
    else:
        norm = s.lstrip("0") or "0"

    if norm == "0":
        return "0"
    return f"-{norm}" if neg else norm


def is_valid_tln_syntax(value: str) -> bool:
    if not value or len(value) > 4:
        return False
    return bool(re.match(r"^-?\d+(,\d+)?$", value))


def grade_submission(
    detected: dict[str, Any],
    answer_key: dict[str, Any],
    structure: dict[str, Any] | None = None,
    reveal_threshold: float = 0.70,
    score_tl: float = 0.0,
) -> dict[str, Any]:
    """
    Grade a parsed submission against an exam's answer key.

    answer_key format:
      {
        "part1": {"1": "A", ..., "12": "D"},
        "part2": {"1": {"a": "Đ", "b": "S", "c": "Đ", "d": "S"}, ...},
        "part3": {"1": {"value": "14", "alt": ["14,0"]}, ...}  # or plain string "14"
      }

    detected format (post manual-override merge):
      {
        "part1": {"1": {"value": "A", "flag": "OK", ...}, ...},
        "part2": {"1": {"a": {"value": "Đ", ...}, ...}, ...},
        "part3": {"1": {"value": "14", ...}, ...}
      }
    """
    struct = structure or {}
    p1_pts = float(struct.get("part1_points_per_q", 0.25))
    p2_scale = struct.get("part2_scale", {"0": 0.0, "1": 0.1, "2": 0.25, "3": 0.5, "4": 1.0})
    p3_pts = float(struct.get("part3_points_per_q", 0.5))

    key_p1: dict[str, str] = answer_key.get("part1", {})
    key_p2: dict[str, dict[str, str]] = answer_key.get("part2", {})
    key_p3: dict[str, Any] = answer_key.get("part3", {})

    det_p1: dict[str, Any] = detected.get("part1", {})
    det_p2: dict[str, Any] = detected.get("part2", {})
    det_p3: dict[str, Any] = detected.get("part3", {})

    items_full: list[dict[str, Any]] = []

    # --- PART I ---
    score_I = 0.0
    correct_p1 = 0
    total_p1 = len(key_p1)
    for q_str in sorted(key_p1.keys(), key=lambda x: int(x)):
        correct_val = str(key_p1[q_str]).strip().upper()
        d = det_p1.get(q_str, {})
        student_val = str(d.get("value") or "").strip().upper()
        flag = d.get("flag", "BLANK")
        is_ok = bool(student_val) and flag != "MULTI" and (student_val == correct_val)
        if is_ok:
            score_I += p1_pts
            correct_p1 += 1
        items_full.append({
            "part": 1,
            "q": int(q_str),
            "sub": "",
            "student_value": student_val,
            "omr_value": d.get("omr_value", student_val),
            "correct_value": correct_val,
            "is_correct": is_ok,
            "confidence": float(d.get("confidence", 0.0)),
            "flag": flag,
            "edited_by_student": bool(d.get("edited_by_student", False)),
            "crop_b64": d.get("crop_b64", ""),
        })

    # --- PART II ---
    score_II = 0.0
    correct_p2_subs = 0
    total_p2_subs = 0
    for q_str in sorted(key_p2.keys(), key=lambda x: int(x)):
        sub_keys = key_p2[q_str]
        q_det = det_p2.get(q_str, {})
        q_right = 0
        for sub_name in ["a", "b", "c", "d"]:
            if sub_name not in sub_keys:
                continue
            total_p2_subs += 1
            correct_val = str(sub_keys[sub_name]).strip().upper()
            if correct_val == "D":
                correct_val = "Đ"
            d = q_det.get(sub_name, {})
            student_val = str(d.get("value") or "").strip().upper()
            if student_val == "D":
                student_val = "Đ"
            flag = d.get("flag", "BLANK")
            is_ok = bool(student_val) and flag != "MULTI" and (student_val == correct_val)
            if is_ok:
                q_right += 1
                correct_p2_subs += 1
            items_full.append({
                "part": 2,
                "q": int(q_str),
                "sub": sub_name,
                "student_value": student_val,
                "omr_value": d.get("omr_value", student_val),
                "correct_value": correct_val,
                "is_correct": is_ok,
                "confidence": float(d.get("confidence", 0.0)),
                "flag": flag,
                "edited_by_student": bool(d.get("edited_by_student", False)),
                "crop_b64": d.get("crop_b64", ""),
            })
        score_II += float(p2_scale.get(str(q_right), 0.0))

    # --- PART III ---
    score_III = 0.0
    correct_p3 = 0
    total_p3 = len(key_p3)
    for q_str in sorted(key_p3.keys(), key=lambda x: int(x)):
        raw_k = key_p3[q_str]
        if isinstance(raw_k, dict):
            main_val = str(raw_k.get("value", "")).strip()
            alt_vals = [str(v).strip() for v in raw_k.get("alt", []) if str(v).strip()]
        else:
            main_val = str(raw_k).strip()
            alt_vals = []
        accepted = {normalize_tln(v) for v in [main_val, *alt_vals] if normalize_tln(v)}

        d = det_p3.get(q_str, {})
        student_val = str(d.get("value") or "").strip()
        flag = d.get("flag", "BLANK")
        norm_student = normalize_tln(student_val)
        is_ok = bool(norm_student) and (norm_student in accepted)
        if is_ok:
            score_III += p3_pts
            correct_p3 += 1
        items_full.append({
            "part": 3,
            "q": int(q_str),
            "sub": "",
            "student_value": student_val,
            "omr_value": d.get("omr_value", student_val),
            "correct_value": main_val,
            "is_correct": is_ok,
            "confidence": float(d.get("confidence", 0.0)),
            "flag": flag,
            "edited_by_student": bool(d.get("edited_by_student", False)),
            "crop_b64": d.get("crop_b64", ""),
        })

    max_score_obj = round(
        total_p1 * p1_pts
        + len(key_p2) * float(p2_scale.get("4", 1.0))
        + total_p3 * p3_pts,
        2,
    )
    score_I = round(score_I, 2)
    score_II = round(score_II, 2)
    score_III = round(score_III, 2)
    total_obj = round(score_I + score_II + score_III, 2)
    total_score = round(total_obj + float(score_tl or 0.0), 2)
    pct = round(total_obj / max_score_obj, 4) if max_score_obj > 0 else 0.0
    unlocked_key = pct >= float(reveal_threshold)

    summary = {
        "score_I": score_I,
        "score_II": score_II,
        "score_III": score_III,
        "score_TL": round(float(score_tl or 0.0), 2),
        "total_score": total_score,
        "max_score": max_score_obj,
        "pct": pct,
        "reveal_threshold": float(reveal_threshold),
        "unlocked_key": unlocked_key,
        "stats": {
            "part1_correct": correct_p1,
            "part1_total": total_p1,
            "part2_subs_correct": correct_p2_subs,
            "part2_subs_total": total_p2_subs,
            "part3_correct": correct_p3,
            "part3_total": total_p3,
        },
    }

    # Build public-safe items (SERVER-SIDE ANTI-SPAM GATE: strip answer key when < threshold)
    public_items = []
    for it in items_full:
        base = {
            "part": it["part"],
            "q": it["q"],
            "sub": it["sub"],
            "student_value": it["student_value"],
            "flag": it["flag"],
            "edited_by_student": it["edited_by_student"],
        }
        if unlocked_key:
            base["correct_value"] = it["correct_value"]
            base["is_correct"] = it["is_correct"]
        public_items.append(base)

    return {
        "summary": summary,
        "items_full": items_full,       # saved to DB & shown to Admin only
        "items_public": public_items,   # safe to return to Student client
    }
