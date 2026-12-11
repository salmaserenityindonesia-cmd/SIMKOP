import React, { useMemo, useRef, useState, useEffect } from 'react';
import { 
  getDepositTypes, 
  addDepositType, 
  updateDepositType, 
  deleteDepositType, 
  upsertDepositTypes,
  getLoanTypes, 
  addLoanType, 
  updateLoanType, 
  deleteLoanType,
  upsertLoanTypes,
  BatchUpsertResult,
  DepositType,
  LoanType
} from '../../services/koperasiService';
import { clearTierCache } from '../../services/savingsRateService';
import { formatCurrency } from '../../utils/formatCurrency';
import {
  ALLOWED_DEPOSIT_FREQUENCY_TYPES,
  DEPOSIT_TYPE_EXCEL_FILENAME,
  DEPOSIT_TYPE_HEADERS,
  exportDepositTypesExcel,
  parseDepositTypesExcel,
  ParsedDepositTypeRow,
} from '../../utils/depositTypeExcel';
import {
  ALLOWED_FINANCING_SCHEMES,
  LOAN_TYPE_EXCEL_FILENAME,
  LOAN_TYPE_HEADERS,
  exportLoanTypesExcel,
  parseLoanTypesExcel,
  ParsedLoanTypeRow,
} from '../../utils/loanTypeExcel';
import AdminLayout from '../../components/layout/AdminLayout';
import { useFeedback } from '../../context/FeedbackContext';

export interface ManajemenProdukSimpanPinjamProps {
  initialDepositTypes?: DepositType[];
  initialLoanTypes?: LoanType[];
  initialLoading?: boolean;
  initialActiveTab?: 'simpanan' | 'pinjaman';
  initialDepositImportOpen?: boolean;
  initialLoanImportOpen?: boolean;
}

export type ImportRowStatus = 'NEW' | 'UPDATE' | 'ERROR';

export interface EvaluatedImportPreviewRow<T> {
  rowIndex: number;
  normalizedCode: string;
  row: T;
  status: ImportRowStatus;
  errors: string[];
}

export interface ImportPreviewSummary<T> {
  rows: EvaluatedImportPreviewRow<T>[];
  validRows: T[];
  totalCount: number;
  newCount: number;
  updateCount: number;
  errorCount: number;
}

export function normalizeMasterProductCode(code: unknown): string {
  return String(code ?? '').trim().toUpperCase();
}

function evaluateMasterImportRows<T extends { code: string; name: string }>(
  parsedRows: T[],
  existingCodes: Set<string>,
  validateSpecific: (row: T) => string[]
): ImportPreviewSummary<T> {
  const seenCodes = new Set<string>();
  const rows: EvaluatedImportPreviewRow<T>[] = [];
  const validRows: T[] = [];
  let newCount = 0;
  let updateCount = 0;
  let errorCount = 0;

  parsedRows.forEach((rawRow, idx) => {
    const normalizedCode = normalizeMasterProductCode(rawRow.code);
    const rowErrors: string[] = [];

    if (!normalizedCode) {
      rowErrors.push("Kolom 'code' wajib diisi.");
    } else if (seenCodes.has(normalizedCode)) {
      rowErrors.push(`Kode "${normalizedCode}" duplikat di dalam file.`);
    } else {
      seenCodes.add(normalizedCode);
    }

    if (!String(rawRow.name ?? '').trim()) {
      rowErrors.push("Kolom 'name' wajib diisi.");
    }

    rowErrors.push(...validateSpecific(rawRow));

    let status: ImportRowStatus;
    if (rowErrors.length > 0) {
      status = 'ERROR';
      errorCount += 1;
    } else if (existingCodes.has(normalizedCode)) {
      status = 'UPDATE';
      updateCount += 1;
      validRows.push({ ...rawRow, code: normalizedCode });
    } else {
      status = 'NEW';
      newCount += 1;
      validRows.push({ ...rawRow, code: normalizedCode });
    }

    rows.push({
      rowIndex: idx + 1,
      normalizedCode,
      row: { ...rawRow, code: normalizedCode || rawRow.code },
      status,
      errors: rowErrors,
    });
  });

  return {
    rows,
    validRows,
    totalCount: rows.length,
    newCount,
    updateCount,
    errorCount,
  };
}

/**
 * Mengevaluasi hasil parse Excel Jenis Simpanan terhadap data eksisting untuk pratinjau Baru vs Perbarui.
 */
export function evaluateDepositImportPreviewRows(
  parsedRows: ParsedDepositTypeRow[],
  existingDepositTypes: DepositType[]
): ImportPreviewSummary<ParsedDepositTypeRow> {
  const existingCodes = new Set(
    existingDepositTypes
      .map((dt) => normalizeMasterProductCode(dt.code))
      .filter(Boolean)
  );

  return evaluateMasterImportRows(parsedRows, existingCodes, (row) => {
    const errs: string[] = [];
    const freq = String(row.frequency_type ?? '').trim().toLowerCase();
    if (!(ALLOWED_DEPOSIT_FREQUENCY_TYPES as readonly string[]).includes(freq)) {
      errs.push(
        `frequency_type "${row.frequency_type}" harus salah satu dari: ${ALLOWED_DEPOSIT_FREQUENCY_TYPES.join(', ')}.`
      );
    }
    if (!Number.isFinite(row.default_amount) || row.default_amount < 0) {
      errs.push('default_amount harus berupa angka >= 0.');
    }
    return errs;
  });
}

/**
 * Mengevaluasi hasil parse Excel Jenis Pinjaman terhadap data eksisting untuk pratinjau Baru vs Perbarui.
 */
export function evaluateLoanImportPreviewRows(
  parsedRows: ParsedLoanTypeRow[],
  existingLoanTypes: LoanType[]
): ImportPreviewSummary<ParsedLoanTypeRow> {
  const existingCodes = new Set(
    existingLoanTypes
      .map((lt) => normalizeMasterProductCode(lt.code))
      .filter(Boolean)
  );

  return evaluateMasterImportRows(parsedRows, existingCodes, (row) => {
    const errs: string[] = [];
    if (!Number.isInteger(row.max_duration_months) || row.max_duration_months < 1) {
      errs.push('max_duration_months harus bilangan bulat >= 1.');
    }
    const scheme = String(row.financing_scheme ?? '').trim().toUpperCase();
    if (!(ALLOWED_FINANCING_SCHEMES as readonly string[]).includes(scheme)) {
      errs.push(
        `financing_scheme "${row.financing_scheme}" harus salah satu dari: ${ALLOWED_FINANCING_SCHEMES.join(', ')}.`
      );
    }
    if (!Number.isFinite(row.default_markup_percent) || row.default_markup_percent < 0) {
      errs.push('default_markup_percent harus berupa angka >= 0.');
    }
    if (!Number.isFinite(row.interest_rate) || row.interest_rate < 0) {
      errs.push('interest_rate harus berupa angka >= 0.');
    }
    return errs;
  });
}

