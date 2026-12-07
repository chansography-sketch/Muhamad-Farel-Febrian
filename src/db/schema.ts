import { relations } from 'drizzle-orm';
import {
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. roles
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 2. permissions
export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  module: text('module').notNull(),
  description: text('description'),
});

// 3. role_permissions
export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: integer('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: integer('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })],
);

// 4. users
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').unique(),
  username: text('username').notNull().unique(),
  fullName: text('full_name').notNull(),
  email: text('email'),
  nip: text('nip'),
  position: text('position'),
  passwordHash: text('password_hash'),
  roleId: integer('role_id')
    .notNull()
    .references(() => roles.id),
  assignedClassIds: text('assigned_class_ids').default('[]'),
  avatarPath: text('avatar_path'),
  isActive: integer('is_active').notNull().default(1),
  lastLoginAt: text('last_login_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 5. user_permissions
export const userPermissions = pgTable(
  'user_permissions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    permissionId: integer('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
    granted: integer('granted').notNull().default(1),
  },
  (t) => [uniqueIndex('idx_uq_user_permissions_user_perm').on(t.userId, t.permissionId)],
);

// 6. academic_years
export const academicYears = pgTable('academic_years', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  activeSemester: text('active_semester').notNull().default('Ganjil'),
  isActive: integer('is_active').notNull().default(0),
  startDate: text('start_date'),
  endDate: text('end_date'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 7. classes
export const classes = pgTable(
  'classes',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    gradeLevel: integer('grade_level').notNull(),
    academicYearId: integer('academic_year_id')
      .notNull()
      .references(() => academicYears.id, { onDelete: 'restrict' }),
    homeroomTeacher: text('homeroom_teacher'),
    homeroomNip: text('homeroom_nip'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_uq_classes_name_ay').on(t.name, t.academicYearId)],
);

// 8. students
export const students = pgTable(
  'students',
  {
    id: serial('id').primaryKey(),
    nis: text('nis').notNull().unique(),
    nisn: text('nisn').unique(),
    fullName: text('full_name').notNull(),
    gender: text('gender').notNull(),
    birthPlace: text('birth_place'),
    birthDate: text('birth_date'),
    classId: integer('class_id').references(() => classes.id, { onDelete: 'set null' }),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'set null' }),
    parentName: text('parent_name'),
    address: text('address'),
    parentPhone: text('parent_phone'),
    status: text('status').notNull().default('Aktif'),
    isDemo: integer('is_demo').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('idx_students_class').on(t.classId),
    index('idx_students_name').on(t.fullName),
  ],
);

// 9. student_class_history
export const studentClassHistory = pgTable('student_class_history', {
  id: serial('id').primaryKey(),
  studentId: integer('student_id')
    .notNull()
    .references(() => students.id, { onDelete: 'cascade' }),
  fromClassId: integer('from_class_id').references(() => classes.id, { onDelete: 'set null' }),
  toClassId: integer('to_class_id').references(() => classes.id, { onDelete: 'set null' }),
  academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'set null' }),
  actionType: text('action_type').notNull(),
  notes: text('notes'),
  changedBy: integer('changed_by').references(() => users.id, { onDelete: 'set null' }),
  changedAt: text('changed_at').notNull(),
});

// 10. archive_categories
export const archiveCategories = pgTable('archive_categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),
  createdAt: text('created_at').notNull(),
});

// 11. archives
export const archives = pgTable(
  'archives',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    documentNumber: text('document_number'),
    categoryId: integer('category_id').references(() => archiveCategories.id, { onDelete: 'set null' }),
    subcategory: text('subcategory'),
    documentDate: text('document_date'),
    description: text('description'),
    fileName: text('file_name').notNull(),
    storedPath: text('stored_path').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    uploadedBy: integer('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    uploadedByName: text('uploaded_by_name').notNull(),
    isDemo: integer('is_demo').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('idx_archives_cat').on(t.categoryId),
    index('idx_archives_date').on(t.documentDate),
  ],
);

// 12. archive_tags
export const archiveTags = pgTable('archive_tags', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
});

// 13. archive_tag_relations
export const archiveTagRelations = pgTable(
  'archive_tag_relations',
  {
    archiveId: integer('archive_id')
      .notNull()
      .references(() => archives.id, { onDelete: 'cascade' }),
    tagId: integer('tag_id')
      .notNull()
      .references(() => archiveTags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.archiveId, t.tagId] })],
);

