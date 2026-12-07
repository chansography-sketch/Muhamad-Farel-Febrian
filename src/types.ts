export type ModuleKey =
  | 'dashboard'
  | 'archives'
  | 'incoming-letters'
  | 'outgoing-letters'
  | 'compose-letter'
  | 'students'
  | 'attendance-daily'
  | 'attendance-reports'
  | 'global-search'
  | 'users'
  | 'backups'
  | 'activity-logs'
  | 'settings';

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  email: string | null;
  nip: string | null;
  position: string | null;
  roleId: number;
  roleCode: 'admin' | 'guru' | 'staf' | string;
  roleName: string;
  assignedClassIds: number[];
  avatarPath: string | null;
  permissions: string[];
}

export type SchoolSettings = Record<string, string>;

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface AcademicYear {
  id: number;
  name: string;
  active_semester: 'Ganjil' | 'Genap';
  is_active: number;
}

export interface SchoolClass {
  id: number;
  name: string;
  grade_level: number;
  academic_year_id: number;
  academic_year_name: string;
  homeroom_teacher: string | null;
  homeroom_nip?: string | null;
  student_count?: number;
}

export type PaperSizeOption = 'A4' | 'F4';

export interface LetterTableColumn {
  key: string;
  label: string;
  widthWeight?: number;
  studentField?:
    | 'full_name'
    | 'nis'
    | 'nisn'
    | 'class_name'
    | 'birth_info'
    | 'parent_name'
    | 'address'
    | 'gender';
}

export interface LetterTableConfig {
  defaultRowCount: number;
  columns: LetterTableColumn[];
}

export interface LetterTableData {
  enabled: boolean;
  rowCount: number;
  columns: LetterTableColumn[];
  rows: Array<Record<string, string>>;
}

export interface LetterTemplate {
  id: number;
  code: string;
  name: string;
  category?: 'standard' | 'table';
  layout_style: 'centered_title' | 'official_memo';
  default_paper_size?: PaperSizeOption;
  default_nature: string;
  default_opening: string;
  default_body_html: string;
  default_closing: string;
  table_config?: LetterTableConfig | null;
  requires_headmaster_approval: number;
}

export interface OutgoingLetter {
  id: number;
  letter_type: string;
  template_id: number | null;
  layout_style: 'centered_title' | 'official_memo';
  paper_size?: PaperSizeOption;
  letter_number: string | null;
  numbering_mode: 'auto' | 'manual';
  letter_code: string;
  nature: string | null;
  attachment_text: string | null;
  subject: string;
  letter_date: string;
  recipient_name: string | null;
  recipient_address: string | null;
  opening_salutation: string | null;
  body_html: string;
  table_data?: LetterTableData | null;
  closing_text: string | null;
  signer_name: string;
  signer_title: string;
  signer_nip: string | null;
  cc_list: string | null;
  include_digital_signature: number;
  include_stamp: number;
  status: string;
  requires_approval: number;
  created_by_name: string;
  created_at: string;
}

