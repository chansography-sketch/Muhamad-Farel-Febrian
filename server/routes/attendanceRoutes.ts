import { Router } from 'express';
import { and, asc, count, eq, gte, inArray, like, lte } from 'drizzle-orm';
import { db, safeDbQuery } from '../../src/db/index.ts';
import {
  academicYears,
  attendanceRecords,
  attendanceSessions,
  classes,
  students,
} from '../../src/db/schema.ts';
import { getClientIp, getSchoolSettingsMap, logActivity, requireAuth, requirePermission } from '../middleware/auth.ts';
import { buildAttendanceExcelBuffer } from '../services/excelService.ts';
import { generateMonthlyAttendancePdf } from '../services/pdfService.ts';
import {
  calculateAttendanceSummary,
  canAccessClass,
  formatIndonesianMonthYear,
  formatRomanClassName,
  getJakartaDateISO,
  getJakartaNowISO,
  resolveAllowedClassScope,
  type AttendanceStatus,
} from '../utils/domain.ts';

export const attendanceRouter = Router();

function checkGuruClassAccess(user: NonNullable<Express.Request['authUser']>, classId: number): boolean {
  return canAccessClass(user, classId);
}

attendanceRouter.get('/daily', requireAuth, requirePermission('attendance.view'), async (req, res) => {
  try {
    const classId = Number(req.query.class_id);
    const academicYearId = Number(req.query.academic_year_id);
    const semester = req.query.semester === 'Genap' ? 'Genap' : 'Ganjil';
    const sessionDate = String(req.query.date || getJakartaDateISO()).trim();

    if (!classId || !academicYearId) {
      res.status(400).json({ error: 'Kelas dan tahun ajaran wajib dipilih.' });
      return;
    }

    if (!checkGuruClassAccess(req.authUser!, classId)) {
      res.status(403).json({ error: 'Anda tidak memiliki akses ke absensi kelas ini.' });
      return;
    }

    const data = await safeDbQuery(async () => {
      const studentList = await db
        .select({
          id: students.id,
          nis: students.nis,
          nisn: students.nisn,
          full_name: students.fullName,
          gender: students.gender,
        })
        .from(students)
        .where(and(eq(students.classId, classId), eq(students.status, 'Aktif')))
        .orderBy(asc(students.fullName));

      const sessionRows = await db
        .select()
        .from(attendanceSessions)
        .where(
          and(
            eq(attendanceSessions.classId, classId),
            eq(attendanceSessions.academicYearId, academicYearId),
            eq(attendanceSessions.semester, semester),
            eq(attendanceSessions.sessionDate, sessionDate),
          ),
        )
        .limit(1);

      const session = sessionRows[0];
      const recordMap = new Map<number, { status: AttendanceStatus; note: string | null }>();

      if (session) {
        const records = await db
          .select({
            studentId: attendanceRecords.studentId,
            status: attendanceRecords.status,
            note: attendanceRecords.note,
          })
          .from(attendanceRecords)
          .where(eq(attendanceRecords.sessionId, session.id));
        for (const r of records) {
          recordMap.set(r.studentId, { status: r.status as AttendanceStatus, note: r.note });
        }
      }

      return {
        session: session
          ? {
              id: session.id,
              class_id: session.classId,
              academic_year_id: session.academicYearId,
              semester: session.semester,
              session_date: session.sessionDate,
              is_holiday: session.isHoliday,
              notes: session.notes,
              recorded_by_name: session.recordedByName,
              updated_at: session.updatedAt,
            }
          : null,
        is_saved: Boolean(session),
        students: studentList.map((s) => ({
          ...s,
          status: recordMap.get(s.id)?.status ?? null,
          note: recordMap.get(s.id)?.note ?? '',
        })),
      };
    }, 'Gagal memuat data absensi harian.');

    res.json(data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

attendanceRouter.post('/daily', requireAuth, requirePermission('attendance.manage'), async (req, res) => {
  try {
    const b = req.body ?? {};
    const classId = Number(b.class_id);
    const academicYearId = Number(b.academic_year_id);
    const semester = b.semester === 'Genap' ? 'Genap' : 'Ganjil';
    const sessionDate = String(b.session_date || getJakartaDateISO()).trim();
    const isHoliday = b.is_holiday ? 1 : 0;
    const notes = String(b.notes || '').trim();
    const records = Array.isArray(b.records) ? b.records : [];

    if (!classId || !academicYearId || !sessionDate) {
      res.status(400).json({ error: 'Kelas, tahun ajaran, dan tanggal absensi wajib diisi.' });
      return;
    }

    if (!checkGuruClassAccess(req.authUser!, classId)) {
      res.status(403).json({ error: 'Anda tidak ditugaskan untuk mengubah absensi kelas ini.' });
      return;
    }

    const now = getJakartaNowISO();
    const classRow = await safeDbQuery(async () => {
      const rows = await db.select({ name: classes.name }).from(classes).where(eq(classes.id, classId)).limit(1);
      return rows[0];
    }, 'Gagal memeriksa kelas.');

    const outcome = await safeDbQuery(async () => {
      return db.transaction(async (tx) => {
        const existingRows = await tx
          .select({ id: attendanceSessions.id })
          .from(attendanceSessions)
          .where(
            and(
              eq(attendanceSessions.classId, classId),
              eq(attendanceSessions.academicYearId, academicYearId),
              eq(attendanceSessions.semester, semester),
              eq(attendanceSessions.sessionDate, sessionDate),
            ),
          )
          .limit(1);

        let sessionId: number;
        const existed = Boolean(existingRows[0]);
        if (existingRows[0]) {
          sessionId = existingRows[0].id;
          await tx
            .update(attendanceSessions)
            .set({
              isHoliday,
              notes: notes || null,
              recordedBy: req.authUser!.id,
              recordedByName: req.authUser!.fullName,
              updatedAt: now,
            })
            .where(eq(attendanceSessions.id, sessionId));
        } else {
          const [ins] = await tx
            .insert(attendanceSessions)
            .values({
              classId,
              academicYearId,
              semester,
              sessionDate,
              isHoliday,
              notes: notes || null,
              recordedBy: req.authUser!.id,
              recordedByName: req.authUser!.fullName,
              createdAt: now,
              updatedAt: now,
            })
            .returning({ id: attendanceSessions.id });
          sessionId = ins.id;
        }

        if (isHoliday === 1) {
          await tx.delete(attendanceRecords).where(eq(attendanceRecords.sessionId, sessionId));
        } else {
          for (const rec of records) {
            const st = String(rec.status || '').toUpperCase();
            if (!['H', 'S', 'I', 'A'].includes(st)) continue;
            const studentId = Number(rec.student_id);
            const noteVal = rec.note ? String(rec.note).trim() : null;
            await tx
              .insert(attendanceRecords)
              .values({
                sessionId,
                studentId,
                status: st,
                note: noteVal,
                updatedBy: req.authUser!.id,
                updatedAt: now,
              })
              .onConflictDoUpdate({
                target: [attendanceRecords.sessionId, attendanceRecords.studentId],
                set: {
                  status: st,
                  note: noteVal,
                  updatedBy: req.authUser!.id,
                  updatedAt: now,
                },
              });
          }
        }
        return { sessionId, existed };
      });
    }, 'Gagal menyimpan data absensi.');

    await logActivity({
      user: req.authUser,
      action: `${outcome.existed ? 'Mengubah' : 'Menyimpan'} absensi kelas ${classRow?.name || classId} (${sessionDate})`,
      module: 'Absensi Siswa',
      entityType: 'attendance_session',
      entityId: outcome.sessionId,
      details: isHoliday ? 'Ditandai sebagai hari libur / tanpa KBM' : `${records.length} siswa tercatat`,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, session_id: outcome.sessionId, message: 'Data absensi berhasil disimpan.' });
  } catch (err) {
    res.status(500).json({ error: `Gagal menyimpan absensi: ${(err as Error).message}` });
  }
});

async function buildMonthlyReportData(params: {
  classId: number;
  academicYearId: number;
  semester: string;
  year: number;
  month: number;
}) {
  const daysInMonth = new Date(params.year, params.month, 0).getDate();
  const ymPrefix = `${params.year}-${String(params.month).padStart(2, '0')}`;

  return safeDbQuery(async () => {
    const [studentList, sessions, classRows, ayRows] = await Promise.all([
      db
        .select({
          id: students.id,
          nis: students.nis,
          full_name: students.fullName,
          gender: students.gender,
        })
        .from(students)
        .where(and(eq(students.classId, params.classId), eq(students.status, 'Aktif')))
        .orderBy(asc(students.fullName)),
      db
        .select({
          id: attendanceSessions.id,
          sessionDate: attendanceSessions.sessionDate,
          isHoliday: attendanceSessions.isHoliday,
          notes: attendanceSessions.notes,
        })
        .from(attendanceSessions)
        .where(
          and(
            eq(attendanceSessions.classId, params.classId),
            eq(attendanceSessions.academicYearId, params.academicYearId),
            eq(attendanceSessions.semester, params.semester),
            like(attendanceSessions.sessionDate, `${ymPrefix}%`),
          ),
        ),
      db
        .select({
          id: classes.id,
          name: classes.name,
          homeroomTeacher: classes.homeroomTeacher,
          homeroomNip: classes.homeroomNip,
        })
        .from(classes)
        .where(eq(classes.id, params.classId))
        .limit(1),
      db
        .select({ name: academicYears.name })
        .from(academicYears)
        .where(eq(academicYears.id, params.academicYearId))
        .limit(1),
    ]);

    const classRow = classRows[0];
    const ayRow = ayRows[0];

    const sessionDayMap = new Map<number, { id: number; isHoliday: boolean; notes: string | null }>();
    const holidays: Record<number, { is_holiday: boolean; notes: string | null }> = {};
    for (const s of sessions) {
      const day = Number(s.sessionDate.slice(8, 10));
      const isHol = s.isHoliday === 1;
      sessionDayMap.set(day, { id: s.id, isHoliday: isHol, notes: s.notes ?? null });
      if (isHol) {
        holidays[day] = { is_holiday: true, notes: s.notes ?? null };
      }
    }

    const sessionIds = sessions.map((s) => s.id);
    const recordLookup = new Map<string, AttendanceStatus>();
    if (sessionIds.length > 0) {
      const recs = await db
        .select({
          sessionId: attendanceRecords.sessionId,
          studentId: attendanceRecords.studentId,
          status: attendanceRecords.status,
        })
        .from(attendanceRecords)
        .where(inArray(attendanceRecords.sessionId, sessionIds));
      for (const r of recs) {
        recordLookup.set(`${r.sessionId}:${r.studentId}`, r.status as AttendanceStatus);
      }
    }

    const rows = studentList.map((stu) => {
      const dayMap: Record<number, AttendanceStatus | 'LIBUR' | null> = {};
      const statuses: Array<AttendanceStatus | null> = [];
      for (let d = 1; d <= daysInMonth; d++) {
        const ses = sessionDayMap.get(d);
        if (!ses) {
          dayMap[d] = null;
          statuses.push(null);
        } else if (ses.isHoliday) {
          dayMap[d] = 'LIBUR';
          statuses.push(null);
        } else {
          const st = recordLookup.get(`${ses.id}:${stu.id}`) ?? null;
          dayMap[d] = st;
          statuses.push(st);
        }
      }
      const summary = calculateAttendanceSummary(statuses);
      return {
        student_id: stu.id,
        nis: stu.nis,
        full_name: stu.full_name,
        gender: stu.gender,
        dayMap,
        ...summary,
      };
    });

    const classTotals = calculateAttendanceSummary(
      rows.flatMap((r) =>
        Object.values(r.dayMap).filter((v): v is AttendanceStatus => v === 'H' || v === 'S' || v === 'I' || v === 'A'),
      ),
    );

    return {
      daysInMonth,
      year: params.year,
      month: params.month,
      academicYearName: ayRow?.name || '2026/2027',
      semester: params.semester,
      classInfo: classRow
        ? {
            id: classRow.id,
            name: classRow.name,
            roman_name: formatRomanClassName(classRow.name),
            homeroom_teacher: classRow.homeroomTeacher,
            homeroom_nip: classRow.homeroomNip,
          }
        : null,
      holidays,
      rows,
      classTotals,
    };
  }, 'Gagal memuat daftar hadir bulanan.');
}

attendanceRouter.get('/monthly', requireAuth, requirePermission('attendance.view'), async (req, res) => {
  try {
    const classId = Number(req.query.class_id);
    const academicYearId = Number(req.query.academic_year_id);
    const semester = req.query.semester === 'Genap' ? 'Genap' : 'Ganjil';
    const year = Number(req.query.year || 2026);
    const month = Number(req.query.month || 12);

    if (!classId || !academicYearId) {
      res.status(400).json({ error: 'Kelas dan tahun ajaran wajib dipilih.' });
      return;
    }

    if (!checkGuruClassAccess(req.authUser!, classId)) {
      res.status(403).json({ error: 'Anda tidak memiliki akses untuk melihat daftar hadir kelas ini.' });
      return;
    }

    const report = await buildMonthlyReportData({ classId, academicYearId, semester, year, month });
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

attendanceRouter.post('/monthly', requireAuth, requirePermission('attendance.manage'), async (req, res) => {
  try {
    const b = req.body ?? {};
    const classId = Number(b.class_id);
    const academicYearId = Number(b.academic_year_id);
    const semester = b.semester === 'Genap' ? 'Genap' : 'Ganjil';
    const year = Number(b.year);
    const month = Number(b.month);
    const days = Array.isArray(b.days) ? b.days : [];

    if (!classId || !academicYearId || !year || !month || month < 1 || month > 12) {
      res.status(400).json({ error: 'Kelas, tahun ajaran, bulan, dan tahun wajib valid.' });
      return;
    }

    if (!checkGuruClassAccess(req.authUser!, classId)) {
      res.status(403).json({ error: 'Anda tidak ditugaskan untuk mengubah absensi kelas ini.' });
      return;
    }

    const now = getJakartaNowISO();
    const daysInMonth = new Date(year, month, 0).getDate();
    const classRow = await safeDbQuery(async () => {
      const rows = await db.select({ name: classes.name }).from(classes).where(eq(classes.id, classId)).limit(1);
      return rows[0];
    }, 'Gagal memeriksa kelas.');

    const savedDayCount = await safeDbQuery(async () => {
      return db.transaction(async (tx) => {
        if (b.homeroom_teacher !== undefined || b.homeroom_nip !== undefined) {
          const cleanTeacher = String(b.homeroom_teacher ?? '').trim() || null;
          const cleanNip = String(b.homeroom_nip ?? '').trim() || null;
          await tx
            .update(classes)
            .set({ homeroomTeacher: cleanTeacher, homeroomNip: cleanNip, updatedAt: now })
            .where(eq(classes.id, classId));
        }

        let countDays = 0;

        for (const dayEntry of days) {
          const d = Number(dayEntry?.day);
          if (!Number.isInteger(d) || d < 1 || d > daysInMonth) continue;

          const sessionDate = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const isHoliday = Boolean(dayEntry?.is_holiday);
          const records = Array.isArray(dayEntry?.records) ? dayEntry.records : [];
          const activeMarks = records.filter((r: { status?: unknown }) =>
            ['H', 'S', 'I', 'A'].includes(String(r?.status || '').toUpperCase()),
          );

          const existingRows = await tx
            .select({ id: attendanceSessions.id })
            .from(attendanceSessions)
            .where(
              and(
                eq(attendanceSessions.classId, classId),
                eq(attendanceSessions.academicYearId, academicYearId),
                eq(attendanceSessions.semester, semester),
                eq(attendanceSessions.sessionDate, sessionDate),
              ),
            )
            .limit(1);
          const existing = existingRows[0];

          if (!isHoliday && activeMarks.length === 0) {
            if (existing) {
              await tx.delete(attendanceRecords).where(eq(attendanceRecords.sessionId, existing.id));
              await tx.delete(attendanceSessions).where(eq(attendanceSessions.id, existing.id));
            }
            continue;
          }

          let sessionId: number;
          if (existing) {
            sessionId = existing.id;
            await tx
              .update(attendanceSessions)
              .set({
                isHoliday: isHoliday ? 1 : 0,
                notes: null,
                recordedBy: req.authUser!.id,
                recordedByName: req.authUser!.fullName,
                updatedAt: now,
              })
              .where(eq(attendanceSessions.id, sessionId));
          } else {
            const [ins] = await tx
              .insert(attendanceSessions)
              .values({
                classId,
                academicYearId,
                semester,
                sessionDate,
                isHoliday: isHoliday ? 1 : 0,
                notes: null,
                recordedBy: req.authUser!.id,
                recordedByName: req.authUser!.fullName,
                createdAt: now,
                updatedAt: now,
              })
              .returning({ id: attendanceSessions.id });
            sessionId = ins.id;
          }

          if (isHoliday) {
            await tx.delete(attendanceRecords).where(eq(attendanceRecords.sessionId, sessionId));
          } else {
            const validRows: Array<{
              sessionId: number;
              studentId: number;
              status: string;
              note: string | null;
              updatedBy: number;
              updatedAt: string;
            }> = [];
            const clearedStudentIds: number[] = [];

            for (const rec of records) {
              const studentId = Number(rec?.student_id);
              if (!studentId) continue;
              const st = String(rec?.status || '').toUpperCase();
              if (st === 'H' || st === 'S' || st === 'I' || st === 'A') {
                validRows.push({
                  sessionId,
                  studentId,
                  status: st,
                  note: null,
                  updatedBy: req.authUser!.id,
                  updatedAt: now,
                });
              } else {
                clearedStudentIds.push(studentId);
              }
            }

            for (const row of validRows) {
              await tx
                .insert(attendanceRecords)
                .values(row)
                .onConflictDoUpdate({
                  target: [attendanceRecords.sessionId, attendanceRecords.studentId],
                  set: {
                    status: row.status,
                    updatedBy: row.updatedBy,
                    updatedAt: row.updatedAt,
                  },
                });
            }

            if (clearedStudentIds.length > 0) {
              await tx
                .delete(attendanceRecords)
                .where(
                  and(
                    eq(attendanceRecords.sessionId, sessionId),
                    inArray(attendanceRecords.studentId, clearedStudentIds),
                  ),
                );
            }
          }
          countDays++;
        }

        return countDays;
      });
    }, 'Gagal menyimpan daftar hadir bulanan.');

    const monthYearLabel = formatIndonesianMonthYear(year, month);
    await logActivity({
      user: req.authUser,
      action: `Menyimpan daftar hadir bulanan kelas ${classRow?.name || classId} (${monthYearLabel})`,
      module: 'Absensi Siswa',
      entityType: 'attendance_monthly',
      entityId: classId,
      details: `${savedDayCount} hari aktif diperbarui`,
      ipAddress: getClientIp(req),
    });

    res.json({ ok: true, savedDayCount, message: `Daftar hadir bulanan ${monthYearLabel} berhasil disimpan.` });
  } catch (err) {
    res.status(500).json({ error: `Gagal menyimpan daftar hadir bulanan: ${(err as Error).message}` });
  }
});

attendanceRouter.get('/summary-classes', requireAuth, requirePermission('attendance.view'), async (req, res) => {
  try {
    const academicYearId = Number(req.query.academic_year_id);
    const semester = req.query.semester === 'Genap' ? 'Genap' : 'Ganjil';
    const year = Number(req.query.year || 2026);
    const month = Number(req.query.month || 12);
    const ymPrefix = `${year}-${String(month).padStart(2, '0')}`;
    const scope = resolveAllowedClassScope(req.authUser!);

    if (scope.restricted && scope.allowedClassIds.length === 0) {
      res.json({ summaries: [] });
      return;
    }

    const summaries = await safeDbQuery(async () => {
      const classList = await db
        .select({ id: classes.id, name: classes.name })
        .from(classes)
        .where(
          scope.restricted
            ? and(eq(classes.academicYearId, academicYearId), inArray(classes.id, scope.allowedClassIds))
            : eq(classes.academicYearId, academicYearId),
        )
        .orderBy(asc(classes.gradeLevel), asc(classes.name));

      const stuCounts = await db
        .select({ classId: students.classId, cnt: count() })
        .from(students)
        .where(eq(students.status, 'Aktif'))
        .groupBy(students.classId);
      const stuCountMap = new Map<number, number>();
      for (const s of stuCounts) {
        if (s.classId !== null) stuCountMap.set(s.classId, s.cnt);
      }

      const recs = await db
        .select({
          classId: attendanceSessions.classId,
          status: attendanceRecords.status,
        })
        .from(attendanceRecords)
        .innerJoin(attendanceSessions, eq(attendanceSessions.id, attendanceRecords.sessionId))
        .where(
          and(
            eq(attendanceSessions.academicYearId, academicYearId),
            eq(attendanceSessions.semester, semester),
            like(attendanceSessions.sessionDate, `${ymPrefix}%`),
            eq(attendanceSessions.isHoliday, 0),
          ),
        );

      const recMap = new Map<number, AttendanceStatus[]>();
      for (const r of recs) {
        const list = recMap.get(r.classId) || [];
        list.push(r.status as AttendanceStatus);
        recMap.set(r.classId, list);
      }

      return classList.map((cls) => {
        const sum = calculateAttendanceSummary(recMap.get(cls.id) || []);
        return {
          class_id: cls.id,
          class_name: cls.name,
          student_count: stuCountMap.get(cls.id) || 0,
          ...sum,
        };
      });
    }, 'Gagal memuat ringkasan absensi per kelas.');

    res.json({ summaries });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

function enumerateIsoDates(startISO: string, endISO: string): string[] {
  const out: string[] = [];
  const start = new Date(`${startISO}T00:00:00Z`);
  const end = new Date(`${endISO}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return out;
  const cur = new Date(start);
  let guard = 0;
  while (cur <= end && guard < 62) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
    guard++;
  }
  return out;
}

function getMondayToSundayWeek(anchorISO: string): { startISO: string; endISO: string } {
  const d = new Date(`${anchorISO}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) {
    const today = getJakartaDateISO();
    return { startISO: today, endISO: today };
  }
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const diffToMon = day === 0 ? -6 : 1 - day;
  const mon = new Date(d);
  mon.setUTCDate(d.getUTCDate() + diffToMon);
  const sun = new Date(mon);
  sun.setUTCDate(mon.getUTCDate() + 6);
  return { startISO: mon.toISOString().slice(0, 10), endISO: sun.toISOString().slice(0, 10) };
}

attendanceRouter.get('/export-excel', requireAuth, requirePermission('attendance.view'), async (req, res) => {
  try {
    const mode = String(req.query.mode || 'monthly') as
      | 'daily'
      | 'weekly'
      | 'monthly'
      | 'custom_range'
      | 'per_student'
      | 'per_class'
      | 'all_classes';
    let classId = Number(req.query.class_id || 0);
    const academicYearId = Number(req.query.academic_year_id || 0);
    const semester = req.query.semester === 'Genap' ? 'Genap' : 'Ganjil';
    const dateISO = String(req.query.date || getJakartaDateISO()).trim();
    const year = Number(req.query.year || 2026);
    const month = Number(req.query.month || 12);

    const scope = resolveAllowedClassScope(req.authUser!);
    if (scope.restricted && scope.allowedClassIds.length === 0) {
      res.status(403).json({ error: 'Akun Guru Anda belum ditugaskan ke kelas mana pun.' });
      return;
    }

    if (mode !== 'all_classes') {
      if (!classId && scope.restricted) {
        classId = scope.allowedClassIds[0];
      }
      if (!classId) {
        res.status(400).json({ error: 'Kelas wajib dipilih untuk mengekspor absensi.' });
        return;
      }
      if (!checkGuruClassAccess(req.authUser!, classId)) {
        res.status(403).json({ error: 'Anda tidak memiliki akses untuk mengekspor absensi kelas ini.' });
        return;
      }
    }

    const settings = await getSchoolSettingsMap();
    const { ayName, className } = await safeDbQuery(async () => {
      const [ayRows, clsRows] = await Promise.all([
        academicYearId
          ? db.select({ name: academicYears.name }).from(academicYears).where(eq(academicYears.id, academicYearId)).limit(1)
          : Promise.resolve([]),
        classId
          ? db.select({ name: classes.name }).from(classes).where(eq(classes.id, classId)).limit(1)
          : Promise.resolve([]),
      ]);
      return {
        ayName: ayRows[0]?.name || '-',
        className: mode === 'all_classes' ? (scope.restricted ? 'Kelas Saya' : 'Semua Kelas') : clsRows[0]?.name || '-',
      };
    }, 'Gagal memuat metadata ekspor absensi.');

    let buffer: Buffer;

    if (mode === 'daily') {
      const dailyData = await safeDbQuery(async () => {
        const studentList = await db
          .select({ id: students.id, nis: students.nis, full_name: students.fullName })
          .from(students)
          .where(and(eq(students.classId, classId), eq(students.status, 'Aktif')))
          .orderBy(asc(students.fullName));

        const sesRows = await db
          .select({ id: attendanceSessions.id, isHoliday: attendanceSessions.isHoliday })
          .from(attendanceSessions)
          .where(
            and(
              eq(attendanceSessions.classId, classId),
              eq(attendanceSessions.academicYearId, academicYearId),
              eq(attendanceSessions.semester, semester),
              eq(attendanceSessions.sessionDate, dateISO),
            ),
          )
          .limit(1);

        const recMap = new Map<number, { status: string; note: string | null }>();
        if (sesRows[0] && sesRows[0].isHoliday === 0) {
          const recs = await db
            .select({ studentId: attendanceRecords.studentId, status: attendanceRecords.status, note: attendanceRecords.note })
            .from(attendanceRecords)
            .where(eq(attendanceRecords.sessionId, sesRows[0].id));
          for (const r of recs) recMap.set(r.studentId, { status: r.status, note: r.note });
        }
        return { studentList, recMap };
      }, 'Gagal memuat absensi harian untuk ekspor.');

      buffer = await buildAttendanceExcelBuffer({
        mode: 'daily',
        settings,
        className,
        academicYearName: ayName,
        semester,
        dateISO,
        rows: dailyData.studentList.map((s) => ({
          nis: s.nis,
          full_name: s.full_name,
          class_name: className,
          dailyStatus: dailyData.recMap.get(s.id)?.status || '-',
          dailyNote: dailyData.recMap.get(s.id)?.note || '',
        })),
      });
    } else if (mode === 'weekly' || mode === 'custom_range') {
      let startISO = String(req.query.start_date || '').trim();
      let endISO = String(req.query.end_date || '').trim();
      if (mode === 'weekly' && (!startISO || !endISO)) {
        const week = getMondayToSundayWeek(dateISO);
        startISO = week.startISO;
        endISO = week.endISO;
      }
      if (!startISO || !endISO) {
        res.status(400).json({ error: 'Tanggal mulai dan tanggal akhir wajib diisi.' });
        return;
      }
      const dateColumns = enumerateIsoDates(startISO, endISO);
      if (dateColumns.length === 0) {
        res.status(400).json({ error: 'Rentang tanggal tidak valid (tanggal akhir harus >= tanggal mulai).' });
        return;
      }

      const rangeData = await safeDbQuery(async () => {
        const studentList = await db
          .select({ id: students.id, nis: students.nis, full_name: students.fullName })
          .from(students)
          .where(and(eq(students.classId, classId), eq(students.status, 'Aktif')))
          .orderBy(asc(students.fullName));

        const sessions = await db
          .select({
            id: attendanceSessions.id,
            sessionDate: attendanceSessions.sessionDate,
            isHoliday: attendanceSessions.isHoliday,
          })
          .from(attendanceSessions)
          .where(
            and(
              eq(attendanceSessions.classId, classId),
              eq(attendanceSessions.academicYearId, academicYearId),
              eq(attendanceSessions.semester, semester),
              gte(attendanceSessions.sessionDate, dateColumns[0]),
              lte(attendanceSessions.sessionDate, dateColumns[dateColumns.length - 1]),
            ),
          );

        const sesByDate = new Map<string, { id: number; isHoliday: boolean }>();
        for (const s of sessions) sesByDate.set(s.sessionDate, { id: s.id, isHoliday: s.isHoliday === 1 });

        const sesIds = sessions.map((s) => s.id);
        const recLookup = new Map<string, AttendanceStatus>();
        if (sesIds.length > 0) {
          const recs = await db
            .select({
              sessionId: attendanceRecords.sessionId,
              studentId: attendanceRecords.studentId,
              status: attendanceRecords.status,
            })
            .from(attendanceRecords)
            .where(inArray(attendanceRecords.sessionId, sesIds));
          for (const r of recs) recLookup.set(`${r.sessionId}:${r.studentId}`, r.status as AttendanceStatus);
        }

        return studentList.map((stu) => {
          const dateMap: Record<string, AttendanceStatus | 'LIBUR' | null> = {};
          for (const dISO of dateColumns) {
            const ses = sesByDate.get(dISO);
            if (!ses) dateMap[dISO] = null;
            else if (ses.isHoliday) dateMap[dISO] = 'LIBUR';
            else dateMap[dISO] = recLookup.get(`${ses.id}:${stu.id}`) ?? null;
          }
          return {
            nis: stu.nis,
            full_name: stu.full_name,
            class_name: className,
            dateMap,
          };
        });
      }, 'Gagal memuat rekap absensi periode untuk ekspor.');

      buffer = await buildAttendanceExcelBuffer({
        mode,
        settings,
        className,
        academicYearName: ayName,
        semester,
        startDateISO: dateColumns[0],
        endDateISO: dateColumns[dateColumns.length - 1],
        dateColumns,
        rows: rangeData,
      });
    } else if (mode === 'all_classes' || mode === 'per_class') {
      const ymPrefix = `${year}-${String(month).padStart(2, '0')}`;
      const classSummaries = await safeDbQuery(async () => {
        const targetClasses =
          mode === 'per_class' && classId
            ? await db.select({ id: classes.id, name: classes.name }).from(classes).where(eq(classes.id, classId))
            : await db
                .select({ id: classes.id, name: classes.name })
                .from(classes)
                .where(
                  scope.restricted
                    ? and(eq(classes.academicYearId, academicYearId), inArray(classes.id, scope.allowedClassIds))
                    : eq(classes.academicYearId, academicYearId),
                )
                .orderBy(asc(classes.gradeLevel), asc(classes.name));

        const stuCounts = await db
          .select({ classId: students.classId, cnt: count() })
          .from(students)
          .where(eq(students.status, 'Aktif'))
          .groupBy(students.classId);
        const stuCountMap = new Map<number, number>();
        for (const s of stuCounts) if (s.classId !== null) stuCountMap.set(s.classId, s.cnt);

        const recs = await db
          .select({ classId: attendanceSessions.classId, status: attendanceRecords.status })
          .from(attendanceRecords)
          .innerJoin(attendanceSessions, eq(attendanceSessions.id, attendanceRecords.sessionId))
          .where(
            and(
              eq(attendanceSessions.academicYearId, academicYearId),
              eq(attendanceSessions.semester, semester),
              like(attendanceSessions.sessionDate, `${ymPrefix}%`),
              eq(attendanceSessions.isHoliday, 0),
            ),
          );
        const recMap = new Map<number, AttendanceStatus[]>();
        for (const r of recs) {
          const list = recMap.get(r.classId) || [];
          list.push(r.status as AttendanceStatus);
          recMap.set(r.classId, list);
        }

        return targetClasses.map((cls) => {
          const sum = calculateAttendanceSummary(recMap.get(cls.id) || []);
          return {
            class_name: cls.name,
            student_count: stuCountMap.get(cls.id) || 0,
            hadir: sum.hadir,
            sakit: sum.sakit,
            izin: sum.izin,
            alpha: sum.alpha,
            attendanceRate: sum.attendanceRate,
          };
        });
      }, 'Gagal memuat ringkasan absensi.');

      buffer = await buildAttendanceExcelBuffer({
        mode,
        settings,
        className,
        academicYearName: ayName,
        semester,
        year,
        month,
        rows: [],
        classSummaries,
      });
    } else {
      const report = await buildMonthlyReportData({ classId, academicYearId, semester, year, month });
      buffer = await buildAttendanceExcelBuffer({
        mode,
        settings,
        className,
        homeroomTeacher: report.classInfo?.homeroom_teacher,
        homeroomNip: report.classInfo?.homeroom_nip,
        academicYearName: ayName,
        semester,
        year,
        month,
        daysInMonth: report.daysInMonth,
        rows: report.rows,
      });
    }

    await logActivity({
      user: req.authUser,
      action: `Mengekspor laporan absensi Excel (${mode})`,
      module: 'Laporan Absensi',
      details: `Kelas: ${className}`,
      ipAddress: getClientIp(req),
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="daftar_hadir_${className}_${mode}_${year}_${month}.xlsx"`);
    res.send(buffer);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

attendanceRouter.get('/export-pdf', requireAuth, requirePermission('attendance.view'), async (req, res) => {
  try {
    const classId = Number(req.query.class_id || 0);
    const academicYearId = Number(req.query.academic_year_id || 0);
    const semester = req.query.semester === 'Genap' ? 'Genap' : 'Ganjil';
    const year = Number(req.query.year || 2026);
    const month = Number(req.query.month || 12);

    if (!classId || !academicYearId) {
      res.status(400).json({ error: 'Kelas dan tahun ajaran wajib dipilih.' });
      return;
    }

    if (!checkGuruClassAccess(req.authUser!, classId)) {
      res.status(403).json({ error: 'Anda tidak memiliki akses mengunduh daftar hadir kelas ini.' });
      return;
    }

    const settings = await getSchoolSettingsMap();
    const report = await buildMonthlyReportData({ classId, academicYearId, semester, year, month });
    const className = report.classInfo?.name || '-';

    const pdfBuffer = await generateMonthlyAttendancePdf(
      {
        academicYearName: report.academicYearName,
        className,
        homeroomTeacher: report.classInfo?.homeroom_teacher,
        homeroomNip: report.classInfo?.homeroom_nip,
        year,
        month,
        daysInMonth: report.daysInMonth,
        holidays: report.holidays,
        rows: report.rows,
      },
      settings,
    );

    await logActivity({
      user: req.authUser,
      action: `Mengunduh PDF Daftar Hadir Kelas ${className} (${formatIndonesianMonthYear(year, month)})`,
      module: 'Absensi Siswa',
      entityType: 'attendance_pdf',
      entityId: classId,
      ipAddress: getClientIp(req),
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Daftar_Hadir_Kelas_${className}_${year}_${String(month).padStart(2, '0')}.pdf"`,
    );
    res.send(pdfBuffer);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});
