import { describe, it, expect, vi, afterEach } from 'vitest';
import ExcelJS from 'exceljs';
import {
  LOAN_TYPE_HEADERS,
  LOAN_TYPE_EXCEL_FILENAME,
  LOAN_TYPE_SHEET_NAME,
  buildLoanTypesWorkbook,
  exportLoanTypesExcel,
  parseLoanTypesExcel,
} from './loanTypeExcel';
import type { LoanType } from '../services/koperasiService';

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

describe('loanTypeExcel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('mengekspor data LoanType dan mem-parse kembali secara round-trip 100% akurat', async () => {
    const sampleData: LoanType[] = [
      {
        id: 'loan-1',
        code: 'reguler',
        name: 'Pinjaman Reguler',
        max_duration_months: 12,
        financing_scheme: 'CASH_ZERO_INTEREST',
        default_markup_percent: 0,
        interest_rate: 0,
        is_active: true,
      },
      {
        id: 'loan-2',
        code: 'BARANG',
        name: 'Pembiayaan Elektronik',
        max_duration_months: 24,
        financing_scheme: 'GOODS_MARKUP',
        default_markup_percent: 7.5,
        interest_rate: 0.5,
        is_active: false,
      },
    ];

    const workbook = await buildLoanTypesWorkbook(sampleData);
    const worksheet = workbook.getWorksheet(LOAN_TYPE_SHEET_NAME);
    expect(worksheet).toBeDefined();
    expect(worksheet?.getRow(2).getCell(3).value).toBe(12);
    expect(typeof worksheet?.getRow(2).getCell(3).value).toBe('number');
    expect(worksheet?.getRow(3).getCell(5).value).toBe(7.5);
    expect(typeof worksheet?.getRow(3).getCell(5).value).toBe('number');

    const exportedBuffer = await exportLoanTypesExcel(sampleData, { autoSave: false });
    const parsed = await parseLoanTypesExcel(exportedBuffer);

    expect(parsed).toEqual([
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
        code: 'BARANG',
        name: 'Pembiayaan Elektronik',
        max_duration_months: 24,
        financing_scheme: 'GOODS_MARKUP',
        default_markup_percent: 7.5,
        interest_rate: 0.5,
        is_active: false,
      },
    ]);
  });

  it('menulis 2 baris contoh awal (REGULER dan DARURAT) jika daftar loanTypes kosong dan dapat di-parse round-trip', async () => {
    const buffer = await exportLoanTypesExcel([], { autoSave: false });
    const parsed = await parseLoanTypesExcel(buffer);

    expect(parsed).toHaveLength(2);
    expect(parsed.map((r) => r.code)).toEqual(['REGULER', 'DARURAT']);
    expect(parsed[0]).toEqual({
      code: 'REGULER',
      name: 'Pinjaman Reguler',
      max_duration_months: 12,
      financing_scheme: 'CASH_ZERO_INTEREST',
      default_markup_percent: 0,
      interest_rate: 0,
      is_active: true,
    });
    expect(parsed[1]).toEqual({
      code: 'DARURAT',
      name: 'Pinjaman Darurat',
      max_duration_months: 6,
      financing_scheme: 'CASH_ZERO_INTEREST',
      default_markup_percent: 0,
      interest_rate: 0,
      is_active: true,
    });
  });

  it('memicu unduhan browser dengan nama file master_jenis_pinjaman.xlsx saat autoSave aktif', async () => {
    const clickMock = vi.fn();
    const anchorMock = { href: '', download: '', click: clickMock };
    const createElementMock = vi.fn().mockReturnValue(anchorMock);
    const createObjectURLMock = vi.fn().mockReturnValue('blob:mock-loan-url');
    const revokeObjectURLMock = vi.fn();

    vi.stubGlobal('document', { createElement: createElementMock });
    vi.stubGlobal('window', {
      URL: {
        createObjectURL: createObjectURLMock,
        revokeObjectURL: revokeObjectURLMock,
      },
    });

    await exportLoanTypesExcel([]);

    expect(createElementMock).toHaveBeenCalledWith('a');
    expect(anchorMock.download).toBe(LOAN_TYPE_EXCEL_FILENAME);
    expect(anchorMock.href).toBe('blob:mock-loan-url');
    expect(clickMock).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:mock-loan-url');
  });

  it('Strict Header Guard: menolak file jika header salah, kolom wajib hilang, atau file template simpanan', async () => {
    const wbMissing = new ExcelJS.Workbook();
    const wsMissing = wbMissing.addWorksheet('Sheet1');
    wsMissing.addRow([
      'code',
      'name',
      'max_duration_months',
      'financing_scheme',
      'default_markup_percent',
      'interest_rate',
    ]);
    wsMissing.addRow(['REGULER', 'Pinjaman Reguler', 12, 'CASH_ZERO_INTEREST', 0, 0]);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbMissing))).rejects.toThrow(
      /Kolom wajib yang hilang: is_active/i
    );

    const wbWrong = new ExcelJS.Workbook();
    const wsWrong = wbWrong.addWorksheet('Sheet1');
    wsWrong.addRow(['kode', 'nama', 'tenor', 'skema', 'markup', 'bunga', 'aktif']);
    wsWrong.addRow(['REGULER', 'Pinjaman Reguler', 12, 'CASH_ZERO_INTEREST', 0, 0, 'TRUE']);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbWrong))).rejects.toThrow(
      /Header kolom Jenis Pinjaman tidak sesuai/i
    );

    const wbDepositTemplate = new ExcelJS.Workbook();
    const wsDepositTemplate = wbDepositTemplate.addWorksheet('Jenis Simpanan');
    wsDepositTemplate.addRow([
      'code',
      'name',
      'frequency_type',
      'default_amount',
      'can_be_withdrawn',
      'is_active',
    ]);
    wsDepositTemplate.addRow(['POKOK', 'Simpanan Pokok', 'one_time', 100000, 'FALSE', 'TRUE']);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbDepositTemplate))).rejects.toThrow(
      /template Jenis Simpanan, bukan Jenis Pinjaman/i
    );
  });

  it('menolak tenor < 1, tenor desimal, markup negatif, atau interest_rate negatif/NaN', async () => {
    const wbZeroTenor = new ExcelJS.Workbook();
    const wsZeroTenor = wbZeroTenor.addWorksheet('Jenis Pinjaman');
    wsZeroTenor.addRow([...LOAN_TYPE_HEADERS]);
    wsZeroTenor.addRow(['T0', 'Tenor Nol', 0, 'CASH_ZERO_INTEREST', 0, 0, 'TRUE']);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbZeroTenor))).rejects.toThrow(
      /max_duration_months tidak valid.*minimal harus 1/i
    );

    const wbDecimalTenor = new ExcelJS.Workbook();
    const wsDecimalTenor = wbDecimalTenor.addWorksheet('Jenis Pinjaman');
    wsDecimalTenor.addRow([...LOAN_TYPE_HEADERS]);
    wsDecimalTenor.addRow(['TDEC', 'Tenor Desimal', 6.5, 'CASH_ZERO_INTEREST', 0, 0, 'TRUE']);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbDecimalTenor))).rejects.toThrow(
      /max_duration_months tidak valid.*bilangan bulat/i
    );

    const wbNegMarkup = new ExcelJS.Workbook();
    const wsNegMarkup = wbNegMarkup.addWorksheet('Jenis Pinjaman');
    wsNegMarkup.addRow([...LOAN_TYPE_HEADERS]);
    wsNegMarkup.addRow(['MKP', 'Markup Negatif', 12, 'GOODS_MARKUP', -2.5, 0, 'TRUE']);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbNegMarkup))).rejects.toThrow(
      /default_markup_percent tidak valid.*negatif/i
    );

    const wbNanInterest = new ExcelJS.Workbook();
    const wsNanInterest = wbNanInterest.addWorksheet('Jenis Pinjaman');
    wsNanInterest.addRow([...LOAN_TYPE_HEADERS]);
    wsNanInterest.addRow(['INT1', 'Bunga Teks', 12, 'CASH_ZERO_INTEREST', 0, 'abc', 'TRUE']);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbNanInterest))).rejects.toThrow(
      /interest_rate tidak valid/i
    );
  });

  it('menolak code kosong, name kosong, duplikat code, dan financing_scheme tidak valid', async () => {
    const wbEmptyCode = new ExcelJS.Workbook();
    const wsEmptyCode = wbEmptyCode.addWorksheet('Jenis Pinjaman');
    wsEmptyCode.addRow([...LOAN_TYPE_HEADERS]);
    wsEmptyCode.addRow(['', 'Pinjaman Tanpa Kode', 12, 'CASH_ZERO_INTEREST', 0, 0, 'TRUE']);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbEmptyCode))).rejects.toThrow(
      /Kolom 'code' wajib diisi/i
    );

    const wbEmptyName = new ExcelJS.Workbook();
    const wsEmptyName = wbEmptyName.addWorksheet('Jenis Pinjaman');
    wsEmptyName.addRow([...LOAN_TYPE_HEADERS]);
    wsEmptyName.addRow(['KRD1', '  ', 12, 'CASH_ZERO_INTEREST', 0, 0, 'TRUE']);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbEmptyName))).rejects.toThrow(
      /Kolom 'name' wajib diisi/i
    );

    const wbDup = new ExcelJS.Workbook();
    const wsDup = wbDup.addWorksheet('Jenis Pinjaman');
    wsDup.addRow([...LOAN_TYPE_HEADERS]);
    wsDup.addRow(['reguler', 'Pinjaman 1', 12, 'CASH_ZERO_INTEREST', 0, 0, 'TRUE']);
    wsDup.addRow([' REGULER ', 'Pinjaman 2', 6, 'CASH_ZERO_INTEREST', 0, 0, 'TRUE']);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbDup))).rejects.toThrow(
      /Kode jenis pinjaman "REGULER" duplikat/i
    );

    const wbBadScheme = new ExcelJS.Workbook();
    const wsBadScheme = wbBadScheme.addWorksheet('Jenis Pinjaman');
    wsBadScheme.addRow([...LOAN_TYPE_HEADERS]);
    wsBadScheme.addRow(['KRD2', 'Skema Aneh', 12, 'FIXED_INTEREST', 0, 0, 'TRUE']);

    await expect(parseLoanTypesExcel(await workbookToBuffer(wbBadScheme))).rejects.toThrow(
      /financing_scheme "FIXED_INTEREST" tidak valid/i
    );
  });

  it('mem-parse financing_scheme kosong ke default CASH_ZERO_INTEREST dan boolean is_active fleksibel serta input File', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow([' CODE ', 'Name', 'max_duration_months', 'financing_scheme', 'default_markup_percent', 'interest_rate', 'IS_ACTIVE']);
    ws.addRow(['kredit_a', 'Kredit A', 10, '', '', '', 'YA']);
    ws.addRow(['kredit_b', 'Kredit B', '18', 'goods_markup', '5.5', '1,25', 'TIDAK']);
    ws.addRow(['kredit_c', 'Kredit C', 3, 'CASH_ZERO_INTEREST', 0, 0, 0]);

    const buffer = await workbookToBuffer(wb);
    const mockFile = {
      arrayBuffer: async () => buffer,
    } as unknown as File;

    const parsed = await parseLoanTypesExcel(mockFile);
    expect(parsed).toEqual([
      {
        code: 'KREDIT_A',
        name: 'Kredit A',
        max_duration_months: 10,
        financing_scheme: 'CASH_ZERO_INTEREST',
        default_markup_percent: 0,
        interest_rate: 0,
        is_active: true,
      },
      {
        code: 'KREDIT_B',
        name: 'Kredit B',
        max_duration_months: 18,
        financing_scheme: 'GOODS_MARKUP',
        default_markup_percent: 5.5,
        interest_rate: 1.25,
        is_active: false,
      },
      {
        code: 'KREDIT_C',
        name: 'Kredit C',
        max_duration_months: 3,
        financing_scheme: 'CASH_ZERO_INTEREST',
        default_markup_percent: 0,
        interest_rate: 0,
        is_active: false,
      },
    ]);
  });
});
