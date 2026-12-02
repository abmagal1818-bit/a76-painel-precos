const express = require('express');
const cookieSession = require('cookie-session');
const { createClient } = require('@supabase/supabase-js');

const PORT = process.env.PORT || 10000;
const PANEL_SENHA = process.env.PANEL_SENHA || '';
const SESSION_SECRET = process.env.SESSION_SECRET || 'troque-essa-chave';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('[Painel] Faltam SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY nas env vars.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  db: { schema: 'public' },
});

const app = express();
app.use(express.urlencoded({ extended: true }));
app.use(
  cookieSession({
    name: 'a76_painel_sessao',
    secret: SESSION_SECRET,
    maxAge: 30 * 24 * 60 * 60 * 1000,
  })
);

function layout(title, body) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} - Painel A76</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif; background: #0f1115; color: #e8e8e8; margin: 0; padding: 0 0 60px; }
  header { background: #171a21; padding: 16px 20px; border-bottom: 1px solid #2a2e37; position: sticky; top: 0; z-index: 5; display: flex; justify-content: space-between; align-items: center; }
  header h1 { font-size: 18px; margin: 0; }
  header a { color: #9ab; text-decoration: none; font-size: 13px; }
  main { max-width: 900px; margin: 0 auto; padding: 20px; }
  .card { background: #181c24; border: 1px solid #2a2e37; border-radius: 10px; padding: 16px; margin-bottom: 16px; }
  .card h2 { margin: 0 0 6px; font-size: 17px; }
  .meta { color: #9aa0ad; font-size: 13px; margin-bottom: 10px; }
  .fotos { display: flex; gap: 8px; overflow-x: auto; margin-bottom: 12px; }
  .foto-item { position: relative; flex-shrink: 0; }
  .fotos img { height: 110px; border-radius: 6px; object-fit: cover; display: block; }
  .remover-foto-form { position: absolute; top: -8px; right: -8px; margin: 0; }
  .remover-foto-form button { background: #b23b3b; color: #fff; border: 2px solid #181c24; border-radius: 50%; width: 26px; height: 26px; font-size: 14px; line-height: 1; cursor: pointer; display: flex; align-items: center; justify-content: center; }
  .remover-foto-form button:hover { background: #d14747; }
  .semfoto { color: #d79a2b; font-size: 13px; margin-bottom: 12px; }
  .opcionais { font-size: 12px; margin-bottom: 12px; }
  .opcionais span { display: inline-block; background: #2a2e37; color: #cbd0db; border-radius: 4px; padding: 2px 8px; margin: 2px 4px 2px 0; }
  .opcionais span.alerta { background: #3a2a14; color: #e0a94a; }
  .descricao { white-space: pre-wrap; font-size: 13px; color: #c7ccd6; background: #10131a; border-radius: 6px; padding: 10px; margin-bottom: 14px; max-height: 180px; overflow-y: auto; }
  .acoes { display: flex; gap: 8px; align-items: center; }
  form.aprovar { display: flex; gap: 8px; align-items: center; flex: 1; }
  form.aprovar input[type=text] { flex: 1; background: #10131a; border: 1px solid #2a2e37; color: #fff; padding: 10px 12px; border-radius: 6px; font-size: 15px; }
  form.aprovar button { background: #2f7d46; color: #fff; border: none; padding: 10px 18px; border-radius: 6px; font-size: 14px; cursor: pointer; white-space: nowrap; }
  form.aprovar button:hover { background: #35914f; }
  form.pular button { background: #3a3f4a; color: #cbd0db; border: 1px solid #4a505c; padding: 10px 14px; border-radius: 6px; font-size: 14px; cursor: pointer; white-space: nowrap; }
  form.pular button:hover { background: #454b58; }
  .vazio { text-align: center; color: #8a909c; padding: 60px 20px; }
  .login-box { max-width: 340px; margin: 80px auto; background: #181c24; border: 1px solid #2a2e37; border-radius: 10px; padding: 28px; }
  .login-box h1 { font-size: 20px; margin-top: 0; }
  .login-box input { width: 100%; background: #10131a; border: 1px solid #2a2e37; color: #fff; padding: 10px 12px; border-radius: 6px; font-size: 15px; margin-bottom: 12px; }
  .login-box button { width: 100%; background: #2f7d46; color: #fff; border: none; padding: 11px; border-radius: 6px; font-size: 15px; cursor: pointer; }
  .erro { color: #e06c6c; font-size: 13px; margin-bottom: 10px; }
  .codigo { color: #6ea8ff; font-weight: 600; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

function requireAuth(req, res, next) {
  if (req.session && req.session.autenticado) return next();
  return res.redirect('/login');
}

app.get('/login', (req, res) => {
  const erro = req.query.erro ? '<div class="erro">Senha incorreta.</div>' : '';
  res.send(
    layout(
      'Login',
      `<main><div class="login-box">
        <h1>Painel A76 - Preços</h1>
        ${erro}
        <form method="POST" action="/login">
          <input type="password" name="senha" placeholder="Senha" autofocus required>
          <button type="submit">Entrar</button>
        </form>
      </div></main>`
    )
  );
});

app.post('/login', (req, res) => {
  if (PANEL_SENHA && req.body.senha === PANEL_SENHA) {
    req.session.autenticado = true;
    return res.redirect('/');
  }
  return res.redirect('/login?erro=1');
});

app.get('/sair', (req, res) => {
  req.session = null;
  res.redirect('/login');
});

app.get('/', requireAuth, async (req, res) => {
  const { data, error } = await supabase
    .from('veiculos')
    .select('*')
    .eq('status', 'preparacao')
    .order('criado_em', { ascending: true });

  if (error) {
    return res.status(500).send(layout('Erro', `<main><p>Erro ao buscar veículos: ${error.message}</p></main>`));
  }

  const cards = (data || [])
    .map((v) => {
      const fotos = Array.isArray(v.fotos) ? v.fotos : [];
      const fotosHtml = fotos.length
        ? `<div class="fotos">${fotos
            .map(
              (f, i) => `<div class="foto-item">
                <img src="${f}" loading="lazy">
                <form class="remover-foto-form" method="POST" action="/remover-foto/${v.id}">
                  <input type="hidden" name="idx" value="${i}">
                  <button type="submit" title="Remover essa foto" onclick="return confirm('Remover essa foto do anúncio?')">✕</button>
                </form>
              </div>`
            )
            .join('')}</div>`
        : `<div class="semfoto">⚠ sem fotos ainda</div>`;
      const opcionais = Array.isArray(v.opcionais) ? v.opcionais : [];
      const opcionaisHtml = opcionais.length
        ? `<div class="opcionais">${opcionais
            .map((o) => `<span class="${String(o).toUpperCase().includes('CONFIRMAR') ? 'alerta' : ''}">${escapeHtml(o)}</span>`)
            .join('')}</div>`
        : '';
      const anoTxt = v.ano_fabricacao ? `${v.ano_fabricacao}/${v.ano_modelo || v.ano_fabricacao}` : 'ano não informado';
      const kmTxt = v.km ? `${v.km.toLocaleString('pt-BR')} km` : 'km não informado';
      const precoSugerido = v.preco_fipe ? Math.round(v.preco_fipe * 0.85) : '';
      return `<div class="card">
        <h2><span class="codigo">${escapeHtml(v.codigo || '')}</span> ${escapeHtml(v.marca || '')} ${escapeHtml(v.modelo || '')}</h2>
        <div class="meta">${anoTxt} • ${kmTxt} • ${escapeHtml(v.cambio || '')} • ${escapeHtml(v.combustivel || '')} • fonte: ${escapeHtml(v.fonte || '-')}</div>
        ${fotosHtml}
        ${opcionaisHtml}
        <div class="descricao">${escapeHtml(v.descricao || '')}</div>
        <div class="acoes">
          <form class="aprovar" method="POST" action="/aprovar/${v.id}">
            <input type="text" name="preco" placeholder="Preço de venda (ex: 45900)" value="${precoSugerido}" required>
            <button type="submit">Aprovar e publicar</button>
          </form>
          <form class="pular" method="POST" action="/pular/${v.id}">
            <button type="submit" onclick="return confirm('Pular esse anúncio? Ele sai da lista e não será publicado.')">Pular anúncio</button>
          </form>
        </div>
      </div>`;
    })
    .join('');

  const body = `<header>
    <h1>Painel A76 - Aprovação de preço (${(data || []).length})</h1>
    <a href="/sair">Sair</a>
  </header>
  <main>
    ${cards || '<div class="vazio">Nenhum veículo aguardando preço no momento.</div>'}
  </main>`;

  res.send(layout('Aprovação de preço', body));
});

app.post('/aprovar/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const precoRaw = String(req.body.preco || '').replace(/[^\d]/g, '');
  const preco = parseInt(precoRaw, 10);

  if (!id || !preco || preco <= 0) {
    return res.status(400).send(layout('Erro', '<main><p>Preço inválido.</p><p><a href="/">Voltar</a></p></main>'));
  }

  const { error } = await supabase
    .from('veiculos')
    .update({ preco, status: 'aguardando_publicacao' })
    .eq('id', id);

  if (error) {
    return res.status(500).send(layout('Erro', `<main><p>Erro ao salvar: ${error.message}</p><p><a href="/">Voltar</a></p></main>`));
  }

  res.redirect('/');
});

app.post('/pular/:id', requireAuth, async (req, res) => {
  const { id } = req.params;

  if (!id) {
    return res.status(400).send(layout('Erro', '<main><p>Id inválido.</p><p><a href="/">Voltar</a></p></main>'));
  }

  const { error } = await supabase
    .from('veiculos')
    .update({ status: 'descartado' })
    .eq('id', id);

  if (error) {
    return res.status(500).send(layout('Erro', `<main><p>Erro ao pular: ${error.message}</p><p><a href="/">Voltar</a></p></main>`));
  }

  res.redirect('/');
});

app.post('/remover-foto/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const idx = parseInt(req.body.idx, 10);

  if (!id || Number.isNaN(idx) || idx < 0) {
    return res.status(400).send(layout('Erro', '<main><p>Índice de foto inválido.</p><p><a href="/">Voltar</a></p></main>'));
  }

  const { data: veiculo, error: fetchError } = await supabase
    .from('veiculos')
    .select('fotos, foto_capa')
    .eq('id', id)
    .single();

  if (fetchError || !veiculo) {
    return res.status(500).send(layout('Erro', `<main><p>Erro ao buscar veículo: ${fetchError ? fetchError.message : 'não encontrado'}</p><p><a href="/">Voltar</a></p></main>`));
  }

  const fotos = Array.isArray(veiculo.fotos) ? [...veiculo.fotos] : [];
  if (idx >= fotos.length) {
    return res.redirect('/');
  }

  const removida = fotos[idx];
  fotos.splice(idx, 1);

  const novaCapa = veiculo.foto_capa === removida ? (fotos[0] || null) : veiculo.foto_capa;

  const { error: updateError } = await supabase
    .from('veiculos')
    .update({ fotos, foto_capa: novaCapa })
    .eq('id', id);

  if (updateError) {
    return res.status(500).send(layout('Erro', `<main><p>Erro ao remover foto: ${updateError.message}</p><p><a href="/">Voltar</a></p></main>`));
  }

  res.redirect('/');
});

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

app.get('/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`[Painel A76] rodando na porta ${PORT}`);
});
