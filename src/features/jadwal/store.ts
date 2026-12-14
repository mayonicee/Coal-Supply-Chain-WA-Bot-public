// Penyimpanan status kecil untuk ANTI-DUPLIKASI. Kuncinya operasi "setNX" (tulis hanya kalau belum ada),
// jadi dua pemanggilan bersamaan tidak bisa sama-sama lolos.
//
//  - UpstashStore : Redis gratis (upstash.com) lewat REST, dipakai saat jalan di Vercel.
//                   Env: UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
//                   (atau KV_REST_API_URL + KV_REST_API_TOKEN bila dibuat dari Vercel Marketplace).
//  - FileStore    : folder lokal (.jadwal-state/), untuk laptop/server sendiri.
//  - MemoryStore  : untuk tes & simulasi.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Store {
  readonly name: string;
  /** Tulis bila kunci belum ada. true = berhasil (kita "pemilik" kunci). */
  setNX(key: string, value: string, ttlSec: number): Promise<boolean>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<void>;
}

export class MemoryStore implements Store {
  readonly name = 'memory';
  m = new Map<string, string>();
  async setNX(k: string, v: string) {
    if (this.m.has(k)) return false;
    this.m.set(k, v);
    return true;
  }
  async set(k: string, v: string) {
    this.m.set(k, v);
  }
  async get(k: string) {
    return this.m.get(k) ?? null;
  }
  async del(k: string) {
    this.m.delete(k);
  }
}

export class FileStore implements Store {
  readonly name = 'file';
  constructor(private dir: string) {
    mkdirSync(dir, { recursive: true });
  }
  private p(k: string) {
    return join(this.dir, k.replace(/[^\w.-]/g, '_'));
  }
  async setNX(k: string, v: string) {
    try {
      writeFileSync(this.p(k), v, { flag: 'wx' }); // gagal bila file sudah ada → atomik
      return true;
    } catch {
      return false;
    }
  }
  async set(k: string, v: string) {
    writeFileSync(this.p(k), v);
  }
  async get(k: string) {
    try {
      return readFileSync(this.p(k), 'utf8');
    } catch {
      return null;
    }
  }
  async del(k: string) {
    rmSync(this.p(k), { force: true });
  }
}

export class UpstashStore implements Store {
  readonly name = 'upstash';
  constructor(private url: string, private token: string) {}
  private async cmd(args: (string | number)[]): Promise<unknown> {
    const r = await fetch(this.url.replace(/\/$/, ''), {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (!r.ok) throw new Error(`Upstash HTTP ${r.status}`);
    return ((await r.json()) as { result: unknown }).result;
  }
  async setNX(k: string, v: string, ttl: number) {
    return (await this.cmd(['SET', k, v, 'NX', 'EX', ttl])) === 'OK';
  }
  async set(k: string, v: string, ttl: number) {
    await this.cmd(['SET', k, v, 'EX', ttl]);
  }
  async get(k: string) {
    return ((await this.cmd(['GET', k])) as string | null) ?? null;
  }
  async del(k: string) {
    await this.cmd(['DEL', k]);
  }
}

export function getStore(env: Record<string, string | undefined>): Store {
  const url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL,
    token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (url && token) return new UpstashStore(url, token);
  // Di Vercel disk tidak permanen → tanpa Upstash anti-duplikasi tidak terjamin, jadi ditolak.
  if (env.VERCEL) throw new Error('Penyimpanan anti-duplikasi belum diatur: isi UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN');
  return new FileStore(env.JADWAL_STATE_DIR || '.jadwal-state');
}
