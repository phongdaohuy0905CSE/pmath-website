import { useEffect, useState } from 'react';
import type { ExamItem, StudentInfo, SubmissionSummaryRow } from '../grading/types';

const SECRET_STORAGE_KEY = 'r2_admin_secret';

type AdminTab = 'students' | 'exams' | 'submissions' | 'sheets';

interface StudentHistoryData {
  student: StudentInfo;
  summary: {
    total_submissions: number;
    unique_exams: number;
    avg_score: number;
    best_score: number;
  };
  submissions: Array<{
    id: string;
    exam_code: string;
    exam_title: string;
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
    created_at: string;
  }>;
}

interface SubmissionDetailData {
  id: string;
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
  has_manual_edit: number;
  reviewed: number;
  preview_image: string;
  items: Array<{
    part: number;
    q: number;
    sub: string;
    omr_value: string;
    student_value: string;
    correct_value: string;
    is_correct: number;
    flag: string;
    edited_by_student: number;
    crop_b64: string;
  }>;
}

interface ExamWrongQuestion {
  part: number;
  q: number;
  sub: string;
  label: string;
  total: number;
  correct: number;
  wrong_count: number;
  wrong_student_count: number;
  wrong_rate: number;
  accuracy: number;
  edited_count: number;
  wrong_students: Array<{ code: string; full_name: string }>;
}

interface ExamAnalyticsData {
  exam: ExamItem;
  summary: {
    submission_count: number;
    unique_students: number;
    avg_score: number;
    max_score: number;
    min_score: number;
    unlocked_rate: number;
    manual_edit_count: number;
    wrong_question_count: number;
  };
  wrong_questions: ExamWrongQuestion[];
  review_guidance: {
    overview_comment: string;
    focus_areas: string[];
  };
}

