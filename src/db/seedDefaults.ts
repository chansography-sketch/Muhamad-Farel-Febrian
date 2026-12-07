import { count, eq } from 'drizzle-orm';
import { db, safeDbQuery } from './index.ts';
import {
  academicYears,
  archiveCategories,
  classes,
  letterTemplates,
  permissions,
  rolePermissions,
  roles,
  schoolSettings,
} from './schema.ts';
import { getJakartaNowISO } from '../../server/utils/domain.ts';
import { ALL_NEW_LETTER_TEMPLATES } from './letterTemplatesSeed.ts';

let seededOnceInProcess = false;

export const DEFAULT_SCHOOL_SETTINGS: Record<string, string> = {
  school_name: 'SD NEGERI DURI KOSAMBI 04 PAGI',
  npsn: '20202080',
  jenjang: 'SD',
  status_sekolah: 'Negeri',
  kop_line1: 'PEMERINTAH PROVINSI DAERAH KHUSUS IBUKOTA JAKARTA',
  kop_line2: 'DINAS PENDIDIKAN',
  kop_line3: 'SD NEGERI DURI KOSAMBI 04 PG',
  kop_address_line1: 'Jalan Raya Duri Kosambi No.34 Rt. 010/02 Kel. Duri Kosambi',
  kop_address_line2: 'Kec. Cengkareng Jakarta Barat 11750',
  address: 'Jalan Raya Duri Kosambi No.34 Rt. 010/02 Kel. Duri Kosambi, Kec. Cengkareng, Jakarta Barat 11750',
  phone: '(021) 38764245',
  email: 'sekdasneg04@gmail.com',
  city_name: 'Jakarta',
  logo_path: '/assets/aistudio/WhatsApp_Image_2026-12-05_at_22.37.02__9__1d9cb566.jpeg',
  kop_logo_path: '/assets/logo-jaya-raya.jpg',
  kop_custom_image_path: '',
  kop_mode: 'template',
  kop_show_npsn: '0',
  kop_show_school_logo_right: '0',
  signature_image_path: '',
  stamp_image_path: '',
  signer_name: 'Sukaesih, S.Pd.',
  signer_nip: '197504081998032003',
  signer_nrk: '124940',
  signer_title: 'Kepala SD Negeri Duri Kosambi 04 Pg',
  letter_number_pattern: '[NOMOR]/[KODE]/[BULAN]/[TAHUN]',
  letter_default_code: 'SDDK04',
  letter_reset_period: 'yearly',
  timezone: 'Asia/Jakarta',
  date_format: 'DD MMMM YYYY',
  google_login_enabled: '1',
  google_allowed_domains: '',
  google_allowed_emails: '',
};

