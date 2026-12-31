// Render Free 웹 서비스 생성/상태 확인 헬퍼 (비밀값은 환경변수로만 읽고 출력하지 않는다)
// 사용: RENDER_API_KEY_PLAN=... PLAN_NEON_DATABASE_URL=... node scripts/render-create.mjs [create|status <id>|deploys <id>]
const KEY = process.env.RENDER_API_KEY_PLAN || '';
const DB = process.env.PLAN_NEON_DATABASE_URL || '';
const H = { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' };
const api = async (method, p, body) => {
  const res = await fetch('https://api.render.com/v1' + p, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
  return { status: res.status, ok: res.ok, data };
};
const mode = process.argv[2] || 'create';
const NAME = 'plan-desk';
const REPO = 'https://github.com/uoctariven6-source/plan-desk';

if (mode === 'create') {
  if (!KEY || !DB) { console.error('missing RENDER_API_KEY_PLAN / PLAN_NEON_DATABASE_URL'); process.exit(1); }
  const owners = await api('GET', '/owners?limit=20');
  if (!owners.ok) { console.error('owners failed', owners.status, JSON.stringify(owners.data).slice(0, 300)); process.exit(1); }
  const list = (Array.isArray(owners.data) ? owners.data : []).map((o) => o.owner || o);
  console.log('owners:', list.map((o) => ({ id: o.id, name: o.name })));
  const ownerId = list[0].id;
  const services = await api('GET', '/services?limit=100');
  const svcs = (Array.isArray(services.data) ? services.data : []).map((s) => s.service || s);
  console.log('existing services:', svcs.map((s) => s.name).join(', '));
  let svc = svcs.find((s) => s.name === NAME);
  if (!svc) {
    const body = {
      type: 'web_service', name: NAME, ownerId, repo: REPO, branch: 'main', autoDeploy: 'yes',
      envVars: [
        { key: 'DATABASE_URL', value: DB },
        { key: 'NODE_VERSION', value: '20.18.1' },
      ],
      serviceDetails: {
        env: 'node', region: 'virginia', plan: 'free', numInstances: 1,
        envSpecificDetails: { buildCommand: 'npm install --omit=dev', startCommand: 'node server.js' }, autoDeploy: 'yes',
      },
    };
    const r = await api('POST', '/services', body);
    if (!r.ok) { console.error('create failed', r.status, JSON.stringify(r.data).slice(0, 800)); process.exit(1); }
    svc = r.data.service || r.data;
    console.log('created:', JSON.stringify({ id: svc.id, name: svc.name, url: svc.serviceDetails && svc.serviceDetails.url, dashboard: svc.dashboardUrl }));
  } else {
    console.log('already exists:', svc.id);
    const env = await api('PUT', `/services/${svc.id}/env-vars`, [{ key: 'DATABASE_URL', value: DB }, { key: 'NODE_VERSION', value: '20.18.1' }]);
    console.log('env update status:', env.status);
  }
  const id = svc.id;
  let last = '';
  for (let i = 0; i < 100; i++) {
    const s = await api('GET', `/services/${id}`);
    const sd = (s.data && (s.data.service || s.data)) || {};
    const det = sd.serviceDetails || {};
    const deploys = await api('GET', `/services/${id}/deploys?limit=1`);
    const d0 = Array.isArray(deploys.data) && deploys.data[0] ? (deploys.data[0].deploy || deploys.data[0]) : null;
    const st = d0 && d0.status;
    if (st !== last || i % 5 === 0) console.log(`poll ${i}: suspended=${sd.suspended} deploy=${st} url=${det.url || ''} ${new Date().toISOString()}`);
    last = st;
    if (st && ['live', 'failed', 'canceled', 'build_failed', 'update_failed', 'deactivated'].includes(st)) {
      if (st !== 'live') console.log('deploy detail:', JSON.stringify(d0).slice(0, 1000));
      console.log('FINAL', JSON.stringify({ id, name: sd.name, url: det.url, plan: det.plan, region: det.region, deployStatus: st, deployId: d0 && d0.id, commit: d0 && d0.commit && d0.commit.id }));
      break;
    }
    await new Promise((r) => setTimeout(r, 6000));
  }
} else {
  const id = process.argv[3];
  const s = await api('GET', `/services/${id}`);
  const sd = (s.data && (s.data.service || s.data)) || {};
  const deploys = await api('GET', `/services/${id}/deploys?limit=3`);
  console.log(JSON.stringify({
    sd: { id: sd.id, name: sd.name, suspended: sd.suspended, det: sd.serviceDetails },
    deploys: (deploys.data || []).map((d) => { const dd = d.deploy || d; return { id: dd.id, status: dd.status, commit: dd.commit && dd.commit.id, createdAt: dd.createdAt }; }),
  }, null, 1));
}
