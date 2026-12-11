import ExcelJS from 'exceljs';
import type { FinancingScheme, LoanType } from '../services/koperasiService';

export const LOAN_TYPE_HEADERS = [
  'code',
  'name',
  'max_duration_months',
  'financing_scheme',
  'default_markup_percent',
  'interest_rate',
  'is_active',
] as const;

export const LOAN_TYPE_EXCEL_FILENAME = 'master_jenis_pinjaman.xlsx';
export const LOAN_TYPE_SHEET_NAME = 'Jenis Pinjaman';

export const ALLOWED_FINANCING_SCHEMES: readonly FinancingScheme[] = [
  'CASH_ZERO_INTEREST',
  'GOODS_MARKUP',
] as const;

export interface ParsedLoanTypeRow {
  code: string;
  name: string;
  max_duration_months: number;
  financing_scheme: FinancingScheme;
  default_markup_percent: number;
  interest_rate: number;
  is_active: boolean;
}

export interface ExportLoanTypesOptions {
  autoSave?: boolean;
}

const SAMPLE_LOAN_TYPES: ParsedLoanTypeRow[] = [
  {
    code: 'REGULER',
    name: 'Pinjaman Reguler',
    max_duration_months: 12,
    financing_scheme: 'CASH_ZERO_INTEREST',
    default_markup_percent: 0,
    interest_rate: 0,
    is_active: true,
  },
  {
    code: 'DARURAT',
    name: 'Pinjaman Darurat',
    max_duration_months: 6,
    financing_scheme: 'CASH_ZERO_INTEREST',
    default_markup_percent: 0,
    interest_rate: 0,
    is_active: true,
  },
];

const TRUE_TOKENS = new Set(['true', 'ya', 'yes', 'y', '1']);
const FALSE_TOKENS = new Set(['false', 'tidak', 'no', 'n', '0']);

function extractCellValue(cell: ExcelJS.Cell): unknown {
  const val: unknown = cell.value;
  if (val === null || val === undefined) return null;
  if (typeof val === 'object') {
    if ('result' in val) {
      return (val as { result?: unknown }).result ?? null;
    }
    if ('richText' in val && Array.isArray((val as { richText?: Array<{ text?: string }> }).richText)) {
      return (val as { richText: Array<{ text?: string }> }).richText
        .map((part) => part.text ?? '')
        .join('');
    }
    if ('text' in val && typeof (val as { text?: unknown }).text === 'string') {
      return (val as { text: string }).text;
    }
  }
  return val;
}

function cellValueToTrimmedString(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function toArrayBuffer(raw: ExcelJS.Buffer | ArrayBuffer | Uint8Array): ArrayBuffer {
  if (raw instanceof ArrayBuffer) {
    return raw;
  }
  if (ArrayBuffer.isView(raw)) {
    return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  }
  throw new Error('Gagal mengonversi buffer Excel.');
}

async function readExcelInputToBuffer(
  file: File | ArrayBuffer | Uint8Array
): Promise<ArrayBuffer> {
  if (file instanceof ArrayBuffer) {
    return file;
  }
  if (ArrayBuffer.isView(file)) {
    return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  }
  if (file && typeof (file as File).arrayBuffer === 'function') {
    return await (file as File).arrayBuffer();
  }
  if (typeof FileReader !== 'undefined' && file) {
    return await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => resolve(e.target?.result as ArrayBuffer);
      reader.onerror = () => reject(new Error('Gagal membaca file Excel.'));
      reader.readAsArrayBuffer(file as File);
    });
  }
  throw new Error('Format input file Excel tidak didukung.');
}

interface ParseFieldResult<T> {
  ok: boolean;
  value?: T;
  error?: string;
}

