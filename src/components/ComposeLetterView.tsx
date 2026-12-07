import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CheckCircle2,
  Download,
  Italic,
  List,
  ListOrdered,
  Minus,
  Paperclip,
  Plus,
  Printer,
  Save,
  Search,
  Send,
  Table2,
  Trash2,
  Underline,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, downloadFileAuthenticated, formatDateId } from '../api/client';
import type {
  AuthUser,
  LetterTableColumn,
  LetterTableData,
  LetterTemplate,
  OutgoingLetter,
  PaperSizeOption,
  SchoolSettings,
} from '../types';
import { LetterheadPreview } from './LetterheadPreview';

interface ComposeLetterViewProps {
  user: AuthUser;
  settings: SchoolSettings;
  editingLetter: OutgoingLetter | null;
  onSaved: () => void;
  notify: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface PickerStudent {
  id: number;
  nis: string;
  nisn: string | null;
  full_name: string;
  gender: 'L' | 'P';
  birth_place: string | null;
  birth_date: string | null;
  parent_name: string | null;
  address: string | null;
  class_id: number | null;
  class_name: string | null;
}

interface PickerClass {
  id: number;
  name: string;
}

const DEFAULT_TABLE_COLUMNS: LetterTableColumn[] = [
  { key: 'nama', label: 'Nama Siswa', widthWeight: 3, studentField: 'full_name' },
  { key: 'nis_nisn', label: 'NIS / NISN', widthWeight: 1.8, studentField: 'nisn' },
  { key: 'kelas', label: 'Kelas', widthWeight: 1, studentField: 'class_name' },
  { key: 'keterangan', label: 'Keterangan', widthWeight: 2 },
];

function clampRowCount(n: number): number {
  if (!Number.isFinite(n)) return 5;
  return Math.max(5, Math.min(40, Math.round(n)));
}

function normalizeRows(
  rows: Array<Record<string, string>>,
  columns: LetterTableColumn[],
  targetCount: number,
): Array<Record<string, string>> {
  const count = clampRowCount(targetCount);
  return Array.from({ length: count }, (_, idx) => {
    const src = rows[idx] || {};
    const out: Record<string, string> = {};
    for (const col of columns) {
      out[col.key] = src[col.key] ?? '';
    }
    return out;
  });
}

function buildInitialTableData(editingLetter: OutgoingLetter | null): LetterTableData {
  if (editingLetter?.table_data && editingLetter.table_data.columns?.length > 0) {
    const cols = editingLetter.table_data.columns;
    const count = clampRowCount(editingLetter.table_data.rowCount || editingLetter.table_data.rows?.length || 10);
    return {
      enabled: Boolean(editingLetter.table_data.enabled),
      rowCount: count,
      columns: cols,
      rows: normalizeRows(editingLetter.table_data.rows || [], cols, count),
    };
  }
  return {
    enabled: false,
    rowCount: 10,
    columns: DEFAULT_TABLE_COLUMNS,
    rows: normalizeRows([], DEFAULT_TABLE_COLUMNS, 10),
  };
}

function getStudentFieldValue(stu: PickerStudent, field?: LetterTableColumn['studentField']): string {
  if (!field) return '';
  switch (field) {
    case 'full_name':
      return stu.full_name;
    case 'nis':
      return stu.nis;
    case 'nisn':
      return stu.nisn ? `${stu.nis} / ${stu.nisn}` : stu.nis;
    case 'class_name':
      return stu.class_name || '-';
    case 'birth_info': {
      const place = stu.birth_place || '';
      const dt = stu.birth_date ? formatDateId(stu.birth_date) : '';
      return [place, dt].filter(Boolean).join(', ');
    }
    case 'parent_name':
      return stu.parent_name || '-';
    case 'address':
      return stu.address || '-';
    case 'gender':
      return stu.gender === 'P' ? 'Perempuan' : 'Laki-laki';
    default:
      return '';
  }
}

function replaceStudentPlaceholders(text: string, stu: PickerStudent): string {
  const ttl = [stu.birth_place || '', stu.birth_date ? formatDateId(stu.birth_date) : ''].filter(Boolean).join(', ') || '-';
  const nisNisn = stu.nisn ? `${stu.nis} / ${stu.nisn}` : stu.nis;
  const genderLabel = stu.gender === 'P' ? 'Perempuan' : 'Laki-laki';

  return (text || '')
    .replace(/\[Nama Siswa\]/gi, stu.full_name)
    .replace(/\[Nama Lengkap Siswa\]/gi, stu.full_name)
    .replace(/\[Nama Lengkap\]/gi, stu.full_name)
    .replace(/\[Nama Guru \/ Siswa\]/gi, stu.full_name)
    .replace(/\[NIS \/ NISN\]/gi, nisNisn)
    .replace(/\[NISN\]/gi, stu.nisn || '-')
    .replace(/\[NIS\]/gi, stu.nis || '-')
    .replace(/\[Kelas Terakhir\]/gi, stu.class_name || '-')
    .replace(/\[Kelas\]/gi, stu.class_name || '-')
    .replace(/\[Tempat, Tanggal Lahir\]/gi, ttl)
    .replace(/\[TTL\]/gi, ttl)
    .replace(/\[Jenis Kelamin\]/gi, genderLabel)
    .replace(/\[Nama Orang Tua\/Wali\]/gi, stu.parent_name || '-')
    .replace(/\[Nama Orang Tua\]/gi, stu.parent_name || '-')
    .replace(/\[Alamat\]/gi, stu.address || '-');
}

export const ComposeLetterView: React.FC<ComposeLetterViewProps> = ({
  user,
  settings,
  editingLetter,
  onSaved,
  notify,
}) => {
  const canApprove = user.roleCode === 'admin' || user.permissions.includes('outgoing.approve');
  const editorRef = useRef<HTMLDivElement | null>(null);

  const [templates, setTemplates] = useState<LetterTemplate[]>([]);
  const [templateCategoryFilter, setTemplateCategoryFilter] = useState<'all' | 'standard' | 'table'>('all');
  const [templateSearch, setTemplateSearch] = useState('');

  const [savedId, setSavedId] = useState<number | null>(editingLetter?.id ?? null);
  const [nextAutoPreview, setNextAutoPreview] = useState('001/SDDK04/XII/2026');
  const [saving, setSaving] = useState(false);
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachments, setAttachments] = useState<Array<{ id: number; file_name: string }>>([]);