export default function GradingAdmin() {
  const [secret, setSecret] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [authError, setAuthError] = useState('');
  const [tab, setTab] = useState<AdminTab>('students');

  // Students state
  const [students, setStudents] = useState<StudentInfo[]>([]);
  const [nextCode, setNextCode] = useState('261101');
  const [stuQuery, setStuQuery] = useState('');
  const [newStu, setNewStu] = useState({ code: '', full_name: '', class_name: '12.1 XPS', note: '' });
  const [bulkText, setBulkText] = useState('');
  const [bulkMsg, setBulkMsg] = useState('');
  const [selectedHistory, setSelectedHistory] = useState<StudentHistoryData | null>(null);

  // Exams state
  const [exams, setExams] = useState<ExamItem[]>([]);
  const [examQuery, setExamQuery] = useState('');
  const [examForm, setExamForm] = useState({
    id: '',
    code: '',
    title: '',
    template_id: 'PMATH-12-BGD-V2',
    reveal_threshold: 70,
    status: 'open',
    quick_part1: '',
    quick_part2: ['', '', '', ''],
    quick_part3: ['', '', '', '', '', ''],
  });
  const [examMsg, setExamMsg] = useState('');

  // Submissions state
  const [submissions, setSubmissions] = useState<SubmissionSummaryRow[]>([]);
  const [subFilterExam, setSubFilterExam] = useState('');
  const [subFilterStu, setSubFilterStu] = useState('');
  const [subOnlyEdited, setSubOnlyEdited] = useState(false);
  const [selectedSub, setSelectedSub] = useState<SubmissionDetailData | null>(null);
  const [essayScoreInput, setEssayScoreInput] = useState('0');
  const [selectedAnalytics, setSelectedAnalytics] = useState<ExamAnalyticsData | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsError, setAnalyticsError] = useState('');

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(SECRET_STORAGE_KEY);
      if (saved) {
        setSecret(saved);
        void verifyAndLoad(saved);
      }
    } catch {
      // ignore
    }
  }, []);

  const adminHeaders = (sec = secret) => ({
    'Content-Type': 'application/json',
    'X-Admin-Secret': sec.trim(),
  });

  const verifyAndLoad = async (sec: string) => {
    setAuthError('');
    try {
      const res = await fetch('/api/omr/admin/students', {
        headers: { 'X-Admin-Secret': sec.trim() },
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { detail?: string };
        setUnlocked(false);
        setAuthError(d.detail || 'Mã bí mật không đúng.');
        return;
      }
      const data = (await res.json()) as { students: StudentInfo[]; next_code: string };
      setStudents(data.students || []);
      setNextCode(data.next_code || '261101');
      setNewStu((prev) => ({ ...prev, code: prev.code || data.next_code || '261101' }));
      setUnlocked(true);
      try {
        sessionStorage.setItem(SECRET_STORAGE_KEY, sec.trim());
      } catch {
        // ignore
      }
      void loadExams(sec.trim());
      void loadSubmissions(sec.trim());
    } catch {
      setAuthError('Không kết nối được tới máy chủ OMR.');
    }
  };

  const loadStudents = async (sec = secret, q = stuQuery) => {
    const res = await fetch(`/api/omr/admin/students?q=${encodeURIComponent(q)}`, {
      headers: { 'X-Admin-Secret': sec.trim() },
    });
    if (res.ok) {
      const data = (await res.json()) as { students: StudentInfo[]; next_code: string };
      setStudents(data.students || []);
      setNextCode(data.next_code || '261101');
    }
  };

  const loadExams = async (sec = secret, q = examQuery) => {
    const res = await fetch(`/api/omr/admin/exams?q=${encodeURIComponent(q)}`, {
      headers: { 'X-Admin-Secret': sec.trim() },
    });
    if (res.ok) {
      const data = (await res.json()) as { exams: ExamItem[] };
      setExams(data.exams || []);
    }
  };

  const loadSubmissions = async (
    sec = secret,
    examId = subFilterExam,
    stuCode = subFilterStu,
    onlyEd = subOnlyEdited
  ) => {
    const qs = new URLSearchParams();
    if (examId) qs.set('exam_id', examId);
    if (stuCode) qs.set('student_code', stuCode);
    if (onlyEd) qs.set('only_edited', 'true');
    const res = await fetch(`/api/omr/admin/submissions?${qs.toString()}`, {
      headers: { 'X-Admin-Secret': sec.trim() },
    });
    if (res.ok) {
      const data = (await res.json()) as { submissions: SubmissionSummaryRow[] };
      setSubmissions(data.submissions || []);
    }
  };

  // --- Student Actions ---
  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStu.full_name.trim()) return;
    const res = await fetch('/api/omr/admin/students', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        code: newStu.code.trim() || nextCode,
        full_name: newStu.full_name.trim(),
        class_name: newStu.class_name.trim(),
        note: newStu.note.trim(),
      }),
    });
    if (res.ok) {
      await loadStudents();
      setNewStu((prev) => ({ ...prev, code: '', full_name: '', note: '' }));
    }
  };

  const handleBulkImport = async () => {
    if (!bulkText.trim()) return;
    setBulkMsg('Đang nhập...');
    const res = await fetch('/api/omr/admin/students/bulk', {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify({
        raw_text: bulkText,
        prefix: '2611',
        default_class: newStu.class_name || '12.1 XPS',
      }),
    });
    if (res.ok) {
      const d = (await res.json()) as { imported_count: number };
      setBulkMsg(`Đã nạp thành công ${d.imported_count} học sinh.`);
      setBulkText('');
      await loadStudents();
    } else {
      setBulkMsg('Có lỗi khi nhập danh sách.');
    }
  };

  const openStudentHistory = async (code: string) => {
    const res = await fetch(`/api/omr/admin/students/${encodeURIComponent(code)}/history`, {
      headers: { 'X-Admin-Secret': secret.trim() },
    });
    if (res.ok) {
      setSelectedHistory((await res.json()) as StudentHistoryData);
    }
  };

  // --- Exam Actions ---
  const editExam = (ex: ExamItem) => {
    const k = ex.answer_key;
    const p1 = k?.part1
      ? Array.from({ length: 12 }, (_, i) => k.part1[String(i + 1)] || '').join('')
      : '';
    const p2 = [1, 2, 3, 4].map((q) => {
      const row = k?.part2?.[String(q)];
      if (!row) return '';
      return ['a', 'b', 'c', 'd'].map((s) => row[s] || '').join('');
    });
    const p3 = [1, 2, 3, 4, 5, 6].map((q) => {
      const v = k?.part3?.[String(q)];
      if (!v) return '';
      if (typeof v === 'string') return v;
      return [v.value, ...(v.alt || [])].filter(Boolean).join(' | ');
    });

    setExamForm({
      id: ex.id,
      code: ex.code,
      title: ex.title,
      template_id: ex.template_id,
      reveal_threshold: Math.round((ex.reveal_threshold ?? 0.7) * 100),
      status: ex.status,
      quick_part1: p1,
      quick_part2: p2,
      quick_part3: p3,
    });
    setExamMsg(`Đang chỉnh sửa đề #${ex.code}`);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setExamMsg('Đang lưu đề...');
    const url = examForm.id
      ? `/api/omr/admin/exams/${encodeURIComponent(examForm.id)}`
      : '/api/omr/admin/exams';
    const method = examForm.id ? 'PUT' : 'POST';

    const res = await fetch(url, {
      method,
      headers: adminHeaders(),
      body: JSON.stringify({
        code: examForm.code.trim(),
        title: examForm.title.trim(),
        template_id: examForm.template_id,
        reveal_threshold: examForm.reveal_threshold / 100,
        status: examForm.status,
        quick_part1: examForm.quick_part1,
        quick_part2: examForm.quick_part2,
        quick_part3: examForm.quick_part3,
      }),
    });
    if (res.ok) {
      setExamMsg('Đã lưu đề và đáp án thành công.');
      await loadExams();
    } else {
      const d = (await res.json().catch(() => ({}))) as { detail?: string };
      setExamMsg(d.detail || 'Lưu đề thất bại.');
    }
  };

  // --- Submission Review Actions ---
  const openSubmissionDetail = async (id: string) => {
    const res = await fetch(`/api/omr/admin/submissions/${encodeURIComponent(id)}`, {
      headers: { 'X-Admin-Secret': secret.trim() },
    });
    if (res.ok) {
      const detail = (await res.json()) as SubmissionDetailData;
      setSelectedSub(detail);
      setEssayScoreInput(String(detail.score_TL || 0));
    }
  };

  const saveSubmissionReview = async (markReviewed: boolean) => {
    if (!selectedSub) return;
    const res = await fetch(`/api/omr/admin/submissions/${encodeURIComponent(selectedSub.id)}`, {
      method: 'PATCH',
      headers: adminHeaders(),
      body: JSON.stringify({
        score_TL: Number(essayScoreInput) || 0,
        reviewed: markReviewed,
      }),
    });
    if (res.ok) {
      const updated = (await res.json()) as SubmissionDetailData;
      setSelectedSub(updated);
      await loadSubmissions();
    }
  };

  const downloadCsv = async () => {
    const qs = new URLSearchParams();
    if (subFilterExam) qs.set('exam_id', subFilterExam);
    if (subFilterStu) qs.set('student_code', subFilterStu);
    const res = await fetch(`/api/omr/admin/export.csv?${qs.toString()}`, {
      headers: { 'X-Admin-Secret': secret.trim() },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pmath_bang_diem.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const openExamAnalytics = async (examIdOrCode: string) => {
    if (!examIdOrCode) return;
    setAnalyticsLoading(true);
    setAnalyticsError('');
    try {
      const res = await fetch(
        `/api/omr/admin/exams/${encodeURIComponent(examIdOrCode)}/analytics`,
        { headers: { 'X-Admin-Secret': secret.trim() } }
      );
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { detail?: string };
        throw new Error(d.detail || 'Không tải được thống kê đề thi.');
      }
      const data = (await res.json()) as ExamAnalyticsData;
      setSelectedAnalytics(data);
    } catch (err) {
      setAnalyticsError(err instanceof Error ? err.message : 'Lỗi tải thống kê đề thi.');
    } finally {
      setAnalyticsLoading(false);
    }
  };

  if (!unlocked) {
    return (
      <div className="max-w-xl border border-line bg-surface p-6 space-y-4">
        <label htmlFor="grading-admin-secret" className="block text-sm font-medium text-ink">
          Mã bí mật quản trị (Operator)
        </label>
        <p className="text-sm text-ink-soft">
          Dùng chung <code className="text-ink">ADMIN_UPLOAD_SECRET</code> với trang tải PDF.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="grading-admin-secret"
            type="password"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && verifyAndLoad(secret)}
            placeholder="Nhập mã bí mật..."
            className="field-input flex-1"
          />
          <button
            type="button"
            onClick={() => verifyAndLoad(secret)}
            className="btn btn-primary"
          >
            Đăng nhập Operator
          </button>
        </div>
        {authError && <p className="text-sm text-status-danger">{authError}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-line pb-4">
        {[
          { id: 'students', label: `Học sinh (${students.length})` },
          { id: 'exams', label: `Đề thi & Đáp án (${exams.length})` },
          { id: 'submissions', label: `Bài nộp & Điểm (${submissions.length})` },
          { id: 'sheets', label: 'Phiếu v2 chuẩn BGD' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as AdminTab)}
            className={`btn !min-h-[40px] !px-4 !text-sm ${
              tab === t.id ? 'btn-primary' : 'btn-ghost'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: STUDENTS (2611xx) */}
      {tab === 'students' && (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Add single student */}
            <form onSubmit={handleAddStudent} className="border border-line bg-surface p-5 space-y-3">
              <h2 className="!text-xl">Thêm / Cập nhật học sinh</h2>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs text-ink-soft">Mã HS</label>
                  <input
                    type="text"
                    value={newStu.code}
                    onChange={(e) => setNewStu({ ...newStu, code: e.target.value })}
                    placeholder={nextCode}
                    className="field-input mt-1 !min-h-[38px] font-mono text-sm"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs text-ink-soft">Họ và tên</label>
                  <input
                    type="text"
                    required
                    value={newStu.full_name}
                    onChange={(e) => setNewStu({ ...newStu, full_name: e.target.value })}
                    placeholder="Nguyễn Văn An"
                    className="field-input mt-1 !min-h-[38px] text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-ink-soft">Lớp</label>
                  <input
                    type="text"
                    value={newStu.class_name}
                    onChange={(e) => setNewStu({ ...newStu, class_name: e.target.value })}
                    placeholder="12.1 XPS"
                    className="field-input mt-1 !min-h-[38px] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ink-soft">Ghi chú</label>
                  <input
                    type="text"
                    value={newStu.note}
                    onChange={(e) => setNewStu({ ...newStu, note: e.target.value })}
                    placeholder="Mục tiêu 9+"
                    className="field-input mt-1 !min-h-[38px] text-sm"
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-primary !min-h-[38px] !text-sm">
                Lưu học sinh (Mã gợi ý: {nextCode})
              </button>
            </form>

            {/* Bulk paste from Excel / Google Sheet */}
            <div className="border border-line bg-surface p-5 space-y-3">
              <h2 className="!text-xl">Nhập nhanh từ Excel / Google Sheet</h2>
              <p className="text-xs text-ink-soft">
                Mỗi dòng dạng <code className="text-ink">261106, Trần Văn B, 12.1 XPS</code> hoặc
                chỉ gõ <code className="text-ink">Trần Văn B, 12.1 XPS</code> để tự động đánh mã{' '}
                <code className="text-ink">2611xx</code>.
              </p>
              <textarea
                rows={4}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'261106, Nguyễn Hải Đăng, 12.1 XPS\nLê Thanh Trúc, 12.1 XPS'}
                className="field-input font-mono text-xs"
              />
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleBulkImport}
                  className="btn btn-primary !min-h-[38px] !text-sm"
                >
                  Nhập hàng loạt
                </button>
                {bulkMsg && <span className="text-xs text-accent">{bulkMsg}</span>}
              </div>
            </div>
          </div>

          {/* Student roster table */}
          <div className="border border-line bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="!text-lg">Danh bạ học sinh &amp; Tiến độ</h3>
              <input
                type="search"
                value={stuQuery}
                onChange={(e) => {
                  setStuQuery(e.target.value);
                  void loadStudents(secret, e.target.value);
                }}
                placeholder="Tìm mã HS, họ tên, lớp..."
                className="field-input !w-64 !min-h-[38px] text-sm"
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-xs uppercase text-ink-soft">
                  <tr>
                    <th className="py-2 pr-3">Mã HS</th>
                    <th className="py-2 pr-3">Họ và tên</th>
                    <th className="py-2 pr-3">Lớp</th>
                    <th className="py-2 pr-3">Số bài nộp</th>
                    <th className="py-2 pr-3">Điểm TB</th>
                    <th className="py-2 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {students.map((s) => (
                    <tr key={s.code}>
                      <td className="py-2.5 pr-3 font-mono text-accent">{s.code}</td>
                      <td className="py-2.5 pr-3 font-medium text-ink">{s.full_name}</td>
                      <td className="py-2.5 pr-3 text-ink-soft">{s.class_name || '—'}</td>
                      <td className="py-2.5 pr-3">{s.submission_count ?? 0}</td>
                      <td className="py-2.5 pr-3 font-mono">
                        {s.avg_score != null ? s.avg_score.toFixed(2) : '—'}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => openStudentHistory(s.code)}
                          className="text-xs text-accent underline"
                        >
                          Xem lịch sử
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Student history drawer */}
          {selectedHistory && (
            <div className="border border-accent/50 bg-surface p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-wider text-accent">
                    Hồ sơ điểm học sinh · {selectedHistory.student.code}
                  </p>
                  <h3 className="!text-xl">
                    {selectedHistory.student.full_name} — {selectedHistory.student.class_name}
                  </h3>
                  <p className="mt-1 text-sm text-ink-soft">
                    Tổng bài nộp: <strong className="text-ink">{selectedHistory.summary.total_submissions}</strong> ·
                    Đề đã làm: <strong className="text-ink">{selectedHistory.summary.unique_exams}</strong> ·
                    Điểm TB: <strong className="text-accent">{selectedHistory.summary.avg_score}</strong> ·
                    Cao nhất: <strong className="text-ink">{selectedHistory.summary.best_score}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedHistory(null)}
                  className="btn btn-ghost !min-h-[34px] !px-3 !text-xs"
                >
                  Đóng
                </button>
              </div>
              {selectedHistory.submissions.length === 0 ? (
                <p className="text-sm text-ink-soft">Học sinh này chưa nộp bài nào.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="border-b border-line text-ink-soft">
                      <tr>
                        <th className="py-2 pr-3">Thời gian</th>
                        <th className="py-2 pr-3">Đề thi</th>
                        <th className="py-2 pr-3">Lần</th>
                        <th className="py-2 pr-3">I / II / III</th>
                        <th className="py-2 pr-3">Tổng</th>
                        <th className="py-2">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {selectedHistory.submissions.map((sub) => (
                        <tr key={sub.id}>
                          <td className="py-2 pr-3 font-mono text-xs text-ink-soft">
                            {sub.created_at.replace('T', ' ')}
                          </td>
                          <td className="py-2 pr-3">
                            <span className="font-mono text-accent">#{sub.exam_code}</span>{' '}
                            {sub.exam_title}
                          </td>
                          <td className="py-2 pr-3">#{sub.attempt_no}</td>
                          <td className="py-2 pr-3 font-mono text-xs">
                            {sub.score_I} / {sub.score_II} / {sub.score_III}
                          </td>
                          <td className="py-2 pr-3 font-mono font-semibold text-ink">
                            {sub.total_score}
                          </td>
                          <td className="py-2 text-xs">
                            {sub.has_manual_edit ? (
                              <span className="text-status-upcoming">Có sửa tay TLN</span>
                            ) : (
                              <span className="text-accent">OMR tự động</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: EXAMS & ANSWER KEYS */}
      {tab === 'exams' && (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Exam editor */}
          <form
            onSubmit={handleSaveExam}
            className="lg:col-span-5 border border-line bg-surface p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="!text-xl">{examForm.id ? 'Sửa đề & Đáp án' : 'Tạo đề mới'}</h2>
              {examForm.id && (
                <button
                  type="button"
                  onClick={() =>
                    setExamForm({
                      id: '',
                      code: '',
                      title: '',
                      template_id: 'PMATH-12-BGD-V2',
                      reveal_threshold: 70,
                      status: 'open',
                      quick_part1: '',
                      quick_part2: ['', '', '', ''],
                      quick_part3: ['', '', '', '', '', ''],
                    })
                  }
                  className="text-xs text-ink-soft underline"
                >
                  + Tạo mới
                </button>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs text-ink-soft">Mã đề (3 số)</label>
                <input
                  type="text"
                  required
                  value={examForm.code}
                  onChange={(e) => setExamForm({ ...examForm, code: e.target.value })}
                  placeholder="301"
                  className="field-input mt-1 !min-h-[38px] font-mono text-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs text-ink-soft">Tên đề thi</label>
                <input
                  type="text"
                  required
                  value={examForm.title}
                  onChange={(e) => setExamForm({ ...examForm, title: e.target.value })}
                  placeholder="Đề thi thử THPTQG — Đề 101"
                  className="field-input mt-1 !min-h-[38px] text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-ink-soft">Ngưỡng mở đáp án (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={examForm.reveal_threshold}
                  onChange={(e) =>
                    setExamForm({ ...examForm, reveal_threshold: Number(e.target.value) })
                  }
                  className="field-input mt-1 !min-h-[38px] font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-soft">Trạng thái</label>
                <select
                  value={examForm.status}
                  onChange={(e) => setExamForm({ ...examForm, status: e.target.value })}
                  className="field-input mt-1 !min-h-[38px] text-sm"
                >
                  <option value="open">Đang mở nhận bài</option>
                  <option value="closed">Đã đóng</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs text-ink-soft">
                Phần I — Gõ liền 12 đáp án (VD: ABCDABCDABCD)
              </label>
              <input
                type="text"
                value={examForm.quick_part1}
                onChange={(e) =>
                  setExamForm({ ...examForm, quick_part1: e.target.value.toUpperCase() })
                }
                placeholder="BCADCA..."
                className="field-input mt-1 !min-h-[38px] font-mono tracking-widest text-sm"
              />
            </div>

            <div>
              <label className="block text-xs text-ink-soft">
                Phần II — 4 câu Đúng/Sai (gõ ĐSĐS hoặc MSDS mỗi ô)
              </label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {[0, 1, 2, 3].map((i) => (
                  <input
                    key={i}
                    type="text"
                    maxLength={8}
                    value={examForm.quick_part2[i]}
                    onChange={(e) => {
                      const next = [...examForm.quick_part2];
                      next[i] = e.target.value.toUpperCase();
                      setExamForm({ ...examForm, quick_part2: next });
                    }}
                    placeholder={`Câu ${i + 1}: ĐSĐS`}
                    className="field-input !min-h-[36px] font-mono text-sm"
                  />
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs text-ink-soft">
                Phần III — 6 câu TLN (dùng dấu | nếu chấp nhận nhiều đáp án)
              </label>
              <div className="mt-1 grid grid-cols-3 gap-2">
                {[0, 1, 2, 3, 4, 5].map((i) => (
                  <input
                    key={i}
                    type="text"
                    value={examForm.quick_part3[i]}
                    onChange={(e) => {
                      const next = [...examForm.quick_part3];
                      next[i] = e.target.value;
                      setExamForm({ ...examForm, quick_part3: next });
                    }}
                    placeholder={`Câu ${i + 1}`}
                    className="field-input !min-h-[36px] font-mono text-sm"
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button type="submit" className="btn btn-primary !min-h-[40px] !text-sm">
                Lưu đề &amp; Đáp án
              </button>
              {examMsg && <span className="text-xs text-accent">{examMsg}</span>}
            </div>
          </form>

          {/* Exam list */}
          <div className="lg:col-span-7 border border-line bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="!text-lg">Kho đề đã nạp đáp án</h3>
              <input
                type="search"
                value={examQuery}
                onChange={(e) => {
                  setExamQuery(e.target.value);
                  void loadExams(secret, e.target.value);
                }}
                placeholder="Tìm tên đề, mã đề..."
                className="field-input !w-56 !min-h-[38px] text-sm"
              />
            </div>

            <div className="max-h-[540px] overflow-y-auto divide-y divide-line border border-line bg-canvas">
              {exams.map((ex) => (
                <div key={ex.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-accent">#{ex.code}</span>
                      <span
                        className={`text-[11px] uppercase ${
                          ex.status === 'open' ? 'text-accent' : 'text-ink-soft'
                        }`}
                      >
                        {ex.status === 'open' ? 'Đang mở' : 'Đã đóng'}
                      </span>
                      <span className="text-xs text-ink-soft">
                        · Ngưỡng {Math.round(ex.reveal_threshold * 100)}%
                      </span>
                    </div>
                    <p className="truncate font-medium text-ink">{ex.title}</p>
                    <p className="text-xs text-ink-soft">
                      {ex.submission_count ?? 0} bài nộp
                      {ex.avg_score != null ? ` · TB ${ex.avg_score} đ` : ''}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openExamAnalytics(ex.id)}
                      className="btn btn-primary !min-h-[34px] !px-3 !text-xs"
                    >
                      Thống kê câu sai
                    </button>
                    <button
                      type="button"
                      onClick={() => editExam(ex)}
                      className="btn btn-ghost !min-h-[34px] !px-3 !text-xs"
                    >
                      Sửa đáp án
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SUBMISSIONS & AUDIT */}
      {tab === 'submissions' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border border-line bg-surface p-4">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={subFilterExam}
                onChange={(e) => setSubFilterExam(e.target.value)}
                placeholder="Lọc mã đề (VD: 260)"
                className="field-input !w-40 !min-h-[36px] text-xs font-mono"
              />
              <input
                type="text"
                value={subFilterStu}
                onChange={(e) => setSubFilterStu(e.target.value)}
                placeholder="Lọc mã HS (2611xx)"
                className="field-input !w-40 !min-h-[36px] text-xs font-mono"
              />
              <label className="inline-flex items-center gap-2 text-xs text-ink-soft px-2">
                <input
                  type="checkbox"
                  checked={subOnlyEdited}
                  onChange={(e) => setSubOnlyEdited(e.target.checked)}
                />
                Chỉ bài có sửa tay TLN
              </label>
              <button
                type="button"
                onClick={() => loadSubmissions()}
                className="btn btn-ghost !min-h-[36px] !px-3 !text-xs"
              >
                Lọc
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {exams.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) void openExamAnalytics(e.target.value);
                  }}
                  aria-label="Chọn đề xem thống kê câu sai và hướng ôn tập"
                  className="field-input !w-auto !min-h-[36px] text-xs"
                >
                  <option value="">Thống kê câu sai &amp; hướng ôn tập theo đề...</option>
                  {exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      #{ex.code} — {ex.title}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={downloadCsv}
                className="btn btn-primary !min-h-[36px] !px-4 !text-xs"
              >
                Xuất bảng điểm CSV (Excel / Sheet)
              </button>
            </div>
          </div>

          <div className="border border-line bg-surface p-4 overflow-x-auto">
            {submissions.length === 0 ? (
              <p className="py-6 text-center text-sm text-ink-soft">Chưa có bài nộp nào.</p>
            ) : (
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="border-b border-line text-ink-soft">
                  <tr>
                    <th className="py-2 pr-3">Thời gian</th>
                    <th className="py-2 pr-3">Học sinh</th>
                    <th className="py-2 pr-3">Đề thi</th>
                    <th className="py-2 pr-3">I / II / III / TL</th>
                    <th className="py-2 pr-3">Tổng</th>
                    <th className="py-2 pr-3">Ghi chú</th>
                    <th className="py-2 text-right">Chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {submissions.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-3 font-mono text-xs text-ink-soft">
                        {s.created_at.replace('T', ' ')}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="font-mono text-accent">{s.student_code}</span>{' '}
                        <span className="font-medium text-ink">{s.student_name}</span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="font-mono">#{s.exam_code}</span> {s.exam_title}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-xs">
                        {s.score_I} / {s.score_II} / {s.score_III} / {s.score_TL}
                      </td>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-ink">
                        {s.total_score}
                      </td>
                      <td className="py-2.5 pr-3 text-xs">
                        {s.has_manual_edit ? (
                          <span className="text-status-upcoming">
                            {s.reviewed ? 'Đã duyệt sửa tay' : 'Cần duyệt sửa tay'}
                          </span>
                        ) : (
                          <span className="text-ink-soft">Tự động</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => openSubmissionDetail(s.id)}
                          className="text-xs text-accent underline"
                        >
                          Xem &amp; Duyệt
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Submission Detail / Audit Modal Panel */}
          {selectedSub && (
            <div className="border border-accent/50 bg-surface p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs uppercase text-accent">
                    Hậu kiểm bài nộp #{selectedSub.attempt_no}
                  </p>
                  <h3 className="!text-xl">
                    {selectedSub.student_name} ({selectedSub.student_code}) — #{selectedSub.exam_code}{' '}
                    {selectedSub.exam_title}
                  </h3>
                  <p className="mt-1 text-sm text-ink-soft">
                    Điểm hiện tại: <strong className="text-ink">{selectedSub.total_score}</strong>{' '}
                    (I: {selectedSub.score_I} · II: {selectedSub.score_II} · III:{' '}
                    {selectedSub.score_III} · TL: {selectedSub.score_TL})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSub(null)}
                  className="btn btn-ghost !min-h-[34px] !px-3 !text-xs"
                >
                  Đóng
                </button>
              </div>

              {/* Edited items with crop proof */}
              {selectedSub.items.some((i) => i.edited_by_student) && (
                <div className="border border-status-upcoming/50 bg-canvas p-4 space-y-3">
                  <p className="text-sm font-medium text-status-upcoming">
                    Các câu học sinh nhập/sửa tay (kèm ảnh cắt đối chiếu):
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {selectedSub.items
                      .filter((i) => i.edited_by_student)
                      .map((it, idx) => (
                        <div key={idx} className="border border-line bg-surface p-3 text-xs space-y-1.5">
                          <p className="font-medium text-ink">
                            Phần {it.part} — Câu {it.q}
                            {it.sub}
                          </p>
                          <p className="font-mono">
                            OMR: {it.omr_value || '—'} → HS nhập:{' '}
                            <strong className="text-ink">{it.student_value || '—'}</strong> (ĐA:{' '}
                            <span className="text-accent">{it.correct_value}</span>)
                          </p>
                          {it.crop_b64 && (
                            <img src={it.crop_b64} alt="Crop" className="max-h-28 bg-white border border-line" />
                          )}
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {/* Essay score entry + approve */}
              <div className="flex flex-wrap items-end gap-3 border-t border-line pt-4">
                <div>
                  <label className="block text-xs text-ink-soft">Điểm Tự luận (nếu có)</label>
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    max="10"
                    value={essayScoreInput}
                    onChange={(e) => setEssayScoreInput(e.target.value)}
                    className="field-input mt-1 !w-32 !min-h-[36px] font-mono text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => saveSubmissionReview(true)}
                  className="btn btn-primary !min-h-[36px] !text-xs"
                >
                  Lưu điểm TL &amp; Đánh dấu đã duyệt
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PHIẾU V2 PRINT TEMPLATES */}
      {tab === 'sheets' && (
        <div className="grid gap-6 md:grid-cols-2">
          <div className="border border-line bg-surface p-5 space-y-4">
            <h2 className="!text-xl">Phiếu trả lời v2 — Chuẩn BGD&amp;ĐT 2025</h2>
            <p className="text-sm text-ink-soft">
              Tối ưu riêng cho hệ thống chấm OMR PMATH: có 4 ô vuông ArUco căn góc, mã QR định danh
              mẫu phiếu, ô tô Mã học sinh (<code className="text-ink">2611xx</code>), Mã đề (3 số),
              Phần I (12 câu), Phần II (4 câu Đ/S) và Phần III (6 câu TLN tô bubble chuẩn Bộ).
            </p>
            <div className="flex flex-wrap gap-3">
              <a
                href="/phieu/phieu_12_bgd_v2.pdf"
                target="_blank"
                rel="noopener"
                className="btn btn-primary"
              >
                Tải PDF Chuẩn THPTQG (1 mặt)
              </a>
              <a
                href="/phieu/phieu_12_bgd_v2_tuluan.pdf"
                target="_blank"
                rel="noopener"
                className="btn btn-ghost"
              >
                Tải PDF Có Tự Luận (2 mặt)
              </a>
            </div>
            <p className="text-xs text-ink-soft">
              Khuyến nghị in khổ giấy A4 tỉ lệ 100 % (Actual Size), giấy trắng 70–80 gsm.
            </p>
          </div>

          <div className="border border-line bg-surface p-4">
            <img
              src="/phieu/phieu_v2_preview.png"
              alt="Xem trước Phiếu trả lời PMATH v2 chuẩn BGD"
              className="mx-auto max-h-[520px] w-auto border border-line bg-white"
            />
          </div>
        </div>
      )}

      {(analyticsLoading || analyticsError) && (
        <div className="border border-line bg-surface p-4 text-sm">
          {analyticsLoading && <p className="text-ink-soft">Đang tổng hợp thống kê câu sai và nhận xét đề...</p>}
          {analyticsError && <p className="text-red-400">{analyticsError}</p>}
        </div>
      )}

      {/* MODAL: EXAM WRONG-QUESTION ANALYTICS & REVIEW GUIDANCE */}
      {selectedAnalytics && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Thống kê câu sai và hướng ôn tập"
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-3 sm:p-6"
        >
          <div className="flex max-h-[90dvh] w-full max-w-4xl flex-col border border-line bg-surface">
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
              <div className="min-w-0">
                <p className="font-mono text-xs text-accent">#{selectedAnalytics.exam.code}</p>
                <h3 className="truncate !text-lg text-ink">{selectedAnalytics.exam.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAnalytics(null)}
                className="btn btn-ghost !min-h-[34px] !px-3 !text-xs shrink-0"
              >
                Đóng
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              <dl className="grid grid-cols-2 gap-4 border border-line bg-canvas p-4 sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-ink-soft">Lượt nộp / Học sinh</dt>
                  <dd className="mt-1 font-serif text-xl text-ink">
                    {selectedAnalytics.summary.submission_count} / {selectedAnalytics.summary.unique_students} HS
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-soft">Điểm TB (lần cao nhất)</dt>
                  <dd className="mt-1 font-serif text-xl text-ink">
                    {selectedAnalytics.summary.avg_score} đ
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-soft">Cao nhất / Thấp nhất</dt>
                  <dd className="mt-1 font-serif text-xl text-ink">
                    {selectedAnalytics.summary.max_score} / {selectedAnalytics.summary.min_score}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-soft">Số câu có bạn sai (≥ 1)</dt>
                  <dd className="mt-1 font-serif text-xl text-accent">
                    {selectedAnalytics.summary.wrong_question_count} câu
                  </dd>
                </div>
              </dl>

              <div className="border border-line bg-canvas p-4 space-y-3">
                <h4 className="font-serif text-lg text-ink">Nhận xét &amp; hướng ôn tập cho người dạy</h4>
                <p className="text-sm text-ink">{selectedAnalytics.review_guidance.overview_comment}</p>
                {selectedAnalytics.review_guidance.focus_areas.length > 0 && (
                  <ul className="space-y-2 border-t border-line pt-3 text-sm text-ink-soft">
                    {selectedAnalytics.review_guidance.focus_areas.map((tip, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                        <span>{tip}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-3">
                <h4 className="font-serif text-lg text-ink">
                  Thống kê các câu có học sinh làm sai (từ 1 bạn trở lên)
                </h4>

                {selectedAnalytics.wrong_questions.length === 0 ? (
                  <p className="border border-line bg-canvas p-4 text-sm text-ink-soft">
                    Chưa có câu nào bị sai (hoặc chưa có bài nộp cho đề này).
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-line bg-canvas">
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead className="border-b border-line text-ink-soft">
                        <tr>
                          <th className="px-3 py-2.5">Câu hỏi</th>
                          <th className="px-3 py-2.5">SL lượt sai</th>
                          <th className="px-3 py-2.5">Tỉ lệ sai</th>
                          <th className="px-3 py-2.5">Học sinh làm sai</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {selectedAnalytics.wrong_questions.map((item) => (
                          <tr key={`${item.part}-${item.q}-${item.sub}`}>
                            <td className="px-3 py-2.5 font-medium text-ink whitespace-nowrap">
                              {item.label}
                            </td>
                            <td className="px-3 py-2.5 font-mono whitespace-nowrap">
                              <span className="font-semibold text-ink">{item.wrong_count}</span>
                              <span className="text-ink-soft"> / {item.total} lượt</span>
                            </td>
                            <td className="px-3 py-2.5 whitespace-nowrap">
                              <span
                                className={
                                  item.wrong_rate >= 0.5
                                    ? 'font-mono font-semibold text-red-400'
                                    : 'font-mono text-status-upcoming'
                                }
                              >
                                {Math.round(item.wrong_rate * 100)}%
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-xs text-ink-soft">
                              {item.wrong_students.length > 0
                                ? item.wrong_students
                                    .map((s) => `${s.full_name} (${s.code})`)
                                    .join(', ')
                                : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
