# Instruksi agen — Coal Supply Chain WA Bot (isi sama dengan CLAUDE.md; ubah keduanya bersamaan)

Repo ini berisi dua versi bot laporan WA: **A** = Vercel (`api/`, `src/`, `scripts/`) dan **B** = Apps Script port Lydia
(`apps-script/lydia/` → build `apps-script/dist/lydia/`). Spesifikasi: `docs/FSD.md` (fungsional) dan `docs/TSD.md` (teknis).

## Auto-sync dokumentasi FSD/TSD

1. Setiap selesai mengubah kode yang berdampak ke perilaku atau teknis, update `docs/FSD.md` dan/atau `docs/TSD.md`
   **di turn yang sama** tanpa menunggu diminta. Tulis perubahan di sub-bagian versi yang terdampak (Vercel dan/atau Apps Script).
2. Update **FSD.md** bila berubah: fitur, alur utama, validasi, aturan bisnis, role/hak akses, status implementasi, atau batasan.
3. Update **TSD.md** bila berubah: dependency, struktur folder, arsitektur, cara run/build/migrasi, env var / Script Properties,
   skema data/state, endpoint/job/CLI, atau integrasi eksternal.
4. Lewati update bila perubahan hanya styling/CSS, typo copywriting, refactor internal tanpa ubah perilaku, atau test.
5. Sebelum mengedit, cek `git status`, `git diff`, dan file baru. Edit **bagian terdampak saja**, jangan tulis ulang dari nol.
6. Jangan hapus `## Catatan Konteks & Keputusan` atau jawaban `PERLU KONFIRMASI` yang sudah diisi user.
7. Fitur, endpoint, tabel/kunci state, atau env var yang dibuang: hapus dari dokumen atau tandai `USANG`.
8. Sertakan path file sumber untuk setiap item baru. Jangan pernah menyalin secret, token, password, ID grup, atau isi `.env`;
   tulis nama variabel dan fungsinya saja.
9. Hal yang tidak terbukti di kode (hosting, akun, alasan bisnis) ditulis `PERLU KONFIRMASI: <pertanyaan>`, jangan dikarang.
10. Perbarui tanggal "diperbarui" dan basis commit di kepala dokumen yang diubah.
11. Tutup respons dengan 1–3 baris ringkasan perubahan `FSD.md`/`TSD.md`, atau alasan singkat bila dilewati.

## Pengingat project

- Jangan edit `apps-script/dist/` langsung: ubah `apps-script/lydia/` lalu `cd apps-script && npm run build`.
- Versi B harus identik dengan Lydia. Jangan "merapikan" perilaku Lydia tanpa persetujuan pemilik.
- Tes: root `npm test`; `cd apps-script && npm run test:lydia` (butuh Python 3).
- Riwayat bug: `CHANGELOG_FIXES.md` (grep, jangan baca utuh). Pekerjaan berjalan: `handoffs/`.
