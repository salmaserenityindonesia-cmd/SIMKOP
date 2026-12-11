---
phase: 101
plan: 3
status: complete
---

# Summary 101.3: UI Integration & Import Preview Modals di `/admin/master-simpan-pinjam`

## Completed Tasks
1. **Export/Import Buttons & Preview Modals (`src/pages/admin/ManajemenProdukSimpanPinjam.tsx`)**:
   - Menambahkan tombol **Eksport Template / Data** dan **Import Excel** pada tab **Jenis Simpanan** serta tab **Jenis Pinjaman**.
   - Menambahkan **Modal Import Jenis Simpanan** dan **Modal Import Jenis Pinjaman** lengkap dengan info kolom wajib, tombol unduh template/data saat ini, input file `.xlsx`/`.xls`, tabel pratinjau dengan badge `Baru` vs `Perbarui` & indikator error per baris, serta tombol simpan massal (`upsertDepositTypes` / `upsertLoanTypes`).
2. **Component Tests & Full Verification (`src/pages/admin/ManajemenProdukSimpanPinjam.test.tsx`)**:
   - Menambahkan test komponen untuk tombol Eksport/Import dan pembukaan modal impor pada kedua tab.
   - Verifikasi: `npx vitest run` (5 file, 65 tests passed), `npx tsc --noEmit` (exit code 0), `npm run build` (exit code 0).