function parseStrictNumber(
  raw: unknown,
  options: { allowEmpty: boolean; defaultValue: number; min: number; integerOnly?: boolean }
): ParseFieldResult<number> {
  const checkConstraints = (num: number): ParseFieldResult<number> => {
    if (!Number.isFinite(num)) {
      return { ok: false, error: 'nilai bukan angka yang valid (NaN/Infinity)' };
    }
    if (num < 0) {
      return { ok: false, error: `nilai ${num} tidak boleh negatif` };
    }
    if (num < options.min) {
      return { ok: false, error: `nilai ${num} minimal harus ${options.min}` };
    }
    if (options.integerOnly && !Number.isInteger(num)) {
      return { ok: false, error: `nilai ${num} harus berupa bilangan bulat` };
    }
    return { ok: true, value: num };
  };

  if (raw === null || raw === undefined) {
    return options.allowEmpty
      ? { ok: true, value: options.defaultValue }
      : { ok: false, error: 'wajib diisi' };
  }
  if (typeof raw === 'boolean' || raw instanceof Date) {
    return { ok: false, error: `nilai "${String(raw)}" bukan angka yang valid` };
  }
  if (typeof raw === 'number') {
    return checkConstraints(raw);
  }

  const trimmed = String(raw).trim();
  if (trimmed === '') {
    return options.allowEmpty
      ? { ok: true, value: options.defaultValue }
      : { ok: false, error: 'wajib diisi' };
  }

  if (/^-/.test(trimmed)) {
    return { ok: false, error: `nilai "${trimmed}" tidak boleh negatif` };
  }
  if (!/^[\d.,]+$/.test(trimmed)) {
    return { ok: false, error: `nilai "${trimmed}" bukan angka yang valid` };
  }

  let normalizedNumber: number;
  if (/^\d+$/.test(trimmed)) {
    normalizedNumber = Number(trimmed);
  } else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(trimmed)) {
    normalizedNumber = Number(trimmed.replace(/\./g, '').replace(',', '.'));
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(trimmed)) {
    normalizedNumber = Number(trimmed.replace(/,/g, ''));
  } else if (/^\d+([.,]\d+)?$/.test(trimmed)) {
    normalizedNumber = Number(trimmed.replace(',', '.'));
  } else {
    return { ok: false, error: `format angka "${trimmed}" tidak valid` };
  }

  return checkConstraints(normalizedNumber);
}

function parseFlexibleBoolean(
  raw: unknown,
  defaultValue: boolean
): ParseFieldResult<boolean> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: defaultValue };
  }
  if (typeof raw === 'boolean') {
    return { ok: true, value: raw };
  }
  if (typeof raw === 'number') {
    if (raw === 1) return { ok: true, value: true };
    if (raw === 0) return { ok: true, value: false };
    return { ok: false, error: `nilai "${raw}" harus berupa TRUE/FALSE, YA/TIDAK, atau 1/0` };
  }

  const token = String(raw).trim().toLowerCase();
  if (token === '') {
    return { ok: true, value: defaultValue };
  }
  if (TRUE_TOKENS.has(token)) {
    return { ok: true, value: true };
  }
  if (FALSE_TOKENS.has(token)) {
    return { ok: true, value: false };
  }
  return { ok: false, error: `nilai "${String(raw).trim()}" harus berupa TRUE/FALSE, YA/TIDAK, atau 1/0` };
}

/**
 * Membangun workbook Excel (.xlsx) Master Jenis Pinjaman siap round-trip.
 */
export async function buildLoanTypesWorkbook(
  loanTypes: LoanType[]
): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(LOAN_TYPE_SHEET_NAME);

  sheet.columns = [
    { header: LOAN_TYPE_HEADERS[0], key: 'code', width: 16 },
    { header: LOAN_TYPE_HEADERS[1], key: 'name', width: 28 },
    { header: LOAN_TYPE_HEADERS[2], key: 'max_duration_months', width: 22 },
    { header: LOAN_TYPE_HEADERS[3], key: 'financing_scheme', width: 24 },
    { header: LOAN_TYPE_HEADERS[4], key: 'default_markup_percent', width: 24 },
    { header: LOAN_TYPE_HEADERS[5], key: 'interest_rate', width: 16 },
    { header: LOAN_TYPE_HEADERS[6], key: 'is_active', width: 14 },
  ];

  sheet.getColumn('code').numFmt = '@';
  sheet.getColumn('max_duration_months').numFmt = '0';

  const rowsToWrite =
    loanTypes && loanTypes.length > 0
      ? loanTypes.map((lt) => ({
          code: String(lt.code ?? '').trim().toUpperCase(),
          name: String(lt.name ?? '').trim(),
          max_duration_months: Number(lt.max_duration_months ?? 12),
          financing_scheme: lt.financing_scheme || 'CASH_ZERO_INTEREST',
          default_markup_percent: Number(lt.default_markup_percent ?? 0),
          interest_rate: Number(lt.interest_rate ?? 0),
          is_active: lt.is_active !== false ? 'TRUE' : 'FALSE',
        }))
      : SAMPLE_LOAN_TYPES.map((sample) => ({
          code: sample.code,
          name: sample.name,
          max_duration_months: sample.max_duration_months,
          financing_scheme: sample.financing_scheme,
          default_markup_percent: sample.default_markup_percent,
          interest_rate: sample.interest_rate,
          is_active: sample.is_active ? 'TRUE' : 'FALSE',
        }));

  for (const row of rowsToWrite) {
    sheet.addRow(row);
  }

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE2E8F0' },
  };

  return workbook;
}

