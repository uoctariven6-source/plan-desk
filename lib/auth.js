// lib/auth.js — 비밀번호 해시(scrypt + salt + timingSafeEqual)와 토큰 유틸
import crypto from 'node:crypto';

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password, salt, expectedHash) {
  try {
    const actual = crypto.scryptSync(String(password), String(salt), 64);
    const expected = Buffer.from(String(expectedHash), 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch (_) {
    return false;
  }
}

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function newToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function normalizeUsername(raw) {
  return String(raw || '').trim().toLowerCase();
}

export function validateUsername(raw) {
  const key = normalizeUsername(raw);
  if (!/^[a-z0-9_.-]{3,20}$/.test(key)) return { ok: false, message: '아이디는 영문 소문자·숫자·_ . - 로 3~20자여야 합니다.' };
  return { ok: true, key };
}

export function validatePassword(raw) {
  const p = String(raw || '');
  if (p.length < 4) return { ok: false, message: '비밀번호는 4자 이상이어야 합니다.' };
  if (p.length > 128) return { ok: false, message: '비밀번호는 128자 이하로 정해 주세요.' };
  return { ok: true };
}
