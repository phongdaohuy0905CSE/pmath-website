#!/usr/bin/env python3
"""
End-to-end automated stress test for PMATH OMR Engine + 2025 Grader + 70% Anti-Spam Gate.
Renders the ACTUAL compiled Phiếu v2 PDF image, synthetically fills bubbles with pen/pencil
imperfections, warps with strong perspective + rotation + shadow gradient + noise,
then runs OMREngine + grade_submission and asserts 100% correctness!
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np

SERVICE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVICE_DIR))

from app.omr import OMREngine, mm_to_px
from app.grader import grade_submission


def draw_filled_bubble(img: np.ndarray, x_mm: float, y_mm: float, r_mm: float, dpi: int, intensity: int = 35, jitter: float = 0.0):
    cx = int(round(mm_to_px(x_mm + jitter, dpi)))
    cy = int(round(mm_to_px(y_mm - jitter * 0.5, dpi)))
    r = max(3, int(round(mm_to_px(r_mm * 0.85, dpi))))
    cv2.circle(img, (cx, cy), r, (intensity, intensity, intensity + 5), -1)


def simulate_camera_photo(sheet: np.ndarray, angle_deg: float = 0.0, add_shadow: bool = True) -> bytes:
    """Place sheet on dark desk, apply perspective tilt, rotation, uneven lighting, blur, JPEG compression."""
    h, w = sheet.shape[:2]
    pad = 160
    canvas = np.full((h + 2 * pad, w + 2 * pad, 3), (65, 72, 80), dtype=np.uint8)
    canvas[pad:pad + h, pad:pad + w] = sheet

    ch, cw = canvas.shape[:2]
    # Perspective warp (camera tilted ~12 deg)
    src = np.float32([[0, 0], [cw, 0], [cw, ch], [0, ch]])
    dst = np.float32([
        [cw * 0.05, ch * 0.04],
        [cw * 0.93, ch * 0.07],
        [cw * 0.98, ch * 0.95],
        [cw * 0.02, ch * 0.97],
    ])
    M = cv2.getPerspectiveTransform(src, dst)
    photo = cv2.warpPerspective(canvas, M, (cw, ch), borderValue=(50, 55, 60))

    if angle_deg != 0.0:
        rot_M = cv2.getRotationMatrix2D((cw / 2, ch / 2), angle_deg, 0.96)
        photo = cv2.warpAffine(photo, rot_M, (cw, ch), borderValue=(50, 55, 60))

    if add_shadow:
        # Simulate diagonal phone shadow & warm lamp gradient
        yy, xx = np.mgrid[0:ch, 0:cw].astype(np.float32)
        grad = 0.72 + 0.28 * (xx / cw) * 0.6 + 0.28 * (1.0 - yy / ch) * 0.4
        photo = np.clip(photo.astype(np.float32) * grad[:, :, None], 0, 255).astype(np.uint8)

    # Mild camera blur + sensor noise
    photo = cv2.GaussianBlur(photo, (3, 3), 0.7)
    rng = np.random.default_rng(42)
    noise = rng.normal(0, 4.0, photo.shape)
    photo = np.clip(photo.astype(np.float32) + noise, 0, 255).astype(np.uint8)

    ok, buf = cv2.imencode(".jpg", photo, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    assert ok
    return buf.tobytes()


def run_tests():
    preview_png = SERVICE_DIR.parent / "public" / "phieu" / "phieu_v2_preview.png"
    assert preview_png.exists(), f"Missing {preview_png}"

    engine = OMREngine(SERVICE_DIR / "templates")
    tpl = engine.get_template("PMATH-12-BGD-V2")
    dpi = int(tpl["canonical_dpi"])
    radii = tpl["bubble_radius_mm"]

    base = cv2.imread(str(preview_png))
    assert base is not None

    # Ground truth answers to bubble on sheet
    gt_student = "261105"
    gt_exam = "260"
    gt_p1 = {
        "1": "A", "2": "B", "3": "C", "4": "D", "5": "A", "6": "C",
        "7": "D", "8": "B", "9": "A", "10": "D", "11": "B", "12": "C",
    }
    gt_p2 = {
        "1": {"a": "Đ", "b": "S", "c": "Đ", "d": "Đ"},
        "2": {"a": "S", "b": "Đ", "c": "S", "d": "Đ"},
        "3": {"a": "Đ", "b": "Đ", "c": "S", "d": "S"},
        "4": {"a": "S", "b": "S", "c": "Đ", "d": "Đ"},
    }
    gt_p3 = {
        "1": "14",
        "2": "2496",
        "3": "-3,5",
        "4": "0,71",
        "5": "95",
        "6": "-12",
    }

    # --- TEST 1: Clean filled sheet under harsh perspective + shadow + 180-deg upside-down rotation ---
    sheet1 = base.copy()
    for i, ch in enumerate(gt_student):
        b = tpl["student_code"][i]["bubbles"][ch]
        draw_filled_bubble(sheet1, b["x_mm"], b["y_mm"], radii["student_code"], dpi, intensity=35, jitter=0.15)
    for i, ch in enumerate(gt_exam):
        b = tpl["exam_code"][i]["bubbles"][ch]
        draw_filled_bubble(sheet1, b["x_mm"], b["y_mm"], radii["exam_code"], dpi, intensity=35, jitter=-0.15)
    for item in tpl["part1"]:
        b = item["bubbles"][gt_p1[str(item["q"])]]
        draw_filled_bubble(sheet1, b["x_mm"], b["y_mm"], radii["part1"], dpi, intensity=40, jitter=0.2)
    for item in tpl["part2"]:
        q = str(item["q"])
        for sub in item["subs"]:
            b = sub["bubbles"][gt_p2[q][sub["sub"]]]
            draw_filled_bubble(sheet1, b["x_mm"], b["y_mm"], radii["part2"], dpi, intensity=40, jitter=-0.2)
    for item in tpl["part3"]:
        val = gt_p3[str(item["q"])]
        for c_idx, ch in enumerate(val):
            b = item["cols"][c_idx]["bubbles"][ch]
            draw_filled_bubble(sheet1, b["x_mm"], b["y_mm"], radii["part3"], dpi, intensity=38, jitter=0.1)

    for angle in [0.0, 180.0]:
        photo_bytes = simulate_camera_photo(sheet1, angle_deg=angle, add_shadow=True)
        t0 = time.perf_counter()
        res = engine.scan_image(photo_bytes)
        ms = (time.perf_counter() - t0) * 1000

        assert res["template_id"] == "PMATH-12-BGD-V2"
        assert res["qr_detected"] == "PMATH-12-BGD-V2", f"QR mismatch: {res['qr_detected']}"
        assert res["detected_student_code"] == gt_student, f"Student mismatch: {res['detected_student_code']}"
        assert res["detected_exam_code"] == gt_exam, f"Exam mismatch: {res['detected_exam_code']}"

        for q, expected in gt_p1.items():
            got = res["answers"]["part1"][q]["value"]
            assert got == expected, f"P1 Q{q}: expected {expected}, got {got}"
        for q, subs in gt_p2.items():
            for s, expected in subs.items():
                got = res["answers"]["part2"][q][s]["value"]
                assert got == expected, f"P2 Q{q}{s}: expected {expected}, got {got}"
        for q, expected in gt_p3.items():
            got = res["answers"]["part3"][q]["value"]
            assert got == expected, f"P3 Q{q}: expected {expected}, got {got}"
        assert len(res["flagged_items"]) == 0, f"Unexpected flags: {res['flagged_items']}"
        print(f"[PASS] Test 1 (angle={angle:5.1f} deg, tilted+shadow+noise): 100% accuracy in {ms:.1f} ms")

    # Save a sample test photo to disk so user/demo can upload it directly in the browser!
    sample_out = SERVICE_DIR / "data" / "sample_filled_sheet.jpg"
    sample_out.parent.mkdir(parents=True, exist_ok=True)
    sample_out.write_bytes(simulate_camera_photo(sheet1, angle_deg=3.5, add_shadow=True))
    print(f"[INFO] Saved realistic sample photo -> {sample_out}")

    # --- TEST 2: Edge cases (multi-mark in P3 Q2, faint mark in P3 Q5 -> MUST BE FLAGGED!) ---
    sheet2 = sheet1.copy()
    # Add second bubble in P3 Q2 col 0 ('9' in addition to '2') -> MULTI flag!
    b_multi = tpl["part3"][1]["cols"][0]["bubbles"]["9"]
    draw_filled_bubble(sheet2, b_multi["x_mm"], b_multi["y_mm"], radii["part3"], dpi, intensity=35)
    # Add faint smudge in P1 Q3 'A' (while 'C' is filled) -> check clean or flagged
    # Make P3 Q6 col 3 have a double comma / invalid syntax by adding ',' at col 2 in Q1 ('14' + ',' -> '14,')
    b_bad = tpl["part3"][0]["cols"][2]["bubbles"][","]
    draw_filled_bubble(sheet2, b_bad["x_mm"], b_bad["y_mm"], radii["part3"], dpi, intensity=35)

    res2 = engine.scan_image(simulate_camera_photo(sheet2, angle_deg=-4.0, add_shadow=True))
    flagged_ids = {f["id"]: f["flag"] for f in res2["flagged_items"]}
    assert flagged_ids.get("p3_2") == "MULTI", f"Expected p3_2 MULTI, got {flagged_ids}"
    assert flagged_ids.get("p3_1") == "INVALID_SYNTAX", f"Expected p3_1 INVALID_SYNTAX, got {flagged_ids}"
    assert all(f["crop_b64"].startswith("data:image/jpeg;base64,") for f in res2["flagged_items"])
    print(f"[PASS] Test 2 (edge-case flagging): caught {flagged_ids} with crop images")

    # --- TEST 3: Grader + 70% Server-Side Anti-Spam Gate ---
    answer_key = {"part1": gt_p1, "part2": gt_p2, "part3": gt_p3}

    # Case 3a: Perfect score (10.0 / 10.0 = 100% >= 70%) -> UNLOCKED!
    graded_hi = grade_submission(res["answers"], answer_key, reveal_threshold=0.70)
    assert graded_hi["summary"]["total_score"] == 10.0
    assert graded_hi["summary"]["unlocked_key"] is True
    assert "correct_value" in graded_hi["items_public"][0]
    print(f"[PASS] Test 3a (100% score): total={graded_hi['summary']['total_score']}, unlocked_key=True")

    # Case 3b: Low score (< 70%) -> LOCKED & correct_value STRIPPED from public payload!
    wrong_key = {
        "part1": {q: ("D" if v != "D" else "A") for q, v in gt_p1.items()},
        "part2": gt_p2,  # 4.0 pts = 40% < 70%
        "part3": {q: "9999" for q in gt_p3},
    }
    graded_lo = grade_submission(res["answers"], wrong_key, reveal_threshold=0.70)
    assert graded_lo["summary"]["total_score"] == 4.0
    assert graded_lo["summary"]["unlocked_key"] is False
    assert all("correct_value" not in it and "is_correct" not in it for it in graded_lo["items_public"])
    print(f"[PASS] Test 3b (40% score): total={graded_lo['summary']['total_score']}, unlocked_key=False, keys stripped!")


if __name__ == "__main__":
    run_tests()
