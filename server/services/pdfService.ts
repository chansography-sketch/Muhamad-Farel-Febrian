import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import {
  formatIndonesianMonthYear,
  formatRomanClassName,
  formatTanggalIndonesia,
  resolveSafeStoragePath,
} from '../utils/domain.ts';
import { APP_ROOT, getStoredFileBuffer, UPLOADS_DIR } from '../utils/upload.ts';
import type { LetterTableData } from '../../src/types.ts';

export const PAPER_DIMENSIONS: Record<'A4' | 'F4', [number, number]> = {
  A4: [595.28, 841.89], // 21 x 29.7 cm
  F4: [609.45, 935.43], // 21.5 x 33 cm (Folio)
};

export interface OutgoingLetterPdfInput {
  id: number;
  letter_type: string;
  layout_style: 'centered_title' | 'official_memo' | string;
  paper_size?: 'A4' | 'F4' | string;
  letter_number: string | null;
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
}

async function resolveAssetBuffer(storedOrPublicPath: string | undefined): Promise<{ buffer: Buffer; isImage: boolean } | null> {
  if (!storedOrPublicPath) return null;
  const isImage = /\.(png|jpe?g)$/i.test(storedOrPublicPath);
  if (storedOrPublicPath.startsWith('/assets/')) {
    const p = path.join(APP_ROOT, 'public', storedOrPublicPath.slice(1));
    if (fs.existsSync(p)) {
      return { buffer: fs.readFileSync(p), isImage };
    }
    return null;
  }
  if (storedOrPublicPath.startsWith('uploads/')) {
    const file = await getStoredFileBuffer(storedOrPublicPath);
    if (file) {
      return { buffer: file.buffer, isImage: isImage || /^image\/(png|jpe?g)/i.test(file.mimeType) };
    }
    return null;
  }
  try {
    const file = await getStoredFileBuffer(storedOrPublicPath);
    if (file) {
      return { buffer: file.buffer, isImage: isImage || /^image\/(png|jpe?g)/i.test(file.mimeType) };
    }
    const p = resolveSafeStoragePath(UPLOADS_DIR, storedOrPublicPath);
    if (fs.existsSync(p)) {
      return { buffer: fs.readFileSync(p), isImage };
    }
  } catch {
    return null;
  }
  return null;
}

interface ParsedBlock {
  type: 'paragraph' | 'list-item';
  index?: number;
  bullet?: boolean;
  align: 'left' | 'center' | 'right' | 'justify';
  runs: Array<{ text: string; bold: boolean; italic: boolean; underline: boolean }>;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function parseInlineRuns(htmlFragment: string): Array<{ text: string; bold: boolean; italic: boolean; underline: boolean }> {
  const runs: Array<{ text: string; bold: boolean; italic: boolean; underline: boolean }> = [];
  const normalized = htmlFragment.replace(/<br\s*\/?>/gi, '\n');
  const tokenRegex = /(<\/?(?:b|strong|i|em|u)[^>]*>)/gi;
  let bold = false;
  let italic = false;
  let underline = false;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(normalized)) !== null) {
    if (match.index > lastIdx) {
      const rawText = normalized.slice(lastIdx, match.index).replace(/<[^>]+>/g, '');
      const text = decodeHtmlEntities(rawText);
      if (text) runs.push({ text, bold, italic, underline });
    }
    const tag = match[1].toLowerCase();
    if (tag.startsWith('</')) {
      if (tag.includes('b') || tag.includes('strong')) bold = false;
      if (tag.includes('i') || tag.includes('em')) italic = false;
      if (tag.includes('u')) underline = false;
    } else {
      if (tag.includes('b') || tag.includes('strong')) bold = true;
      if (tag.includes('i') || tag.includes('em')) italic = true;
      if (tag.includes('u')) underline = true;
    }
    lastIdx = tokenRegex.lastIndex;
  }

  if (lastIdx < normalized.length) {
    const rawText = normalized.slice(lastIdx).replace(/<[^>]+>/g, '');
    const text = decodeHtmlEntities(rawText);
    if (text) runs.push({ text, bold, italic, underline });
  }

  return runs;
}