export async function ensureBaseSeeded(): Promise<void> {
  if (seededOnceInProcess) return;
  await safeDbQuery(async () => {
    const now = getJakartaNowISO();

    const [{ value: roleCount }] = await db.select({ value: count() }).from(roles);
    if (roleCount === 0) {
      await db
        .insert(roles)
        .values([
          {
            code: 'admin',
            name: 'Administrator',
            description: 'Akses penuh seluruh sistem, pengguna, backup, audit, dan pengaturan sekolah.',
            createdAt: now,
            updatedAt: now,
          },
          {
            code: 'guru',
            name: 'Guru',
            description: 'Mengelola absensi kelas yang ditugaskan, laporan kehadiran, data siswa, serta akses arsip yang diizinkan.',
            createdAt: now,
            updatedAt: now,
          },
          {
            code: 'staf',
            name: 'Staf Administrasi',
            description: 'Mengelola arsip digital, surat masuk, pembuatan surat keluar, serta data siswa.',
            createdAt: now,
            updatedAt: now,
          },
        ])
        .onConflictDoNothing();
    }

    const [{ value: permCount }] = await db.select({ value: count() }).from(permissions);
    if (permCount === 0) {
      const permsData = [
        { code: 'dashboard.view', name: 'Lihat Dashboard', module: 'Dashboard', description: 'Melihat ringkasan statistik dan grafik sekolah' },
        { code: 'archives.view', name: 'Lihat Arsip', module: 'Manajemen Arsip', description: 'Melihat dan mengunduh arsip' },
        { code: 'archives.manage', name: 'Kelola Arsip', module: 'Manajemen Arsip', description: 'Mengunggah dan mengubah arsip' },
        { code: 'archives.delete', name: 'Hapus Arsip', module: 'Manajemen Arsip', description: 'Menghapus arsip dokumen' },
        { code: 'incoming.view', name: 'Lihat Surat Masuk', module: 'Surat Masuk', description: 'Melihat daftar dan lampiran surat masuk' },
        { code: 'incoming.manage', name: 'Kelola Surat Masuk', module: 'Surat Masuk', description: 'Mencatat dan memperbarui surat masuk' },
        { code: 'incoming.delete', name: 'Hapus Surat Masuk', module: 'Surat Masuk', description: 'Menghapus surat masuk' },
        { code: 'outgoing.view', name: 'Lihat Surat Keluar', module: 'Surat Keluar', description: 'Melihat dan mengunduh surat keluar PDF' },
        { code: 'outgoing.create', name: 'Buat Surat Keluar', module: 'Surat Keluar', description: 'Membuat draft dan mengajukan surat keluar' },
        { code: 'outgoing.approve', name: 'Setujui & Terbitkan Surat', module: 'Surat Keluar', description: 'Menyetujui dan menerbitkan surat resmi kepala sekolah' },
        { code: 'outgoing.delete', name: 'Hapus Surat Keluar', module: 'Surat Keluar', description: 'Menghapus draft surat keluar' },
        { code: 'students.view', name: 'Lihat Data Siswa', module: 'Data Siswa', description: 'Melihat daftar siswa dan kelas' },
        { code: 'students.manage', name: 'Kelola Data Siswa', module: 'Data Siswa', description: 'Menambah, mengubah, impor, dan ekspor siswa' },
        { code: 'students.delete', name: 'Hapus / Nonaktifkan Siswa', module: 'Data Siswa', description: 'Menonaktifkan atau menghapus siswa' },
        { code: 'attendance.view', name: 'Lihat Absensi', module: 'Absensi', description: 'Melihat rekap dan laporan absensi' },
        { code: 'attendance.manage', name: 'Input & Ubah Absensi', module: 'Absensi', description: 'Mencatat dan mengubah absensi harian' },
        { code: 'users.manage', name: 'Kelola Pengguna & Hak Akses', module: 'Pengguna', description: 'Membuat akun, reset password, dan atur izin' },
        { code: 'backups.manage', name: 'Kelola Backup & Restore', module: 'Backup', description: 'Membuat dan memulihkan cadangan database & berkas' },
        { code: 'logs.view', name: 'Lihat Riwayat Aktivitas', module: 'Audit Log', description: 'Melihat catatan audit aktivitas pengguna' },
        { code: 'settings.manage', name: 'Kelola Pengaturan Sekolah', module: 'Pengaturan', description: 'Mengubah identitas sekolah, NPSN, kop surat, dan tahun ajaran' },
        { code: 'settings.npsn', name: 'Ubah NPSN Resmi', module: 'Pengaturan', description: 'Kewenangan khusus mengubah NPSN sekolah' },
      ];
      await db.insert(permissions).values(permsData).onConflictDoNothing();

      const allRoles = await db.select().from(roles);
      const allPerms = await db.select().from(permissions);
      const roleMap = new Map(allRoles.map((r) => [r.code, r.id]));
      const guruCodes = new Set(['dashboard.view', 'archives.view', 'students.view', 'attendance.view', 'attendance.manage', 'outgoing.view']);
      const stafCodes = new Set([
        'dashboard.view', 'archives.view', 'archives.manage',
        'incoming.view', 'incoming.manage', 'outgoing.view', 'outgoing.create',
        'students.view', 'students.manage', 'attendance.view',
      ]);

      const rpValues: Array<{ roleId: number; permissionId: number }> = [];
      for (const p of allPerms) {
        const adminId = roleMap.get('admin');
        const guruId = roleMap.get('guru');
        const stafId = roleMap.get('staf');
        if (adminId) rpValues.push({ roleId: adminId, permissionId: p.id });
        if (guruId && guruCodes.has(p.code)) rpValues.push({ roleId: guruId, permissionId: p.id });
        if (stafId && stafCodes.has(p.code)) rpValues.push({ roleId: stafId, permissionId: p.id });
      }
      if (rpValues.length > 0) {
        await db.insert(rolePermissions).values(rpValues).onConflictDoNothing();
      }
    }

    const [{ value: settingCount }] = await db.select({ value: count() }).from(schoolSettings);
    if (settingCount === 0) {
      await db
        .insert(schoolSettings)
        .values(
          Object.entries(DEFAULT_SCHOOL_SETTINGS).map(([k, v]) => ({
            settingKey: k,
            settingValue: v,
            updatedAt: now,
          })),
        )
        .onConflictDoNothing();
    }

    const [{ value: ayCount }] = await db.select({ value: count() }).from(academicYears);
    if (ayCount === 0) {
      await db
        .insert(academicYears)
        .values({
          name: '2025/2026',
          activeSemester: 'Genap',
          isActive: 0,
          startDate: '2025-07-14',
          endDate: '2026-06-20',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();

      const insertedAy = await db
        .insert(academicYears)
        .values({
          name: '2026/2027',
          activeSemester: 'Ganjil',
          isActive: 1,
          startDate: '2026-07-13',
          endDate: '2027-06-19',
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing()
        .returning();

      const activeAyId =
        insertedAy[0]?.id ??
        (await db.select({ id: academicYears.id }).from(academicYears).where(eq(academicYears.name, '2026/2027')))[0]?.id;

      if (activeAyId) {
        const clsVals: Array<{
          name: string;
          gradeLevel: number;
          academicYearId: number;
          homeroomTeacher: string;
          createdAt: string;
          updatedAt: string;
        }> = [];
        for (let g = 1; g <= 6; g++) {
          for (const sec of ['A', 'B']) {
            clsVals.push({
              name: `${g}${sec}`,
              gradeLevel: g,
              academicYearId: activeAyId,
              homeroomTeacher: `Wali Kelas ${g}${sec}`,
              createdAt: now,
              updatedAt: now,
            });
          }
        }
        await db.insert(classes).values(clsVals).onConflictDoNothing();
      }
    }

    const [{ value: catCount }] = await db.select({ value: count() }).from(archiveCategories);
    if (catCount === 0) {
      const cats = [
        ['Surat Keputusan (SK)', 'SK Kepala Sekolah, SK Pembagian Tugas, dan SK Panitia'],
        ['Surat Edaran', 'Surat edaran dinas maupun edaran internal sekolah'],
        ['Administrasi Guru', 'RPP, modul ajar, jadwal mengajar, dan perangkat guru'],
        ['Dokumen Siswa', 'Buku induk, mutasi siswa, dan berkas peserta didik'],
        ['Rapor & Evaluasi', 'Rekap nilai rapor dan hasil penilaian'],
        ['Kegiatan Sekolah', 'Proposal, laporan kegiatan, dan dokumentasi'],
        ['Data Inventaris', 'Daftar barang inventaris dan aset sekolah'],
        ['Dokumen Keuangan', 'Laporan BOS, RKAS, dan SPJ keuangan'],
        ['Kepegawaian', 'SKP, daftar hadir pegawai, dan berkas PTK'],
        ['Akreditasi', 'Instrumen dan dokumen pendukung akreditasi'],
        ['Berkas Lainnya', 'Dokumen administrasi umum lainnya'],
      ];
      await db
        .insert(archiveCategories)
        .values(cats.map(([name, description]) => ({ name, description, createdAt: now })))
        .onConflictDoNothing();
    }

    const existingTemplates = await db
      .select({ id: letterTemplates.id, code: letterTemplates.code })
      .from(letterTemplates);
    const existingCodeMap = new Map(existingTemplates.map((t) => [t.code, t.id]));

    for (const tpl of ALL_NEW_LETTER_TEMPLATES) {
      const tableConfigJson = tpl.tableConfig ? JSON.stringify(tpl.tableConfig) : null;
      if (!existingCodeMap.has(tpl.code)) {
        await db
          .insert(letterTemplates)
          .values({
            code: tpl.code,
            name: tpl.name,
            category: tpl.category,
            layoutStyle: tpl.layoutStyle,
            defaultPaperSize: tpl.defaultPaperSize,
            defaultNature: tpl.defaultNature,
            defaultOpening: tpl.defaultOpening,
            defaultBodyHtml: tpl.defaultBodyHtml,
            defaultClosing: tpl.defaultClosing,
            tableConfig: tableConfigJson,
            requiresHeadmasterApproval: tpl.requiresHeadmasterApproval,
            isActive: 1,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
      } else if (tpl.category === 'table') {
        await db
          .update(letterTemplates)
          .set({
            category: 'table',
            tableConfig: tableConfigJson,
            defaultPaperSize: tpl.defaultPaperSize,
          })
          .where(eq(letterTemplates.code, tpl.code));
      }
    }

    // Ensure format kosong exists if brand new database
    if (!existingCodeMap.has('FORMAT_KOSONG')) {
      await db
        .insert(letterTemplates)
        .values({
          code: 'FORMAT_KOSONG',
          name: 'Format Kosong / Lainnya',
          category: 'standard',
          layoutStyle: 'official_memo',
          defaultPaperSize: 'A4',
          defaultNature: 'Biasa',
          defaultOpening: 'Dengan hormat,',
          defaultBodyHtml: '<p>[Tuliskan isi surat resmi Anda di sini...]</p>',
          defaultClosing: 'Demikian surat ini kami sampaikan. Atas perhatiannya kami ucapkan terima kasih.',
          tableConfig: null,
          requiresHeadmasterApproval: 0,
          isActive: 1,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    }

    // Ensure new Google security settings keys exist even on migrated databases
    for (const key of ['google_login_enabled', 'google_allowed_domains', 'google_allowed_emails']) {
      await db
        .insert(schoolSettings)
        .values({
          settingKey: key,
          settingValue: DEFAULT_SCHOOL_SETTINGS[key],
          updatedAt: now,
        })
        .onConflictDoNothing();
    }

    seededOnceInProcess = true;
  }, 'Gagal menginisialisasi data dasar sekolah.');
}
