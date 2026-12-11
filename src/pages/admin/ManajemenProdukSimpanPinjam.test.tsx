import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ExcelJS from 'exceljs';
import ManajemenProdukSimpanPinjam, {
  DepositTypeImportModal,
  LoanTypeImportModal,
  evaluateDepositImportPreviewRows,
  evaluateLoanImportPreviewRows,
} from './ManajemenProdukSimpanPinjam';
import { DepositType, LoanType } from '../../services/koperasiService';
import {
  DEPOSIT_TYPE_HEADERS,
  exportDepositTypesExcel,
  parseDepositTypesExcel,
  ParsedDepositTypeRow,
} from '../../utils/depositTypeExcel';
import {
  LOAN_TYPE_HEADERS,
  exportLoanTypesExcel,
  parseLoanTypesExcel,
  ParsedLoanTypeRow,
} from '../../utils/loanTypeExcel';

// Mock AdminLayout
vi.mock('../../components/layout/AdminLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="admin-layout">{children}</div>
  ),
}));

// Mock FeedbackContext
vi.mock('../../context/FeedbackContext', () => ({
  useFeedback: () => ({
    showToast: vi.fn(),
    showConfirm: vi.fn().mockResolvedValue(true),
    showAlert: vi.fn(),
  }),
}));

describe('ManajemenProdukSimpanPinjam Page Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const sampleDepositTypes: DepositType[] = [
    {
      id: 'dep-1',
      code: 'SW',
      name: 'Simpanan Wajib',
      frequency_type: 'monthly',
      default_amount: 50000,
      effective_amount: 210000,
      can_be_withdrawn: false,
      is_active: true,
    },
    {
      id: 'dep-2',
      code: 'SP',
      name: 'Simpanan Pokok',
      frequency_type: 'one_time',
      default_amount: 100000,
      effective_amount: 100000,
      can_be_withdrawn: false,
      is_active: true,
    },
  ];

  const sampleLoanTypes: LoanType[] = [
    {
      id: 'loan-1',
      code: 'REGULER',
      name: 'Pinjaman Reguler',
      max_duration_months: 12,
      financing_scheme: 'CASH_ZERO_INTEREST',
      default_markup_percent: 0,
      interest_rate: 0,
      is_active: true,
    },
    {
      id: 'loan-2',
      code: 'PEMBIAYAAN_BARANG',
      name: 'Pembiayaan Barang',
      max_duration_months: 24,
      financing_scheme: 'GOODS_MARKUP',
      default_markup_percent: 10,
      interest_rate: 0,
      is_active: true,
    },
  ];

  it('renders deposit types with effective amount and badge when synced from active tier', () => {
    const html = renderToStaticMarkup(
      <ManajemenProdukSimpanPinjam
        initialDepositTypes={sampleDepositTypes}
        initialLoading={false}
      />
    );

    // SW should display the effective amount (210.000) and the sync badge
    expect(html).toContain('210.000');
    expect(html).toContain('* Sinkron Tarif Bertingkat');

    // SP should display 100.000 without the sync badge because effective matches default
    expect(html).toContain('100.000');
    expect(html).toContain('Simpanan Pokok');
    expect(html).toContain('Simpanan Wajib');
  });

  it('renders standard default_amount when effective_amount is not set', () => {
    const mockDepositTypes: DepositType[] = [
      {
        id: 'dep-3',
        code: 'SS',
        name: 'Simpanan Sukarela',
        frequency_type: 'monthly',
        default_amount: 75000,
        can_be_withdrawn: true,
        is_active: true,
      },
    ];

    const html = renderToStaticMarkup(
      <ManajemenProdukSimpanPinjam
        initialDepositTypes={mockDepositTypes}
        initialLoading={false}
      />
    );

    expect(html).toContain('75.000');
    expect(html).not.toContain('* Sinkron Tarif Bertingkat');
  });

  it('renders Simpanan Pokok with effective amount and badge when rate tier differs from default', () => {
    const mockDepositTypes: DepositType[] = [
      {
        id: 'dep-sp',
        code: 'SP',
        name: 'Simpanan Pokok',
        frequency_type: 'one_time',
        default_amount: 100000,
        effective_amount: 150000,
        can_be_withdrawn: false,
        is_active: true,
      },
    ];

    const html = renderToStaticMarkup(
      <ManajemenProdukSimpanPinjam
        initialDepositTypes={mockDepositTypes}
        initialLoading={false}
      />
    );

    expect(html).toContain('150.000');
    expect(html).toContain('* Sinkron Tarif Bertingkat');
    expect(html).toContain('Simpanan Pokok');
  });

  it('renders Eksport Template / Data and Import Excel buttons on Jenis Simpanan tab', () => {
    const html = renderToStaticMarkup(
      <ManajemenProdukSimpanPinjam
        initialDepositTypes={sampleDepositTypes}
        initialActiveTab="simpanan"
        initialLoading={false}
      />
    );

    expect(html).toContain('Daftar Jenis Simpanan');
    expect(html).toContain('Eksport Template / Data');
    expect(html).toContain('Import Excel');
    expect(html).toContain('Tambah Simpanan');
  });

  it('renders Eksport Template / Data and Import Excel buttons on Jenis Pinjaman tab', () => {
    const html = renderToStaticMarkup(
      <ManajemenProdukSimpanPinjam
        initialLoanTypes={sampleLoanTypes}
        initialActiveTab="pinjaman"
        initialLoading={false}
      />
    );

    expect(html).toContain('Daftar Jenis Pinjaman');
    expect(html).toContain('Eksport Template / Data');
    expect(html).toContain('Import Excel');
    expect(html).toContain('Tambah Pinjaman');
    expect(html).toContain('Tunai 0% Bunga');
    expect(html).toContain('Pembiayaan Barang (Markup 10%)');
  });

  it('opens DepositTypeImportModal when initialDepositImportOpen is true', () => {
    const html = renderToStaticMarkup(
      <ManajemenProdukSimpanPinjam
        initialDepositTypes={sampleDepositTypes}
        initialActiveTab="simpanan"
        initialDepositImportOpen={true}
        initialLoading={false}
      />
    );

    expect(html).toContain('Import Excel Jenis Simpanan');
    expect(html).toContain('Unduh Template / Data Saat Ini');
    expect(html).toContain('accept=".xlsx,.xls"');
    for (const header of DEPOSIT_TYPE_HEADERS) {
      expect(html).toContain(header);
    }
    expect(html).toContain('Simpan / Terapkan Impor');
  });

  it('opens LoanTypeImportModal when initialLoanImportOpen is true', () => {
    const html = renderToStaticMarkup(
      <ManajemenProdukSimpanPinjam
        initialLoanTypes={sampleLoanTypes}
        initialActiveTab="pinjaman"
        initialLoanImportOpen={true}
        initialLoading={false}
      />
    );

    expect(html).toContain('Import Excel Jenis Pinjaman');
    expect(html).toContain('Unduh Template / Data Saat Ini');
    expect(html).toContain('accept=".xlsx,.xls"');
    for (const header of LOAN_TYPE_HEADERS) {
      expect(html).toContain(header);
    }
    expect(html).toContain('Simpan / Terapkan Impor');
  });
});

