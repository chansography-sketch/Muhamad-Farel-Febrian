import React from 'react';
import DOMPurify from 'dompurify';
import { formatDateId } from '../api/client';
import type { OutgoingLetter, SchoolSettings } from '../types';

interface LetterheadPreviewProps {
  letter: Partial<OutgoingLetter>;
  settings: SchoolSettings;
  previewNumber?: string;
}

export const LetterheadPreview: React.FC<LetterheadPreviewProps> = ({
  letter,
  settings,
  previewNumber,
}) => {
  const displayNumber = letter.letter_number || previewNumber || '____/SDDK04/___/____';
  const formattedDate = `${settings.city_name || 'Jakarta'}, ${formatDateId(letter.letter_date)}`;
  const sanitizedBody = DOMPurify.sanitize(letter.body_html || '', {
    ALLOWED_TAGS: ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ol', 'ul', 'li', 'div', 'span'],
    ALLOWED_ATTR: ['style', 'class'],
  });

  const isCustomKop = settings.kop_mode === 'custom_image' && Boolean(settings.kop_custom_image_path);
  const paperSize = letter.paper_size === 'F4' ? 'F4' : 'A4';
  const tableData = letter.table_data;
  const hasTable = Boolean(tableData && tableData.enabled && tableData.columns?.length > 0);

  return (
    <div
      className="print-only-sheet bg-white text-black mx-auto border border-slate-200 shadow-sm"
      style={{
        width: '100%',
        maxWidth: paperSize === 'F4' ? '812px' : '794px',
        minHeight: paperSize === 'F4' ? '1247px' : '1122px',
        padding: '38px 54px 48px 54px',
        fontFamily: '"Times New Roman", Times, Georgia, serif',
        fontSize: '14.5px',
        lineHeight: 1.42,
      }}
    >
      {/* KOP SURAT */}
      {isCustomKop ? (
        <div className="mb-5">
          <img
            src="/api/school-asset/kop_custom_image_path"
            alt="Kop Surat Sekolah"
            className="w-full max-h-40 object-contain"
          />
        </div>
      ) : (
        <div className="mb-4">
          <div className="relative flex items-center min-h-[100px]">
            <div className="shrink-0 w-[64px] mr-3">
              <img
                src="/api/school-asset/kop_logo_path"
                alt="Logo Jaya Raya"
                className="w-[62px] h-[78px] object-contain"
              />
            </div>

            <div className="flex-1 text-center leading-tight">
              <div className="text-[13.5px] tracking-wide uppercase">
                {settings.kop_line1 || 'PEMERINTAH PROVINSI DAERAH KHUSUS IBUKOTA JAKARTA'}
              </div>
              <div className="text-[13.5px] tracking-wide uppercase">
                {settings.kop_line2 || 'DINAS PENDIDIKAN'}
              </div>
              <div className="text-[22px] font-bold tracking-tight uppercase mt-0.5">
                {settings.kop_line3 || 'SD NEGERI DURI KOSAMBI 04 PG'}
              </div>
              <div className="text-[12.5px] mt-0.5">
                {settings.kop_address_line1 || 'Jalan Raya Duri Kosambi No.34 Rt. 010/02 Kel. Duri Kosambi'}
              </div>
              <div className="text-[12.5px]">
                {settings.kop_address_line2 || 'Kec. Cengkareng Jakarta Barat 11750'}
              </div>
              <div className="text-[12.5px]">
                Telp. {settings.phone || '(021) 38764245'} email : {settings.email || 'sekdasneg04@gmail.com'}
              </div>
              {settings.kop_show_npsn === '1' && (
                <div className="text-[12px] font-semibold">NPSN : {settings.npsn || '20202080'}</div>
              )}
            </div>

            {settings.kop_show_school_logo_right === '1' && (
              <div className="shrink-0 w-[64px] ml-3 flex justify-end">
                <img
                  src="/api/school-asset/logo_path"
                  alt="Logo Sekolah"
                  className="w-[62px] h-[72px] object-contain"
                />
              </div>
            )}
          </div>

          {/* Triple official Kop rule matching PDF reference */}
          <div className="mt-2 space-y-[2px]">
            <div className="border-t border-black" />
            <div className="border-t-[2.5px] border-black" />
            <div className="border-t border-black" />
          </div>
        </div>
      )}

      {/* HEADER SURAT */}
      {letter.layout_style === 'centered_title' ? (
        <div className="text-center mt-5 mb-5">
          <div className="font-bold text-[15px] underline uppercase tracking-wide">
            {letter.subject || letter.letter_type || 'SURAT KETERANGAN'}
          </div>
          <div className="text-[14px] mt-0.5">No. {displayNumber}</div>
        </div>
      ) : (
        <div className="mt-4 mb-5">
          <div className="flex justify-between items-start gap-6">
            <table className="text-[14px] border-collapse">
              <tbody>
                <tr>
                  <td className="pr-3 py-0.5 align-top">Nomor</td>
                  <td className="pr-2 py-0.5 align-top">:</td>
                  <td className="py-0.5 align-top">{displayNumber}</td>
                </tr>
                <tr>
                  <td className="pr-3 py-0.5 align-top">Sifat</td>
                  <td className="pr-2 py-0.5 align-top">:</td>
                  <td className="py-0.5 align-top">{letter.nature || 'Biasa'}</td>
                </tr>
                <tr>
                  <td className="pr-3 py-0.5 align-top">Lampiran</td>
                  <td className="pr-2 py-0.5 align-top">:</td>
                  <td className="py-0.5 align-top">{letter.attachment_text || '-'}</td>
                </tr>
                <tr>
                  <td className="pr-3 py-0.5 align-top">Perihal</td>
                  <td className="pr-2 py-0.5 align-top">:</td>
                  <td className="py-0.5 align-top font-bold">{letter.subject || '-'}</td>
                </tr>
              </tbody>
            </table>
            <div className="text-[14px] whitespace-nowrap">{formattedDate}</div>
          </div>

          {letter.recipient_name && (
            <div className="mt-4 text-[14px]">
              <div>Kepada Yth.</div>
              <div className="font-bold">{letter.recipient_name}</div>
              {letter.recipient_address && <div className="whitespace-pre-line">{letter.recipient_address}</div>}
            </div>
          )}
        </div>
      )}

      {/* PEMBUKA */}
      {letter.opening_salutation && (
        <div className="mb-3 text-[14.5px]">{letter.opening_salutation}</div>
      )}

      {/* ISI SURAT */}
      <div
        className="letter-rich-body space-y-2.5 text-[14.5px] [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6"
        dangerouslySetInnerHTML={{ __html: sanitizedBody }}
      />

      {/* TABEL DALAM ISI SURAT */}
      {hasTable && tableData && (
        <div className="my-4">
          <table className="w-full border-collapse border border-black text-[12.5px] leading-snug">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-black px-2 py-1.5 text-center font-bold w-10">No</th>
                {tableData.columns.map((col) => (
                  <th key={col.key} className="border border-black px-2 py-1.5 text-center font-bold">
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableData.rows.map((row, idx) => (
                <tr key={idx}>
                  <td className="border border-black px-2 py-1 text-center">{idx + 1}</td>
                  {tableData.columns.map((col) => (
                    <td key={col.key} className="border border-black px-2 py-1 align-top">
                      {row[col.key] || ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {tableData.rows.length > 16 && (
            <div className="no-print mt-1.5 text-[11px] font-sans text-slate-500 italic">
              Tabel berisi {tableData.rows.length} baris — pada PDF/cetak otomatis berlanjut ke halaman berikutnya dengan judul kolom berulang tanpa baris terpotong.
            </div>
          )}
        </div>
      )}

      {/* PENUTUP */}
      {letter.closing_text && (
        <div className="mt-4 text-[14.5px] text-justify">{letter.closing_text}</div>
      )}

      {/* TANDA TANGAN */}
      <div className="mt-8 flex justify-end">
        <div className="w-[260px] text-[14.5px]">
          {letter.layout_style === 'centered_title' && <div>{formattedDate}</div>}
          <div>{letter.signer_title || settings.signer_title || 'Kepala SD Negeri Duri Kosambi 04 Pg'}</div>

          <div className="relative h-[74px] my-1 flex items-center">
            {letter.include_stamp === 1 && settings.stamp_image_path && (
              <img
                src="/api/school-asset/stamp_image_path"
                alt="Stempel Sekolah"
                className="h-16 object-contain opacity-85 -ml-5"
              />
            )}
            {letter.include_digital_signature === 1 && settings.signature_image_path && (
              <img
                src="/api/school-asset/signature_image_path"
                alt="Tanda Tangan"
                className="h-14 object-contain ml-2"
              />
            )}
          </div>

          <div className="font-bold">{letter.signer_name || settings.signer_name || 'Sukaesih, S.Pd.'}</div>
          {letter.signer_nip && <div>NIP. {letter.signer_nip}</div>}
        </div>
      </div>

      {/* TEMBUSAN */}
      {letter.cc_list && letter.cc_list.trim() && (
        <div className="mt-8 text-[13px]">
          <div className="font-bold">Tembusan:</div>
          <ol className="list-decimal pl-5 mt-1">
            {letter.cc_list
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean)
              .map((line, i) => (
                <li key={i}>{line}</li>
              ))}
          </ol>
        </div>
      )}
    </div>
  );
};
