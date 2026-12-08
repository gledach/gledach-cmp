-- Local development seed: wrangler d1 execute gledach-cmp --local --file seed/demo.sql
INSERT OR REPLACE INTO sites (id, name, allowed_origins, config_json, config_version, policy_version, ip_mode)
VALUES (
  'demo',
  'Demo site',
  '["http://localhost:4173","http://127.0.0.1:4173"]',
  '{"privacyUrl":"/privacy.html","imprintUrl":"/imprint.html","services":[{"id":"fake-analytics","name":"FakeAnalytics","category":"statistics","provider":"Demo GmbH","cookies":["_fa*"]},{"id":"youtube","name":"YouTube","category":"marketing","provider":"Google Ireland Ltd.","thirdCountry":true}]}',
  '1',
  '1',
  'none'
);