describe('DepositTypeImportModal & Preview Evaluation', () => {
  const existingDeposits: DepositType[] = [
    {
      id: 'd-1',
      code: 'SW',
      name: 'Simpanan Wajib',
      frequency_type: 'monthly',
      default_amount: 50000,
      can_be_withdrawn: false,
      is_active: true,
    },
  ];

  it('returns empty markup when isOpen is false', () => {
    const html = renderToStaticMarkup(
      <DepositTypeImportModal
        isOpen={false}
        onClose={vi.fn()}
        existingDepositTypes={existingDeposits}
        onDownloadTemplate={vi.fn()}
        onApplyImport={vi.fn()}
      />
    );
    expect(html).toBe('');
  });

  it('shows clear error banner and disables apply button on fatal header error', () => {
    const errMsg =
      'File tidak sesuai! File ini merupakan template Jenis Pinjaman, bukan Jenis Simpanan.';
    const html = renderToStaticMarkup(
      <DepositTypeImportModal
        isOpen={true}
        onClose={vi.fn()}
        existingDepositTypes={existingDeposits}
        onDownloadTemplate={vi.fn()}
        onApplyImport={vi.fn()}
        initialFileName="jenis_pinjaman.xlsx"
        initialParseError={errMsg}
      />
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain(errMsg);
    expect(html).toMatch(/disabled=""[^>]*>Simpan \/ Terapkan Impor<\/button>/);
  });

  it('renders Baru and Perbarui badges and enables apply button for valid rows', () => {
    const previewRows: ParsedDepositTypeRow[] = [
      {
        code: 'sw',
        name: 'Simpanan Wajib Revisi',
        frequency_type: 'monthly',
        default_amount: 75000,
        can_be_withdrawn: false,
        is_active: true,
      },
      {
        code: 'SL',
        name: 'Simpanan Lebaran',
        frequency_type: 'yearly',
        default_amount: 100000,
        can_be_withdrawn: true,
        is_active: true,
      },
    ];

    const html = renderToStaticMarkup(
      <DepositTypeImportModal
        isOpen={true}
        onClose={vi.fn()}
        existingDepositTypes={existingDeposits}
        onDownloadTemplate={vi.fn()}
        onApplyImport={vi.fn()}
        initialFileName="master_jenis_simpanan.xlsx"
        initialParsedRows={previewRows}
      />
    );

    expect(html).toContain('Total: 2 baris');
    expect(html).toContain('Baru: 1');
    expect(html).toContain('Perbarui: 1');
    expect(html).toContain('Perbarui');
    expect(html).toContain('Baru');
    expect(html).toContain('Simpanan Wajib Revisi');
    expect(html).toContain('Simpanan Lebaran');
    expect(html).not.toMatch(/disabled=""[^>]*>Simpan \/ Terapkan Impor<\/button>/);
  });

  it('flags invalid deposit rows with Error badge and excludes them from validRows', () => {
    const rawRows = [
      {
        code: 'SW',
        name: 'Simpanan Wajib',
        frequency_type: 'weekly' as any,
        default_amount: -500,
        can_be_withdrawn: false,
        is_active: true,
      },
    ];

    const summary = evaluateDepositImportPreviewRows(rawRows, existingDeposits);
    expect(summary.errorCount).toBe(1);
    expect(summary.validRows).toHaveLength(0);
    expect(summary.rows[0].status).toBe('ERROR');

    const html = renderToStaticMarkup(
      <DepositTypeImportModal
        isOpen={true}
        onClose={vi.fn()}
        existingDepositTypes={existingDeposits}
        onDownloadTemplate={vi.fn()}
        onApplyImport={vi.fn()}
        initialFileName="invalid_simpanan.xlsx"
        initialParsedRows={rawRows}
      />
    );

    expect(html).toContain('Bermasalah: 1');
    expect(html).toContain('Error');
    expect(html).toContain('frequency_type &quot;weekly&quot;');
    expect(html).toMatch(/disabled=""[^>]*>Simpan \/ Terapkan Impor<\/button>/);
  });

  it('supports round-trip export -> parse -> preview classification (Baru vs Perbarui) and rejects Loan file', async () => {
    const exportedBuffer = await exportDepositTypesExcel(existingDeposits, { autoSave: false });
    const parsedFromExport = await parseDepositTypesExcel(exportedBuffer);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(exportedBuffer);
    wb.worksheets[0].addRow(['SL', 'Simpanan Lebaran', 'yearly', 125000, 'TRUE', 'TRUE']);
    const modifiedBuffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;

    const parsedCombined = await parseDepositTypesExcel(modifiedBuffer);
    expect(parsedFromExport).toHaveLength(1);
    expect(parsedCombined).toHaveLength(2);

    const summary = evaluateDepositImportPreviewRows(parsedCombined, existingDeposits);
    expect(summary.updateCount).toBe(1);
    expect(summary.newCount).toBe(1);
    expect(summary.errorCount).toBe(0);
    expect(summary.rows.map((r) => r.status)).toEqual(['UPDATE', 'NEW']);

    // Cross-template Strict Header Guard rejection
    const loanBuffer = await exportLoanTypesExcel([], { autoSave: false });
    await expect(parseDepositTypesExcel(loanBuffer)).rejects.toThrow(/Jenis Pinjaman/);
  });
});

describe('LoanTypeImportModal & Preview Evaluation', () => {
  const existingLoans: LoanType[] = [
    {
      id: 'l-1',
      code: 'REGULER',
      name: 'Pinjaman Reguler',
      max_duration_months: 12,
      financing_scheme: 'CASH_ZERO_INTEREST',
      default_markup_percent: 0,
      interest_rate: 0,
      is_active: true,
    },
  ];

  it('returns empty markup when isOpen is false', () => {
    const html = renderToStaticMarkup(
      <LoanTypeImportModal
        isOpen={false}
        onClose={vi.fn()}
        existingLoanTypes={existingLoans}
        onDownloadTemplate={vi.fn()}
        onApplyImport={vi.fn()}
      />
    );
    expect(html).toBe('');
  });

  it('shows clear error banner and disables apply button on Strict Header Guard failure', () => {
    const errMsg =
      'File tidak sesuai! File ini merupakan template Jenis Simpanan, bukan Jenis Pinjaman.';
    const html = renderToStaticMarkup(
      <LoanTypeImportModal
        isOpen={true}
        onClose={vi.fn()}
        existingLoanTypes={existingLoans}
        onDownloadTemplate={vi.fn()}
        onApplyImport={vi.fn()}
        initialFileName="jenis_simpanan.xlsx"
        initialParseError={errMsg}
      />
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain(errMsg);
    expect(html).toMatch(/disabled=""[^>]*>Simpan \/ Terapkan Impor<\/button>/);
  });

  it('renders Baru and Perbarui badges for LoanType preview rows', () => {
    const previewRows: ParsedLoanTypeRow[] = [
      {
        code: 'reguler',
        name: 'Pinjaman Reguler Updated',
        max_duration_months: 18,
        financing_scheme: 'CASH_ZERO_INTEREST',
        default_markup_percent: 0,
        interest_rate: 0,
        is_active: true,
      },
      {
        code: 'ELEKTRONIK',
        name: 'Kredit Elektronik',
        max_duration_months: 12,
        financing_scheme: 'GOODS_MARKUP',
        default_markup_percent: 8.5,
        interest_rate: 0,
        is_active: true,
      },
    ];

    const html = renderToStaticMarkup(
      <LoanTypeImportModal
        isOpen={true}
        onClose={vi.fn()}
        existingLoanTypes={existingLoans}
        onDownloadTemplate={vi.fn()}
        onApplyImport={vi.fn()}
        initialFileName="master_jenis_pinjaman.xlsx"
        initialParsedRows={previewRows}
      />
    );

    expect(html).toContain('Total: 2 baris');
    expect(html).toContain('Baru: 1');
    expect(html).toContain('Perbarui: 1');
    expect(html).toContain('Pinjaman Reguler Updated');
    expect(html).toContain('Kredit Elektronik');
    expect(html).toContain('Pembiayaan Barang (Markup)');
    expect(html).toContain('8.5% / 0%');
    expect(html).not.toMatch(/disabled=""[^>]*>Simpan \/ Terapkan Impor<\/button>/);
  });

  it('flags invalid loan rows with Error badge and excludes them from validRows', () => {
    const rawRows = [
      {
        code: 'BADLOAN',
        name: 'Pinjaman Salah',
        max_duration_months: 0,
        financing_scheme: 'INVALID_SCHEME' as any,
        default_markup_percent: -1,
        interest_rate: 0,
        is_active: true,
      },
    ];

    const summary = evaluateLoanImportPreviewRows(rawRows, existingLoans);
    expect(summary.errorCount).toBe(1);
    expect(summary.validRows).toHaveLength(0);
    expect(summary.rows[0].status).toBe('ERROR');

    const html = renderToStaticMarkup(
      <LoanTypeImportModal
        isOpen={true}
        onClose={vi.fn()}
        existingLoanTypes={existingLoans}
        onDownloadTemplate={vi.fn()}
        onApplyImport={vi.fn()}
        initialFileName="invalid_pinjaman.xlsx"
        initialParsedRows={rawRows}
      />
    );

    expect(html).toContain('Bermasalah: 1');
    expect(html).toContain('max_duration_months harus bilangan bulat &gt;= 1');
    expect(html).toMatch(/disabled=""[^>]*>Simpan \/ Terapkan Impor<\/button>/);
  });

  it('supports round-trip export -> parse -> preview classification (Baru vs Perbarui) and rejects Deposit file', async () => {
    const exportedBuffer = await exportLoanTypesExcel(existingLoans, { autoSave: false });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(exportedBuffer);
    wb.worksheets[0].addRow([
      'PEMBIAYAAN_BARANG',
      'Pembiayaan Barang',
      24,
      'GOODS_MARKUP',
      10,
      0,
      'TRUE',
    ]);
    const modifiedBuffer = (await wb.xlsx.writeBuffer()) as ArrayBuffer;

    const parsedCombined = await parseLoanTypesExcel(modifiedBuffer);
    expect(parsedCombined).toHaveLength(2);

    const summary = evaluateLoanImportPreviewRows(parsedCombined, existingLoans);
    expect(summary.updateCount).toBe(1);
    expect(summary.newCount).toBe(1);
    expect(summary.errorCount).toBe(0);
    expect(summary.rows.map((r) => r.status)).toEqual(['UPDATE', 'NEW']);

    // Cross-template Strict Header Guard rejection
    const depositBuffer = await exportDepositTypesExcel([], { autoSave: false });
    await expect(parseLoanTypesExcel(depositBuffer)).rejects.toThrow(/Jenis Simpanan/);
  });
});