function renderImportStatusBadge(status: ImportRowStatus, errors: string[]) {
  if (status === 'ERROR') {
    return (
      <div className="space-y-1">
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-800 border border-rose-200">
          Error
        </span>
        {errors.length > 0 && (
          <p className="text-[11px] text-rose-700 font-medium whitespace-normal">
            {errors.join(' ')}
          </p>
        )}
      </div>
    );
  }
  if (status === 'UPDATE') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
        Perbarui
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
      Baru
    </span>
  );
}

interface MasterExcelImportModalShellProps {
  isOpen: boolean;
  title: string;
  subtitle: string;
  requiredHeaders: readonly string[];
  formatHints: React.ReactNode;
  inputId: string;
  fileName: string;
  parseError: string;
  isParsing: boolean;
  isApplying: boolean;
  isDownloadingTemplate?: boolean;
  totalCount: number;
  newCount: number;
  updateCount: number;
  errorCount: number;
  validCount: number;
  onClose: () => void;
  onDownloadTemplate: () => Promise<void> | void;
  onFileSelected: (file: File) => Promise<void> | void;
  onResetFile: () => void;
  onApply: () => Promise<void> | void;
  children?: React.ReactNode;
}

function MasterExcelImportModalShell({
  isOpen,
  title,
  subtitle,
  requiredHeaders,
  formatHints,
  inputId,
  fileName,
  parseError,
  isParsing,
  isApplying,
  isDownloadingTemplate = false,
  totalCount,
  newCount,
  updateCount,
  errorCount,
  validCount,
  onClose,
  onDownloadTemplate,
  onFileSelected,
  onResetFile,
  onApply,
  children,
}: MasterExcelImportModalShellProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const isApplyDisabled = isApplying || isParsing || Boolean(parseError) || validCount === 0;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (e.target) {
      e.target.value = '';
    }
    if (!file) return;
    await onFileSelected(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="bg-surface-container-lowest rounded-2xl w-full max-w-4xl shadow-xl overflow-hidden flex flex-col max-h-[90vh] border border-outline-variant/20">
        <div className="p-6 border-b border-outline-variant/20 flex justify-between items-start gap-4">
          <div>
            <h3 className="text-title-lg font-title-lg text-on-surface">{title}</h3>
            <p className="text-body-md text-on-surface-variant mt-1">{subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isApplying}
            aria-label="Tutup modal impor"
            className="text-on-surface-variant hover:bg-surface-container-low p-2 rounded-full transition-colors disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {/* Step 1: Kolom Wajib & Unduh Template/Data */}
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="text-title-sm font-semibold text-on-surface flex items-center gap-2">
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary text-on-primary text-xs font-bold">
                    1
                  </span>
                  <span>Format Kolom Wajib &amp; Template Excel</span>
                </div>
                <p className="text-xs text-on-surface-variant">
                  Baris pertama file Excel wajib memuat semua nama kolom berikut persis (case-insensitive):
                </p>
              </div>
              <button
                type="button"
                onClick={onDownloadTemplate}
                disabled={isDownloadingTemplate || isApplying}
                className="px-4 py-2 rounded-xl border border-primary/30 bg-surface-container-lowest text-primary hover:bg-primary/10 text-xs font-semibold flex items-center gap-2 shrink-0 transition-colors disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[18px]">download</span>
                {isDownloadingTemplate ? 'Menyiapkan Excel...' : 'Unduh Template / Data Saat Ini'}
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {requiredHeaders.map((header) => (
                <code
                  key={header}
                  className="px-2 py-0.5 rounded-md bg-surface-container-lowest border border-outline-variant/40 text-xs font-mono font-semibold text-on-surface"
                >
                  {header}
                </code>
              ))}
            </div>

            <div className="text-xs text-on-surface-variant leading-relaxed">{formatHints}</div>
          </div>

          {/* Step 2: Upload File */}
          <div className="rounded-xl border border-outline-variant/30 bg-surface-container-lowest p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-title-sm font-semibold text-on-surface flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-on-surface text-surface text-xs font-bold">
                  2
                </span>
                <span>Unggah File Excel (.xlsx / .xls)</span>
              </div>

              <div className="flex items-center gap-2">
                <input
                  id={inputId}
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleFileChange}
                  disabled={isParsing || isApplying}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isParsing || isApplying}
                  className="px-4 py-2 rounded-xl bg-on-surface text-surface hover:bg-on-surface/90 text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[18px]">upload_file</span>
                  {isParsing ? 'Membaca File...' : fileName ? 'Ganti File Excel' : 'Pilih File Excel'}
                </button>
              </div>
            </div>

            {fileName && !parseError && (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-container-low px-3 py-2 text-xs text-on-surface-variant border border-outline-variant/20">
                <span>
                  File dipilih: <strong className="text-on-surface">{fileName}</strong> ({totalCount} baris)
                </span>
                <button
                  type="button"
                  onClick={onResetFile}
                  disabled={isApplying}
                  className="text-error hover:underline font-semibold"
                >
                  Bersihkan
                </button>
              </div>
            )}

            {parseError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 flex items-start gap-2.5"
              >
                <span className="material-symbols-outlined text-[18px] text-rose-600 shrink-0 mt-0.5">
                  error
                </span>
                <div className="space-y-1 whitespace-pre-line font-medium">{parseError}</div>
              </div>
            )}
          </div>

          {/* Step 3: Preview Table */}
          {totalCount > 0 && !parseError && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-3 py-1 rounded-full bg-surface-container-low text-on-surface font-semibold border border-outline-variant/30">
                    Total: {totalCount} baris
                  </span>
                  <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 font-semibold border border-emerald-200">
                    Baru: {newCount}
                  </span>
                  <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-800 font-semibold border border-amber-200">
                    Perbarui: {updateCount}
                  </span>
                  {errorCount > 0 && (
                    <span className="px-3 py-1 rounded-full bg-rose-100 text-rose-800 font-semibold border border-rose-200">
                      Bermasalah: {errorCount}
                    </span>
                  )}
                </div>

                {errorCount > 0 && (
                  <span className="text-xs text-rose-700 font-medium">
                    Baris bermasalah akan dilewati; hanya {validCount} baris valid yang diterapkan.
                  </span>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border border-outline-variant/20 max-h-72 overflow-y-auto">
                {children}
              </div>
            </div>
          )}
        </div>

        <div className="p-6 border-t border-outline-variant/20 flex justify-end items-center gap-3 bg-surface-container-lowest">
          <button
            type="button"
            onClick={onClose}
            disabled={isApplying}
            className="px-5 py-2.5 text-on-surface hover:bg-surface-container-low rounded-xl font-label-lg transition-colors disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onApply}
            disabled={isApplyDisabled}
            className="bg-primary text-on-primary hover:bg-primary/90 px-6 py-2.5 rounded-xl font-label-lg transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isApplying ? 'Menerapkan Impor...' : 'Simpan / Terapkan Impor'}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface DepositTypeImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingDepositTypes: DepositType[];
  onDownloadTemplate: () => Promise<void> | void;
  onApplyImport: (validRows: ParsedDepositTypeRow[]) => Promise<BatchUpsertResult<DepositType> | void>;
  isDownloadingTemplate?: boolean;
  onErrorToast?: (message: string) => void;
  initialFileName?: string;
  initialParsedRows?: ParsedDepositTypeRow[];
  initialParseError?: string;
  initialIsParsing?: boolean;
  initialIsApplying?: boolean;
}

