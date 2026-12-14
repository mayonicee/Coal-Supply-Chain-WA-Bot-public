// Pengirim pesan untuk laporan terjadwal (ke GROUP WhatsApp lewat Fonnte).
//
// WA_PROVIDER=fonnte    → kirim sungguhan ke WhatsApp (butuh FONNTE_TOKEN)
// selain itu            → DRY-RUN: tidak ada yang terkirim, pesan hanya dicatat (aman untuk uji).
// Tujuan dari WA_TRIAL_GROUP / WA_OPS_GROUP (ID grup Fonnte 1203…@g.us) dan WA_ADMIN_CHAT (nomor 62…).

export interface Sender {
  readonly name: string;
  send(to: string, text: string): Promise<void>;
}

export class DryRunSender implements Sender {
  readonly name = 'dry-run';
  outbox: { to: string; text: string }[] = [];
  async send(to: string, text: string) {
    this.outbox.push({ to, text });
  }
}

export class FonnteSender implements Sender {
  readonly name = 'fonnte';
  constructor(private token: string) {}
  /** `to` = ID grup Fonnte (`1203…@g.us`) atau nomor `62…`. */
  async send(to: string, text: string) {
    const body = new URLSearchParams({ target: to, message: text });
    const r = await fetch('https://api.fonnte.com/send', { method: 'POST', headers: { Authorization: this.token }, body });
    const j = (await r.json().catch(() => ({}))) as { status?: boolean; reason?: string };
    if (!r.ok || !j.status) throw new Error(`Fonnte menolak (HTTP ${r.status}): ${j.reason || 'tanpa alasan'}`);
  }
}

export function getSender(env: Record<string, string | undefined>): Sender {
  if ((env.WA_PROVIDER || '').trim().toLowerCase() === 'fonnte') {
    const t = (env.FONNTE_TOKEN || '').trim();
    if (!t) throw new Error('WA_PROVIDER=fonnte tetapi FONNTE_TOKEN kosong');
    return new FonnteSender(t);
  }
  return new DryRunSender();
}
