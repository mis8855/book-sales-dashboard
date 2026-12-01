#!/usr/bin/env node
// Supabase에서 대시보드 CSV 5개를 받아, 바뀐 파일만 data/*.enc 로 다시 암호화한다.
// GitHub Actions(.github/workflows/update-data.yml)가 매일 실행한다. Node 18+, 추가 설치 없음.
//
// 필요한 환경변수 (값은 출력하지 않는다)
//   SUPABASE_URL       https://<프로젝트>.supabase.co
//   SUPABASE_ANON_KEY  공개 키(publishable/anon)
//   BSD_EXPORT_TOKEN   Supabase 함수 export_dashboard_for 의 토큰
//   BSD_DATA_KEY       데이터 키(32바이트 base64)
//
// 평문 CSV는 디스크에 쓰지 않는다. 공개 저장소의 실행 기록에 남으므로 숫자도 출력하지 않는다.
import { webcrypto as wc, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const HEADERS = {
  status: 'first_date,last_date,recent_from,last_run,exported_at',
  daily_totals: 'day,kyobo,ypbooks,aladin,yes24,titles_all,titles_kyobo,titles_ypbooks,titles_aladin,titles_yes24',
  book_monthly: 'month,isbn,kyobo,ypbooks,aladin,yes24',
  book_daily_recent: 'day,isbn,kyobo,ypbooks,aladin,yes24',
  books: 'isbn,title',
};
const FILES = Object.keys(HEADERS);
const enc = new TextEncoder();
const die = (m) => { console.error('중단: ' + m + ' (data 폴더는 바꾸지 않았습니다)'); process.exit(1); };
const env = (k) => (process.env[k] || '').trim() || die(k + ' 환경변수가 없습니다.');
const norm = (s) => s.replace(/^﻿/, '').replace(/\r\n/g, '\n').trimEnd();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BASE = env('SUPABASE_URL').replace(/\/+$/, '');
const ANON = env('SUPABASE_ANON_KEY');
const TOKEN = env('BSD_EXPORT_TOKEN');
const RAW_KEY = Buffer.from(env('BSD_DATA_KEY'), 'base64');
if (RAW_KEY.length !== 32) die('BSD_DATA_KEY 는 32바이트 base64 여야 합니다.');
const KEY = await wc.subtle.importKey('raw', RAW_KEY, 'AES-GCM', false, ['encrypt', 'decrypt']);

async function fetchCsv(name) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    let res;
    try {
      res = await fetch(BASE + '/rest/v1/rpc/export_dashboard_for', {
        method: 'POST',
        headers: { apikey: ANON, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ p_token: TOKEN, p_name: name }),
      });
    } catch (e) {
      console.error(`${name}: 연결 실패 (시도 ${attempt}/3)`);
      await sleep(5000 * attempt);
      continue;
    }
    if (res.ok) {
      const v = await res.json();
      if (typeof v !== 'string') die(`${name}: 응답 형식이 다릅니다.`);
      return v;
    }
    if (res.status === 401 || res.status === 403) die(`${name}: 권한 거부(HTTP ${res.status}). BSD_EXPORT_TOKEN 을 확인하세요.`);
    console.error(`${name}: HTTP ${res.status} (시도 ${attempt}/3)`);
    await sleep(5000 * attempt);
  }
  die(`${name}: 3번 모두 받지 못했습니다.`);
}

async function decrypt(name, buf) {
  const plain = await wc.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12), additionalData: enc.encode(name) }, KEY, buf.subarray(12));
  return gunzipSync(Buffer.from(plain)).toString('utf8');
}

async function encrypt(name, text) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await wc.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(name) }, KEY, gzipSync(Buffer.from(text, 'utf8'))));
  const out = Buffer.concat([iv, ct]);
  if ((await decrypt(name, out)) !== text) die(`${name}: 암호화 확인에 실패했습니다.`);
  return out;
}

async function readCurrent(name) {
  const p = path.join(DATA, name + '.enc');
  if (!fs.existsSync(p)) return null;
  try { return await decrypt(name, fs.readFileSync(p)); }
  catch (e) { die(`${name}.enc 를 지금 데이터 키로 풀지 못했습니다. BSD_DATA_KEY 가 맞는지 확인하세요.`); }
}

const lines = (s) => norm(s).split('\n');
const statusRow = (s) => {
  const [head, row] = lines(s);
  const cols = head.split(','), vals = (row || '').split(',');
  return Object.fromEntries(cols.map((c, i) => [c, vals[i] || '']));
};
const withoutExportedAt = (s) => { const r = statusRow(s); delete r.exported_at; return JSON.stringify(r); };

// 1. 받기와 형식 확인
const next = {};
for (const name of FILES) {
  const text = norm(await fetchCsv(name)) + '\n';
  const ls = lines(text);
  if (ls[0] !== HEADERS[name]) die(`${name}: 머리글이 다릅니다.`);
  if (!ls.slice(1).some((l) => l.trim())) die(`${name}: 데이터 행이 없습니다.`);
  next[name] = text;
}

// 2. 지금 사이트 데이터와 비교 (뒤로 가는 데이터는 올리지 않는다)
const cur = {};
for (const name of FILES) cur[name] = await readCurrent(name);
const newSt = statusRow(next.status);
if (cur.status) {
  const oldSt = statusRow(cur.status);
  if (newSt.last_date < oldSt.last_date) die(`마지막 판매일이 거꾸로 갑니다 (${oldSt.last_date} → ${newSt.last_date}).`);
  if (newSt.first_date !== oldSt.first_date) die(`첫 판매일이 바뀌었습니다 (${oldSt.first_date} → ${newSt.first_date}).`);
}
for (const name of ['daily_totals', 'book_monthly']) {
  if (!cur[name]) continue;
  const before = lines(cur[name]).length - 1, after = lines(next[name]).length - 1;
  if (after < before * 0.9) die(`${name}: 행 수가 10% 넘게 줄었습니다.`);
}

// 3. 바뀐 파일만 다시 암호화
const changed = FILES.filter((name) => {
  if (cur[name] == null) return true;
  if (name === 'status') return withoutExportedAt(cur.status) !== withoutExportedAt(next.status);
  return norm(cur[name]) !== norm(next[name]);
});
const out = {};
for (const name of changed) out[name] = await encrypt(name, next[name]);
for (const name of changed) fs.writeFileSync(path.join(DATA, name + '.enc'), out[name]);

console.log(`판매 데이터 기간: ${newSt.first_date} ~ ${newSt.last_date} (수집 ${newSt.last_run})`);
for (const name of FILES) console.log(`${changed.includes(name) ? '바뀜' : '같음'}  ${name}`);
if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `changed=${changed.length ? 'true' : 'false'}\nlast_date=${newSt.last_date}\n`);
}