/**
 * Modal pratinjau & validasi impor Excel untuk Master Jenis Simpanan.
 */
export function DepositTypeImportModal({
  isOpen,
  onClose,
  existingDepositTypes,
  onDownloadTemplate,
  onApplyImport,
  isDownloadingTemplate = false,
  onErrorToast,
  initialFileName = '',
  initialParsedRows,
  initialParseError = '',
  initialIsParsing = false,
  initialIsApplying = false,
}: DepositTypeImportModalProps) {
  const [fileName, setFileName] = useState(initialFileName);
  const [parsedRows, setParsedRows] = useState<ParsedDepositTypeRow[]>(initialParsedRows || []);
  const [parseError, setParseError] = useState(initialParseError);
  const [isParsing, setIsParsing] = useState(initialIsParsing);
  const [isApplying, setIsApplying] = useState(initialIsApplying);

  useEffect(() => {
    if (!isOpen) {
      setFileName(initialFileName || '');
      setParsedRows(initialParsedRows || []);
      setParseError(initialParseError || '');
      setIsParsing(initialIsParsing);
      setIsApplying(initialIsApplying);
    }
  }, [isOpen, initialFileName, initialParsedRows, initialParseError, initialIsParsing, initialIsApplying]);

  const previewSummary = useMemo(
    () => evaluateDepositImportPreviewRows(parsedRows, existingDepositTypes),
    [parsedRows, existingDepositTypes]
  );

  const handleFileSelected = async (file: File) => {
    setFileName(file.name);
    setParseError('');
    setParsedRows([]);
    setIsParsing(true);
    try {
      const rows = await parseDepositTypesExcel(file);
      setParsedRows(rows);
    } catch (err: any) {
      const msg = err?.message || 'Gagal membaca file Excel jenis simpanan.';
      setParseError(msg);
      setParsedRows([]);
    } finally {
      setIsParsing(false);
    }
  };

  const handleResetFile = () => {
    setFileName('');
    setParsedRows([]);
    setParseError('');
  };

  const handleApply = async () => {
    if (isApplying || isParsing || Boolean(parseError) || previewSummary.validRows.length === 0) {
      return;
    }
    setIsApplying(true);
    try {
      await onApplyImport(previewSummary.validRows);
    } catch (err: any) {
      const msg = err?.message || 'Gagal menerapkan impor jenis simpanan.';
      setParseError(msg);
      onErrorToast?.(msg);
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <MasterExcelImportModalShell
      isOpen={isOpen}
      title="Import Excel Jenis Simpanan"
      subtitle="Unggah file .xlsx/.xls untuk menambah jenis simpanan baru atau memperbarui konfigurasi berdasarkan kode unik."
      requiredHeaders={DEPOSIT_TYPE_HEADERS}
      formatHints={
        <>
          <span className="font-semibold text-on-surface">frequency_type</span>:{' '}
          <code>{ALLOWED_DEPOSIT_FREQUENCY_TYPES.join(', ')}</code> &bull;{' '}
          <span className="font-semibold text-on-surface">can_be_withdrawn / is_active</span>:{' '}
          <code>TRUE / FALSE</code> (atau <code>YA / TIDAK</code>, <code>1 / 0</code>) &bull; Pencocokan{' '}
          <span className="font-semibold text-on-surface">code</span> otomatis menjaga relasi rekening &amp; mutasi.
        </>
      }
      inputId="deposit-type-excel-input"
      fileName={fileName}
      parseError={parseError}
      isParsing={isParsing}
      isApplying={isApplying}
      isDownloadingTemplate={isDownloadingTemplate}
      totalCount={previewSummary.totalCount}
      newCount={previewSummary.newCount}
      updateCount={previewSummary.updateCount}
      errorCount={previewSummary.errorCount}
      validCount={previewSummary.validRows.length}
      onClose={onClose}
      onDownloadTemplate={onDownloadTemplate}
      onFileSelected={handleFileSelected}
      onResetFile={handleResetFile}
      onApply={handleApply}
    >
      <table className="w-full text-left border-collapse text-xs">
        <thead className="bg-surface-container-low text-on-surface sticky top-0 z-10">
          <tr>
            <th className="p-3 border-b border-outline-variant/20">#</th>
            <th className="p-3 border-b border-outline-variant/20">Kode</th>
            <th className="p-3 border-b border-outline-variant/20">Nama</th>
            <th className="p-3 border-b border-outline-variant/20">Frekuensi</th>
            <th className="p-3 border-b border-outline-variant/20">Default Jumlah</th>
            <th className="p-3 border-b border-outline-variant/20">Bisa Ditarik?</th>
            <th className="p-3 border-b border-outline-variant/20">Aktif?</th>
            <th className="p-3 border-b border-outline-variant/20">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant/10 bg-surface-container-lowest">
          {previewSummary.rows.map((item) => (
            <tr
              key={`${item.rowIndex}-${item.normalizedCode}`}
              className={
                item.status === 'ERROR'
                  ? 'bg-rose-50/50'
                  : item.status === 'UPDATE'
                  ? 'bg-amber-50/20'
                  : ''
              }
            >
              <td className="p-3 text-on-surface-variant">{item.rowIndex}</td>
              <td className="p-3 font-mono font-semibold text-on-surface">{item.row.code}</td>
              <td className="p-3 font-medium text-on-surface">{item.row.name}</td>
              <td className="p-3 text-on-surface">
                {getFrequencyLabel(item.row.frequency_type)}{' '}
                <span className="text-[11px] text-on-surface-variant">({item.row.frequency_type})</span>
              </td>
              <td className="p-3 text-on-surface">{formatCurrency(item.row.default_amount)}</td>
              <td className="p-3 text-on-surface">{item.row.can_be_withdrawn ? 'Ya' : 'Tidak'}</td>
              <td className="p-3 text-on-surface">{item.row.is_active ? 'Aktif' : 'Non-Aktif'}</td>
              <td className="p-3">{renderImportStatusBadge(item.status, item.errors)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </MasterExcelImportModalShell>
  );
}

export interface LoanTypeImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingLoanTypes: LoanType[];
  onDownloadTemplate: () => Promise<void> | void;
  onApplyImport: (validRows: ParsedLoanTypeRow[]) => Promise<BatchUpsertResult<LoanType> | void>;
  isDownloadingTemplate?: boolean;
  onErrorToast?: (message: string) => void;
  initialFileName?: string;
  initialParsedRows?: ParsedLoanTypeRow[];
  initialParseError?: string;
  initialIsParsing?: boolean;
  initialIsApplying?: boolean;
}

/**
 * Modal pratinjau & validasi impor Excel untuk Master Jenis Pinjaman.
 */
export function LoanTypeImportModal({
  isOpen,
  onClose,
  existingLoanTypes,
  onDownloadTemplate,
  onApplyImport,
  isDownloadingTemplate = false,
  onErrorToast,
  initialFileName = '',
  initialParsedRows,
  initialParseError = '',
  initialIsParsing = false,
  initialIsApplying = false,
}: LoanTypeImportModalProps) {
  const [fileName, setFileName] = useState(initialFileName);
  const [parsedRows, setParsedRows] = useState<ParsedLoanTypeRow[]>(initialParsedRows || []);
  const [parseError, setParseError] = useState(initialParseError);
  const [isParsing, setIsParsing] = useState(initialIsParsing);
  const [isApplying, setIsApplying] = useState(initialIsApplying);

  useEffect(() => {
    if (!isOpen) {
      setFileName(initialFileName || '');
      setParsedRows(initialParsedRows || []);
      setParseError(initialParseError || '');
      setIsParsing(initialIsParsing);
      setIsApplying(initialIsApplying);
    }
  }, [isOpen, initialFileName, initialParsedRows, initialParseError, initialIsParsing, initialIsApplying]);

  const previewSummary = useMemo(
    () => evaluateLoanImportPreviewRows(parsedRows, existingLoanTypes),
    [parsedRows, existingLoanTypes]
  );

  const handleFileSelected = async (file: File) => {
    setFileName(file.name);
    setParseError('');
    setParsedRows([]);
    setIsParsing(true);
    try {
      const rows = await parseLoanTypesExcel(file);
      setParsedRows(rows);
    } catch (err: any) {
      const msg = err?.message || 'Gagal membaca file Excel jenis pinjaman.';
      setParseError(msg);
      setParsedRows([]);
    } finally {
      setIsParsing(false);
    }
  };

  const handleResetFile = () => {
    setFileName('');
    setParsedRows([]);
    setParseError('');
  };

  const handleApply = async () => {
    if (isApplying || isParsing || Boolean(parseError) || previewSummary.validRows.length === 0) {
      return;
    }
    setIsApplying(true);
    try {
      await onApplyImport(previewSummary.validRows);
    } catch (err: any) {
      const msg = err?.message || 'Gagal menerapkan impor jenis pinjaman.';
      setParseError(msg);
      onErrorToast?.(msg);
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <MasterExcelImportModalShell
      isOpen={isOpen}
      title="Import Excel Jenis Pinjaman"
      subtitle="Unggah file .xlsx/.xls untuk menambah jenis pinjaman baru atau memperbarui konfigurasi berdasarkan kode unik."
      requiredHeaders={LOAN_TYPE_HEADERS}
      formatHints={
        <>
          <span className="font-semibold text-on-surface">financing_scheme</span>:{' '}
          <code>{ALLOWED_FINANCING_SCHEMES.join(', ')}</code> &bull;{' '}
          <span className="font-semibold text-on-surface">max_duration_months</span>: bilangan bulat &ge; 1 &bull;{' '}
          <span className="font-semibold text-on-surface">is_active</span>: <code>TRUE / FALSE</code>.
        </>
      }
      inputId="loan-type-excel-input"
      fileName={fileName}
      parseError={parseError}
      isParsing={isParsing}
      isApplying={isApplying}
      isDownloadingTemplate={isDownloadingTemplate}
      totalCount={previewSummary.totalCount}
      newCount={previewSummary.newCount}
      updateCount={previewSummary.updateCount}
      errorCount={previewSummary.errorCount}
      validCount={previewSummary.validRows.length}
      onClose={onClose}
      onDownloadTemplate={onDownloadTemplate}
      onFileSelected={handleFileSelected}
      onResetFile={handleResetFile}
      onApply={handleApply}
    >
      <table className="w-full text-left border-collapse text-xs">
        <thead className="bg-surface-container-low text-on-surface sticky top-0 z-10">
          <tr>
            <th className="p-3 border-b border-outline-variant/20">#</th>
            <th className="p-3 border-b border-outline-variant/20">Kode</th>
            <th className="p-3 border-b border-outline-variant/20">Nama</th>
            <th className="p-3 border-b border-outline-variant/20">Skema</th>
            <th className="p-3 border-b border-outline-variant/20">Max Tenor</th>
            <th className="p-3 border-b border-outline-variant/20">Markup / Bunga</th>
            <th className="p-3 border-b border-outline-variant/20">Aktif?</th>
            <th className="p-3 border-b border-outline-variant/20">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant/10 bg-surface-container-lowest">
          {previewSummary.rows.map((item) => {
            const isGoods = item.row.financing_scheme === 'GOODS_MARKUP';
            return (
              <tr
                key={`${item.rowIndex}-${item.normalizedCode}`}
                className={
                  item.status === 'ERROR'
                    ? 'bg-rose-50/50'
                    : item.status === 'UPDATE'
                    ? 'bg-amber-50/20'
                    : ''
                }
              >
                <td className="p-3 text-on-surface-variant">{item.rowIndex}</td>
                <td className="p-3 font-mono font-semibold text-on-surface">{item.row.code}</td>
                <td className="p-3 font-medium text-on-surface">{item.row.name}</td>
                <td className="p-3 text-on-surface">
                  {isGoods ? 'Pembiayaan Barang (Markup)' : 'Tunai 0% Bunga'}
                </td>
                <td className="p-3 text-on-surface">{item.row.max_duration_months} Bulan</td>
                <td className="p-3 text-on-surface">
                  {item.row.default_markup_percent}% / {item.row.interest_rate}%
                </td>
                <td className="p-3 text-on-surface">{item.row.is_active ? 'Aktif' : 'Non-Aktif'}</td>
                <td className="p-3">{renderImportStatusBadge(item.status, item.errors)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </MasterExcelImportModalShell>
  );
}

const getFrequencyLabel = (freq?: string): string => {
  const normalized = String(freq || '').toLowerCase();
  if (normalized === 'voluntary') return 'Ditambah Mandiri';
  if (normalized === 'monthly') return 'Bulanan';
  if (normalized === 'yearly') return 'Tahunan';
  if (normalized === 'one_time' || normalized === 'once') return 'Sekali di Awal';
  return freq || '-';
};

export default function ManajemenProdukSimpanPinjam({
  initialDepositTypes,
  initialLoanTypes,
  initialLoading,
  initialActiveTab = 'simpanan',
  initialDepositImportOpen = false,
  initialLoanImportOpen = false,
}: ManajemenProdukSimpanPinjamProps = {}) {
  const { showToast, showConfirm } = useFeedback();
  const [activeTab, setActiveTab] = useState<'simpanan' | 'pinjaman'>(initialActiveTab);
  
  // Data States
  const [depositTypes, setDepositTypes] = useState<DepositType[]>(initialDepositTypes || []);
  const [loanTypes, setLoanTypes] = useState<LoanType[]>(initialLoanTypes || []);
  const [loading, setLoading] = useState(initialLoading ?? (initialDepositTypes === undefined));
  const [error, setError] = useState('');
  
  // Modal States
  const [isDepositModalOpen, setDepositModalOpen] = useState(false);
  const [isLoanModalOpen, setLoanModalOpen] = useState(false);
  const [isDepositImportModalOpen, setDepositImportModalOpen] = useState(initialDepositImportOpen);
  const [isLoanImportModalOpen, setLoanImportModalOpen] = useState(initialLoanImportOpen);
  const [isExportingDeposit, setExportingDeposit] = useState(false);
  const [isExportingLoan, setExportingLoan] = useState(false);
  
  // Form States
  const [depositForm, setDepositForm] = useState<Partial<DepositType>>({});
  const [loanForm, setLoanForm] = useState<Partial<LoanType>>({});

  useEffect(() => {
    if (initialDepositTypes === undefined && initialLoanTypes === undefined) {
      fetchData();
    }
  }, []);

  const fetchData = async () => {
    setLoading(true);
    setError('');
    try {
      const [dTypes, lTypes] = await Promise.all([
        getDepositTypes(),
        getLoanTypes()
      ]);
      setDepositTypes(dTypes);
      setLoanTypes(lTypes);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Deposit Handlers
  const openDepositModal = (type?: DepositType) => {
    if (type) {
      setDepositForm(type);
    } else {
      setDepositForm({
        frequency_type: 'monthly',
        default_amount: 0,
        can_be_withdrawn: false,
        is_active: true
      });
    }
    setDepositModalOpen(true);
  };

  const handleSaveDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: Omit<DepositType, 'id'> = {
        code: String(depositForm.code || '').trim(),
        name: String(depositForm.name || '').trim(),
        frequency_type: depositForm.frequency_type || 'monthly',
        default_amount: Number(depositForm.default_amount || 0),
        can_be_withdrawn: Boolean(depositForm.can_be_withdrawn),
        is_active: depositForm.is_active !== false,
      };
      if (depositForm.id) {
        await updateDepositType(depositForm.id, payload);
        showToast('Jenis simpanan berhasil diperbarui', 'success');
      } else {
        await addDepositType(payload);
        showToast('Jenis simpanan berhasil ditambahkan', 'success');
      }
      clearTierCache();
      setDepositModalOpen(false);
      fetchData();
    } catch (err: any) {
      showToast(err.message || 'Gagal menyimpan jenis simpanan', 'error');
    }
  };

  const handleDeleteDeposit = async (id: string) => {
    const confirmed = await showConfirm({
      title: 'Hapus Jenis Simpanan',
      message: 'Yakin ingin menghapus jenis simpanan ini?',
      confirmText: 'Hapus',
      variant: 'danger',
    });
    if (confirmed) {
      try {
        await deleteDepositType(id);
        showToast('Jenis simpanan berhasil dihapus', 'success');
        fetchData();
      } catch (err: any) {
        showToast(err.message || 'Gagal menghapus jenis simpanan', 'error');
      }
    }
  };

  // Loan Handlers
  const openLoanModal = (type?: LoanType) => {
    if (type) {
      setLoanForm({
        ...type,
        financing_scheme: type.financing_scheme || 'CASH_ZERO_INTEREST',
        default_markup_percent: type.default_markup_percent ?? 0,
      });
    } else {
      setLoanForm({
        max_duration_months: 12,
        is_active: true,
        financing_scheme: 'CASH_ZERO_INTEREST',
        default_markup_percent: 0,
      });
    }
    setLoanModalOpen(true);
  };

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const scheme = loanForm.financing_scheme || 'CASH_ZERO_INTEREST';
      const payload: Omit<LoanType, 'id'> = {
        code: String(loanForm.code || '').trim(),
        name: String(loanForm.name || '').trim(),
        max_duration_months: Number(loanForm.max_duration_months || 12),
        is_active: loanForm.is_active !== false,
        financing_scheme: scheme,
        default_markup_percent:
          scheme === 'GOODS_MARKUP' ? Math.max(0, Number(loanForm.default_markup_percent || 0)) : 0,
        interest_rate: 0,
      };
      if (loanForm.id) {
        await updateLoanType(loanForm.id, payload);
        showToast('Jenis pinjaman berhasil diperbarui', 'success');
      } else {
        await addLoanType(payload);
        showToast('Jenis pinjaman berhasil ditambahkan', 'success');
      }
      setLoanModalOpen(false);
      fetchData();
    } catch (err: any) {
      showToast(err.message || 'Gagal menyimpan jenis pinjaman', 'error');
    }
  };

  const handleDeleteLoan = async (id: string) => {
    const confirmed = await showConfirm({
      title: 'Hapus Jenis Pinjaman',
      message: 'Yakin ingin menghapus jenis pinjaman ini?',
      confirmText: 'Hapus',
      variant: 'danger',
    });
    if (confirmed) {
      try {
        await deleteLoanType(id);
        showToast('Jenis pinjaman berhasil dihapus', 'success');
        fetchData();
      } catch (err: any) {
        showToast(err.message || 'Gagal menghapus jenis pinjaman', 'error');
      }
    }
  };

  // Excel Export & Import Handlers
  const handleExportDepositExcel = async () => {
    setExportingDeposit(true);
    try {
      await exportDepositTypesExcel(depositTypes);
      const countText =
        depositTypes.length > 0
          ? `${depositTypes.length} data jenis simpanan`
          : 'template contoh jenis simpanan';
      showToast(`Berhasil mengekspor ${countText} (${DEPOSIT_TYPE_EXCEL_FILENAME})`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengekspor Excel jenis simpanan', 'error');
    } finally {
      setExportingDeposit(false);
    }
  };

  const handleApplyDepositImport = async (validRows: ParsedDepositTypeRow[]) => {
    const result = await upsertDepositTypes(validRows);
    clearTierCache();
    showToast(
      `Impor jenis simpanan berhasil: ${result.created} baru, ${result.updated} diperbarui.`,
      'success'
    );
    setDepositImportModalOpen(false);
    await fetchData();
    return result;
  };

  const handleExportLoanExcel = async () => {
    setExportingLoan(true);
    try {
      await exportLoanTypesExcel(loanTypes);
      const countText =
        loanTypes.length > 0
          ? `${loanTypes.length} data jenis pinjaman`
          : 'template contoh jenis pinjaman';
      showToast(`Berhasil mengekspor ${countText} (${LOAN_TYPE_EXCEL_FILENAME})`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengekspor Excel jenis pinjaman', 'error');
    } finally {
      setExportingLoan(false);
    }
  };

  const handleApplyLoanImport = async (validRows: ParsedLoanTypeRow[]) => {
    const result = await upsertLoanTypes(validRows);
    showToast(
      `Impor jenis pinjaman berhasil: ${result.created} baru, ${result.updated} diperbarui.`,
      'success'
    );
    setLoanImportModalOpen(false);
    await fetchData();
    return result;
  };

  if (loading) {
    return <div className="flex justify-center items-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div></div>;
  }

  return (
    <AdminLayout>
      <div className="space-y-6 max-w-6xl mx-auto">
        <div className="flex flex-col gap-2">
        <h1 className="text-display-sm font-display-sm text-primary">Master Produk Simpan Pinjam</h1>
        <p className="text-body-lg text-on-surface-variant">Konfigurasi jenis simpanan dan pinjaman dinamis untuk anggota koperasi.</p>
      </div>

      {error && (
        <div className="bg-error-container text-on-error-container p-4 rounded-xl text-body-md font-medium">
          {error}
        </div>
      )}

      {/* TABS */}
      <div className="flex gap-4 border-b border-outline-variant/30 pb-2">
        <button 
          onClick={() => setActiveTab('simpanan')}
          className={`flex items-center gap-2 px-6 py-3 rounded-t-lg font-title-sm transition-colors relative ${activeTab === 'simpanan' ? 'text-primary' : 'text-on-surface-variant hover:bg-surface-container-low'}`}
        >
          <span className="material-symbols-outlined">account_balance_wallet</span>
          Jenis Simpanan
          {activeTab === 'simpanan' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary rounded-t-full"></div>}
        </button>
        <button 
          onClick={() => setActiveTab('pinjaman')}
          className={`flex items-center gap-2 px-6 py-3 rounded-t-lg font-title-sm transition-colors relative ${activeTab === 'pinjaman' ? 'text-primary' : 'text-on-surface-variant hover:bg-surface-container-low'}`}
        >
          <span className="material-symbols-outlined">credit_card</span>
          Jenis Pinjaman
          {activeTab === 'pinjaman' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary rounded-t-full"></div>}
        </button>
      </div>

      {/* TAB CONTENT: SIMPANAN */}
      {activeTab === 'simpanan' && (
        <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-sm border border-outline-variant/20">
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6">
            <h2 className="text-title-lg font-title-lg text-on-surface">Daftar Jenis Simpanan</h2>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportDepositExcel}
                disabled={isExportingDeposit}
                className="px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container font-label-lg flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[18px]">download</span>
                {isExportingDeposit ? 'Mengekspor...' : 'Eksport Template / Data'}
              </button>
              <button
                type="button"
                onClick={() => setDepositImportModalOpen(true)}
                className="px-4 py-2.5 rounded-xl border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 font-label-lg flex items-center gap-2 transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">upload_file</span>
                Import Excel
              </button>
              <button 
                type="button"
                onClick={() => openDepositModal()}
                className="bg-primary text-on-primary hover:bg-primary/90 px-5 py-2.5 rounded-xl font-label-lg flex items-center gap-2 transition-colors shadow-sm"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                Tambah Simpanan
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-outline-variant/20">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low text-on-surface font-title-sm">
                  <th className="p-4 border-b border-outline-variant/20">Kode</th>
                  <th className="p-4 border-b border-outline-variant/20">Nama</th>
                  <th className="p-4 border-b border-outline-variant/20">Frekuensi</th>
                  <th className="p-4 border-b border-outline-variant/20">Default Jumlah</th>
                  <th className="p-4 border-b border-outline-variant/20">Bisa Ditarik?</th>
                  <th className="p-4 border-b border-outline-variant/20">Status</th>
                  <th className="p-4 border-b border-outline-variant/20 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {depositTypes.map(type => {
                  const displayAmount = type.effective_amount ?? type.default_amount ?? 0;
                  const isTierSynced = Boolean(
                    type.rate_source === 'tier' ||
                    (type.effective_amount !== undefined && type.effective_amount !== type.default_amount)
                  );

                  return (
                    <tr key={type.id} className="hover:bg-surface-container-lowest transition-colors border-b border-outline-variant/10">
                      <td className="p-4 text-body-md font-medium">{type.code}</td>
                      <td className="p-4 text-body-md">{type.name}</td>
                      <td className="p-4 text-body-md">
                        {String(type.frequency_type || '').toLowerCase() === 'voluntary' ? (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200">
                            Ditambah Mandiri
                          </span>
                        ) : (
                          <span>{getFrequencyLabel(type.frequency_type)}</span>
                        )}
                      </td>
                      <td className="p-4 text-body-md">
                        <div>{formatCurrency(displayAmount)}</div>
                        {isTierSynced ? (
                          <span className="text-[10px] text-emerald-600 font-medium flex items-center gap-1 mt-0.5">
                            * Sinkron Tarif Bertingkat Aktif
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-500 font-medium flex items-center gap-1 mt-0.5">
                            Default Master Produk
                          </span>
                        )}
                      </td>
                      <td className="p-4 text-body-md">
                        {type.can_be_withdrawn ? <span className="text-primary font-medium">Ya</span> : <span className="text-error font-medium">Tidak</span>}
                      </td>
                      <td className="p-4 text-body-md">
                        {type.is_active ? <span className="px-2.5 py-1 rounded-full bg-secondary-container text-on-secondary-container text-label-sm">Aktif</span> : <span className="px-2.5 py-1 rounded-full bg-surface-variant text-on-surface-variant text-label-sm">Non-Aktif</span>}
                      </td>
                      <td className="p-4 text-right space-x-2">
                        <button onClick={() => openDepositModal(type)} className="p-2 text-primary hover:bg-primary-container rounded-lg transition-colors">
                          <span className="material-symbols-outlined text-[20px]">edit</span>
                        </button>
                        <button onClick={() => handleDeleteDeposit(type.id)} className="p-2 text-error hover:bg-error-container rounded-lg transition-colors">
                          <span className="material-symbols-outlined text-[20px]">delete</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {depositTypes.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-on-surface-variant text-body-md">Belum ada data jenis simpanan.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB CONTENT: PINJAMAN */}
      {activeTab === 'pinjaman' && (
        <div className="bg-surface-container-lowest rounded-2xl p-6 shadow-sm border border-outline-variant/20">
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 mb-6">
            <h2 className="text-title-lg font-title-lg text-on-surface">Daftar Jenis Pinjaman</h2>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleExportLoanExcel}
                disabled={isExportingLoan}
                className="px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-low text-on-surface hover:bg-surface-container font-label-lg flex items-center gap-2 transition-colors disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[18px]">download</span>
                {isExportingLoan ? 'Mengekspor...' : 'Eksport Template / Data'}
              </button>
              <button
                type="button"
                onClick={() => setLoanImportModalOpen(true)}
                className="px-4 py-2.5 rounded-xl border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 font-label-lg flex items-center gap-2 transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">upload_file</span>
                Import Excel
              </button>
              <button 
                type="button"
                onClick={() => openLoanModal()}
                className="bg-primary text-on-primary hover:bg-primary/90 px-5 py-2.5 rounded-xl font-label-lg flex items-center gap-2 transition-colors shadow-sm"
              >
                <span className="material-symbols-outlined text-[18px]">add</span>
                Tambah Pinjaman
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-outline-variant/20">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low text-on-surface font-title-sm">
                  <th className="p-4 border-b border-outline-variant/20">Kode</th>
                  <th className="p-4 border-b border-outline-variant/20">Nama</th>
                  <th className="p-4 border-b border-outline-variant/20">Skema</th>
                  <th className="p-4 border-b border-outline-variant/20">Max Tenor (Bulan)</th>
                  <th className="p-4 border-b border-outline-variant/20">Status</th>
                  <th className="p-4 border-b border-outline-variant/20 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {loanTypes.map(type => {
                  const isGoods =
                    type.financing_scheme === 'GOODS_MARKUP' ||
                    String(type.code || '').toUpperCase() === 'PEMBIAYAAN_BARANG';
                  return (
                  <tr key={type.id} className="hover:bg-surface-container-lowest transition-colors border-b border-outline-variant/10">
                    <td className="p-4 text-body-md font-medium">{type.code}</td>
                    <td className="p-4 text-body-md">{type.name}</td>
                    <td className="p-4 text-body-md">
                      {isGoods ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 text-xs font-semibold">
                          Pembiayaan Barang (Markup{Number(type.default_markup_percent || 0) > 0 ? ` ${type.default_markup_percent}%` : ''})
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-semibold">
                          Tunai 0% Bunga
                        </span>
                      )}
                    </td>
                    <td className="p-4 text-body-md">{type.max_duration_months} Bulan</td>
                    <td className="p-4 text-body-md">
                      {type.is_active ? <span className="px-2.5 py-1 rounded-full bg-secondary-container text-on-secondary-container text-label-sm">Aktif</span> : <span className="px-2.5 py-1 rounded-full bg-surface-variant text-on-surface-variant text-label-sm">Non-Aktif</span>}
                    </td>
                    <td className="p-4 text-right space-x-2">
                      <button onClick={() => openLoanModal(type)} className="p-2 text-primary hover:bg-primary-container rounded-lg transition-colors">
                        <span className="material-symbols-outlined text-[20px]">edit</span>
                      </button>
                      <button onClick={() => handleDeleteLoan(type.id)} className="p-2 text-error hover:bg-error-container rounded-lg transition-colors">
                        <span className="material-symbols-outlined text-[20px]">delete</span>
                      </button>
                    </td>
                  </tr>
                  );
                })}
                {loanTypes.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-on-surface-variant text-body-md">Belum ada data jenis pinjaman.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* DEPOSIT MODAL */}
      {isDepositModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-surface-container-lowest rounded-2xl w-full max-w-md shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-outline-variant/20 flex justify-between items-center">
              <h3 className="text-title-lg font-title-lg text-on-surface">{depositForm.id ? 'Edit' : 'Tambah'} Jenis Simpanan</h3>
              <button onClick={() => setDepositModalOpen(false)} className="text-on-surface-variant hover:bg-surface-container-low p-2 rounded-full transition-colors">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <form onSubmit={handleSaveDeposit} className="p-6 overflow-y-auto flex-1 space-y-4">
              <div className="space-y-1.5">
                <label className="text-label-md font-label-md text-on-surface">Kode</label>
                <input required type="text" value={depositForm.code || ''} onChange={e => setDepositForm({...depositForm, code: e.target.value})} className="w-full px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-body-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all" placeholder="Misal: SP, SW" />
              </div>
              <div className="space-y-1.5">
                <label className="text-label-md font-label-md text-on-surface">Nama Simpanan</label>
                <input required type="text" value={depositForm.name || ''} onChange={e => setDepositForm({...depositForm, name: e.target.value})} className="w-full px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-body-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all" placeholder="Misal: Simpanan Pokok" />
              </div>
              <div className="space-y-1.5">
                <label className="text-label-md font-label-md text-on-surface">Frekuensi</label>
                <select value={depositForm.frequency_type || 'monthly'} onChange={e => setDepositForm({...depositForm, frequency_type: e.target.value as any})} className="w-full px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-body-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all">
                  <option value="monthly">Bulanan (Monthly)</option>
                  <option value="yearly">Tahunan (Yearly)</option>
                  <option value="one_time">Sekali di Awal (One_time)</option>
                  <option value="voluntary">Ditambah Mandiri (Tanpa Ditagih)</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <label className="text-label-md font-label-md text-on-surface">
                  Default Jumlah (Rp) {String(depositForm.frequency_type || '').toLowerCase() === 'voluntary' && <span className="text-xs text-slate-500 font-normal">(Opsional)</span>}
                </label>
                <input
                  required={String(depositForm.frequency_type || '').toLowerCase() !== 'voluntary'}
                  type="number"
                  min="0"
                  value={depositForm.default_amount ?? 0}
                  onChange={e => setDepositForm({...depositForm, default_amount: Number(e.target.value)})}
                  className="w-full px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-body-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                />
                {String(depositForm.frequency_type || '').toLowerCase() === 'voluntary' && (
                  <p className="text-xs text-indigo-600 font-medium">
                    Produk Ditambah Mandiri tidak ditagihkan berkala; default jumlah dapat diisi 0.
                  </p>
                )}
                {depositForm.effective_amount !== undefined && depositForm.effective_amount !== depositForm.default_amount && (
                  <p className="text-xs text-emerald-600 font-medium">
                    * Tarif efektif aktif: {formatCurrency(depositForm.effective_amount)} (Sinkron Tarif Bertingkat)
                  </p>
                )}
              </div>
              <div className="flex items-center gap-3 pt-2">
                <input type="checkbox" id="can_be_withdrawn" checked={depositForm.can_be_withdrawn || false} onChange={e => setDepositForm({...depositForm, can_be_withdrawn: e.target.checked})} className="w-5 h-5 rounded border-outline-variant text-primary focus:ring-primary" />
                <label htmlFor="can_be_withdrawn" className="text-body-md text-on-surface cursor-pointer">Bisa Ditarik sewaktu-waktu?</label>
              </div>
              <div className="flex items-center gap-3">
                <input type="checkbox" id="is_active_dep" checked={depositForm.is_active !== false} onChange={e => setDepositForm({...depositForm, is_active: e.target.checked})} className="w-5 h-5 rounded border-outline-variant text-primary focus:ring-primary" />
                <label htmlFor="is_active_dep" className="text-body-md text-on-surface cursor-pointer">Aktif?</label>
              </div>
              
              <div className="pt-6 flex justify-end gap-3">
                <button type="button" onClick={() => setDepositModalOpen(false)} className="px-5 py-2.5 text-on-surface hover:bg-surface-container-low rounded-xl font-label-lg transition-colors">Batal</button>
                <button type="submit" className="bg-primary text-on-primary hover:bg-primary/90 px-6 py-2.5 rounded-xl font-label-lg transition-colors shadow-sm">Simpan</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* LOAN MODAL */}
      {isLoanModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-surface-container-lowest rounded-2xl w-full max-w-md shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-6 border-b border-outline-variant/20 flex justify-between items-center">
              <h3 className="text-title-lg font-title-lg text-on-surface">{loanForm.id ? 'Edit' : 'Tambah'} Jenis Pinjaman</h3>
              <button onClick={() => setLoanModalOpen(false)} className="text-on-surface-variant hover:bg-surface-container-low p-2 rounded-full transition-colors">
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <form onSubmit={handleSaveLoan} className="p-6 overflow-y-auto flex-1 space-y-4">
              <div className="space-y-1.5">
                <label className="text-label-md font-label-md text-on-surface">Kode</label>
                <input required type="text" value={loanForm.code || ''} onChange={e => setLoanForm({...loanForm, code: e.target.value})} className="w-full px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-body-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all" placeholder="Misal: PN, PB" />
              </div>
              <div className="space-y-1.5">
                <label className="text-label-md font-label-md text-on-surface">Nama Pinjaman</label>
                <input required type="text" value={loanForm.name || ''} onChange={e => setLoanForm({...loanForm, name: e.target.value})} className="w-full px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-body-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all" placeholder="Misal: Pinjaman Normal" />
              </div>
              <div className="space-y-1.5">
                <label className="text-label-md font-label-md text-on-surface">Skema Pembiayaan</label>
                <select
                  value={loanForm.financing_scheme || 'CASH_ZERO_INTEREST'}
                  onChange={e => setLoanForm({ ...loanForm, financing_scheme: e.target.value as any })}
                  className="w-full px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-body-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                >
                  <option value="CASH_ZERO_INTEREST">Pinjaman Tunai (0% Bunga)</option>
                  <option value="GOODS_MARKUP">Pembiayaan Barang (Markup Margin)</option>
                </select>
              </div>
              {loanForm.financing_scheme === 'GOODS_MARKUP' && (
                <div className="space-y-1.5">
                  <label className="text-label-md font-label-md text-on-surface">Default Margin Markup (%)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={loanForm.default_markup_percent ?? 0}
                    onChange={e => setLoanForm({ ...loanForm, default_markup_percent: Number(e.target.value) })}
                    className="w-full px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-body-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
                  />
                </div>
              )}
              <div className="space-y-1.5">
                <label className="text-label-md font-label-md text-on-surface">Maksimal Tenor (Bulan)</label>
                <input required type="number" min="1" value={loanForm.max_duration_months || 12} onChange={e => setLoanForm({...loanForm, max_duration_months: Number(e.target.value)})} className="w-full px-4 py-2.5 rounded-xl border border-outline-variant bg-surface-container-lowest text-body-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all" />
              </div>
              <div className="flex items-center gap-3 pt-2">
                <input type="checkbox" id="is_active_loan" checked={loanForm.is_active !== false} onChange={e => setLoanForm({...loanForm, is_active: e.target.checked})} className="w-5 h-5 rounded border-outline-variant text-primary focus:ring-primary" />
                <label htmlFor="is_active_loan" className="text-body-md text-on-surface cursor-pointer">Aktif?</label>
              </div>
              
              <div className="pt-6 flex justify-end gap-3">
                <button type="button" onClick={() => setLoanModalOpen(false)} className="px-5 py-2.5 text-on-surface hover:bg-surface-container-low rounded-xl font-label-lg transition-colors">Batal</button>
                <button type="submit" className="bg-primary text-on-primary hover:bg-primary/90 px-6 py-2.5 rounded-xl font-label-lg transition-colors shadow-sm">Simpan</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* DEPOSIT IMPORT MODAL */}
      <DepositTypeImportModal
        isOpen={isDepositImportModalOpen}
        onClose={() => setDepositImportModalOpen(false)}
        existingDepositTypes={depositTypes}
        onDownloadTemplate={handleExportDepositExcel}
        onApplyImport={handleApplyDepositImport}
        isDownloadingTemplate={isExportingDeposit}
        onErrorToast={(msg) => showToast(msg, 'error')}
      />

      {/* LOAN IMPORT MODAL */}
      <LoanTypeImportModal
        isOpen={isLoanImportModalOpen}
        onClose={() => setLoanImportModalOpen(false)}
        existingLoanTypes={loanTypes}
        onDownloadTemplate={handleExportLoanExcel}
        onApplyImport={handleApplyLoanImport}
        isDownloadingTemplate={isExportingLoan}
        onErrorToast={(msg) => showToast(msg, 'error')}
      />
    </div>
    </AdminLayout>
  );
}
