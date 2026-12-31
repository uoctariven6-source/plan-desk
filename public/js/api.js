// api.js — PLAN DESK API 클라이언트 (Bearer 토큰)
export const api = {
  token: null,
  setToken(t) { this.token = t || null; },
  async req(method, url, body) {
    const headers = { Accept: 'application/json' };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch (e) {
      throw Object.assign(new Error('네트워크 연결을 확인해 주세요.'), { code: 'network', status: 0 });
    }
    let data = null;
    try { data = await res.json(); } catch (_) { /* not json */ }
    if (!res.ok || (data && data.ok === false)) {
      const err = Object.assign(new Error((data && data.message) || '요청을 처리하지 못했습니다.'), { status: res.status, code: data && data.code, data });
      throw err;
    }
    return data;
  },
};