/**
 * Mengekspor daftar Jenis Pinjaman ke file Excel `master_jenis_pinjaman.xlsx`
 * dan mengembalikan ArrayBuffer-nya.
 */
export async function exportLoanTypesExcel(
  loanTypes: LoanType[],
  options?: ExportLoanTypesOptions
): Promise<ArrayBuffer> {
  const workbook = await buildLoanTypesWorkbook(loanTypes);
  const rawBuffer = await workbook.xlsx.writeBuffer();
  const arrayBuffer = toArrayBuffer(rawBuffer);

  const autoSave = options?.autoSave !== false;
  if (autoSave && typeof document !== 'undefined') {
    const urlApi = typeof window !== 'undefined' && window.URL ? window.URL : URL;
    if (urlApi && typeof urlApi.createObjectURL === 'function') {
      const blob = new Blob([arrayBuffer], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = urlApi.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = LOAN_TYPE_EXCEL_FILENAME;
      link.click();
      if (typeof urlApi.revokeObjectURL === 'function') {
        urlApi.revokeObjectURL(url);
      }
    }
  }

  return arrayBuffer;
}

/**
 * Mem-parse dan memvalidasi file Excel Master Jenis Pinjaman dengan Strict Header Guard.
 */
export async function parseLoanTypesExcel(
  file: File | ArrayBuffer | Uint8Array
): Promise<ParsedLoanTypeRow[]> {
  const buffer = await readExcelInputToBuffer(file);
  const workbook = new ExcelJS.Workbook();

  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new Error('Gagal membaca file Excel. Pastikan file berformat .xlsx yang valid.');
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new Error('File Excel tidak memiliki worksheet yang valid.');
  }

  // Strict Header Guard pada baris 1
  const headerColMap: Record<string, number> = {};
  const duplicateHeaders: string[] = [];

  worksheet.getRow(1).eachCell((cell, colNumber) => {
    const headerName = cellValueToTrimmedString(extractCellValue(cell)).toLowerCase();
    if (!headerName) return;
    if (headerColMap[headerName] !== undefined) {
      duplicateHeaders.push(headerName);
      return;
    }
    headerColMap[headerName] = colNumber;
  });

  if (Object.keys(headerColMap).length === 0) {
    throw new Error('Header kolom tidak ditemukan pada baris pertama file Excel.');
  }

  if (
    headerColMap['frequency_type'] !== undefined ||
    headerColMap['default_amount'] !== undefined ||
    headerColMap['can_be_withdrawn'] !== undefined
  ) {
    throw new Error(
      'File tidak sesuai! File ini merupakan template Jenis Simpanan, bukan Jenis Pinjaman.'
    );
  }

  if (duplicateHeaders.length > 0) {
    throw new Error(
      `Header kolom duplikat ditemukan pada baris pertama: ${duplicateHeaders.join(', ')}.`
    );
  }

  const missingHeaders = LOAN_TYPE_HEADERS.filter(
    (requiredHeader) => headerColMap[requiredHeader] === undefined
  );

  if (missingHeaders.length > 0) {
    throw new Error(
      `Header kolom Jenis Pinjaman tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(
        ', '
      )}. Pastikan baris pertama memuat kolom: ${LOAN_TYPE_HEADERS.join(', ')}.`
    );
  }

  const rows: ParsedLoanTypeRow[] = [];
  const errors: string[] = [];
  const seenCodes = new Map<string, number>();

  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const getCell = (colKey: (typeof LOAN_TYPE_HEADERS)[number]): unknown =>
      extractCellValue(row.getCell(headerColMap[colKey]));

    const rawCode = getCell('code');
    const rawName = getCell('name');
    const rawMaxDuration = getCell('max_duration_months');
    const rawScheme = getCell('financing_scheme');
    const rawMarkup = getCell('default_markup_percent');
    const rawInterest = getCell('interest_rate');
    const rawActive = getCell('is_active');

    const isBlankRow = [
      rawCode,
      rawName,
      rawMaxDuration,
      rawScheme,
      rawMarkup,
      rawInterest,
      rawActive,
    ].every((val) => cellValueToTrimmedString(val) === '');
    if (isBlankRow) {
      return;
    }

    const rowErrors: string[] = [];

    const code = cellValueToTrimmedString(rawCode).toUpperCase();
    if (!code) {
      rowErrors.push(`Baris ${rowNumber}: Kolom 'code' wajib diisi.`);
    } else if (seenCodes.has(code)) {
      rowErrors.push(
        `Baris ${rowNumber}: Kode jenis pinjaman "${code}" duplikat dengan baris ${seenCodes.get(code)}.`
      );
    } else {
      seenCodes.set(code, rowNumber);
    }

    const name = cellValueToTrimmedString(rawName);
    if (!name) {
      rowErrors.push(`Baris ${rowNumber}: Kolom 'name' wajib diisi.`);
    }

    const parsedMaxDuration = parseStrictNumber(rawMaxDuration, {
      allowEmpty: false,
      defaultValue: 1,
      min: 1,
      integerOnly: true,
    });
    if (!parsedMaxDuration.ok) {
      rowErrors.push(
        `Baris ${rowNumber}: max_duration_months tidak valid (${parsedMaxDuration.error}).`
      );
    }

    const rawSchemeStr = cellValueToTrimmedString(rawScheme).toUpperCase();
    let financing_scheme: FinancingScheme = 'CASH_ZERO_INTEREST';
    if (rawSchemeStr !== '') {
      if ((ALLOWED_FINANCING_SCHEMES as readonly string[]).includes(rawSchemeStr)) {
        financing_scheme = rawSchemeStr as FinancingScheme;
      } else {
        rowErrors.push(
          `Baris ${rowNumber}: financing_scheme "${cellValueToTrimmedString(
            rawScheme
          )}" tidak valid. Gunakan: ${ALLOWED_FINANCING_SCHEMES.join(', ')}.`
        );
      }
    }

    const parsedMarkup = parseStrictNumber(rawMarkup, {
      allowEmpty: true,
      defaultValue: 0,
      min: 0,
    });
    if (!parsedMarkup.ok) {
      rowErrors.push(
        `Baris ${rowNumber}: default_markup_percent tidak valid (${parsedMarkup.error}).`
      );
    }

    const parsedInterest = parseStrictNumber(rawInterest, {
      allowEmpty: true,
      defaultValue: 0,
      min: 0,
    });
    if (!parsedInterest.ok) {
      rowErrors.push(`Baris ${rowNumber}: interest_rate tidak valid (${parsedInterest.error}).`);
    }

    const parsedActive = parseFlexibleBoolean(rawActive, true);
    if (!parsedActive.ok) {
      rowErrors.push(`Baris ${rowNumber}: is_active tidak valid (${parsedActive.error}).`);
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      return;
    }

    if (
      parsedMaxDuration.ok &&
      parsedMaxDuration.value !== undefined &&
      parsedMarkup.ok &&
      parsedMarkup.value !== undefined &&
      parsedInterest.ok &&
      parsedInterest.value !== undefined &&
      parsedActive.ok &&
      parsedActive.value !== undefined
    ) {
      rows.push({
        code,
        name,
        max_duration_months: parsedMaxDuration.value,
        financing_scheme,
        default_markup_percent: parsedMarkup.value,
        interest_rate: parsedInterest.value,
        is_active: parsedActive.value,
      });
    }
  });

  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }

  if (rows.length === 0) {
    throw new Error('File Excel tidak memiliki baris data jenis pinjaman.');
  }

  return rows;
}
