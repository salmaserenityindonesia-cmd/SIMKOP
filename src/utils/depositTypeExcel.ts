import ExcelJS from 'exceljs';
import type { DepositType } from '../services/depositManagementService';

export const DEPOSIT_TYPE_HEADERS = [
  'code',
  'name',
  'frequency_type',
  'default_amount',
  'can_be_withdrawn',
  'is_active',
] as const;

export const DEPOSIT_TYPE_EXCEL_FILENAME = 'master_jenis_simpanan.xlsx';
export const DEPOSIT_TYPE_SHEET_NAME = 'Jenis Simpanan';

export const ALLOWED_DEPOSIT_FREQUENCY_TYPES = [
  'one_time',
  'once',
  'monthly',
  'yearly',
  'voluntary',
] as const;

export type DepositFrequencyType = (typeof ALLOWED_DEPOSIT_FREQUENCY_TYPES)[number];

export interface ParsedDepositTypeRow {
  code: string;
  name: string;
  frequency_type: DepositFrequencyType;
  default_amount: number;
  can_be_withdrawn: boolean;
  is_active: boolean;
}

export interface ExportDepositTypesOptions {
  autoSave?: boolean;
}

const SAMPLE_DEPOSIT_TYPES: ParsedDepositTypeRow[] = [
  {
    code: 'POKOK',
    name: 'Simpanan Pokok',
    frequency_type: 'one_time',
    default_amount: 100000,
    can_be_withdrawn: false,
    is_active: true,
  },
  {
    code: 'WAJIB',
    name: 'Simpanan Wajib',
    frequency_type: 'monthly',
    default_amount: 50000,
    can_be_withdrawn: false,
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

function parseNonNegativeAmount(
  raw: unknown,
  defaultValue: number
): ParseFieldResult<number> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: defaultValue };
  }
  if (typeof raw === 'boolean' || raw instanceof Date) {
    return { ok: false, error: `nilai "${String(raw)}" bukan angka yang valid` };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { ok: false, error: 'nilai bukan angka yang valid (NaN/Infinity)' };
    }
    if (raw < 0) {
      return { ok: false, error: `nilai ${raw} tidak boleh negatif` };
    }
    return { ok: true, value: raw };
  }

  const trimmed = String(raw).trim();
  if (trimmed === '') {
    return { ok: true, value: defaultValue };
  }

  const withoutCurrency = trimmed.replace(/^rp\.?\s*/i, '').trim();
  if (!withoutCurrency) {
    return { ok: false, error: `nilai "${trimmed}" bukan angka yang valid` };
  }
  if (/^-/.test(withoutCurrency)) {
    return { ok: false, error: `nilai "${trimmed}" tidak boleh negatif` };
  }
  if (!/^[\d.,]+$/.test(withoutCurrency)) {
    return { ok: false, error: `nilai "${trimmed}" bukan angka yang valid` };
  }

  let normalizedNumber: number;
  if (/^\d+$/.test(withoutCurrency)) {
    normalizedNumber = Number(withoutCurrency);
  } else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(withoutCurrency)) {
    normalizedNumber = Number(withoutCurrency.replace(/\./g, '').replace(',', '.'));
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(withoutCurrency)) {
    normalizedNumber = Number(withoutCurrency.replace(/,/g, ''));
  } else if (/^\d+([.,]\d+)?$/.test(withoutCurrency)) {
    normalizedNumber = Number(withoutCurrency.replace(',', '.'));
  } else {
    return { ok: false, error: `format angka "${trimmed}" tidak valid` };
  }

  if (!Number.isFinite(normalizedNumber)) {
    return { ok: false, error: `nilai "${trimmed}" bukan angka yang valid` };
  }
  if (normalizedNumber < 0) {
    return { ok: false, error: `nilai "${trimmed}" tidak boleh negatif` };
  }
  return { ok: true, value: normalizedNumber };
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
 * Membangun workbook Excel (.xlsx) Master Jenis Simpanan siap round-trip.
 */
