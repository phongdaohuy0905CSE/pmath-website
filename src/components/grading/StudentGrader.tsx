import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExamItem, ScanResponse, StudentInfo, SubmitResponse } from './types';

const LAST_STUDENT_KEY = 'pmath_last_student_code';

function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

async function compressImageFile(file: File | Blob, maxEdge = 1800, quality = 0.88): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob || file), 'image/jpeg', quality);
  });
}

export default function StudentGrader() {
  // Step 1: Student + Exam
  const [studentCode, setStudentCode] = useState('');
  const [student, setStudent] = useState<StudentInfo | null>(null);
  const [studentStatus, setStudentStatus] = useState<'idle' | 'loading' | 'found' | 'not_found'>('idle');
  const [studentErr, setStudentErr] = useState('');

  const [exams, setExams] = useState<ExamItem[]>([]);
  const [examSearch, setExamSearch] = useState('');
  const [selectedExamId, setSelectedExamId] = useState('');
  const [loadingExams, setLoadingExams] = useState(true);

  // Step 2: Capture / Scan
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [scanResult, setScanResult] = useState<ScanResponse | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  // Step 3: Manual overrides (flagged / blank TLN) + Submit
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [result, setResult] = useState<SubmitResponse | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load saved student code & open exams
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LAST_STUDENT_KEY);
      if (saved) setStudentCode(saved);
    } catch {
      // ignore
    }

    fetch('/api/omr/exams')
      .then((r) => r.json())
      .then((data: { exams?: ExamItem[] }) => {
        setExams(data.exams || []);
      })
      .catch(() => {
        setExams([]);
      })
      .finally(() => setLoadingExams(false));
  }, []);

  // Debounced student code lookup
  useEffect(() => {
    const code = studentCode.trim();
    if (code.length < 4) {
      setStudent(null);
      setStudentStatus('idle');
      setStudentErr('');
      return;
    }

    const timer = setTimeout(async () => {
      setStudentStatus('loading');
      setStudentErr('');
      try {
        const res = await fetch(`/api/omr/students/lookup/${encodeURIComponent(code)}`);
        const data = (await res.json()) as StudentInfo & { detail?: string };
        if (!res.ok) {
          setStudent(null);
          setStudentStatus('not_found');
          setStudentErr(data.detail || 'Không tìm thấy mã học sinh.');
        } else {
          setStudent(data);
          setStudentStatus('found');
          try {
            localStorage.setItem(LAST_STUDENT_KEY, data.code);
          } catch {
            // ignore
          }
        }
      } catch {
        setStudent(null);
        setStudentStatus('not_found');
        setStudentErr('Không kết nối được tới máy chủ chấm bài.');
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [studentCode]);

  // Cleanup camera stream on unmount
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const filteredExams = useMemo(() => {
    const q = normalizeSearch(examSearch);
    if (!q) return exams.slice(0, 12);
    return exams
      .filter((ex) => {
        const hay = normalizeSearch(`${ex.code} ${ex.title}`);
        return hay.includes(q);
      })
      .slice(0, 15);
  }, [exams, examSearch]);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) || null,
    [exams, selectedExamId]
  );

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraOpen(false);
  };

  const startCamera = async () => {
    setCameraError('');
    setScanError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setCameraError(
        'Trình duyệt chưa cấp quyền camera hoặc thiết bị không hỗ trợ. Em hãy dùng nút "Chụp / Chọn ảnh từ máy" bên dưới nhé.'
      );
    }
  };

  const captureFromVideo = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    stopCamera();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.9)
    );
    if (blob) {
      await runScan(blob);
    }
  };

  const handleFilePick = async (file: File | null) => {
    if (!file) return;
    stopCamera();
    await runScan(file);
  };

  const runScan = async (rawBlob: File | Blob) => {
    setScanning(true);
    setScanError('');
    setSubmitError('');
    setScanResult(null);
    setResult(null);
    setOverrides({});
    setShowPreview(false);

    try {
      const compressed = await compressImageFile(rawBlob);
      const fd = new FormData();
      fd.append('file', compressed, 'phieu.jpg');
      if (selectedExamId) fd.append('exam_id', selectedExamId);
      if (studentCode.trim()) fd.append('student_code', studentCode.trim());

      const res = await fetch('/api/omr/scan', {
        method: 'POST',
        body: fd,
      });
      const rawText = await res.text();
      let data: (ScanResponse & { detail?: string }) | null = null;
      try {
        data = JSON.parse(rawText) as ScanResponse & { detail?: string };
      } catch {
        throw new Error(rawText || `Quét phiếu thất bại (mã ${res.status}).`);
      }
      if (!res.ok || !data) {
        throw new Error(data?.detail || `Quét phiếu thất bại (mã ${res.status}).`);
      }

      setScanResult(data);

      // Auto-fill student code or exam if detected on sheet and not yet picked
      if (!studentCode.trim() && data.detected_student_code) {
        setStudentCode(data.detected_student_code);
      }
      if (!selectedExamId && data.detected_exam) {
        setSelectedExamId(data.detected_exam.id);
      }

      // Pre-populate manual override inputs for flagged items
      const initOverrides: Record<string, string> = {};
      for (const fl of data.flagged_items) {
        initOverrides[fl.id] = fl.flag === 'LOW_CONF' ? fl.omr_value : '';
      }
      setOverrides(initOverrides);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Có lỗi khi xử lý ảnh phiếu.');
    } finally {
      setScanning(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async () => {
    if (!scanResult) return;
    if (!student) {
      setSubmitError('Vui lòng nhập đúng Mã học sinh (ví dụ 261101) trước khi nộp.');
      return;
    }
    if (!selectedExamId) {
      setSubmitError('Vui lòng chọn đề thi trước khi nộp.');
      return;
    }

    setSubmitting(true);
    setSubmitError('');
    try {
      const res = await fetch('/api/omr/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scan_token: scanResult.scan_token,
          exam_id: selectedExamId,
          student_code: student.code,
          manual_overrides: overrides,
        }),
      });
      const data = (await res.json()) as SubmitResponse & { detail?: string };
      if (!res.ok) {
        throw new Error(data.detail || `Nộp bài thất bại (mã ${res.status}).`);
      }
      setResult(data);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Không nộp được bài.');
    } finally {
      setSubmitting(false);
    }
  };

  const resetForNext = () => {
    setScanResult(null);
    setResult(null);
    setOverrides({});
    setScanError('');
    setSubmitError('');
    setShowPreview(false);
  };

  const currentStep = result ? 3 : scanResult ? 2 : 1;

  return (
    <div className="space-y-6">
      {/* Progress indicator */}
      <ol className="grid grid-cols-3 gap-2 text-xs sm:text-sm" aria-label="Tiến trình chấm bài">
        {[
          { n: 1, label: '1. Mã HS & Đề thi' },
          { n: 2, label: '2. Quét & Soát lỗi' },
          { n: 3, label: '3. Kết quả' },
        ].map((st) => {
          const active = currentStep === st.n;
          const done = currentStep > st.n;
          return (
            <li
              key={st.n}
              className={`border px-3 py-2.5 text-center font-medium transition-colors ${
                active
                  ? 'border-accent bg-surface text-ink'
                  : done
                    ? 'border-line bg-surface text-accent'
                    : 'border-line bg-canvas text-ink-soft'
              }`}
            >
              {st.label}
            </li>
          );
        })}
      </ol>

      {/* STEP 1: Student Code + Exam Search */}
      {!result && (
        <div className="grid gap-6 lg:grid-cols-2">
          {/* Student ID card */}
          <div className="border border-line bg-surface p-5 sm:p-6 space-y-4">
            <div>
              <label htmlFor="student-code" className="block text-sm font-medium text-ink">
                Mã học sinh (6 chữ số)
              </label>
              <p className="mt-1 text-xs text-ink-soft">
                Nhập mã thầy cấp (VD: <code className="text-ink">261101</code>). Không cần đăng
                nhập — hệ thống tự nhận tên và lưu bảng điểm cho em.
              </p>
              <input
                id="student-code"
                type="text"
                inputMode="numeric"
                maxLength={8}
                value={studentCode}
                onChange={(e) => setStudentCode(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="VD: 261101"
                className="field-input mt-2.5 font-mono tracking-wider"
              />
            </div>

            {studentStatus === 'loading' && (
              <p className="text-sm text-ink-soft">Đang tra cứu mã học sinh...</p>
            )}
            {studentStatus === 'found' && student && (
              <div className="flex items-center justify-between gap-3 border border-accent/40 bg-canvas px-4 py-3">
                <div>
                  <p className="text-xs uppercase tracking-wider text-accent">Đã xác nhận học sinh</p>
                  <p className="mt-0.5 font-medium text-ink">{student.full_name}</p>
                  {student.class_name && (
                    <p className="text-xs text-ink-soft">
                      Mã {student.code} · Lớp {student.class_name}
                    </p>
                  )}
                </div>
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-accent" />
              </div>
            )}
            {studentStatus === 'not_found' && studentErr && (
              <p role="alert" className="text-sm text-status-danger">
                {studentErr}
              </p>
            )}

            <div className="border-t border-line pt-4 text-xs text-ink-soft space-y-2">
              <p className="font-medium text-ink">Tải Phiếu trả lời v2 (chuẩn BGD&amp;ĐT):</p>
              <div className="flex flex-wrap gap-2">
                <a
                  href="/phieu/phieu_12_bgd_v2.pdf"
                  target="_blank"
                  rel="noopener"
                  className="btn btn-ghost !min-h-[36px] !px-3 !text-xs"
                >
                  Phiếu THPTQG (1 mặt)
                </a>
                <a
                  href="/phieu/phieu_12_bgd_v2_tuluan.pdf"
                  target="_blank"
                  rel="noopener"
                  className="btn btn-ghost !min-h-[36px] !px-3 !text-xs"
                >
                  Phiếu có tự luận (2 mặt)
                </a>
              </div>
            </div>
          </div>

          {/* Exam search & selection */}
          <div className="border border-line bg-surface p-5 sm:p-6 space-y-3">
            <div>
              <label htmlFor="exam-search" className="block text-sm font-medium text-ink">
                Chọn đề thi
              </label>
              <p className="mt-1 text-xs text-ink-soft">
                Tìm theo tên đề hoặc mã 3 số (VD: <code className="text-ink">260</code>,{' '}
                <code className="text-ink">Đề số 60</code>).
              </p>
              <input
                id="exam-search"
                type="search"
                value={examSearch}
                onChange={(e) => setExamSearch(e.target.value)}
                placeholder="Gõ tên đề hoặc mã đề..."
                className="field-input mt-2.5"
              />
            </div>

            {selectedExam && (
              <div className="flex items-center justify-between gap-2 border border-accent/40 bg-canvas px-3.5 py-2.5 text-sm">
                <div className="min-w-0">
                  <span className="font-mono text-xs text-accent">Mã {selectedExam.code}</span>
                  <p className="truncate font-medium text-ink">{selectedExam.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedExamId('')}
                  className="text-xs text-ink-soft underline hover:text-ink"
                >
                  Đổi
                </button>
              </div>
            )}

            <div className="max-h-52 overflow-y-auto border border-line bg-canvas divide-y divide-line">
              {loadingExams ? (
                <p className="p-3 text-sm text-ink-soft">Đang tải danh sách đề...</p>
              ) : filteredExams.length === 0 ? (
                <p className="p-3 text-sm text-ink-soft">
                  Không tìm thấy đề nào khớp từ khóa.
                </p>
              ) : (
                filteredExams.map((ex) => {
                  const active = ex.id === selectedExamId;
                  return (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => setSelectedExamId(ex.id)}
                      className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm transition-colors ${
                        active
                          ? 'bg-surface-hover text-ink font-medium'
                          : 'text-ink-soft hover:bg-surface-hover hover:text-ink'
                      }`}
                    >
                      <span className="truncate">{ex.title}</span>
                      <span className="shrink-0 font-mono text-xs text-accent">#{ex.code}</span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: Camera / File Upload */}
      {!result && (
        <div className="border border-line bg-surface p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="!text-xl">Chụp ảnh tờ phiếu trả lời</h2>
              <p className="mt-1 text-sm text-ink-soft">
                Đặt tờ phiếu trên mặt phẳng sáng, chụp thẳng góc sao cho thấy rõ đủ{' '}
                <strong className="text-ink">4 ô vuông đen ở 4 góc</strong>.
              </p>
            </div>
          </div>

          {cameraOpen && (
            <div className="space-y-3">
              <div className="relative mx-auto max-w-md overflow-hidden border border-line bg-black aspect-[3/4]">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className="h-full w-full object-cover"
                />
                {/* A4 alignment overlay */}
                <div className="pointer-events-none absolute inset-4 border-2 border-dashed border-accent/80">
                  <span className="absolute -left-1 -top-1 h-5 w-5 border-l-4 border-t-4 border-accent" />
                  <span className="absolute -right-1 -top-1 h-5 w-5 border-r-4 border-t-4 border-accent" />
                  <span className="absolute -bottom-1 -left-1 h-5 w-5 border-b-4 border-l-4 border-accent" />
                  <span className="absolute -bottom-1 -right-1 h-5 w-5 border-b-4 border-r-4 border-accent" />
                </div>
                <p className="pointer-events-none absolute bottom-2 inset-x-0 text-center text-xs text-white bg-black/50 py-1">
                  Căn 4 ô vuông đen vào bên trong khung xanh
                </p>
              </div>
              <div className="flex justify-center gap-3">
                <button type="button" onClick={captureFromVideo} className="btn btn-primary">
                  Chụp phiếu ngay
                </button>
                <button type="button" onClick={stopCamera} className="btn btn-ghost">
                  Đóng camera
                </button>
              </div>
            </div>
          )}

          {!cameraOpen && (
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={startCamera}
                disabled={scanning}
                className="btn btn-primary disabled:opacity-50"
              >
                Mở camera căn khung
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={scanning}
                className="btn btn-ghost disabled:opacity-50"
              >
                {scanning ? 'Đang quét phiếu...' : 'Chụp / Chọn ảnh từ máy'}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
              />
            </div>
          )}

          {cameraError && <p className="text-sm text-status-upcoming">{cameraError}</p>}
          {scanning && (
            <p className="text-sm text-accent" aria-live="polite">
              Đang nắn phẳng và đọc các ô tô bằng OpenCV OMR...
            </p>
          )}
          {scanError && (
            <p role="alert" className="text-sm text-status-danger">
              {scanError}
            </p>
          )}
        </div>
      )}

      {/* STEP 2B: Scan Review + Manual Fallback for Flagged/Blank TLN */}
      {scanResult && !result && (
        <div className="border border-line bg-surface p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="!text-xl">Kiểm tra kết quả quét phiếu</h2>
              <p className="mt-1 text-sm text-ink-soft">
                Mẫu nhận diện: <code className="text-ink">{scanResult.template_id}</code>
                {scanResult.detected_student_code && (
                  <>
                    {' '}· Mã HS trên phiếu:{' '}
                    <strong className="text-ink">{scanResult.detected_student_code}</strong>
                  </>
                )}
                {scanResult.detected_exam_code && (
                  <>
                    {' '}· Mã đề trên phiếu:{' '}
                    <strong className="text-ink">{scanResult.detected_exam_code}</strong>
                  </>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPreview((v) => !v)}
              className="btn btn-ghost !min-h-[36px] !px-3 !text-xs"
            >
              {showPreview ? 'Ẩn ảnh phiếu đã đọc' : 'Xem ảnh phiếu máy đọc'}
            </button>
          </div>

          {scanResult.quality.is_blurry && (
            <p className="border border-status-upcoming/50 bg-canvas px-3.5 py-2.5 text-sm text-status-upcoming">
              Ảnh hơi mờ (độ nét {scanResult.quality.blur_variance}). Em nên soát kỹ các ô dưới đây
              hoặc chụp lại rõ hơn.
            </p>
          )}

          {showPreview && scanResult.preview_image && (
            <div className="overflow-hidden border border-line bg-canvas p-2">
              <img
                src={scanResult.preview_image}
                alt="Phiếu trả lời đã nắn phẳng và đánh dấu ô đọc được"
                className="mx-auto max-h-[540px] w-auto"
              />
            </div>
          )}

          {/* Flagged items requiring manual verification/entry */}
          {scanResult.flagged_items.length > 0 && (
            <div className="space-y-3 border border-status-upcoming/50 bg-canvas p-4">
              <div>
                <p className="text-sm font-medium text-status-upcoming">
                  Có {scanResult.flagged_items.length} câu máy đọc chưa chắc chắn — vui lòng kiểm
                  tra / nhập tay:
                </p>
                <p className="mt-0.5 text-xs text-ink-soft">
                  Các câu nhập tay sẽ được lưu kèm ảnh cắt để thầy/cô đối chiếu khi cần.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {scanResult.flagged_items.map((fl) => (
                  <div key={fl.id} className="border border-line bg-surface p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-ink">{fl.label}</span>
                      <span className="text-xs text-status-upcoming">{fl.reason}</span>
                    </div>
                    {fl.crop_b64 && (
                      <img
                        src={fl.crop_b64}
                        alt={fl.label}
                        className="max-h-36 w-auto border border-line bg-white"
                      />
                    )}
                    {fl.part === 3 ? (
                      <input
                        type="text"
                        maxLength={4}
                        value={overrides[fl.id] ?? ''}
                        onChange={(e) =>
                          setOverrides((prev) => ({ ...prev, [fl.id]: e.target.value }))
                        }
                        placeholder="Nhập đáp án (VD: -3,5)"
                        className="field-input !min-h-[38px] font-mono text-sm"
                      />
                    ) : fl.part === 1 ? (
                      <div className="flex gap-2">
                        {['A', 'B', 'C', 'D'].map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setOverrides((prev) => ({ ...prev, [fl.id]: opt }))}
                            className={`flex-1 border py-1.5 text-sm font-medium ${
                              overrides[fl.id] === opt
                                ? 'border-accent bg-accent text-canvas'
                                : 'border-line bg-canvas text-ink'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        {['Đ', 'S'].map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setOverrides((prev) => ({ ...prev, [fl.id]: opt }))}
                            className={`flex-1 border py-1.5 text-sm font-medium ${
                              overrides[fl.id] === opt
                                ? 'border-accent bg-accent text-canvas'
                                : 'border-line bg-canvas text-ink'
                            }`}
                          >
                            {opt === 'Đ' ? 'Đúng' : 'Sai'}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Compact summary of all 3 parts read by OMR */}
          <div className="grid gap-4 md:grid-cols-3 text-sm">
            <div className="border border-line bg-canvas p-3.5">
              <p className="text-xs font-medium uppercase tracking-wider text-ink-soft">
                Phần I (12 câu)
              </p>
              <div className="mt-2 grid grid-cols-4 gap-1.5 font-mono text-xs">
                {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((q) => {
                  const d = scanResult.answers.part1[q];
                  const val = overrides[`p1_${q}`] ?? d?.value ?? '';
                  return (
                    <div key={q} className="border border-line bg-surface px-2 py-1 text-center">
                      <span className="text-ink-soft">{q}:</span>{' '}
                      <strong className="text-ink">{val || '—'}</strong>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="border border-line bg-canvas p-3.5">
              <p className="text-xs font-medium uppercase tracking-wider text-ink-soft">
                Phần II (4 câu Đ/S)
              </p>
              <div className="mt-2 space-y-1.5 font-mono text-xs">
                {['1', '2', '3', '4'].map((q) => (
                  <div
                    key={q}
                    className="flex items-center justify-between border border-line bg-surface px-2.5 py-1.5"
                  >
                    <span className="text-ink-soft">Câu {q}</span>
                    <div className="flex gap-2">
                      {['a', 'b', 'c', 'd'].map((s) => {
                        const d = scanResult.answers.part2[q]?.[s];
                        const val = overrides[`p2_${q}_${s}`] ?? d?.value ?? '';
                        return (
                          <span key={s}>
                            {s}:<strong className="text-ink">{val || '·'}</strong>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="border border-line bg-canvas p-3.5">
              <p className="text-xs font-medium uppercase tracking-wider text-ink-soft">
                Phần III (6 câu TLN)
              </p>
              <div className="mt-2 space-y-1.5 text-xs">
                {['1', '2', '3', '4', '5', '6'].map((q) => {
                  const d = scanResult.answers.part3[q];
                  const canEditBlank = d?.flag !== 'OK';
                  const displayVal = overrides[`p3_${q}`] ?? d?.value ?? '';
                  return (
                    <div
                      key={q}
                      className="flex items-center justify-between gap-2 border border-line bg-surface px-2.5 py-1.5"
                    >
                      <span className="font-mono text-ink-soft">Câu {q}</span>
                      {canEditBlank ? (
                        <input
                          type="text"
                          maxLength={4}
                          value={displayVal}
                          onChange={(e) =>
                            setOverrides((prev) => ({ ...prev, [`p3_${q}`]: e.target.value }))
                          }
                          placeholder="Bỏ trống / nhập tay"
                          className="w-28 border border-line-strong bg-canvas px-2 py-0.5 text-right font-mono text-ink"
                        />
                      ) : (
                        <strong className="font-mono text-ink">{displayVal}</strong>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {submitError && (
            <p role="alert" className="text-sm text-status-danger">
              {submitError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting || !student || !selectedExamId}
              className="btn btn-primary disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? 'Đang chấm điểm...' : 'Chấm điểm & Nộp bài'}
            </button>
            <button type="button" onClick={resetForNext} className="btn btn-ghost">
              Chụp lại phiếu khác
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: Final Score & Conditional Answer Key (>= 70%) */}
      {result && (
        <div className="space-y-6" aria-live="polite">
          <div className="border border-line bg-surface p-6 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-6">
              <div>
                <p className="text-xs uppercase tracking-[0.14em] text-accent">
                  Kết quả chấm bài · Lần nộp #{result.attempt_no}
                </p>
                <h2 className="mt-1 !text-2xl sm:!text-3xl">{result.exam.title}</h2>
                <p className="mt-1 text-sm text-ink-soft">
                  Học sinh: <strong className="text-ink">{result.student.full_name}</strong> (
                  <span className="font-mono">{result.student.code}</span>
                  {result.student.class_name ? ` · ${result.student.class_name}` : ''})
                </p>
              </div>
              <div className="border border-line bg-canvas px-6 py-4 text-center">
                <p className="text-xs uppercase tracking-wider text-ink-soft">Tổng điểm</p>
                <p className="mt-1 font-serif text-4xl font-semibold text-accent">
                  {result.summary.total_score.toFixed(2).replace('.', ',')}
                  <span className="text-lg font-normal text-ink-soft">
                    {' '}/ {result.summary.max_score}
                  </span>
                </p>
                <p className="mt-0.5 text-xs text-ink-soft">
                  Đạt {Math.round(result.summary.pct * 100)} %
                </p>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-3 gap-3 text-center">
              <div className="border border-line bg-canvas p-3.5">
                <p className="text-xs text-ink-soft">Phần I (MCQ)</p>
                <p className="mt-1 text-xl font-semibold text-ink">
                  {result.summary.score_I.toFixed(2).replace('.', ',')} đ
                </p>
                <p className="text-xs text-ink-soft">
                  {result.summary.stats.part1_correct}/{result.summary.stats.part1_total} câu đúng
                </p>
              </div>
              <div className="border border-line bg-canvas p-3.5">
                <p className="text-xs text-ink-soft">Phần II (Đ/S)</p>
                <p className="mt-1 text-xl font-semibold text-ink">
                  {result.summary.score_II.toFixed(2).replace('.', ',')} đ
                </p>
                <p className="text-xs text-ink-soft">
                  {result.summary.stats.part2_subs_correct}/{result.summary.stats.part2_subs_total} ý đúng
                </p>
              </div>
              <div className="border border-line bg-canvas p-3.5">
                <p className="text-xs text-ink-soft">Phần III (TLN)</p>
                <p className="mt-1 text-xl font-semibold text-ink">
                  {result.summary.score_III.toFixed(2).replace('.', ',')} đ
                </p>
                <p className="text-xs text-ink-soft">
                  {result.summary.stats.part3_correct}/{result.summary.stats.part3_total} câu đúng
                </p>
              </div>
            </div>

            {/* Anti-spam 70% Gate Notice */}
            {!result.summary.unlocked_key ? (
              <div className="mt-6 border border-status-upcoming/50 bg-canvas p-4 text-sm">
                <p className="font-medium text-status-upcoming">
                  Đáp án chi tiết đang được khóa (yêu cầu đạt từ{' '}
                  {Math.round(result.summary.reveal_threshold * 100)} % trở lên)
                </p>
                <p className="mt-1 text-ink-soft">
                  Em hiện đạt {Math.round(result.summary.pct * 100)} %. Hãy xem lại bài làm, hoàn
                  thiện các câu chưa chắc chắn và nộp lại để mở khóa đáp án đúng từng câu nhé.
                </p>
              </div>
            ) : (
              <div className="mt-6 space-y-5">
                <div className="flex items-center gap-2 text-sm font-medium text-accent">
                  <span className="inline-block h-2 w-2 rounded-full bg-accent" />
                  <span>Đã mở khóa đáp án chi tiết (đạt ≥ {Math.round(result.summary.reveal_threshold * 100)} %)</span>
                </div>

                {/* Part I breakdown */}
                <div>
                  <h3 className="!text-base font-sans font-semibold text-ink">Phần I — 12 câu</h3>
                  <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {result.items
                      .filter((it) => it.part === 1)
                      .map((it) => (
                        <div
                          key={`r1_${it.q}`}
                          className={`border px-2.5 py-2 text-xs ${
                            it.is_correct
                              ? 'border-accent/50 bg-canvas'
                              : 'border-status-danger/50 bg-canvas'
                          }`}
                        >
                          <div className="flex justify-between text-ink-soft">
                            <span>Câu {it.q}</span>
                            <span className={it.is_correct ? 'text-accent' : 'text-status-danger'}>
                              {it.is_correct ? '✓' : '✗'}
                            </span>
                          </div>
                          <div className="mt-1 font-mono">
                            <strong className="text-ink">{it.student_value || '—'}</strong>
                            {!it.is_correct && (
                              <span className="ml-1.5 text-accent">→ {it.correct_value}</span>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Part II breakdown */}
                <div>
                  <h3 className="!text-base font-sans font-semibold text-ink">Phần II — Đúng / Sai</h3>
                  <div className="mt-2 grid gap-2 sm:grid-cols-4">
                    {[1, 2, 3, 4].map((q) => {
                      const subs = result.items.filter((it) => it.part === 2 && it.q === q);
                      return (
                        <div key={`r2_${q}`} className="border border-line bg-canvas p-3 text-xs space-y-1.5">
                          <p className="font-medium text-ink">Câu {q}</p>
                          {subs.map((it) => (
                            <div key={it.sub} className="flex items-center justify-between font-mono">
                              <span className="text-ink-soft">{it.sub})</span>
                              <span>
                                <strong className={it.is_correct ? 'text-accent' : 'text-status-danger'}>
                                  {it.student_value || '—'}
                                </strong>
                                {!it.is_correct && (
                                  <span className="ml-1 text-accent">({it.correct_value})</span>
                                )}
                              </span>
                            </div>
                          ))}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Part III breakdown */}
                <div>
                  <h3 className="!text-base font-sans font-semibold text-ink">Phần III — Trả lời ngắn</h3>
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-6">
                    {result.items
                      .filter((it) => it.part === 3)
                      .map((it) => (
                        <div
                          key={`r3_${it.q}`}
                          className={`border px-3 py-2 text-xs ${
                            it.is_correct
                              ? 'border-accent/50 bg-canvas'
                              : 'border-status-danger/50 bg-canvas'
                          }`}
                        >
                          <div className="flex justify-between text-ink-soft">
                            <span>Câu {it.q}</span>
                            <span className={it.is_correct ? 'text-accent' : 'text-status-danger'}>
                              {it.is_correct ? '✓' : '✗'}
                            </span>
                          </div>
                          <div className="mt-1 font-mono">
                            <strong className="text-ink">{it.student_value || '—'}</strong>
                            {!it.is_correct && (
                              <p className="text-accent">ĐA: {it.correct_value}</p>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </div>
            )}

            <div className="mt-6 flex flex-wrap gap-3 border-t border-line pt-5">
              <button type="button" onClick={resetForNext} className="btn btn-primary">
                Chấm bài tiếp theo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