  const [form, setForm] = useState({
    template_id: editingLetter?.template_id ? String(editingLetter.template_id) : '',
    letter_type: editingLetter?.letter_type || 'Surat Keterangan Aktif Sekolah',
    layout_style: (editingLetter?.layout_style || 'centered_title') as 'centered_title' | 'official_memo',
    paper_size: (editingLetter?.paper_size || 'A4') as PaperSizeOption,
    numbering_mode: (editingLetter?.numbering_mode || 'auto') as 'auto' | 'manual',
    letter_code: editingLetter?.letter_code || settings.letter_default_code || 'SDDK04',
    letter_number: editingLetter?.letter_number || '',
    nature: editingLetter?.nature || 'Biasa',
    attachment_text: editingLetter?.attachment_text || '-',
    subject: editingLetter?.subject || '',
    letter_date: editingLetter?.letter_date || new Date().toISOString().slice(0, 10),
    recipient_name: editingLetter?.recipient_name || '',
    recipient_address: editingLetter?.recipient_address || '',
    opening_salutation: editingLetter?.opening_salutation || 'Yang bertanda tangan di bawah ini:',
    body_html: editingLetter?.body_html || '<p>Tuliskan isi surat resmi di sini...</p>',
    closing_text:
      editingLetter?.closing_text ||
      'Demikian surat ini dibuat dengan sebenar-benarnya untuk dapat dipergunakan sebagaimana mestinya.',
    signer_name: editingLetter?.signer_name || settings.signer_name || 'Sukaesih, S.Pd.',
    signer_title: editingLetter?.signer_title || settings.signer_title || 'Kepala SD Negeri Duri Kosambi 04 Pg',
    signer_nip: editingLetter?.signer_nip ?? settings.signer_nip ?? '197504081998032003',
    cc_list: editingLetter?.cc_list || '',
    include_digital_signature: editingLetter?.include_digital_signature === 1,
    include_stamp: editingLetter?.include_stamp === 1,
    requires_approval: editingLetter ? editingLetter.requires_approval === 1 : true,
    status: editingLetter?.status || 'Draft',
  });

  const [tableData, setTableData] = useState<LetterTableData>(() => buildInitialTableData(editingLetter));
  const [editingColumns, setEditingColumns] = useState(false);

