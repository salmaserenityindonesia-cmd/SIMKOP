import { describe, it, expect, vi, afterEach } from 'vitest';
import ExcelJS from 'exceljs';
import {
  DEPOSIT_TYPE_HEADERS,
  DEPOSIT_TYPE_EXCEL_FILENAME,
  DEPOSIT_TYPE_SHEET_NAME,
  buildDepositTypesWorkbook,
  exportDepositTypesExcel,
  parseDepositTypesExcel,
} from './depositTypeExcel';
import type { DepositType } from '../services/depositManagementService';

async function workbookToBuffer(wb: ExcelJS.Workbook): Promise<ArrayBuffer> {
  const raw: unknown = await wb.xlsx.writeBuffer();
  if (raw instanceof ArrayBuffer) {
    return raw;
  }
  if (ArrayBuffer.isView(raw)) {
    return raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  }
  throw new Error('Unexpected buffer type from ExcelJS');
}

describe('depositTypeExcel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('mengekspor data DepositType dan mem-parse kembali secara round-trip 100% akurat', async () => {
    const sampleData: DepositType[] = [
      {
        id: 'dep-1',
        code: 'sp',
        name: 'Simpanan Pokok',
        frequency_type: 'one_time',
        default_amount: 100000,
        can_be_withdrawn: false,
        is_active: true,
        effective_amount: 150000,
        rate_source: 'tier',
      },
      {
        id: 'dep-2',
        code: 'sw',
        name: 'Simpanan Wajib',
        frequency_type: 'monthly',
        default_amount: 50000,
        can_be_withdrawn: false,
        is_active: true,
      },
      {
        id: 'dep-3',
        code: 'SS',
        name: 'Simpanan Sukarela',
        frequency_type: 'voluntary',
        default_amount: 0,
        can_be_withdrawn: true,
        is_active: false,
      },
    ];

    const workbook = await buildDepositTypesWorkbook(sampleData);
    const worksheet = workbook.getWorksheet(DEPOSIT_TYPE_SHEET_NAME);
    expect(worksheet).toBeDefined();
    expect(worksheet?.getRow(2).getCell(4).value).toBe(100000);
    expect(typeof worksheet?.getRow(2).getCell(4).value).toBe('number');

    const exportedBuffer = await exportDepositTypesExcel(sampleData, { autoSave: false });
    const parsed = await parseDepositTypesExcel(exportedBuffer);

    expect(parsed).toEqual([
      {
        code: 'SP',
        name: 'Simpanan Pokok',
        frequency_type: 'one_time',
        default_amount: 100000,
        can_be_withdrawn: false,
        is_active: true,
      },
      {
        code: 'SW',
        name: 'Simpanan Wajib',
        frequency_type: 'monthly',
        default_amount: 50000,
        can_be_withdrawn: false,
        is_active: true,
      },
      {
        code: 'SS',
        name: 'Simpanan Sukarela',
        frequency_type: 'voluntary',
        default_amount: 0,
        can_be_withdrawn: true,
        is_active: false,
      },
    ]);
  });

  it('menulis 2 baris contoh awal (POKOK dan WAJIB) jika daftar depositTypes kosong dan dapat di-parse round-trip', async () => {
    const buffer = await exportDepositTypesExcel([], { autoSave: false });
    const parsed = await parseDepositTypesExcel(buffer);

    expect(parsed).toHaveLength(2);
    expect(parsed.map((r) => r.code)).toEqual(['POKOK', 'WAJIB']);
    expect(parsed[0]).toEqual({
      code: 'POKOK',
      name: 'Simpanan Pokok',
      frequency_type: 'one_time',
      default_amount: 100000,
      can_be_withdrawn: false,
      is_active: true,
    });
    expect(parsed[1]).toEqual({
      code: 'WAJIB',
      name: 'Simpanan Wajib',
      frequency_type: 'monthly',
      default_amount: 50000,
      can_be_withdrawn: false,
      is_active: true,
    });
  });

  it('memicu unduhan browser dengan nama file master_jenis_simpanan.xlsx saat autoSave aktif', async () => {
    const clickMock = vi.fn();
    const anchorMock = { href: '', download: '', click: clickMock };
    const createElementMock = vi.fn().mockReturnValue(anchorMock);
    const createObjectURLMock = vi.fn().mockReturnValue('blob:mock-deposit-url');
    const revokeObjectURLMock = vi.fn();

    vi.stubGlobal('document', { createElement: createElementMock });
    vi.stubGlobal('window', {
      URL: {
        createObjectURL: createObjectURLMock,
        revokeObjectURL: revokeObjectURLMock,
      },
    });

    await exportDepositTypesExcel([]);

    expect(createElementMock).toHaveBeenCalledWith('a');
    expect(anchorMock.download).toBe(DEPOSIT_TYPE_EXCEL_FILENAME);
    expect(anchorMock.href).toBe('blob:mock-deposit-url');
    expect(clickMock).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-deposit-url');
  });

  it('mendukung input objek File dan header case-insensitive dengan spasi', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow([' CODE ', 'Name', ' frequency_type ', 'DEFAULT_AMOUNT', 'Can_Be_Withdrawn', 'is_active']);
    ws.addRow(['  sl ', 'Simpanan Lebaran', 'YEARLY', 250000, 'YA', 'TRUE']);

    const buffer = await workbookToBuffer(wb);
    const mockFile = {
      arrayBuffer: async () => buffer,
    } as unknown as File;

    const parsed = await parseDepositTypesExcel(mockFile);
    expect(parsed).toEqual([
      {
        code: 'SL',
        name: 'Simpanan Lebaran',
        frequency_type: 'yearly',
        default_amount: 250000,
        can_be_withdrawn: true,
        is_active: true,
      },
    ]);
  });

  it('Strict Header Guard: menolak file jika ada kolom wajib yang hilang atau nama header salah', async () => {
    const wbMissing = new ExcelJS.Workbook();
    const wsMissing = wbMissing.addWorksheet('Sheet1');
    wsMissing.addRow(['code', 'name', 'frequency_type', 'default_amount', 'can_be_withdrawn']);
    wsMissing.addRow(['SP', 'Simpanan Pokok', 'one_time', 100000, 'FALSE']);

    await expect(parseDepositTypesExcel(await workbookToBuffer(wbMissing))).rejects.toThrow(
      /Kolom wajib yang hilang: is_active/i
    );

    const wbWrongName = new ExcelJS.Workbook();
    const wsWrongName = wbWrongName.addWorksheet('Sheet1');
    wsWrongName.addRow(['kode', 'nama', 'frequency_type', 'default_amount', 'can_be_withdrawn', 'is_active']);
    wsWrongName.addRow(['SP', 'Simpanan Pokok', 'one_time', 100000, 'FALSE', 'TRUE']);

    await expect(parseDepositTypesExcel(await workbookToBuffer(wbWrongName))).rejects.toThrow(
      /Kolom wajib yang hilang: code, name/i
    );

    const wbLoanTemplate = new ExcelJS.Workbook();
    const wsLoanTemplate = wbLoanTemplate.addWorksheet('Jenis Pinjaman');
    wsLoanTemplate.addRow([
      'code',
      'name',
      'max_duration_months',
      'financing_scheme',
      'default_markup_percent',
      'interest_rate',
      'is_active',
    ]);
    wsLoanTemplate.addRow(['REGULER', 'Pinjaman Reguler', 12, 'CASH_ZERO_INTEREST', 0, 0, 'TRUE']);

    await expect(parseDepositTypesExcel(await workbookToBuffer(wbLoanTemplate))).rejects.toThrow(
      /template Jenis Pinjaman, bukan Jenis Simpanan/i
    );
  });

  it('menolak baris dengan code kosong, name kosong, atau code duplikat (case-insensitive)', async () => {
    const wbEmptyCode = new ExcelJS.Workbook();
    const wsEmptyCode = wbEmptyCode.addWorksheet('Jenis Simpanan');
    wsEmptyCode.addRow([...DEPOSIT_TYPE_HEADERS]);
    wsEmptyCode.addRow(['   ', 'Simpanan Tanpa Kode', 'monthly', 10000, 'FALSE', 'TRUE']);

    await expect(parseDepositTypesExcel(await workbookToBuffer(wbEmptyCode))).rejects.toThrow(
      /Kolom 'code' wajib diisi/i
    );

    const wbEmptyName = new ExcelJS.Workbook();
    const wsEmptyName = wbEmptyName.addWorksheet('Jenis Simpanan');
    wsEmptyName.addRow([...DEPOSIT_TYPE_HEADERS]);
    wsEmptyName.addRow(['SB', '   ', 'monthly', 10000, 'FALSE', 'TRUE']);

    await expect(parseDepositTypesExcel(await workbookToBuffer(wbEmptyName))).rejects.toThrow(
      /Kolom 'name' wajib diisi/i
    );

    const wbDup = new ExcelJS.Workbook();
    const wsDup = wbDup.addWorksheet('Jenis Simpanan');
    wsDup.addRow([...DEPOSIT_TYPE_HEADERS]);
    wsDup.addRow(['sp', 'Simpanan Pokok 1', 'one_time', 100000, 'FALSE', 'TRUE']);
    wsDup.addRow([' SP ', 'Simpanan Pokok 2', 'one_time', 200000, 'FALSE', 'TRUE']);

    await expect(parseDepositTypesExcel(await workbookToBuffer(wbDup))).rejects.toThrow(
      /Kode jenis simpanan "SP" duplikat/i
    );
  });

  it('mem-parse boolean secara fleksibel (TRUE/YA/1/true & FALSE/TIDAK/0/false) dan menolak nilai boolean tidak valid', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Jenis Simpanan');
    ws.addRow([...DEPOSIT_TYPE_HEADERS]);
    ws.addRow(['A1', 'Produk 1', 'monthly', 10000, 'TRUE', 'YA']);
    ws.addRow(['A2', 'Produk 2', 'once', 20000, '1', true]);
    ws.addRow(['A3', 'Produk 3', 'yearly', 30000, 'FALSE', 'TIDAK']);
    ws.addRow(['A4', 'Produk 4', '', 40000, '0', false]);

    const parsed = await parseDepositTypesExcel(await workbookToBuffer(wb));
    expect(parsed).toEqual([
      {
        code: 'A1',
        name: 'Produk 1',
        frequency_type: 'monthly',
        default_amount: 10000,
        can_be_withdrawn: true,
        is_active: true,
      },
      {
        code: 'A2',
        name: 'Produk 2',
        frequency_type: 'once',
        default_amount: 20000,
        can_be_withdrawn: true,
        is_active: true,
      },
      {
        code: 'A3',
        name: 'Produk 3',
        frequency_type: 'yearly',
        default_amount: 30000,
        can_be_withdrawn: false,
        is_active: false,
      },
      {
        code: 'A4',
        name: 'Produk 4',
        frequency_type: 'monthly',
        default_amount: 40000,
        can_be_withdrawn: false,
        is_active: false,
      },
    ]);

    const wbBadBool = new ExcelJS.Workbook();
    const wsBadBool = wbBadBool.addWorksheet('Jenis Simpanan');
    wsBadBool.addRow([...DEPOSIT_TYPE_HEADERS]);
    wsBadBool.addRow(['A5', 'Produk 5', 'monthly', 10000, 'MUNGKIN', 'TRUE']);

    await expect(parseDepositTypesExcel(await workbookToBuffer(wbBadBool))).rejects.toThrow(
      /can_be_withdrawn tidak valid/i
    );
  });

  it('menolak default_amount negatif atau NaN serta frequency_type tidak valid', async () => {
    const wbNeg = new ExcelJS.Workbook();
    const wsNeg = wbNeg.addWorksheet('Jenis Simpanan');
    wsNeg.addRow([...DEPOSIT_TYPE_HEADERS]);
    wsNeg.addRow(['NEG', 'Simpanan Negatif', 'monthly', -5000, 'FALSE', 'TRUE']);

    await expect(parseDepositTypesExcel(await workbookToBuffer(wbNeg))).rejects.toThrow(
      /default_amount tidak valid.*negatif/i
    );

    const wbNan = new ExcelJS.Workbook();
    const wsNan = wbNan.addWorksheet('Jenis Simpanan');
    wsNan.addRow([...DEPOSIT_TYPE_HEADERS]);
    wsNan.addRow(['NAN1', 'Simpanan Teks', 'monthly', 'bukan-angka', 'FALSE', 'TRUE']);

    await expect(parseDepositTypesExcel(await workbookToBuffer(wbNan))).rejects.toThrow(
      /default_amount tidak valid/i
    );

    const wbFreq = new ExcelJS.Workbook();
    const wsFreq = wbFreq.addWorksheet('Jenis Simpanan');
    wsFreq.addRow([...DEPOSIT_TYPE_HEADERS]);
    wsFreq.addRow(['FRQ', 'Simpanan Mingguan', 'weekly', 10000, 'FALSE', 'TRUE']);

    await expect(parseDepositTypesExcel(await workbookToBuffer(wbFreq))).rejects.toThrow(
      /frequency_type "weekly" tidak valid/i
    );
  });
});