function parseRichHtmlToBlocks(html: string): ParsedBlock[] {
  const blocks: ParsedBlock[] = [];
  const clean = (html || '').trim();
  if (!clean) return blocks;

  const blockRegex = /<(p|div|li|ol|ul)([^>]*)>([\s\S]*?)<\/\1>/gi;
  let handled = false;
  let match: RegExpExecArray | null;

  const extractAlign = (attrs: string): 'left' | 'center' | 'right' | 'justify' => {
    if (/text-align:\s*center/i.test(attrs)) return 'center';
    if (/text-align:\s*right/i.test(attrs)) return 'right';
    if (/text-align:\s*justify/i.test(attrs)) return 'justify';
    return 'left';
  };

  while ((match = blockRegex.exec(clean)) !== null) {
    handled = true;
    const tag = match[1].toLowerCase();
    const attrs = match[2] || '';
    const inner = match[3] || '';

    if (tag === 'ol' || tag === 'ul') {
      const liRegex = /<li([^>]*)>([\s\S]*?)<\/li>/gi;
      let liMatch: RegExpExecArray | null;
      let idx = 1;
      while ((liMatch = liRegex.exec(inner)) !== null) {
        blocks.push({
          type: 'list-item',
          index: tag === 'ol' ? idx++ : undefined,
          bullet: tag === 'ul',
          align: extractAlign(liMatch[1] || ''),
          runs: parseInlineRuns(liMatch[2] || ''),
        });
      }
    } else {
      const runs = parseInlineRuns(inner);
      if (runs.length > 0) {
        blocks.push({
          type: 'paragraph',
          align: extractAlign(attrs),
          runs,
        });
      }
    }
  }

  if (!handled) {
    const runs = parseInlineRuns(clean);
    if (runs.length > 0) {
      blocks.push({ type: 'paragraph', align: 'left', runs });
    }
  }
  return blocks;
}

function renderRuns(
  doc: PDFKit.PDFDocument,
  runs: Array<{ text: string; bold: boolean; italic: boolean; underline: boolean }>,
  options: { width: number; align: 'left' | 'center' | 'right' | 'justify'; x?: number },
): void {
  if (runs.length === 0) return;
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    const isLast = i === runs.length - 1;
    let font = 'Times-Roman';
    if (run.bold && run.italic) font = 'Times-BoldItalic';
    else if (run.bold) font = 'Times-Bold';
    else if (run.italic) font = 'Times-Italic';

    doc.font(font).fontSize(11);
    const callOpts: PDFKit.Mixins.TextOptions = {
      width: options.width,
      align: options.align,
      underline: run.underline,
      continued: !isLast,
      lineGap: 2.5,
    };
    if (i === 0 && options.x !== undefined) {
      doc.text(run.text, options.x, doc.y, callOpts);
    } else {
      doc.text(run.text, callOpts);
    }
  }
}

