// Render API 헬퍼 (키는 환경변수 RENDER_API_KEY_PLAN 으로만 읽고 출력하지 않는다)
const KEY = process.env.RENDER_API_KEY_PLAN || '';
const H = { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' };
export async function api(method, path, body) {
  const res = await fetch('https://api.render.com/v1' + path, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
  return { status: res.status, ok: res.ok, data };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await api('GET', '/owners?limit=20');
  console.log('owners status', r.status);
  const list = (Array.isArray(r.data) ? r.data : []).map((o) => o.owner || o);
  console.log(list.map((o) => ({ id: o.id, name: o.name })));
  const s = await api('GET', '/services?limit=100');
  const svcs = (Array.isArray(s.data) ? s.data : []).map((x) => x.service || x);
  console.log('services:', svcs.map((x) => x.name).join(', '));
}
