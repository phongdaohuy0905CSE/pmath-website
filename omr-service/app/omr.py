"""
PMATH Pure-OpenCV OMR Engine for Phiếu v2 (chuẩn BGD&ĐT 2025).
Pipeline:
  1. Detect 4 ArUco markers (DICT_4X4_50, IDs 0..3) — auto-orients even if upside-down/rotated!
  2. Compute exact homography to canonical A4 image (1240 x 1754 px at 150 DPI).
  3. Optionally refine alignment using 6 BGD section anchor squares.
  4. Read QR code for template_id verification.
  5. Illumination-normalized ink intensity measurement inside each bubble (72% core radius).
  6. Classify Mã HS (6 digits), Mã đề (3 digits), Phần I (12 MCQ), Phần II (4x4 Đ/S), Phần III (6x4 TLN).
  7. Produce zoomed base64 PNG crops for every flagged item + annotated preview image.
"""
from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from .grader import is_valid_tln_syntax


MM_TO_INCH = 1.0 / 25.4


def mm_to_px(mm: float, dpi: int) -> float:
    return mm * MM_TO_INCH * dpi


def encode_png_b64(img: np.ndarray, quality: int = 85) -> str:
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        return ""
    return "data:image/jpeg;base64," + base64.b64encode(buf.tobytes()).decode("ascii")