  // Student Picker Modal State
  const [pickerMode, setPickerMode] = useState<'single_body' | 'table_multi' | null>(null);
  const [pickerStudents, setPickerStudents] = useState<PickerStudent[]>([]);
  const [pickerClasses, setPickerClasses] = useState<PickerClass[]>([]);
  const [pickerClassFilter, setPickerClassFilter] = useState('');
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerSelectedIds, setPickerSelectedIds] = useState<number[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);

  useEffect(() => {
    apiFetch<{ templates: LetterTemplate[] }>('/api/outgoing-letters/templates')
      .then((res) => {
        setTemplates(res.templates);
        if (!editingLetter && res.templates.length > 0 && !form.subject) {
          const def = res.templates[0];
          setForm((prev) => ({
            ...prev,
            template_id: String(def.id),
            letter_type: def.name,
            layout_style: def.layout_style,
            paper_size: def.default_paper_size || 'A4',
            nature: def.default_nature || 'Biasa',
            opening_salutation: def.default_opening || '',
            body_html: def.default_body_html || '',
            closing_text: def.default_closing || '',
            requires_approval: def.requires_headmaster_approval === 1,
          }));
          if (editorRef.current) editorRef.current.innerHTML = def.default_body_html || '';
          if (def.table_config && def.table_config.columns?.length > 0) {
            const count = clampRowCount(def.table_config.defaultRowCount || 10);
            setTableData({
              enabled: true,
              rowCount: count,
              columns: def.table_config.columns,
              rows: normalizeRows([], def.table_config.columns, count),
            });
          }
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (editorRef.current && editorRef.current.innerHTML !== form.body_html) {
      editorRef.current.innerHTML = form.body_html;
    }
  }, [savedId]);

  useEffect(() => {
    if (editingLetter) {
      setSavedId(editingLetter.id);
      apiFetch<{ attachments: Array<{ id: number; file_name: string }> }>(
        `/api/outgoing-letters/${editingLetter.id}`,
      )
        .then((res) => setAttachments(res.attachments || []))
        .catch(() => {});
    }
  }, [editingLetter]);

  useEffect(() => {
    if (form.numbering_mode === 'auto' && !form.letter_number) {
      const params = new URLSearchParams({
        code: form.letter_code || 'SDDK04',
        date: form.letter_date,
      });
      apiFetch<{ next_number: string }>(`/api/outgoing-letters/next-number?${params.toString()}`)
        .then((res) => setNextAutoPreview(res.next_number))
        .catch(() => {});
    }
  }, [form.letter_code, form.letter_date, form.numbering_mode, form.letter_number]);

  const filteredTemplates = useMemo(() => {
    const q = templateSearch.trim().toLowerCase();
    return templates.filter((t) => {
      const cat = t.category === 'table' || t.table_config ? 'table' : 'standard';
      if (templateCategoryFilter !== 'all' && cat !== templateCategoryFilter) return false;
      if (q && !t.name.toLowerCase().includes(q) && !t.code.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [templates, templateCategoryFilter, templateSearch]);

  const loadPickerStudents = async (classFilterVal: string, qVal: string) => {
    setPickerLoading(true);
    try {
      const qs = new URLSearchParams();
      if (classFilterVal) qs.set('class_id', classFilterVal);
      if (qVal.trim()) qs.set('q', qVal.trim());
      const res = await apiFetch<{ classes: PickerClass[]; students: PickerStudent[] }>(
        `/api/outgoing-letters/students-picker?${qs.toString()}`,
      );
      setPickerClasses(res.classes || []);
      setPickerStudents(res.students || []);
    } catch (err) {
      notify('error', (err as Error).message);
    } finally {
      setPickerLoading(false);
    }
  };

  const openStudentPicker = (mode: 'single_body' | 'table_multi') => {
    setPickerMode(mode);
    setPickerSelectedIds([]);
    loadPickerStudents(pickerClassFilter, pickerQuery);
  };

  useEffect(() => {
    if (!pickerMode) return;
    const t = setTimeout(() => {
      loadPickerStudents(pickerClassFilter, pickerQuery);
    }, 200);
    return () => clearTimeout(t);
  }, [pickerMode, pickerClassFilter, pickerQuery]);

  const applyTemplate = (tplIdStr: string) => {
    const tpl = templates.find((t) => String(t.id) === tplIdStr);
    if (!tpl) {
      setForm((prev) => ({ ...prev, template_id: tplIdStr }));
      return;
    }
    setForm((prev) => ({
      ...prev,
      template_id: tplIdStr,
      letter_type: tpl.name,
      subject: prev.subject || tpl.name.toUpperCase(),
      layout_style: tpl.layout_style,
      paper_size: tpl.default_paper_size || 'A4',
      nature: tpl.default_nature || 'Biasa',
      opening_salutation: tpl.default_opening || '',
      body_html: tpl.default_body_html || '',
      closing_text: tpl.default_closing || '',
      requires_approval: tpl.requires_headmaster_approval === 1,
    }));
    if (editorRef.current) {
      editorRef.current.innerHTML = tpl.default_body_html || '';
    }
    if (tpl.table_config && tpl.table_config.columns?.length > 0) {
      const count = clampRowCount(tpl.table_config.defaultRowCount || 10);
      setTableData({
        enabled: true,
        rowCount: count,
        columns: tpl.table_config.columns,
        rows: normalizeRows([], tpl.table_config.columns, count),
      });
    } else {
      setTableData((prev) => ({ ...prev, enabled: false }));
    }
  };

  const handleRowCountChange = (nextRaw: number) => {
    const nextCount = clampRowCount(nextRaw);
    setTableData((prev) => ({
      ...prev,
      rowCount: nextCount,
      rows: normalizeRows(prev.rows, prev.columns, nextCount),
    }));
  };

  const handleDeleteRow = (rowIdx: number) => {
    if (tableData.rows.length <= 5) {
      notify('info', 'Jumlah baris tabel minimal 5 baris.');
      return;
    }
    setTableData((prev) => {
      const nextRows = prev.rows.filter((_, idx) => idx !== rowIdx);
      const nextCount = clampRowCount(nextRows.length);
      return {
        ...prev,
        rowCount: nextCount,
        rows: normalizeRows(nextRows, prev.columns, nextCount),
      };
    });
  };

  const handleCellChange = (rowIdx: number, colKey: string, val: string) => {
    setTableData((prev) => {
      const nextRows = prev.rows.map((r, i) => (i === rowIdx ? { ...r, [colKey]: val } : r));
      return { ...prev, rows: nextRows };
    });
  };

  const handleColumnLabelChange = (colIdx: number, label: string) => {
    setTableData((prev) => ({
      ...prev,
      columns: prev.columns.map((c, idx) => (idx === colIdx ? { ...c, label } : c)),
    }));
  };

  const handleAddColumn = () => {
    if (tableData.columns.length >= 8) {
      notify('info', 'Maksimal 8 kolom tabel agar proporsional pada halaman.');
      return;
    }
    const newKey = `kolom_${Date.now().toString().slice(-4)}`;
    const newCol: LetterTableColumn = { key: newKey, label: 'Kolom Baru', widthWeight: 1.5 };
    setTableData((prev) => ({
      ...prev,
      columns: [...prev.columns, newCol],
      rows: prev.rows.map((r) => ({ ...r, [newKey]: '' })),
    }));
  };

  const handleRemoveColumn = (colIdx: number) => {
    if (tableData.columns.length <= 2) {
      notify('info', 'Minimal 2 kolom selain kolom Nomor.');
      return;
    }
    const removedKey = tableData.columns[colIdx].key;
    setTableData((prev) => ({
      ...prev,
      columns: prev.columns.filter((_, i) => i !== colIdx),
      rows: prev.rows.map((r) => {
        const clone = { ...r };
        delete clone[removedKey];
        return clone;
      }),
    }));
  };

  const handleApplySingleStudentToBody = (stu: PickerStudent) => {
    const nextOpening = replaceStudentPlaceholders(form.opening_salutation, stu);
    const nextBody = replaceStudentPlaceholders(form.body_html, stu);
    const nextClosing = replaceStudentPlaceholders(form.closing_text, stu);
    setForm((prev) => ({
      ...prev,
      opening_salutation: nextOpening,
      body_html: nextBody,
      closing_text: nextClosing,
    }));
    if (editorRef.current) {
      editorRef.current.innerHTML = nextBody;
    }
    setPickerMode(null);
    notify('success', `Data siswa ${stu.full_name} diisikan ke isi surat.`);
  };

  const handleApplyStudentsToTable = () => {
    const selected = pickerStudents.filter((s) => pickerSelectedIds.includes(s.id));
    if (selected.length === 0) {
      notify('error', 'Pilih minimal satu siswa terlebih dahulu.');
      return;
    }
    if (selected.length > 40) {
      notify('info', 'Maksimal 40 siswa per tabel dalam satu surat.');
    }
    const capped = selected.slice(0, 40);

    setTableData((prev) => {
      const existingNonEmpty = prev.rows.filter((r) =>
        prev.columns.some((c) => String(r[c.key] || '').trim() !== ''),
      );
      const mappedNew = capped.map((stu) => {
        const obj: Record<string, string> = {};
        prev.columns.forEach((col, colIdx) => {
          if (col.studentField) {
            obj[col.key] = getStudentFieldValue(stu, col.studentField);
          } else if (colIdx === 0) {
            obj[col.key] = stu.full_name;
          } else {
            obj[col.key] = '';
          }
        });
        return obj;
      });
      const combined = [...existingNonEmpty, ...mappedNew].slice(0, 40);
      const nextCount = clampRowCount(Math.max(prev.rowCount, combined.length));
      return {
        ...prev,
        enabled: true,
        rowCount: nextCount,
        rows: normalizeRows(combined, prev.columns, nextCount),
      };
    });

    setPickerMode(null);
    notify('success', `${capped.length} siswa dimasukkan ke dalam tabel surat.`);
  };

  const execFormat = (cmd: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false);
    if (editorRef.current) {
      setForm((prev) => ({ ...prev, body_html: editorRef.current!.innerHTML }));
    }
  };

  const saveLetter = async (targetStatus: string, assignNumberNow = false): Promise<number | null> => {
    if (!form.subject.trim()) {
      notify('error', 'Perihal / judul surat wajib diisi.');
      return null;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        template_id: form.template_id ? Number(form.template_id) : null,
        table_data: tableData.enabled ? tableData : null,
        include_digital_signature: form.include_digital_signature ? 1 : 0,
        include_stamp: form.include_stamp ? 1 : 0,
        requires_approval: form.requires_approval ? 1 : 0,
        status: targetStatus,
        assign_number_now: assignNumberNow,
      };

      let currentId = savedId;
      if (currentId) {
        const res = await apiFetch<{ letter_number: string | null; message: string }>(
          `/api/outgoing-letters/${currentId}`,
          { method: 'PUT', body: JSON.stringify(payload) },
        );
        if (res.letter_number) {
          setForm((prev) => ({ ...prev, letter_number: res.letter_number || '', status: targetStatus }));
        } else {
          setForm((prev) => ({ ...prev, status: targetStatus }));
        }
        notify('success', res.message);
      } else {
        const res = await apiFetch<{ id: number; letter_number: string | null; message: string }>(
          '/api/outgoing-letters',
          { method: 'POST', body: JSON.stringify(payload) },
        );
        currentId = res.id;
        setSavedId(res.id);
        setForm((prev) => ({
          ...prev,
          letter_number: res.letter_number || prev.letter_number,
          status: targetStatus,
        }));
        notify('success', res.message);
      }

      if (attachmentFile && currentId) {
        const fd = new FormData();
        fd.append('file', attachmentFile);
        const att = await apiFetch<{ id: number; file_name: string }>(
          `/api/outgoing-letters/${currentId}/attachments`,
          { method: 'POST', body: fd },
        );
        setAttachments((prev) => [att, ...prev]);
        setAttachmentFile(null);
      }

      return currentId;
    } catch (err) {
      notify('error', (err as Error).message);
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPdf = async () => {
    let targetId = savedId;
    if (!targetId) {
      targetId = await saveLetter(form.status || 'Draft', false);
    } else {
      await saveLetter(form.status || 'Draft', false);
    }
    if (!targetId) return;
    try {
      await downloadFileAuthenticated(
        `/api/outgoing-letters/${targetId}/pdf`,
        `${form.letter_number || `surat-${targetId}`}_${form.paper_size}.pdf`,
      );
      notify('success', `File PDF surat (${form.paper_size}) berhasil diunduh.`);
    } catch (err) {
      notify('error', (err as Error).message);
    }
  };

  const paperLabel = form.paper_size === 'F4' ? 'F4 / Folio (21,5 × 33 cm)' : 'A4 (21 × 29,7 cm)';

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            {savedId ? `Edit Surat Keluar (${form.letter_number || 'Draft'})` : 'Buat Surat Resmi Otomatis'}
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {templates.length} template surat sekolah &amp; format tabel (5–40 baris) · Mendukung kertas A4 &amp; F4 otomatis.
          </p>
        </div>

        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={() => saveLetter('Draft', false)}
            className="px-3 py-2 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Simpan Draft
          </button>

          {!canApprove && (
            <button
              type="button"
              disabled={saving}
              onClick={() => saveLetter('Menunggu persetujuan', true)}
              className="px-3 py-2 text-xs font-semibold bg-[#007D99] hover:bg-[#00667D] text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              Ajukan Persetujuan
            </button>
          )}

          {canApprove && (
            <button
              type="button"
              disabled={saving}
              onClick={async () => {
                const id = await saveLetter('Diterbitkan', true);
                if (id) onSaved();
              }}
              className="px-3 py-2 text-xs font-semibold bg-[#0B4EA2] hover:bg-[#083D82] text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Terbitkan Surat
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-2 text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            className="px-3 py-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download PDF
          </button>
        </div>
      </div>

      {/* Split Editor + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Form */}
        <div className="no-print xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          {/* Template Picker with Category Tabs & Search */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="compose-template" className="text-xs font-bold text-slate-800">
                Pilih Template Surat ({filteredTemplates.length})
              </label>
              <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-lg p-0.5 text-[11px] font-semibold">
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'standard', label: 'Surat Biasa' },
                    { id: 'table', label: 'Format Tabel' },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setTemplateCategoryFilter(cat.id)}
                    className={`px-2 py-1 rounded cursor-pointer ${
                      templateCategoryFilter === cat.id
                        ? 'bg-[#0B4EA2] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={templateSearch}
                onChange={(e) => setTemplateSearch(e.target.value)}
                placeholder="Cari template surat (misal: Aktif, Pindah, Lomba, Bantuan)..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              />
            </div>

            <select
              id="compose-template"
              value={form.template_id}
              onChange={(e) => applyTemplate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">-- Pilih Template --</option>
              {filteredTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.category === 'table' || t.table_config ? '[Tabel] ' : ''}
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="compose-layout" className="block text-xs font-semibold text-slate-700 mb-1">
                Format Tata Letak
              </label>
              <select
                id="compose-layout"
                value={form.layout_style}
                onChange={(e) =>
                  setForm({ ...form, layout_style: e.target.value as 'centered_title' | 'official_memo' })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="centered_title">Judul Tengah (Keterangan / Tugas)</option>
                <option value="official_memo">Surat Dinas (Nomor / Hal / Kepada Yth.)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ukuran Kertas</label>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'A4', title: 'A4', sub: '21 × 29,7 cm' },
                    { id: 'F4', title: 'F4 / Folio', sub: '21,5 × 33 cm' },
                  ] as const
                ).map((ps) => (
                  <button
                    key={ps.id}
                    type="button"
                    onClick={() => setForm({ ...form, paper_size: ps.id })}
                    className={`px-2.5 py-1.5 rounded-lg border text-left cursor-pointer ${
                      form.paper_size === ps.id
                        ? 'border-[#0B4EA2] bg-sky-50 text-[#0B4EA2]'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold leading-tight">{ps.title}</div>
                    <div className="text-[10px] opacity-80">{ps.sub}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Numbering Config */}
          <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800">Penomoran Surat</span>
              <div className="flex items-center gap-3 text-xs">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={form.numbering_mode === 'auto'}
                    onChange={() => setForm({ ...form, numbering_mode: 'auto' })}
                  />
                  Otomatis
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={form.numbering_mode === 'manual'}
                    onChange={() => setForm({ ...form, numbering_mode: 'manual' })}
                  />
                  Manual
                </label>
              </div>
            </div>

            {form.numbering_mode === 'auto' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Kode Surat</label>
                  <input
                    type="text"
                    value={form.letter_code}
                    onChange={(e) => setForm({ ...form, letter_code: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">Nomor Berikutnya / Terpakai</label>
                  <div className="px-2.5 py-1.5 text-xs font-mono font-semibold bg-white border border-slate-300 rounded text-slate-800 break-all">
                    {form.letter_number || nextAutoPreview}
                  </div>
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">Nomor Surat Manual</label>
                <input
                  type="text"
                  value={form.letter_number}
                  onChange={(e) => setForm({ ...form, letter_number: e.target.value })}
                  placeholder="Contoh: 203/PK.01.01"
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white font-mono"
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label htmlFor="compose-subject" className="block text-xs font-semibold text-slate-700 mb-1">
                Perihal / Judul Surat
              </label>
              <input
                id="compose-subject"
                type="text"
                required
                value={form.subject}
                onChange={(e) => setForm({ ...form, subject: e.target.value })}
                placeholder="Contoh: SURAT KETERANGAN AKTIF SEKOLAH"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="compose-date" className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Surat
              </label>
              <input
                id="compose-date"
                type="date"
                value={form.letter_date}
                onChange={(e) => setForm({ ...form, letter_date: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {form.layout_style === 'official_memo' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sifat Surat</label>
                <input
                  type="text"
                  value={form.nature}
                  onChange={(e) => setForm({ ...form, nature: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lampiran</label>
                <input
                  type="text"
                  value={form.attachment_text}
                  onChange={(e) => setForm({ ...form, attachment_text: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tujuan Surat (Kepada Yth.)</label>
                <input
                  type="text"
                  value={form.recipient_name}
                  onChange={(e) => setForm({ ...form, recipient_name: e.target.value })}
                  placeholder="Orang Tua / Wali Murid"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Tujuan</label>
                <input
                  type="text"
                  value={form.recipient_address}
                  onChange={(e) => setForm({ ...form, recipient_address: e.target.value })}
                  placeholder="Di Tempat"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Salam / Kalimat Pembuka</label>
            <input
              type="text"
              value={form.opening_salutation}
              onChange={(e) => setForm({ ...form, opening_salutation: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          {/* Rich Text Editor + Auto-fill student button */}
          <div>
            <div className="flex items-center justify-between mb-1 gap-2">
              <label className="block text-xs font-semibold text-slate-700">Isi Surat</label>
              <button
                type="button"
                onClick={() => openStudentPicker('single_body')}
                className="px-2.5 py-1 text-[11px] font-semibold bg-sky-50 hover:bg-sky-100 text-[#0B4EA2] border border-sky-200 rounded-md flex items-center gap-1 cursor-pointer"
              >
                <Users className="w-3 h-3" />
                Isi Data Siswa Otomatis
              </button>
            </div>
            <div className="border border-slate-300 rounded-lg overflow-hidden">
              <div className="flex flex-wrap items-center gap-1 p-1.5 bg-slate-50 border-b border-slate-200">
                <button type="button" title="Tebal" onClick={() => execFormat('bold')} className="p-1.5 hover:bg-slate-200 rounded cursor-pointer"><Bold className="w-3.5 h-3.5" /></button>
                <button type="button" title="Miring" onClick={() => execFormat('italic')} className="p-1.5 hover:bg-slate-200 rounded cursor-pointer"><Italic className="w-3.5 h-3.5" /></button>
                <button type="button" title="Garis Bawah" onClick={() => execFormat('underline')} className="p-1.5 hover:bg-slate-200 rounded cursor-pointer"><Underline className="w-3.5 h-3.5" /></button>
                <span className="w-px h-4 bg-slate-300 mx-1" />
                <button type="button" title="Rata Kiri" onClick={() => execFormat('justifyLeft')} className="p-1.5 hover:bg-slate-200 rounded cursor-pointer"><AlignLeft className="w-3.5 h-3.5" /></button>
                <button type="button" title="Rata Tengah" onClick={() => execFormat('justifyCenter')} className="p-1.5 hover:bg-slate-200 rounded cursor-pointer"><AlignCenter className="w-3.5 h-3.5" /></button>
                <button type="button" title="Rata Kanan" onClick={() => execFormat('justifyRight')} className="p-1.5 hover:bg-slate-200 rounded cursor-pointer"><AlignRight className="w-3.5 h-3.5" /></button>
                <button type="button" title="Rata Kanan-Kiri" onClick={() => execFormat('justifyFull')} className="p-1.5 hover:bg-slate-200 rounded cursor-pointer"><AlignJustify className="w-3.5 h-3.5" /></button>
                <span className="w-px h-4 bg-slate-300 mx-1" />
                <button type="button" title="Daftar Bernomor" onClick={() => execFormat('insertOrderedList')} className="p-1.5 hover:bg-slate-200 rounded cursor-pointer"><ListOrdered className="w-3.5 h-3.5" /></button>
                <button type="button" title="Daftar Berpoin" onClick={() => execFormat('insertUnorderedList')} className="p-1.5 hover:bg-slate-200 rounded cursor-pointer"><List className="w-3.5 h-3.5" /></button>
              </div>
              <div
                ref={editorRef}
                contentEditable
                suppressContentEditableWarning
                onInput={(e) => setForm({ ...form, body_html: (e.target as HTMLDivElement).innerHTML })}
                className="min-h-[160px] p-3 text-sm focus:outline-none bg-white [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5"
              />
            </div>
          </div>

          {/* Embedded Table Config & Editor (5 - 40 rows) */}
          <div className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/70 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tableData.enabled}
                  onChange={(e) =>
                    setTableData((prev) => ({
                      ...prev,
                      enabled: e.target.checked,
                      rows: normalizeRows(prev.rows, prev.columns, prev.rowCount),
                    }))
                  }
                />
                <Table2 className="w-4 h-4 text-[#0B4EA2]" />
                Sertakan Tabel di Dalam Surat (5–40 Baris)
              </label>

              {tableData.enabled && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openStudentPicker('table_multi')}
                    className="px-2.5 py-1 text-[11px] font-semibold bg-[#0B4EA2] hover:bg-[#083D82] text-white rounded-md flex items-center gap-1 cursor-pointer"
                  >
                    <Users className="w-3 h-3" />
                    Ambil Siswa
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingColumns((v) => !v)}
                    className="px-2 py-1 text-[11px] font-semibold bg-white border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer"
                  >
                    {editingColumns ? 'Tutup Kolom' : 'Atur Kolom'}
                  </button>
                </div>
              )}
            </div>

            {tableData.enabled && (
              <div className="space-y-3">
                {/* Row Count Custom 5-40 Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                  <span className="text-xs font-semibold text-slate-700">Jumlah Baris Tabel (5–40)</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Kurangi baris tabel"
                      disabled={tableData.rowCount <= 5}
                      onClick={() => handleRowCountChange(tableData.rowCount - 1)}
                      className="p-1.5 border border-slate-300 rounded bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="number"
                      aria-label="Jumlah baris tabel"
                      min={5}
                      max={40}
                      value={tableData.rowCount}
                      onChange={(e) => handleRowCountChange(Number(e.target.value))}
                      className="w-16 px-2 py-1 text-xs font-mono font-bold text-center border border-slate-300 rounded"
                    />
                    <button
                      type="button"
                      aria-label="Tambah baris tabel"
                      disabled={tableData.rowCount >= 40}
                      onClick={() => handleRowCountChange(tableData.rowCount + 1)}
                      className="p-1.5 border border-slate-300 rounded bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Column Customization */}
                {editingColumns && (
                  <div className="bg-white border border-slate-200 rounded-lg p-2.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-700">Judul Kolom Tabel</span>
                      <button
                        type="button"
                        onClick={handleAddColumn}
                        className="px-2 py-0.5 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                      >
                        + Tambah Kolom
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {tableData.columns.map((col, cIdx) => (
                        <div key={col.key} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={col.label}
                            onChange={(e) => handleColumnLabelChange(cIdx, e.target.value)}
                            className="flex-1 px-2 py-1 text-xs border border-slate-300 rounded"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveColumn(cIdx)}
                            title="Hapus kolom"
                            className="p-1 text-slate-500 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Compact Editable Grid */}
                <div className="max-h-64 overflow-auto border border-slate-300 rounded-lg bg-white">
                  <table className="w-full border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-100 z-10">
                      <tr>
                        <th className="border-b border-r border-slate-300 px-1.5 py-1.5 text-center w-8">No</th>
                        {tableData.columns.map((col) => (
                          <th key={col.key} className="border-b border-r border-slate-300 px-2 py-1.5 text-left min-w-[95px]">
                            {col.label}
                          </th>
                        ))}
                        <th className="border-b border-slate-300 px-1 py-1.5 text-center w-8" />
                      </tr>
                    </thead>
                    <tbody>
                      {tableData.rows.map((row, rIdx) => (
                        <tr key={rIdx} className="hover:bg-slate-50">
                          <td className="border-b border-r border-slate-200 px-1 py-1 text-center font-mono text-slate-500">
                            {rIdx + 1}
                          </td>
                          {tableData.columns.map((col) => (
                            <td key={col.key} className="border-b border-r border-slate-200 p-0.5">
                              <input
                                type="text"
                                value={row[col.key] || ''}
                                onChange={(e) => handleCellChange(rIdx, col.key, e.target.value)}
                                className="w-full px-1.5 py-1 text-xs focus:outline-none focus:bg-sky-50"
                              />
                            </td>
                          ))}
                          <td className="border-b border-slate-200 text-center">
                            <button
                              type="button"
                              disabled={tableData.rows.length <= 5}
                              onClick={() => handleDeleteRow(rIdx)}
                              title="Hapus baris"
                              className="p-1 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Kalimat Penutup</label>
            <textarea
              rows={2}
              value={form.closing_text}
              onChange={(e) => setForm({ ...form, closing_text: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Pejabat Penandatangan</label>
              <input
                type="text"
                value={form.signer_name}
                onChange={(e) => setForm({ ...form, signer_name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">NIP Penandatangan</label>
              <input
                type="text"
                value={form.signer_nip}
                onChange={(e) => setForm({ ...form, signer_nip: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Jabatan Penandatangan</label>
            <input
              type="text"
              value={form.signer_title}
              onChange={(e) => setForm({ ...form, signer_title: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tembusan (satu baris per pihak)</label>
            <textarea
              rows={2}
              value={form.cc_list}
              onChange={(e) => setForm({ ...form, cc_list: e.target.value })}
              placeholder="Opsional"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap gap-4 text-xs pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.include_digital_signature}
                onChange={(e) => setForm({ ...form, include_digital_signature: e.target.checked })}
              />
              Sertakan Tanda Tangan Digital
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.include_stamp}
                onChange={(e) => setForm({ ...form, include_stamp: e.target.checked })}
              />
              Sertakan Stempel Sekolah
            </label>
          </div>

          <div className="pt-2 border-t border-slate-200">
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              <Paperclip className="w-3.5 h-3.5 inline mr-1" />
              Lampiran Tambahan (Opsional)
            </label>
            <input
              type="file"
              onChange={(e) => setAttachmentFile(e.target.files?.[0] || null)}
              className="text-xs"
            />
            {attachments.length > 0 && (
              <div className="mt-2 space-y-1">
                {attachments.map((att) => (
                  <div key={att.id} className="text-xs text-[#0B4EA2]">{att.file_name}</div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Live Preview */}
        <div className="xl:col-span-7">
          <div className="no-print text-xs font-semibold text-slate-600 mb-2 flex flex-wrap items-center justify-between gap-2">
            <span>Pratinjau Dokumen {form.paper_size} (Sesuai Kop Surat Resmi)</span>
            <span className="font-mono text-slate-500">Kertas: {paperLabel}</span>
          </div>
          <div className="bg-slate-200/70 p-3 sm:p-5 rounded-xl overflow-x-auto print:bg-white print:p-0">
            <LetterheadPreview
              letter={{
                ...form,
                template_id: form.template_id ? Number(form.template_id) : null,
                table_data: tableData.enabled ? tableData : null,
                include_digital_signature: form.include_digital_signature ? 1 : 0,
                include_stamp: form.include_stamp ? 1 : 0,
                requires_approval: form.requires_approval ? 1 : 0,
              }}
              settings={settings}
              previewNumber={form.numbering_mode === 'auto' ? nextAutoPreview : form.letter_number}
            />
          </div>
        </div>
      </div>

      {/* Student Picker Modal */}
      {pickerMode && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm">
                  {pickerMode === 'single_body'
                    ? 'Pilih Siswa untuk Isi Surat Otomatis'
                    : 'Pilih Siswa untuk Dimasukkan ke Tabel Surat'}
                </h3>
                <p className="text-xs text-slate-500">
                  {pickerMode === 'single_body'
                    ? 'Klik nama siswa untuk mengisi placeholder [Nama Siswa], [NIS], [Kelas], dll.'
                    : 'Centang satu atau beberapa siswa lalu klik Masukkan ke Tabel (maks. 40 baris).'}
                </p>
              </div>
              <button type="button" onClick={() => setPickerMode(null)} className="p-1 text-slate-500 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-2 bg-slate-50">
              <div className="sm:col-span-2 relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pickerQuery}
                  onChange={(e) => setPickerQuery(e.target.value)}
                  placeholder="Cari nama siswa / NIS / NISN..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <select
                value={pickerClassFilter}
                onChange={(e) => setPickerClassFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Semua Kelas</option>
                {pickerClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    Kelas {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {pickerLoading ? (
                <div className="p-8 text-center text-xs text-slate-500">Memuat data siswa...</div>
              ) : pickerStudents.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">Tidak ada siswa yang sesuai filter.</div>
              ) : (
                pickerStudents.map((stu) => {
                  const checked = pickerSelectedIds.includes(stu.id);
                  if (pickerMode === 'single_body') {
                    return (
                      <button
                        key={stu.id}
                        type="button"
                        onClick={() => handleApplySingleStudentToBody(stu)}
                        className="w-full px-4 py-2.5 text-left hover:bg-sky-50 flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{stu.full_name}</div>
                          <div className="text-xs text-slate-500">
                            Kelas {stu.class_name || '-'} · NIS {stu.nis} {stu.nisn ? `· NISN ${stu.nisn}` : ''}
                          </div>
                        </div>
                        <span className="text-xs font-semibold text-[#0B4EA2]">Pilih</span>
                      </button>
                    );
                  }
                  return (
                    <label
                      key={stu.id}
                      className="px-4 py-2.5 hover:bg-slate-50 flex items-center gap-3 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setPickerSelectedIds((prev) => [...prev, stu.id]);
                          } else {
                            setPickerSelectedIds((prev) => prev.filter((id) => id !== stu.id));
                          }
                        }}
                      />
                      <div className="flex-1">
                        <div className="text-sm font-semibold text-slate-900">{stu.full_name}</div>
                        <div className="text-xs text-slate-500">
                          Kelas {stu.class_name || '-'} · NIS {stu.nis} {stu.nisn ? `· NISN ${stu.nisn}` : ''}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            {pickerMode === 'table_multi' && (
              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const allIds = pickerStudents.slice(0, 40).map((s) => s.id);
                    setPickerSelectedIds(allIds);
                  }}
                  className="text-xs font-semibold text-[#0B4EA2] hover:underline cursor-pointer"
                >
                  Pilih Semua yang Tampil ({Math.min(40, pickerStudents.length)})
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPickerMode(null)}
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyStudentsToTable}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-[#0B4EA2] text-white rounded-lg cursor-pointer"
                  >
                    Masukkan ke Tabel ({pickerSelectedIds.length})
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