export async function generateOutgoingLetterPdf(
  letter: OutgoingLetterPdfInput,
  settings: Record<string, string>,
): Promise<Buffer> {
  const customKopAsset =
    settings.kop_mode === 'custom_image' ? await resolveAssetBuffer(settings.kop_custom_image_path) : null;
  const kopLeftLogo = await resolveAssetBuffer(settings.kop_logo_path || '/assets/logo-jaya-raya.jpg');
  const rightLogo =
    settings.kop_show_school_logo_right === '1' ? await resolveAssetBuffer(settings.logo_path) : null;
  const stampAsset = letter.include_stamp === 1 ? await resolveAssetBuffer(settings.stamp_image_path) : null;
  const signAsset =
    letter.include_digital_signature === 1 ? await resolveAssetBuffer(settings.signature_image_path) : null;

  const paperSize: 'A4' | 'F4' = String(letter.paper_size || '').toUpperCase() === 'F4' ? 'F4' : 'A4';
  const [pageWidth, pageHeight] = PAPER_DIMENSIONS[paperSize];
  const leftMargin = 54;
  const rightMargin = 54;
  const bottomMargin = 48;
  const maxContentY = pageHeight - bottomMargin;
  const contentWidth = pageWidth - leftMargin - rightMargin;

  return new Promise((resolve, reject) => {
    const pageMargins = { top: 40, bottom: bottomMargin, left: leftMargin, right: rightMargin };
    const doc = new PDFDocument({
      size: [pageWidth, pageHeight],
      margins: pageMargins,
      info: {
        Title: `${letter.letter_type} - ${letter.subject}`,
        Author: settings.school_name || 'SD NEGERI DURI KOSAMBI 04 PAGI',
        Subject: `NPSN ${settings.npsn || '20202080'} (${paperSize})`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const addLetterPage = (): number => {
      doc.addPage({
        size: [pageWidth, pageHeight],
        margins: { top: 44, bottom: bottomMargin, left: leftMargin, right: rightMargin },
      });
      doc.y = 44;
      return 44;
    };

    // 1. KOP SURAT (Exact PDF Reference Replication)
    if (customKopAsset && customKopAsset.isImage) {
      doc.image(customKopAsset.buffer, leftMargin, 34, { width: contentWidth });
      doc.y = 148;
    } else {
      if (kopLeftLogo && kopLeftLogo.isImage) {
        doc.image(kopLeftLogo.buffer, 52.9, 42, { fit: [60.4, 76] });
      }

      if (rightLogo && rightLogo.isImage) {
        doc.image(rightLogo.buffer, pageWidth - rightMargin - 62, 42, { fit: [60, 74] });
      }

      const textStartX = 116;
      const textWidth = settings.kop_show_school_logo_right === '1' ? contentWidth - 130 : contentWidth - 66;

      doc
        .font('Times-Roman')
        .fontSize(11.5)
        .text(settings.kop_line1 || 'PEMERINTAH PROVINSI DAERAH KHUSUS IBUKOTA JAKARTA', textStartX, 42, {
          width: textWidth,
          align: 'center',
        });

      doc
        .font('Times-Roman')
        .fontSize(11.5)
        .text(settings.kop_line2 || 'DINAS PENDIDIKAN', textStartX, doc.y + 1, {
          width: textWidth,
          align: 'center',
        });

      doc
        .font('Times-Bold')
        .fontSize(20)
        .text(settings.kop_line3 || 'SD NEGERI DURI KOSAMBI 04 PG', textStartX, doc.y + 1, {
          width: textWidth,
          align: 'center',
        });

      doc
        .font('Times-Roman')
        .fontSize(10.5)
        .text(
          settings.kop_address_line1 || 'Jalan Raya Duri Kosambi No.34 Rt. 010/02 Kel. Duri Kosambi',
          textStartX,
          doc.y + 1,
          { width: textWidth, align: 'center' },
        );

      doc
        .font('Times-Roman')
        .fontSize(10.5)
        .text(settings.kop_address_line2 || 'Kec. Cengkareng Jakarta Barat 11750', textStartX, doc.y + 1, {
          width: textWidth,
          align: 'center',
        });

      const contactLine = `Telp. ${settings.phone || '(021) 38764245'} email : ${settings.email || 'sekdasneg04@gmail.com'}`;
      doc.font('Times-Roman').fontSize(10.5).text(contactLine, textStartX, doc.y + 1, {
        width: textWidth,
        align: 'center',
      });

      if (settings.kop_show_npsn === '1') {
        doc.font('Times-Roman').fontSize(10).text(`NPSN : ${settings.npsn || '20202080'}`, textStartX, doc.y + 1, {
          width: textWidth,
          align: 'center',
        });
      }

      // Triple official rule matching PDF reference coordinates
      const ruleY = Math.max(doc.y + 6, 134);
      doc.save();
      doc.lineWidth(1.0).moveTo(leftMargin, ruleY).lineTo(pageWidth - rightMargin, ruleY).stroke('#000000');
      doc.lineWidth(2.2).moveTo(leftMargin, ruleY + 3).lineTo(pageWidth - rightMargin, ruleY + 3).stroke('#000000');
      doc.lineWidth(1.0).moveTo(leftMargin, ruleY + 6.2).lineTo(pageWidth - rightMargin, ruleY + 6.2).stroke('#000000');
      doc.restore();
      doc.y = ruleY + 18;
    }

    const formattedDate = `${settings.city_name || 'Jakarta'}, ${formatTanggalIndonesia(letter.letter_date)}`;

    // 2. HEADER BLOCK (Centered Title vs Official Memo)
    if (letter.layout_style === 'centered_title') {
      const titleText = (letter.subject || letter.letter_type).toUpperCase();
      doc.font('Times-Bold').fontSize(12).text(titleText, leftMargin, doc.y, {
        width: contentWidth,
        align: 'center',
        underline: true,
      });
      doc
        .font('Times-Roman')
        .fontSize(11)
        .text(`No. ${letter.letter_number || '____/____/____'}`, leftMargin, doc.y + 2, {
          width: contentWidth,
          align: 'center',
        });
      doc.moveDown(0.9);
    } else {
      const metaStartY = doc.y;
      const labelW = 68;
      const colonW = 10;
      const valW = 225;

      const metaRows: Array<[string, string]> = [
        ['Nomor', letter.letter_number || '(Belum bernomor)'],
        ['Sifat', letter.nature || 'Biasa'],
        ['Lampiran', letter.attachment_text || '-'],
        ['Perihal', letter.subject],
      ];

      let curY = metaStartY;
      for (const [label, val] of metaRows) {
        doc.font('Times-Roman').fontSize(11).text(label, leftMargin, curY, { width: labelW });
        doc.text(':', leftMargin + labelW, curY, { width: colonW });
        doc.font(label === 'Perihal' ? 'Times-Bold' : 'Times-Roman').text(val, leftMargin + labelW + colonW, curY, {
          width: valW,
        });
        curY = doc.y + 2;
      }

      doc.font('Times-Roman').fontSize(11).text(formattedDate, leftMargin + 295, metaStartY, {
        width: contentWidth - 295,
        align: 'right',
      });

      doc.y = Math.max(curY, metaStartY + 26) + 12;

      if (letter.recipient_name) {
        doc.font('Times-Roman').fontSize(11).text('Kepada Yth.', leftMargin, doc.y);
        doc.font('Times-Bold').text(letter.recipient_name, leftMargin, doc.y + 1, { width: 290 });
        if (letter.recipient_address) {
          doc.font('Times-Roman').text(letter.recipient_address, leftMargin, doc.y + 1, { width: 290 });
        }
        doc.moveDown(0.8);
      }
    }

    // 3. OPENING SALUTATION
    if (letter.opening_salutation) {
      doc.font('Times-Roman').fontSize(11).text(letter.opening_salutation, leftMargin, doc.y, {
        width: contentWidth,
        lineGap: 2.5,
      });
      doc.moveDown(0.5);
    }

    // 4. BODY CONTENT
    const blocks = parseRichHtmlToBlocks(letter.body_html);
    for (const block of blocks) {
      if (doc.y > maxContentY - 40) {
        addLetterPage();
      }
      if (block.type === 'list-item') {
        const prefix = block.bullet ? '•' : `${block.index}.`;
        const indentX = leftMargin + 18;
        const startY = doc.y;
        doc.font('Times-Roman').fontSize(11).text(prefix, leftMargin + 4, startY, { width: 14 });
        doc.y = startY;
        renderRuns(doc, block.runs, {
          x: indentX,
          width: contentWidth - 18,
          align: block.align,
        });
        doc.moveDown(0.3);
      } else {
        renderRuns(doc, block.runs, {
          x: leftMargin,
          width: contentWidth,
          align: block.align,
        });
        doc.moveDown(0.45);
      }
    }

    // 4B. EMBEDDED MULTI-PAGE TABLE DATA (IF ENABLED)
    const tableData = letter.table_data;
    if (tableData && tableData.enabled && Array.isArray(tableData.columns) && tableData.columns.length > 0) {
      const cols = tableData.columns;
      const rows = Array.isArray(tableData.rows) ? tableData.rows : [];
      const noColW = 28;
      const remainingW = Math.max(100, contentWidth - noColW);
      const totalWeight = cols.reduce((acc, c) => acc + (c.widthWeight && c.widthWeight > 0 ? c.widthWeight : 1.5), 0) || 1;
      const colWidths = cols.map((c) => ((c.widthWeight && c.widthWeight > 0 ? c.widthWeight : 1.5) / totalWeight) * remainingW);

      const allColWidths = [noColW, ...colWidths];
      const allColXs: number[] = [];
      let runX = leftMargin;
      for (const w of allColWidths) {
        allColXs.push(runX);
        runX += w;
      }

      const drawLetterTableHeader = (y: number): number => {
        doc.font('Times-Bold').fontSize(9.5);
        const headerTexts = ['No', ...cols.map((c) => c.label || c.key)];
        let maxHeaderH = 22;
        headerTexts.forEach((txt, idx) => {
          const h = doc.heightOfString(txt, { width: Math.max(16, allColWidths[idx] - 8), align: 'center' }) + 10;
          if (h > maxHeaderH) maxHeaderH = h;
        });

        doc.save();
        doc.lineWidth(0.7).strokeColor('#000000');
        doc.rect(leftMargin, y, contentWidth, maxHeaderH).fillAndStroke('#F1F5F9', '#000000');
        for (let i = 1; i < allColXs.length; i++) {
          doc.moveTo(allColXs[i], y).lineTo(allColXs[i], y + maxHeaderH).stroke();
        }
        doc.fillColor('#000000').font('Times-Bold').fontSize(9.5);
        headerTexts.forEach((txt, idx) => {
          const textH = doc.heightOfString(txt, { width: Math.max(16, allColWidths[idx] - 8), align: 'center' });
          const textY = y + Math.max(4, (maxHeaderH - textH) / 2);
          doc.text(txt, allColXs[idx] + 4, textY, {
            width: Math.max(16, allColWidths[idx] - 8),
            align: 'center',
          });
        });
        doc.restore();
        return y + maxHeaderH;
      };

      doc.y += 4;
      if (doc.y + 48 > maxContentY) {
        addLetterPage();
      }
      let curTableY = drawLetterTableHeader(doc.y);

      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const rowObj = rows[rIdx] || {};
        const cellValues = [String(rIdx + 1), ...cols.map((c) => String(rowObj[c.key] ?? '').trim())];

        doc.font('Times-Roman').fontSize(9.5);
        let rowH = 20;
        cellValues.forEach((val, idx) => {
          if (!val) return;
          const h =
            doc.heightOfString(val, {
              width: Math.max(16, allColWidths[idx] - 8),
              align: idx === 0 ? 'center' : 'left',
            }) + 9;
          if (h > rowH) rowH = h;
        });

        // Page break BEFORE drawing the row if it would overflow -> repeat table header
        if (curTableY + rowH > maxContentY - 8) {
          const newPageY = addLetterPage();
          curTableY = drawLetterTableHeader(newPageY);
        }

        doc.save();
        doc.lineWidth(0.55).strokeColor('#000000');
        doc.rect(leftMargin, curTableY, contentWidth, rowH).stroke();
        for (let i = 1; i < allColXs.length; i++) {
          doc.moveTo(allColXs[i], curTableY).lineTo(allColXs[i], curTableY + rowH).stroke();
        }
        doc.fillColor('#000000').font('Times-Roman').fontSize(9.5);
        cellValues.forEach((val, idx) => {
          if (!val) return;
          doc.text(val, allColXs[idx] + 4, curTableY + 4.5, {
            width: Math.max(16, allColWidths[idx] - 8),
            align: idx === 0 ? 'center' : 'left',
          });
        });
        doc.restore();
        curTableY += rowH;
      }

      doc.y = curTableY + 12;
    }

    // 5. CLOSING TEXT
    if (letter.closing_text) {
      if (doc.y > maxContentY - 45) addLetterPage();
      doc.font('Times-Roman').fontSize(11).text(letter.closing_text, leftMargin, doc.y, {
        width: contentWidth,
        align: 'justify',
        lineGap: 2.5,
      });
      doc.moveDown(0.8);
    }

    // 6. SIGNATURE BLOCK (Avoid page break splitting signature)
    if (doc.y > maxContentY - 135) {
      addLetterPage();
    }
    const sigX = leftMargin + contentWidth - 220;
    const sigW = 220;

    if (letter.layout_style === 'centered_title') {
      doc.font('Times-Roman').fontSize(11).text(formattedDate, sigX, doc.y + 4, { width: sigW });
    }
    doc.font('Times-Roman').fontSize(11).text(letter.signer_title, sigX, doc.y + 1, { width: sigW });

    const sigBoxTop = doc.y + 6;
    if (stampAsset && stampAsset.isImage) {
      doc.image(stampAsset.buffer, sigX - 24, sigBoxTop, { fit: [78, 62] });
    }
    if (signAsset && signAsset.isImage) {
      doc.image(signAsset.buffer, sigX + 12, sigBoxTop + 2, { fit: [130, 54] });
    }

    doc.y = sigBoxTop + 56;
    doc.font('Times-Bold').fontSize(11).text(letter.signer_name, sigX, doc.y, { width: sigW });
    if (letter.signer_nip) {
      doc.font('Times-Roman').fontSize(11).text(`NIP. ${letter.signer_nip}`, sigX, doc.y + 1, { width: sigW });
    }

    // 7. CC / TEMBUSAN
    if (letter.cc_list && letter.cc_list.trim()) {
      if (doc.y > maxContentY - 45) addLetterPage();
      doc.moveDown(1);
      doc.font('Times-Bold').fontSize(10).text('Tembusan:', leftMargin, doc.y);
      const lines = letter.cc_list.split('\n').map((s) => s.trim()).filter(Boolean);
      lines.forEach((line, idx) => {
        doc.font('Times-Roman').fontSize(10).text(`${idx + 1}. ${line}`, leftMargin + 8, doc.y + 1);
      });
    }

    doc.end();
  });
}

export interface MonthlyAttendancePdfInput {
  academicYearName: string;
  className: string;
  homeroomTeacher?: string | null;
  homeroomNip?: string | null;
  year: number;
  month: number;
  daysInMonth: number;
  holidays?: Record<number, { is_holiday: boolean; notes?: string | null }>;
  rows: Array<{
    nis: string;
    full_name: string;
    dayMap: Record<number, 'H' | 'S' | 'I' | 'A' | 'LIBUR' | null>;
    hadir: number;
    sakit: number;
    izin: number;
    alpha: number;
    totalRecorded: number;
  }>;
}

export async function generateMonthlyAttendancePdf(
  input: MonthlyAttendancePdfInput,
  settings: Record<string, string>,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margins: { top: 20, bottom: 10, left: 38, right: 38 },
      info: {
        Title: `Daftar Hadir Siswa - Kelas ${input.className} - ${formatIndonesianMonthYear(input.year, input.month)}`,
        Author: settings.school_name || 'SD NEGERI DURI KOSAMBI 04 PAGI',
        Subject: `NPSN ${settings.npsn || '20202080'}`,
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = 841.89;
    const pageHeight = 595.32;
    const marginL = 38;
    const marginR = 38;
    const tableW = pageWidth - marginL - marginR; // 765.89

    const colNoAbsW = 24;
    const colNisW = 35;
    const colDayW = 14.5;
    const daysW = 31 * colDayW; // 449.5
    const colSumW = 19.5;
    const sumW = 3 * colSumW; // 58.5
    const colNameW = tableW - colNoAbsW - colNisW - daysW - sumW; // 198.89

    const xNoAbs = marginL;
    const xNis = xNoAbs + colNoAbsW;
    const xName = xNis + colNisW;
    const xDaysStart = xName + colNameW;
    const xSumStart = xDaysStart + daysW;

    const headerRow1H = 14;
    const headerRow2H = 13;
    const headerTotalH = headerRow1H + headerRow2H;

    const ayFormatted = (input.academicYearName || '2026/2027').replace('/', '/ ');
    const romanClass = formatRomanClassName(input.className);
    const monthLabel = formatIndonesianMonthYear(input.year, input.month).toUpperCase();

    const drawPageTitle = (): number => {
      doc.font('Times-Roman').fontSize(16).fillColor('#000000').text('DAFTAR HADIR SISWA', marginL, 20, {
        width: tableW,
        align: 'center',
        lineBreak: false,
      });
      doc.font('Times-Roman').fontSize(15).text(`TAHUN PELAJARAN ${ayFormatted}`, marginL, 38, {
        width: tableW,
        align: 'center',
        lineBreak: false,
      });
      doc.font('Times-Roman').fontSize(13.5).text(`KELAS : ${romanClass}`, marginL, 58, {
        width: tableW - 12,
        align: 'right',
        lineBreak: false,
      });
      return 80;
    };

    const drawTableHeader = (y: number): number => {
      doc.save();
      doc.lineWidth(0.7).strokeColor('#000000');

      // Outer border of header
      doc.rect(marginL, y, tableW, headerTotalH).stroke();

      // Left 3 columns full height dividers
      doc.moveTo(xNis, y).lineTo(xNis, y + headerTotalH).stroke();
      doc.moveTo(xName, y).lineTo(xName, y + headerTotalH).stroke();
      doc.moveTo(xDaysStart, y).lineTo(xDaysStart, y + headerTotalH).stroke();
      doc.moveTo(xSumStart, y).lineTo(xSumStart, y + headerTotalH).stroke();

      // Horizontal split between row1 and row2 for days & JUMLAH
      doc.moveTo(xDaysStart, y + headerRow1H).lineTo(marginL + tableW, y + headerRow1H).stroke();

      // Vertical dividers for 1..31
      for (let d = 1; d < 31; d++) {
        const dx = xDaysStart + d * colDayW;
        doc.moveTo(dx, y + headerRow1H).lineTo(dx, y + headerTotalH).stroke();
      }
      // Vertical dividers for S | I | A
      for (let s = 1; s < 3; s++) {
        const sx = xSumStart + s * colSumW;
        doc.moveTo(sx, y + headerRow1H).lineTo(sx, y + headerTotalH).stroke();
      }

      // Header text
      doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#000000');
      doc.text('NO', xNoAbs, y + 4, { width: colNoAbsW, align: 'center', lineBreak: false });
      doc.text('ABS', xNoAbs, y + 14, { width: colNoAbsW, align: 'center', lineBreak: false });
      doc.text('NO', xNis, y + 4, { width: colNisW, align: 'center', lineBreak: false });
      doc.text('INDUK', xNis, y + 14, { width: colNisW, align: 'center', lineBreak: false });
      doc.fontSize(7.5).text('NAMA', xName, y + 9.5, { width: colNameW, align: 'center', lineBreak: false });

      doc.fontSize(7).text(`BULAN : ${monthLabel}`, xDaysStart + 4, y + 3.5, {
        width: daysW - 8,
        align: 'left',
        lineBreak: false,
      });
      doc.text('JUMLAH', xSumStart, y + 3.5, { width: sumW, align: 'center', lineBreak: false });

      doc.fontSize(6.5);
      for (let d = 1; d <= 31; d++) {
        const dx = xDaysStart + (d - 1) * colDayW;
        doc.text(String(d), dx, y + headerRow1H + 3.5, { width: colDayW, align: 'center', lineBreak: false });
      }
      ['S', 'I', 'A'].forEach((lbl, idx) => {
        doc.text(lbl, xSumStart + idx * colSumW, y + headerRow1H + 3.5, { width: colSumW, align: 'center', lineBreak: false });
      });

      doc.restore();
      return y + headerTotalH;
    };

    const totalRows = Math.max(input.rows.length, 1);
    const maxSinglePageBottom = pageHeight - 86; // reserve 86pt for signature block & clean bottom margin
    const startTableY = drawPageTitle();
    const availableForRows = maxSinglePageBottom - (startTableY + headerTotalH);
    const rowH =
      totalRows <= 36
        ? Math.min(13.2, Math.max(10.2, Math.floor((availableForRows / totalRows) * 10) / 10))
        : 12.0;

    let curY = drawTableHeader(startTableY);

    const anyMonthActivity = input.rows.some((r) => r.totalRecorded > 0);

    input.rows.forEach((row, idx) => {
      if (curY + rowH > pageHeight - 86) {
        doc.addPage({ size: 'A4', layout: 'landscape', margins: { top: 20, bottom: 10, left: 38, right: 38 } });
        curY = drawTableHeader(30);
      }

      doc.save();
      doc.lineWidth(0.55).strokeColor('#000000');

      // Shade inactive days (> daysInMonth) or holidays
      for (let d = 1; d <= 31; d++) {
        const dx = xDaysStart + (d - 1) * colDayW;
        const val = row.dayMap[d];
        const isInactive = d > input.daysInMonth;
        const isHol = Boolean(input.holidays?.[d]?.is_holiday) || val === 'LIBUR';
        if (isInactive || isHol) {
          doc.rect(dx, curY, colDayW, rowH).fill('#E2E8F0');
        }
      }

      // Row outer rectangle & column dividers
      doc.rect(marginL, curY, tableW, rowH).stroke();
      doc.moveTo(xNis, curY).lineTo(xNis, curY + rowH).stroke();
      doc.moveTo(xName, curY).lineTo(xName, curY + rowH).stroke();
      doc.moveTo(xDaysStart, curY).lineTo(xDaysStart, curY + rowH).stroke();
      doc.moveTo(xSumStart, curY).lineTo(xSumStart, curY + rowH).stroke();
      for (let d = 1; d < 31; d++) {
        const dx = xDaysStart + d * colDayW;
        doc.moveTo(dx, curY).lineTo(dx, curY + rowH).stroke();
      }
      for (let s = 1; s < 3; s++) {
        const sx = xSumStart + s * colSumW;
        doc.moveTo(sx, curY).lineTo(sx, curY + rowH).stroke();
      }

      const textTopOffset = Math.max(1.6, (rowH - 7.5) / 2);
      doc.font('Times-Roman').fontSize(7.5).fillColor('#000000');
      doc.text(String(idx + 1), xNoAbs, curY + textTopOffset, { width: colNoAbsW, align: 'center', lineBreak: false });
      doc.text(row.nis, xNis, curY + textTopOffset, { width: colNisW, align: 'center', lineBreak: false });
      doc.text(row.full_name, xName + 3.5, curY + textTopOffset, {
        width: colNameW - 6,
        align: 'left',
        ellipsis: true,
        lineBreak: false,
      });

      doc.font('Helvetica').fontSize(6.5);
      for (let d = 1; d <= 31; d++) {
        if (d > input.daysInMonth) continue;
        const dx = xDaysStart + (d - 1) * colDayW;
        const val = row.dayMap[d];
        const isHol = Boolean(input.holidays?.[d]?.is_holiday) || val === 'LIBUR';
        const mark = isHol ? 'L' : val || '';
        if (mark) {
          doc.fillColor(mark === 'A' ? '#B91C1C' : mark === 'S' ? '#B45309' : mark === 'I' ? '#0369A1' : mark === 'L' ? '#64748B' : '#0F172A');
          doc.text(mark, dx, curY + textTopOffset + 0.3, { width: colDayW, align: 'center', lineBreak: false });
        }
      }

      doc.fillColor('#000000').font('Helvetica-Bold').fontSize(7);
      if (anyMonthActivity || row.sakit > 0 || row.izin > 0 || row.alpha > 0) {
        doc.text(String(row.sakit), xSumStart, curY + textTopOffset, { width: colSumW, align: 'center', lineBreak: false });
        doc.text(String(row.izin), xSumStart + colSumW, curY + textTopOffset, { width: colSumW, align: 'center', lineBreak: false });
        doc.text(String(row.alpha), xSumStart + 2 * colSumW, curY + textTopOffset, { width: colSumW, align: 'center', lineBreak: false });
      }

      doc.restore();
      curY += rowH;
    });

    // Signature footer matching reference PDF
    if (curY + 66 > pageHeight - 12) {
      doc.addPage({ size: 'A4', layout: 'landscape', margins: { top: 20, bottom: 10, left: 38, right: 38 } });
      curY = 40;
    }
    const sigY = curY + 10;
    const leftSigX = 140;
    const rightSigX = 605;

    const rawHeadmasterName = (settings.signer_name || 'Sukaesih, S.Pd').trim();
    const commaIdx = rawHeadmasterName.indexOf(',');
    const headmasterName =
      commaIdx >= 0
        ? `${rawHeadmasterName.slice(0, commaIdx).toUpperCase()}, ${rawHeadmasterName.slice(commaIdx + 1).trim()}`
        : rawHeadmasterName.toUpperCase();
    const headmasterNip = settings.signer_nip || '197504081998032003';
    const cityName = settings.city_name || 'Jakarta';

    const rawTeacher = (input.homeroomTeacher || '').trim();
    const isPlaceholderTeacher = !rawTeacher || /^wali kelas\s+/i.test(rawTeacher);
    const teacherName = isPlaceholderTeacher ? '..................................................' : rawTeacher;
    const teacherNip = (input.homeroomNip || '').trim();

    doc.font('Helvetica').fontSize(8).fillColor('#000000');
    doc.text('Mengetahui,', leftSigX, sigY, { lineBreak: false });
    doc.text('Kepala Sekolah', leftSigX, sigY + 10, { lineBreak: false });

    doc.font('Helvetica-Bold').text(headmasterName, leftSigX, sigY + 42, { underline: true, lineBreak: false });
    doc.font('Helvetica').text(`NIP. ${headmasterNip}`, leftSigX, sigY + 53, { lineBreak: false });

    const dateRight = anyMonthActivity
      ? `${cityName}, ${input.daysInMonth} ${formatIndonesianMonthYear(input.year, input.month)}`
      : `${cityName}, .............................`;
    doc.text(dateRight, rightSigX, sigY, { lineBreak: false });
    doc.text('Wali Kelas', rightSigX, sigY + 10, { lineBreak: false });
    doc.font(isPlaceholderTeacher ? 'Helvetica' : 'Helvetica-Bold').text(teacherName, rightSigX, sigY + 42, { lineBreak: false });
    doc.font('Helvetica').text(teacherNip ? `NIP. ${teacherNip}` : 'NIP.', rightSigX, sigY + 53, { lineBreak: false });

    doc.end();
  });
}
