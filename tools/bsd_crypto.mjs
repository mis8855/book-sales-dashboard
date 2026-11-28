#!/usr/bin/env node
// 판매 대시보드 데이터 암호화 도구 (Node 18+, 추가 설치 없음).
// 데이터 키(32바이트, base64)는 저장소에 올리지 않습니다. 환경변수 BSD_DATA_KEY 로 넘깁니다.
//
//   node tools/bsd_crypto.mjs new-key              새 데이터 키 출력
//   node tools/bsd_crypto.mjs add-user <아이디>     BSD_PASSWORD 의 비밀번호로 계정 추가(data/keys.json)
//   node tools/bsd_crypto.mjs remove-users         계정 모두 삭제
//   node tools/bsd_crypto.mjs encrypt <CSV 폴더>    <폴더>/<이름>.csv 5개 → data/<이름>.enc
import { webcrypto as wc, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const KEYS = path.join(DATA, 'keys.json');
const ITER = 600000;
const HEADERS = {
  status: 'first_date,last_date,recent_from,last_run,exported_at',
  daily_totals: 'day,kyobo,ypbooks,aladin,yes24,titles_all,titles_kyobo,titles_ypbooks,titles_aladin,titles_yes24',
  book_monthly: 'month,isbn,kyobo,ypbooks,aladin,yes24',
  book_daily_recent: 'day,isbn,kyobo,ypbooks,aladin,yes24',
  books: 'isbn,title',
};
const b64 = (u) => Buffer.from(u).toString('base64');
const die = (m) => { console.error(m); process.exit(1); };

function dataKey() {
  const v = process.env.BSD_DATA_KEY || die('BSD_DATA_KEY 환경변수가 없습니다.');
  const k = Buffer.from(v, 'base64');
  if (k.length !== 32) die('BSD_DATA_KEY 는 32바이트 base64 여야 합니다.');
  return k;
}
const loadKeys = () => (fs.existsSync(KEYS) ? JSON.parse(fs.readFileSync(KEYS, 'utf8')) : { v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, users: [] });
const saveKeys = (k) => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(KEYS, JSON.stringify(k, null, 2) + '\n'); };

async function addUser(uid) {
  const pw = process.env.BSD_PASSWORD || die('BSD_PASSWORD 환경변수가 없습니다.');
  const k = loadKeys();
  const salt = randomBytes(16), iv = randomBytes(12);
  const base = await wc.subtle.importKey('raw', new TextEncoder().encode(uid.trim() + '\n' + pw), 'PBKDF2', false, ['deriveKey']);
  const kek = await wc.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: k.iter }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const ct = new Uint8Array(await wc.subtle.encrypt({ name: 'AES-GCM', iv }, kek, dataKey()));
  k.users.push({ salt: b64(salt), iv: b64(iv), ct: b64(ct) });
  saveKeys(k);
  console.log(`계정 추가됨 (총 ${k.users.length}개)`);
}

async function encrypt(dir) {
  const key = await wc.subtle.importKey('raw', dataKey(), 'AES-GCM', false, ['encrypt']);
  const raws = {};
  for (const [name, head] of Object.entries(HEADERS)) {
    const raw = fs.readFileSync(path.join(dir, name + '.csv'));
    const lines = raw.toString('utf8').replace(/^﻿/, '').split(/\r?\n/);
    if (lines[0].trim() !== head) die(`${name}.csv 헤더가 다릅니다: ${lines[0]}`);
    if (!lines.slice(1).some((l) => l.trim())) die(`${name}.csv 에 데이터 행이 없습니다.`);
    raws[name] = raw;
  }
  for (const [name, raw] of Object.entries(raws)) {
    const iv = randomBytes(12);
    const ct = new Uint8Array(await wc.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(name) }, key, gzipSync(raw)));
    fs.writeFileSync(path.join(DATA, name + '.enc'), Buffer.concat([iv, ct]));
    console.log(`${name}: ${raw.length.toLocaleString()} → ${(12 + ct.length).toLocaleString()} bytes`);
  }
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'new-key') console.log(b64(randomBytes(32)));
else if (cmd === 'add-user' && arg) await addUser(arg);
else if (cmd === 'remove-users') { const k = loadKeys(); k.users = []; saveKeys(k); console.log('계정을 모두 지웠습니다.'); }
else if (cmd === 'encrypt' && arg) await encrypt(arg);
else die('사용법: new-key | add-user <아이디> | remove-users | encrypt <CSV 폴더>');