export async function buildDepositTypesWorkbook(
  depositTypes: DepositType[]
): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(DEPOSIT_TYPE_SHEET_NAME);

  sheet.columns = [
    { header: DEPOSIT_TYPE_HEADERS[0], key: 'code', width: 16 },
    { header: DEPOSIT_TYPE_HEADERS[1], key: 'name', width: 28 },
    { header: DEPOSIT_TYPE_HEADERS[2], key: 'frequency_type', width: 18 },
    { header: DEPOSIT_TYPE_HEADERS[3], key: 'default_amount', width: 18 },
    { header: DEPOSIT_TYPE_HEADERS[4], key: 'can_be_withdrawn', width: 18 },
    { header: DEPOSIT_TYPE_HEADERS[5], key: 'is_active', width: 14 },
  ];

  sheet.getColumn('code').numFmt = '@';
  sheet.getColumn('default_amount').numFmt = '#,##0';

  const rowsToWrite =
    depositTypes && depositTypes.length > 0
      ? depositTypes.map((dt) => ({
          code: String(dt.code ?? '').trim().toUpperCase(),
          name: String(dt.name ?? '').trim(),
          frequency_type: String(dt.frequency_type || 'monthly').trim().toLowerCase(),
          default_amount: Number(dt.default_amount ?? 0),
          can_be_withdrawn: dt.can_be_withdrawn ? 'TRUE' : 'FALSE',
          is_active: dt.is_active !== false ? 'TRUE' : 'FALSE',
        }))
      : SAMPLE_DEPOSIT_TYPES.map((sample) => ({
          code: sample.code,
          name: sample.name,
          frequency_type: sample.frequency_type,
          default_amount: sample.default_amount,
          can_be_withdrawn: sample.can_be_withdrawn ? 'TRUE' : 'FALSE',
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
 * Mengekspor daftar Jenis Simpanan ke file Excel `master_jenis_simpanan.xlsx`
 * dan mengembalikan ArrayBuffer-nya.
 */
export async function exportDepositTypesExcel(
  depositTypes: DepositType[],
  options?: ExportDepositTypesOptions
): Promise<ArrayBuffer> {
  const workbook = await buildDepositTypesWorkbook(depositTypes);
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
      link.download = DEPOSIT_TYPE_EXCEL_FILENAME;
      link.click();
      if (typeof urlApi.revokeObjectURL === 'function') {
        urlApi.revokeObjectURL(url);
      }
    }
  }

  return arrayBuffer;
}

/**
 * Mem-parse dan memvalidasi file Excel Master Jenis Simpanan dengan Strict Header Guard.
 */
export async function parseDepositTypesExcel(
  file: File | ArrayBuffer | Uint8Array
): Promise<ParsedDepositTypeRow[]> {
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
    headerColMap['max_duration_months'] !== undefined ||
    headerColMap['financing_scheme'] !== undefined ||
    headerColMap['default_markup_percent'] !== undefined
  ) {
    throw new Error(
      'File tidak sesuai! File ini merupakan template Jenis Pinjaman, bukan Jenis Simpanan.'
    );
  }

  if (duplicateHeaders.length > 0) {
    throw new Error(
      `Header kolom duplikat ditemukan pada baris pertama: ${duplicateHeaders.join(', ')}.`
    );
  }

  const missingHeaders = DEPOSIT_TYPE_HEADERS.filter(
    (requiredHeader) => headerColMap[requiredHeader] === undefined
  );

  if (missingHeaders.length > 0) {
    throw new Error(
      `Header kolom Jenis Simpanan tidak sesuai. Kolom wajib yang hilang: ${missingHeaders.join(
        ', '
      )}. Pastikan baris pertama memuat kolom: ${DEPOSIT_TYPE_HEADERS.join(', ')}.`
    );
  }

  const rows: ParsedDepositTypeRow[] = [];
  const errors: string[] = [];
  const seenCodes = new Map<string, number>();

  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;

    const getCell = (colKey: (typeof DEPOSIT_TYPE_HEADERS)[number]): unknown =>
      extractCellValue(row.getCell(headerColMap[colKey]));

    const rawCode = getCell('code');
    const rawName = getCell('name');
    const rawFreq = getCell('frequency_type');
    const rawAmount = getCell('default_amount');
    const rawWithdrawn = getCell('can_be_withdrawn');
    const rawActive = getCell('is_active');

    const isBlankRow = [rawCode, rawName, rawFreq, rawAmount, rawWithdrawn, rawActive].every(
      (val) => cellValueToTrimmedString(val) === ''
    );
    if (isBlankRow) {
      return;
    }

    const rowErrors: string[] = [];

    const code = cellValueToTrimmedString(rawCode).toUpperCase();
    if (!code) {
      rowErrors.push(`Baris ${rowNumber}: Kolom 'code' wajib diisi.`);
    } else if (seenCodes.has(code)) {
      rowErrors.push(
        `Baris ${rowNumber}: Kode jenis simpanan "${code}" duplikat dengan baris ${seenCodes.get(code)}.`
      );
    } else {
      seenCodes.set(code, rowNumber);
    }

    const name = cellValueToTrimmedString(rawName);
    if (!name) {
      rowErrors.push(`Baris ${rowNumber}: Kolom 'name' wajib diisi.`);
    }

    const rawFreqStr = cellValueToTrimmedString(rawFreq).toLowerCase();
    let frequency_type: DepositFrequencyType = 'monthly';
    if (rawFreqStr !== '') {
      if ((ALLOWED_DEPOSIT_FREQUENCY_TYPES as readonly string[]).includes(rawFreqStr)) {
        frequency_type = rawFreqStr as DepositFrequencyType;
      } else {
        rowErrors.push(
          `Baris ${rowNumber}: frequency_type "${cellValueToTrimmedString(
            rawFreq
          )}" tidak valid. Gunakan: ${ALLOWED_DEPOSIT_FREQUENCY_TYPES.join(', ')}.`
        );
      }
    }

    const parsedAmount = parseNonNegativeAmount(rawAmount, 0);
    if (!parsedAmount.ok) {
      rowErrors.push(`Baris ${rowNumber}: default_amount tidak valid (${parsedAmount.error}).`);
    }

    const parsedWithdrawn = parseFlexibleBoolean(rawWithdrawn, false);
    if (!parsedWithdrawn.ok) {
      rowErrors.push(`Baris ${rowNumber}: can_be_withdrawn tidak valid (${parsedWithdrawn.error}).`);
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
      parsedAmount.ok &&
      parsedAmount.value !== undefined &&
      parsedWithdrawn.ok &&
      parsedWithdrawn.value !== undefined &&
      parsedActive.ok &&
      parsedActive.value !== undefined
    ) {
      rows.push({
        code,
        name,
        frequency_type,
        default_amount: parsedAmount.value,
        can_be_withdrawn: parsedWithdrawn.value,
        is_active: parsedActive.value,
      });
    }
  });

  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }

  if (rows.length === 0) {
    throw new Error('File Excel tidak memiliki baris data jenis simpanan.');
  }

  return rows;
}