class OMREngine:
    def __init__(self, templates_dir: str | Path):
        self.templates_dir = Path(templates_dir)
        self.templates: dict[str, dict[str, Any]] = {}
        self._load_templates()

    def _load_templates(self):
        if not self.templates_dir.exists():
            return
        for p in self.templates_dir.glob("*.json"):
            data = json.loads(p.read_text(encoding="utf-8"))
            tid = data.get("template_id")
            if tid:
                self.templates[tid] = data

    def get_template(self, template_id: str | None) -> dict[str, Any]:
        if template_id and template_id in self.templates:
            return self.templates[template_id]
        if "PMATH-12-BGD-V2" in self.templates:
            return self.templates["PMATH-12-BGD-V2"]
        return next(iter(self.templates.values()))

    def _detect_aruco_corners(self, gray: np.ndarray, template: dict[str, Any]) -> dict[str, np.ndarray] | None:
        dict_name = template.get("aruco_dict", "DICT_4X4_50")
        aruco_dict = cv2.aruco.getPredefinedDictionary(getattr(cv2.aruco, dict_name))
        params = cv2.aruco.DetectorParameters()
        params.adaptiveThreshWinSizeMin = 5
        params.adaptiveThreshWinSizeMax = 45
        params.adaptiveThreshWinSizeStep = 6
        params.minMarkerPerimeterRate = 0.015
        detector = cv2.aruco.ArucoDetector(aruco_dict, params)

        # Try original gray first, then CLAHE-enhanced if needed
        for cand in [gray, cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8)).apply(gray)]:
            corners, ids, _ = detector.detectMarkers(cand)
            if ids is not None and len(ids) >= 4:
                found: dict[str, np.ndarray] = {}
                for c, mid in zip(corners, ids.flatten()):
                    key = str(int(mid))
                    if key in ("0", "1", "2", "3"):
                        found[key] = c[0].mean(axis=0)  # center of marker in image coords
                if len(found) == 4:
                    return found
        return None

    def _warp_canonical(
        self, img: np.ndarray, template: dict[str, Any]
    ) -> tuple[np.ndarray, dict[str, Any]]:
        dpi = int(template.get("canonical_dpi", 150))
        pw = int(round(mm_to_px(template["page_mm"]["width"], dpi)))
        ph = int(round(mm_to_px(template["page_mm"]["height"], dpi)))

        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        found = self._detect_aruco_corners(gray, template)

        if found is None:
            raise ValueError(
                "Không tìm thấy đủ 4 ô vuông căn góc (ArUco) ở 4 góc phiếu. "
                "Vui lòng chụp rõ toàn bộ tờ phiếu Phiếu v2 trên nền phẳng, không bị che góc."
            )

        src_pts = []
        dst_pts = []
        markers = template["aruco_markers"]
        for mid in ["0", "1", "2", "3"]:
            src_pts.append(found[mid])
            dst_pts.append([
                mm_to_px(markers[mid]["x_mm"], dpi),
                mm_to_px(markers[mid]["y_mm"], dpi),
            ])

        H, _ = cv2.findHomography(
            np.array(src_pts, dtype=np.float32),
            np.array(dst_pts, dtype=np.float32),
        )
        warped = cv2.warpPerspective(img, H, (pw, ph), flags=cv2.INTER_CUBIC)
        meta = {"method": "aruco_4corners", "canonical_size": [pw, ph], "dpi": dpi}
        return warped, meta

    def _detect_qr_template_id(self, warped: np.ndarray, template: dict[str, Any]) -> str | None:
        qr_info = template.get("qr_box_mm")
        if not qr_info:
            return None
        dpi = int(template.get("canonical_dpi", 150))
        cx = mm_to_px(qr_info["x_mm"], dpi)
        cy = mm_to_px(qr_info["y_mm"], dpi)
        half = mm_to_px(qr_info["size_mm"] * 1.0, dpi)
        h, w = warped.shape[:2]
        x1, y1 = max(0, int(cx - half)), max(0, int(cy - half))
        x2, y2 = min(w, int(cx + half)), min(h, int(cy + half))
        crop = warped[y1:y2, x1:x2]
        if crop.size == 0:
            return None
        det = cv2.QRCodeDetector()
        up = cv2.resize(crop, (0, 0), fx=2.0, fy=2.0, interpolation=cv2.INTER_CUBIC)
        gray = cv2.cvtColor(up, cv2.COLOR_BGR2GRAY)
        _, otsu = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        for cand in (up, gray, otsu):
            val, _, _ = det.detectAndDecode(cand)
            if val and val.strip():
                return val.strip()
        return None

    def _compute_ink_map(self, warped: np.ndarray) -> np.ndarray:
        """
        Compute illumination-normalized ink darkness map in [0, 1]
        (0 = paper white, 1 = dark pencil/pen mark).
        Dividing by a large morphological-closing / Gaussian background removes shadows & lamp gradients!
        """
        gray = cv2.cvtColor(warped, cv2.COLOR_BGR2GRAY).astype(np.float32)
        # Estimate smooth local paper brightness
        bg = cv2.GaussianBlur(gray, (0, 0), sigmaX=25, sigmaY=25)
        bg = np.maximum(bg, 30.0)
        norm = np.clip(gray / bg, 0.0, 1.0)
        # Ink darkness: 0 on paper (~1.0), >0.35 on dark pencil/pen marks
        darkness = np.clip(1.0 - norm, 0.0, 1.0)
        return darkness

    def _measure_bubble_fill(
        self, darkness: np.ndarray, x_mm: float, y_mm: float, r_mm: float, dpi: int
    ) -> float:
        """Measure fill ratio inside the inner 70% radius of a bubble (avoids printed outline!)."""
        cx = int(round(mm_to_px(x_mm, dpi)))
        cy = int(round(mm_to_px(y_mm, dpi)))
        r = max(3, int(round(mm_to_px(r_mm * 0.70, dpi))))
        h, w = darkness.shape
        x1, x2 = max(0, cx - r), min(w, cx + r + 1)
        y1, y2 = max(0, cy - r), min(h, cy + r + 1)
        patch = darkness[y1:y2, x1:x2]
        if patch.size == 0:
            return 0.0
        yy, xx = np.ogrid[y1:y2, x1:x2]
        mask = (xx - cx) ** 2 + (yy - cy) ** 2 <= r * r
        vals = patch[mask]
        if vals.size == 0:
            return 0.0
        # Combine fraction of clearly dark pixels (>0.22) and mean intensity for smooth confidence
        dark_frac = float(np.mean(vals > 0.22))
        mean_dark = float(np.mean(vals))
        return round(0.65 * dark_frac + 0.35 * min(1.0, mean_dark / 0.55), 4)

    def _classify_single_choice(
        self, scores: dict[str, float], fill_thresh: float = 0.36, low_thresh: float = 0.20, margin: float = 0.14
    ) -> tuple[str, str, float]:
        """
        Classify a group of mutually-exclusive bubbles (e.g. A/B/C/D, Đ/S, or one digit column).
        Returns: (selected_value, flag, confidence)
          flag in: 'OK', 'BLANK', 'MULTI', 'LOW_CONF'
        """
        ordered = sorted(scores.items(), key=lambda kv: kv[1], reverse=True)
        top_k, top_v = ordered[0]
        sec_v = ordered[1][1] if len(ordered) > 1 else 0.0

        # Definitely blank
        if top_v < low_thresh:
            return "", "BLANK", round(1.0 - top_v, 3)

        # Multiple strongly filled bubbles
        strong = [k for k, v in ordered if v >= fill_thresh]
        if len(strong) >= 2:
            return ",".join(strong), "MULTI", round(top_v, 3)

        # Clearly filled single bubble with healthy margin
        if top_v >= fill_thresh and (top_v - sec_v) >= margin:
            conf = min(0.999, round(0.75 + 0.25 * min(1.0, (top_v - sec_v) / 0.35), 3))
            return top_k, "OK", conf

        # Ambiguous zone (faint mark, smudge, incomplete erase, or close runner-up)
        return top_k, "LOW_CONF", round(max(0.1, top_v - sec_v), 3)

    def _crop_mm(self, warped: np.ndarray, box_mm: list[float], dpi: int) -> str:
        x1, y1, x2, y2 = [int(round(mm_to_px(v, dpi))) for v in box_mm]
        h, w = warped.shape[:2]
        x1, y1 = max(0, x1), max(0, y1)
        x2, y2 = min(w, x2), min(h, y2)
        crop = warped[y1:y2, x1:x2]
        if crop.size == 0:
            return ""
        return encode_png_b64(crop, quality=88)

    def scan_image(self, image_bytes: bytes, requested_template_id: str | None = None) -> dict[str, Any]:
        arr = np.frombuffer(image_bytes, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if img is None:
            raise ValueError("Không đọc được tệp ảnh. Vui lòng chụp lại bằng định dạng JPG/PNG.")

        # Check blurriness quickly
        gray_raw = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        blur_var = float(cv2.Laplacian(gray_raw, cv2.CV_64F).var())

        template = self.get_template(requested_template_id)
        warped, warp_meta = self._warp_canonical(img, template)

        qr_tid = self._detect_qr_template_id(warped, template)
        if qr_tid and qr_tid in self.templates and qr_tid != template["template_id"]:
            template = self.templates[qr_tid]
            warped, warp_meta = self._warp_canonical(img, template)

        dpi = int(template.get("canonical_dpi", 150))
        radii = template["bubble_radius_mm"]
        darkness = self._compute_ink_map(warped)
        annotated = warped.copy()

        def draw_mark(x_mm: float, y_mm: float, r_mm: float, color: tuple[int, int, int], thickness: int = 2):
            cv2.circle(
                annotated,
                (int(round(mm_to_px(x_mm, dpi))), int(round(mm_to_px(y_mm, dpi)))),
                int(round(mm_to_px(r_mm * 1.15, dpi))),
                color,
                thickness,
            )

        # 1. Read Mã học sinh (6 digits)
        stu_digits = []
        stu_confs = []
        for col in template["student_code"]:
            sc = {
                ch: self._measure_bubble_fill(darkness, b["x_mm"], b["y_mm"], radii["student_code"], dpi)
                for ch, b in col["bubbles"].items()
            }
            val, flag, conf = self._classify_single_choice(sc)
            if flag == "OK":
                b = col["bubbles"][val]
                draw_mark(b["x_mm"], b["y_mm"], radii["student_code"], (34, 197, 94), 2)
                stu_digits.append(val)
            else:
                stu_digits.append("")
            stu_confs.append(conf if flag == "OK" else 0.0)
        detected_student_code = "".join(stu_digits) if all(stu_digits) else ""

        # 2. Read Mã đề (3 digits)
        exam_digits = []
        for col in template["exam_code"]:
            sc = {
                ch: self._measure_bubble_fill(darkness, b["x_mm"], b["y_mm"], radii["exam_code"], dpi)
                for ch, b in col["bubbles"].items()
            }
            val, flag, _ = self._classify_single_choice(sc)
            if flag == "OK":
                b = col["bubbles"][val]
                draw_mark(b["x_mm"], b["y_mm"], radii["exam_code"], (34, 197, 94), 2)
                exam_digits.append(val)
            else:
                exam_digits.append("")
        detected_exam_code = "".join(exam_digits) if all(exam_digits) else ""

        flagged_items: list[dict[str, Any]] = []

        # 3. Read Phần I (12 MCQ)
        part1_out: dict[str, Any] = {}
        for item in template["part1"]:
            q = str(item["q"])
            sc = {
                opt: self._measure_bubble_fill(darkness, b["x_mm"], b["y_mm"], radii["part1"], dpi)
                for opt, b in item["bubbles"].items()
            }
            val, flag, conf = self._classify_single_choice(sc)
            crop_b64 = ""
            if flag == "OK":
                b = item["bubbles"][val]
                draw_mark(b["x_mm"], b["y_mm"], radii["part1"], (34, 197, 94), 2)
            elif flag in ("LOW_CONF", "MULTI"):
                crop_b64 = self._crop_mm(warped, item["crop_box_mm"], dpi)
                x1, y1, x2, y2 = [int(round(mm_to_px(v, dpi))) for v in item["crop_box_mm"]]
                cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 180, 255), 2)
                flagged_items.append({
                    "id": f"p1_{q}",
                    "part": 1,
                    "q": int(q),
                    "sub": "",
                    "label": f"Phần I — Câu {q}",
                    "omr_value": val,
                    "flag": flag,
                    "reason": "Tô nhiều ô" if flag == "MULTI" else "Tô mờ / chưa rõ",
                    "crop_b64": crop_b64,
                })
            part1_out[q] = {
                "value": val if flag != "MULTI" else "",
                "omr_value": val,
                "flag": flag,
                "confidence": conf,
                "scores": sc,
                "crop_b64": crop_b64,
            }

        # 4. Read Phần II (4x4 Đ/S)
        part2_out: dict[str, Any] = {}
        for item in template["part2"]:
            q = str(item["q"])
            part2_out[q] = {}
            for sub in item["subs"]:
                s = sub["sub"]
                sc = {
                    opt: self._measure_bubble_fill(darkness, b["x_mm"], b["y_mm"], radii["part2"], dpi)
                    for opt, b in sub["bubbles"].items()
                }
                val, flag, conf = self._classify_single_choice(sc)
                crop_b64 = ""
                if flag == "OK":
                    b = sub["bubbles"][val]
                    draw_mark(b["x_mm"], b["y_mm"], radii["part2"], (34, 197, 94), 2)
                elif flag in ("LOW_CONF", "MULTI"):
                    crop_b64 = self._crop_mm(warped, sub["crop_box_mm"], dpi)
                    x1, y1, x2, y2 = [int(round(mm_to_px(v, dpi))) for v in sub["crop_box_mm"]]
                    cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 180, 255), 2)
                    flagged_items.append({
                        "id": f"p2_{q}_{s}",
                        "part": 2,
                        "q": int(q),
                        "sub": s,
                        "label": f"Phần II — Câu {q}{s}",
                        "omr_value": val,
                        "flag": flag,
                        "reason": "Tô cả Đúng và Sai" if flag == "MULTI" else "Tô mờ / chưa rõ",
                        "crop_b64": crop_b64,
                    })
                part2_out[q][s] = {
                    "value": val if flag != "MULTI" else "",
                    "omr_value": val,
                    "flag": flag,
                    "confidence": conf,
                    "scores": sc,
                    "crop_b64": crop_b64,
                }

        # 5. Read Phần III (6 TLN BGD 4-col bubble grids)
        part3_out: dict[str, Any] = {}
        for item in template["part3"]:
            q = str(item["q"])
            col_vals: list[str] = []
            col_flags: list[str] = []
            col_confs: list[float] = []
            has_multi = False
            has_low = False

            for col in item["cols"]:
                sc = {
                    ch: self._measure_bubble_fill(darkness, b["x_mm"], b["y_mm"], radii["part3"], dpi)
                    for ch, b in col["bubbles"].items()
                }
                val, flag, conf = self._classify_single_choice(sc)
                col_vals.append(val)
                col_flags.append(flag)
                col_confs.append(conf)
                if flag == "OK":
                    b = col["bubbles"][val]
                    draw_mark(b["x_mm"], b["y_mm"], radii["part3"], (34, 197, 94), 2)
                elif flag == "MULTI":
                    has_multi = True
                elif flag == "LOW_CONF":
                    has_low = True

            # Assemble string & validate BGD column continuity
            non_empty_indices = [i for i, f in enumerate(col_flags) if f != "BLANK"]
            raw_str = "".join(v if f == "OK" else ("?" if f != "BLANK" else "") for v, f in zip(col_vals, col_flags))

            if not non_empty_indices:
                final_val = ""
                final_flag = "BLANK"
                final_conf = 1.0
                reason = ""
            elif has_multi:
                final_val = ""
                final_flag = "MULTI"
                final_conf = 0.0
                reason = "Có cột tô từ 2 ô trở lên — vui lòng nhập tay"
            elif has_low:
                final_val = "".join(v for v, f in zip(col_vals, col_flags) if f in ("OK", "LOW_CONF"))
                final_flag = "LOW_CONF"
                final_conf = round(min(col_confs), 3)
                reason = "Có ô TLN tô mờ — vui lòng kiểm tra hoặc nhập tay"
            else:
                # Check contiguous non-blank columns (no empty gap in middle, e.g. '1 _ 5')
                is_contiguous = (non_empty_indices[-1] - non_empty_indices[0] + 1) == len(non_empty_indices)
                final_val = "".join(col_vals[i] for i in non_empty_indices)
                if not is_contiguous or not is_valid_tln_syntax(final_val):
                    final_flag = "INVALID_SYNTAX"
                    final_conf = 0.2
                    reason = f"Đáp án đọc được ('{final_val}') sai cấu trúc số — vui lòng nhập tay"
                else:
                    final_flag = "OK"
                    final_conf = round(min(col_confs[i] for i in non_empty_indices), 3)
                    reason = ""

            crop_b64 = ""
            if final_flag in ("MULTI", "LOW_CONF", "INVALID_SYNTAX"):
                crop_b64 = self._crop_mm(warped, item["crop_box_mm"], dpi)
                x1, y1, x2, y2 = [int(round(mm_to_px(v, dpi))) for v in item["crop_box_mm"]]
                cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 180, 255), 3)
                flagged_items.append({
                    "id": f"p3_{q}",
                    "part": 3,
                    "q": int(q),
                    "sub": "",
                    "label": f"Phần III (TLN) — Câu {q}",
                    "omr_value": final_val if final_flag != "MULTI" else raw_str,
                    "flag": final_flag,
                    "reason": reason,
                    "crop_b64": crop_b64,
                })

            part3_out[q] = {
                "value": final_val if final_flag == "OK" else (final_val if final_flag == "LOW_CONF" else ""),
                "omr_value": raw_str,
                "flag": final_flag,
                "confidence": final_conf,
                "crop_b64": crop_b64,
            }

        # Downscale annotated preview to ~700px wide for fast mobile UI transfer
        h, w = annotated.shape[:2]
        scale = 700.0 / w
        preview_small = cv2.resize(annotated, (700, int(round(h * scale))), interpolation=cv2.INTER_AREA)

        return {
            "template_id": template["template_id"],
            "qr_detected": qr_tid,
            "warp_meta": warp_meta,
            "quality": {
                "blur_variance": round(blur_var, 1),
                "is_blurry": blur_var < 60.0,
            },
            "detected_student_code": detected_student_code,
            "detected_exam_code": detected_exam_code,
            "answers": {
                "part1": part1_out,
                "part2": part2_out,
                "part3": part3_out,
            },
            "flagged_items": flagged_items,
            "preview_image": encode_png_b64(preview_small, quality=78),
        }