// 14. incoming_letters
export const incomingLetters = pgTable(
  'incoming_letters',
  {
    id: serial('id').primaryKey(),
    agendaNumber: text('agenda_number').notNull().unique(),
    letterNumber: text('letter_number').notNull(),
    letterDate: text('letter_date').notNull(),
    receivedDate: text('received_date').notNull(),
    origin: text('origin').notNull(),
    sender: text('sender').notNull(),
    subject: text('subject').notNull(),
    category: text('category').notNull(),
    summary: text('summary'),
    recipient: text('recipient'),
    followUpNotes: text('follow_up_notes'),
    status: text('status').notNull().default('Baru diterima'),
    fileName: text('file_name'),
    storedPath: text('stored_path'),
    mimeType: text('mime_type'),
    fileSize: integer('file_size'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    isDemo: integer('is_demo').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('idx_incoming_received').on(t.receivedDate),
    index('idx_incoming_status').on(t.status),
  ],
);

// 15. incoming_letter_history
export const incomingLetterHistory = pgTable('incoming_letter_history', {
  id: serial('id').primaryKey(),
  incomingLetterId: integer('incoming_letter_id')
    .notNull()
    .references(() => incomingLetters.id, { onDelete: 'cascade' }),
  action: text('action').notNull(),
  oldStatus: text('old_status'),
  newStatus: text('new_status'),
  notes: text('notes'),
  changedBy: integer('changed_by').references(() => users.id, { onDelete: 'set null' }),
  changedByName: text('changed_by_name').notNull(),
  changedAt: text('changed_at').notNull(),
});

// 16. letter_templates
export const letterTemplates = pgTable('letter_templates', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  category: text('category').notNull().default('standard'),
  layoutStyle: text('layout_style').notNull().default('official_memo'),
  defaultPaperSize: text('default_paper_size').notNull().default('A4'),
  defaultNature: text('default_nature').default('Biasa'),
  defaultOpening: text('default_opening'),
  defaultBodyHtml: text('default_body_html').notNull(),
  defaultClosing: text('default_closing'),
  tableConfig: text('table_config'),
  requiresHeadmasterApproval: integer('requires_headmaster_approval').notNull().default(1),
  isActive: integer('is_active').notNull().default(1),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

// 17. letter_number_sequences
export const letterNumberSequences = pgTable(
  'letter_number_sequences',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull(),
    periodKey: text('period_key').notNull(),
    lastNumber: integer('last_number').notNull().default(0),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [uniqueIndex('idx_uq_letter_seq_code_period').on(t.code, t.periodKey)],
);

// 18. outgoing_letters
export const outgoingLetters = pgTable(
  'outgoing_letters',
  {
    id: serial('id').primaryKey(),
    letterType: text('letter_type').notNull(),
    templateId: integer('template_id').references(() => letterTemplates.id, { onDelete: 'set null' }),
    layoutStyle: text('layout_style').notNull().default('official_memo'),
    paperSize: text('paper_size').notNull().default('A4'),
    letterNumber: text('letter_number').unique(),
    numberingMode: text('numbering_mode').notNull().default('auto'),
    letterCode: text('letter_code').notNull().default('SDDK04'),
    nature: text('nature').default('Biasa'),
    attachmentText: text('attachment_text').default('-'),
    subject: text('subject').notNull(),
    letterDate: text('letter_date').notNull(),
    recipientName: text('recipient_name'),
    recipientAddress: text('recipient_address'),
    openingSalutation: text('opening_salutation'),
    bodyHtml: text('body_html').notNull(),
    tableData: text('table_data'),
    closingText: text('closing_text'),
    signerName: text('signer_name').notNull(),
    signerTitle: text('signer_title').notNull(),
    signerNip: text('signer_nip'),
    ccList: text('cc_list'),
    includeDigitalSignature: integer('include_digital_signature').notNull().default(0),
    includeStamp: integer('include_stamp').notNull().default(0),
    status: text('status').notNull().default('Draft'),
    requiresApproval: integer('requires_approval').notNull().default(1),
    approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: text('approved_at'),
    issuedAt: text('issued_at'),
    createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdByName: text('created_by_name').notNull(),
    isDemo: integer('is_demo').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('idx_outgoing_date').on(t.letterDate),
    index('idx_outgoing_status').on(t.status),
  ],
);

// 19. letter_attachments
export const letterAttachments = pgTable('letter_attachments', {
  id: serial('id').primaryKey(),
  outgoingLetterId: integer('outgoing_letter_id')
    .notNull()
    .references(() => outgoingLetters.id, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull(),
  storedPath: text('stored_path').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSize: integer('file_size').notNull(),
  uploadedBy: integer('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: text('created_at').notNull(),
});

// 20. attendance_sessions
export const attendanceSessions = pgTable(
  'attendance_sessions',
  {
    id: serial('id').primaryKey(),
    classId: integer('class_id')
      .notNull()
      .references(() => classes.id, { onDelete: 'cascade' }),
    academicYearId: integer('academic_year_id')
      .notNull()
      .references(() => academicYears.id, { onDelete: 'cascade' }),
    semester: text('semester').notNull(),
    sessionDate: text('session_date').notNull(),
    isHoliday: integer('is_holiday').notNull().default(0),
    notes: text('notes'),
    recordedBy: integer('recorded_by').references(() => users.id, { onDelete: 'set null' }),
    recordedByName: text('recorded_by_name'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_uq_att_session_class_ay_sem_date').on(t.classId, t.academicYearId, t.semester, t.sessionDate),
    index('idx_att_session_date').on(t.sessionDate),
  ],
);

// 21. attendance_records
export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: serial('id').primaryKey(),
    sessionId: integer('session_id')
      .notNull()
      .references(() => attendanceSessions.id, { onDelete: 'cascade' }),
    studentId: integer('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    note: text('note'),
    updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('idx_uq_att_record_session_student').on(t.sessionId, t.studentId),
    index('idx_att_records_student').on(t.studentId),
  ],
);

// 22. school_settings
export const schoolSettings = pgTable('school_settings', {
  settingKey: text('setting_key').primaryKey(),
  settingValue: text('setting_value').notNull(),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: text('updated_at').notNull(),
});

// 23. backups
export const backups = pgTable('backups', {
  id: serial('id').primaryKey(),
  fileName: text('file_name').notNull().unique(),
  storedPath: text('stored_path').notNull(),
  fileSize: integer('file_size').notNull(),
  checksumSha256: text('checksum_sha256').notNull(),
  backupType: text('backup_type').notNull().default('manual'),
  notes: text('notes'),
  createdBy: integer('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdByName: text('created_by_name').notNull(),
  createdAt: text('created_at').notNull(),
});

// 24. activity_logs
export const activityLogs = pgTable(
  'activity_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    userName: text('user_name').notNull(),
    roleName: text('role_name').notNull(),
    action: text('action').notNull(),
    module: text('module').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    details: text('details'),
    ipAddress: text('ip_address'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('idx_activity_created').on(t.createdAt),
    index('idx_activity_module').on(t.module),
  ],
);

// 25. stored_files (persists uploaded documents, school logos, attachments in Cloud SQL permanently)
export const storedFiles = pgTable('stored_files', {
  id: serial('id').primaryKey(),
  storageKey: text('storage_key').notNull().unique(),
  mimeType: text('mime_type').notNull(),
  originalName: text('original_name').notNull(),
  fileSize: integer('file_size').notNull(),
  dataBase64: text('data_base64').notNull(),
  createdAt: text('created_at').notNull(),
});

// Relations
export const rolesRelations = relations(roles, ({ many }) => ({
  users: many(users),
  rolePermissions: many(rolePermissions),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  role: one(roles, { fields: [users.roleId], references: [roles.id] }),
  userPermissions: many(userPermissions),
}));

export const classesRelations = relations(classes, ({ one, many }) => ({
  academicYear: one(academicYears, { fields: [classes.academicYearId], references: [academicYears.id] }),
  students: many(students),
}));

export const studentsRelations = relations(students, ({ one }) => ({
  classObj: one(classes, { fields: [students.classId], references: [classes.id] }),
  academicYear: one(academicYears, { fields: [students.academicYearId], references: [academicYears.id] }),
}));

export const attendanceSessionsRelations = relations(attendanceSessions, ({ many }) => ({
  records: many(attendanceRecords),
}));

export const attendanceRecordsRelations = relations(attendanceRecords, ({ one }) => ({
  session: one(attendanceSessions, { fields: [attendanceRecords.sessionId], references: [attendanceSessions.id] }),
  student: one(students, { fields: [attendanceRecords.studentId], references: [students.id] }),
}));
