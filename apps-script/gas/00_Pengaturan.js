/**
 * ============================================================================
 *  LAPORAN WA CG & CS — PENGATURAN
 * ============================================================================
 *  Ubah jam kirim, tujuan default, dan batas di file ini saja.
 *
 *  RAHASIA (token, API key, ID grup) TIDAK ditulis di sini. Isi di:
 *    Project Settings (ikon gerigi) → Script Properties → Add script property
 *
 *    WA_PROVIDER       kosong = DRY-RUN (tidak ada pesan keluar, hanya dicatat di tab WA_Log)
 *                      fonnte   = kirim ke WhatsApp lewat Fonnte
 *    FONNTE_TOKEN      token device Fonnte
 *    WA_TRIAL_GROUP    ID grup Trial Karina   (Fonnte: 1203…@g.us)
 *    WA_OPS_GROUP      ID grup Mining Operations Kemilau (isi ID grup Trial dulu selama uji!)
 *    WA_ADMIN_CHAT     nomor admin "Karina Chat Bot" (62…)
 *    METABASE_API_KEY  API key Metabase (plan OPTA R3MMP)
 *    METABASE_URL      opsional, default https://metabase.beraucoal.co.id
 *    METABASE_DB_ID    opsional, default 15 (OLAP OPTA)
 *    ClickUp_API       token pribadi ClickUp
 *    CLICKUP_VIEW_ID   opsional, default 8ct2pd8-71958
 *    SHEET_ID          opsional, default = sheet "Simulasi supply chain harian 2026"
 * ============================================================================
 */

/** Jadwal kirim (WITA). trial = grup Trial Karina (uji), ops = grup Mining Operations Kemilau. */
var JADWAL = {
  CG: {
    1: { trial: '07:45', ops: '08:00' },
    2: { trial: '08:45', ops: '09:00' },
    3: { trial: '09:45', ops: '10:00' },
    4: { trial: '10:45', ops: '11:00' },
    5: { trial: '11:45', ops: '12:00' },
  },
  CS: {
    1: { trial: '11:15', ops: '11:30' },
    2: { trial: '12:15', ops: '12:30' },
    3: { trial: '13:15', ops: '13:30' },
    4: { trial: '14:15', ops: '14:30' },
    5: { trial: '15:15', ops: '15:30' },
  },
};
/** Nomor sesi 1..N, diturunkan dari JADWAL (sama dengan src/features/jadwal/schedule.ts). */
var DAFTAR_SESI = Object.keys(JADWAL.CG).map(Number).sort(function (a, b) {
  return a - b;
});
var SESI_TERAKHIR = DAFTAR_SESI[DAFTAR_SESI.length - 1];

/** Trigger berjalan tiap N menit; slot dianggap "jatuh tempo" sampai JENDELA_MENIT sesudah jamnya. */
var TRIGGER_MENIT = 5;
var JENDELA_MENIT = 14;

/** Status (kunci anti kirim ganda) disimpan sekian hari, lalu dihapus otomatis. */
var SIMPAN_STATUS_HARI = 3;

/** Nama tab log di spreadsheet (dry-run & riwayat kirim). */
var TAB_LOG = 'WA_Log';

/** Baca satu Script Property (rapikan spasi). */
function prop_(name, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(name);
  v = v == null ? '' : String(v).trim();
  return v || (fallback == null ? '' : fallback);
}

/** Semua pengaturan yang dipakai saat jalan. */
function cfg_() {
  return {
    provider: prop_('WA_PROVIDER').toLowerCase(),
    fonnteToken: prop_('FONNTE_TOKEN'),
    trial: prop_('WA_TRIAL_GROUP'),
    ops: prop_('WA_OPS_GROUP'),
    admin: prop_('WA_ADMIN_CHAT'),
    metabaseUrl: prop_('METABASE_URL', 'https://metabase.beraucoal.co.id'),
    metabaseKey: prop_('METABASE_API_KEY'),
    metabaseDb: Number(prop_('METABASE_DB_ID', '15')),
    clickupToken: prop_('ClickUp_API') || prop_('CLICKUP_API'),
    clickupView: prop_('CLICKUP_VIEW_ID', WaCore.DEFAULT_VIEW_ID),
    sheetId: prop_('SHEET_ID', WaCore.SHEET_ID),
  };
}

/** Hapus rahasia dari pesan error sebelum dikirim/dicatat. */
function bersihkan_(msg, c) {
  var s = String(msg && msg.message ? msg.message : msg);
  [c.metabaseKey, c.clickupToken, c.fonnteToken].forEach(function (k) {
    if (k) s = s.split(k).join('***');
  });
  return s.slice(0, 200);
}

function spreadsheet_() {
  return SpreadsheetApp.openById(cfg_().sheetId);
}
