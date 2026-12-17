const express = require('express');
const cookieSession = require('cookie-session');
const multer = require('multer');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const PORT = process.env.PORT || 10000;
const PANEL_SENHA = process.env.PANEL_SENHA || '';
const SESSION_SECRET = process.env.SESSION_SECRET || 'troque-essa-chave';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SUPABASE_BUCKET = process.env.SUPABASE_BUCKET || 'repasse-raw';

// Webhook do n8n (self-host) que dispara imediatamente a publicacao de carros
// aprovados no site/Instagram/Facebook, em vez de esperar o ciclo agendado de 30 min
// do workflow "A76 Repasse - Publicar Aprovados". Mesma URL usada pelo bot do WhatsApp
// (a76-repasse-agent/index.js). Se a chamada falhar por qualquer motivo, o ciclo de
// 30 min continua existindo como rede de seguranca.
const N8N_PUBLICAR_WEBHOOK_URL = process.env.N8N_PUBLICAR_WEBHOOK_URL
  || 'https://a76-n8n-selfhost.onrender.com/webhook/a76-publicar-aprovados-instant';

function dispararPublicacaoInstantanea(codigo) {
  if (!N8N_PUBLICAR_WEBHOOK_URL) return;
  fetch(N8N_PUBLICAR_WEBHOOK_URL, { method: 'POST' })
    .then(() => console.log(`[Painel] Webhook instantaneo de publicacao disparado para ${codigo || '(sem codigo)'}.`))
    .catch((e) => console.error(`[Painel] Falha ao disparar webhook instantaneo (vai cair no ciclo de 30 min mesmo assim):`, e.message));
}

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('[Painel] Faltam SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY nas env vars.');
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  db: { schema: 'a76' },
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 20 },
});

const app = express();
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(
  cookieSession({
    name: 'a76_painel_sessao',
    secret: SESSION_SECRET,
    maxAge: 30 * 24 * 60 * 60 * 1000,
  })
);

const CAMBIO_OPCOES = ['automatico', 'manual', 'semi-automatico', 'cvt'];
const COMBUSTIVEL_LABELS = { flex: 'Flex', gasolina: 'Gasolina', diesel: 'Diesel', eletrico: 'Elétrico', hibrido: 'Híbrido', etanol: 'Etanol / Álcool' };
const COMBUSTIVEL_OPCOES = Object.keys(COMBUSTIVEL_LABELS);
const CORES_CADASTRO = ['Amarelo', 'Azul', 'Bege', 'Branco', 'Bronze', 'Cinza', 'Dourado', 'Laranja', 'Marrom', 'Prata', 'Preto', 'Rosa', 'Roxo', 'Verde', 'Vermelho', 'Vinho'];
const TIPOS_ANUNCIO = ['estoque', 'repasse'];
const TIPO_LABELS = { estoque: 'Estoque', repasse: 'Repasse' };
const STATUS_OPCOES = ['disponivel', 'preparacao', 'aguardando_publicacao', 'publicado', 'reservado', 'vendido', 'descartado'];

const STATUS_LABEL = {
  disponivel: 'Disponível',
  preparacao: 'Em preparação',
  aguardando_publicacao: 'Aguardando publicação',
  aguardando_preco: 'Aguardando preço',
  publicado: 'Publicado',
  reservado: 'Reservado',
  vendido: 'Vendido',
  descartado: 'Descartado',
};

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
  header { background: #171a21; padding: 14px 20px; border-bottom: 1px solid #2a2e37; position: sticky; top: 0; z-index: 5; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; }
  header h1 { font-size: 17px; margin: 0; white-space: nowrap; }
  nav.topnav { display: flex; gap: 14px; flex-wrap: wrap; align-items: center; }
  nav.topnav a { color: #9ab; text-decoration: none; font-size: 13px; padding: 6px 10px; border-radius: 6px; }
  nav.topnav a.ativo { background: #2a2e37; color: #fff; }
  nav.topnav a.novo { background: #2f7d46; color: #fff; }
  nav.topnav a.sair { color: #d08a8a; }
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
  .acoes { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  form.aprovar { display: flex; gap: 8px; align-items: center; flex: 1; min-width: 220px; }
  form.aprovar input[type=text] { flex: 1; background: #10131a; border: 1px solid #2a2e37; color: #fff; padding: 10px 12px; border-radius: 6px; font-size: 15px; }
  form.aprovar button { background: #2f7d46; color: #fff; border: none; padding: 10px 18px; border-radius: 6px; font-size: 14px; cursor: pointer; white-space: nowrap; }
  form.aprovar button:hover { background: #35914f; }
  form.pular button, .botao-secundario { background: #3a3f4a; color: #cbd0db; border: 1px solid #4a505c; padding: 10px 14px; border-radius: 6px; font-size: 14px; cursor: pointer; white-space: nowrap; text-decoration: none; display: inline-block; }
  form.pular button:hover, .botao-secundario:hover { background: #454b58; }
  form.excluir button { background: #7a2020; color: #fff; border: 1px solid #932727; padding: 10px 14px; border-radius: 6px; font-size: 14px; cursor: pointer; }
  form.excluir button:hover { background: #932727; }
  .vazio { text-align: center; color: #8a909c; padding: 60px 20px; }
  .login-box { max-width: 340px; margin: 80px auto; background: #181c24; border: 1px solid #2a2e37; border-radius: 10px; padding: 28px; }
  .login-box h1 { font-size: 20px; margin-top: 0; }
  .login-box input { width: 100%; background: #10131a; border: 1px solid #2a2e37; color: #fff; padding: 10px 12px; border-radius: 6px; font-size: 15px; margin-bottom: 12px; }
  .login-box button { width: 100%; background: #2f7d46; color: #fff; border: none; padding: 11px; border-radius: 6px; font-size: 15px; cursor: pointer; }
  .erro { color: #e06c6c; font-size: 13px; margin-bottom: 10px; }
  .ok { color: #7cce93; font-size: 13px; margin-bottom: 10px; }
  .codigo { color: #6ea8ff; font-weight: 600; }
  .badge { display: inline-block; font-size: 11px; padding: 3px 9px; border-radius: 999px; background: #2a2e37; color: #cbd0db; margin-left: 8px; vertical-align: middle; }
  .badge.publicado { background: #1f4a2c; color: #7cce93; }
  .badge.descartado { background: #4a2020; color: #e0a0a0; }
  .form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .form-grid .full { grid-column: 1 / -1; }
  .campo label { display: block; font-size: 12px; color: #9aa0ad; margin-bottom: 4px; }
  .campo input[type=text], .campo input[type=number], .campo select, .campo textarea { width: 100%; background: #10131a; border: 1px solid #2a2e37; color: #fff; padding: 10px 12px; border-radius: 6px; font-size: 14px; font-family: inherit; }
  .campo textarea { min-height: 120px; resize: vertical; }
  .campo-check { display: flex; align-items: center; gap: 8px; font-size: 13px; color: #cbd0db; }
  .fipe-box { background: #10131a; border: 1px dashed #3a3f4a; border-radius: 8px; padding: 12px; margin: 6px 0 4px; font-size: 13px; }
  .fipe-box button { background: #2f5d7d; color: #fff; border: none; padding: 8px 14px; border-radius: 6px; font-size: 13px; cursor: pointer; }
  .fipe-box button:hover { background: #366e93; }
  .fipe-resultado { margin-top: 8px; font-size: 12px; color: #9aa0ad; }
  .acoes-form { margin-top: 18px; display: flex; gap: 10px; }
  .acoes-form button[type=submit] { background: #2f7d46; color: #fff; border: none; padding: 12px 22px; border-radius: 6px; font-size: 15px; cursor: pointer; }
  .voltar-link { color: #9ab; text-decoration: none; font-size: 13px; }
  table.lista { width: 100%; border-collapse: collapse; font-size: 13px; }
  table.lista th, table.lista td { text-align: left; padding: 10px 8px; border-bottom: 1px solid #2a2e37; }
  table.lista th { color: #9aa0ad; font-weight: 500; font-size: 12px; }
  table.lista img.thumb { height: 50px; width: 70px; object-fit: cover; border-radius: 4px; }
  .lista-acoes { display: flex; gap: 6px; flex-wrap: wrap; }
  .lista-acoes a, .lista-acoes button { font-size: 12px; padding: 6px 10px; border-radius: 5px; text-decoration: none; }
  .link-editar { background: #2a2e37; color: #cbd0db; }
  .link-editar:hover { background: #343a46; }
</style>
</head>
<body>
${body}
</body>
</html>`;
}

function navHeader(ativo) {
  const link = (href, texto, classeExtra) => {
    const ativoClasse = ativo === href ? ' ativo' : '';
    return `<a class="${classeExtra || ''}${ativoClasse}" href="${href}">${texto}</a>`;
  };
  return `<header>
    <h1>Painel A76 Motors</h1>
    <nav class="topnav">
      ${link('/', 'Aguardando preço')}
      ${link('/veiculos', 'Todos os veículos')}
      ${link('/veiculos/novo', '+ Novo veículo', 'novo')}
      <a class="sair" href="/sair">Sair</a>
    </nav>
  </header>`;
}

function requireAuth(req, res, next) {
  if (req.session && req.session.autenticado) return next();
  return res.redirect('/login');
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function selectOptions(opcoes, atual, labels) {
  return opcoes
    .map((o) => `<option value="${escapeHtml(o)}"${o === atual ? ' selected' : ''}>${escapeHtml((labels && labels[o]) || o)}</option>`)
    .join('');
}

// ---------- FIPE: mesma lógica usada no sub-workflow "A76 - Consulta FIPE" ----------
const FIPE_BASE = 'https://parallelum.com.br/fipe/api/v1/carros';

function normalizarFipe(s) {
  return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, '');
}
function normalizarFipeEspaco(s) {
  return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]/g, ' ').trim();
}

async function fipeFetch(url) {
  const resp = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!resp.ok) throw new Error(`FIPE respondeu ${resp.status}`);
  return resp.json();
}

const fipeCache = new Map();
async function fipeCatalogo(path) {
  const existing = fipeCache.get(path);
  if (existing && Date.now() < existing.expires) return existing.promise;
  const promise = fipeFetch(FIPE_BASE + path);
  fipeCache.set(path, { promise, expires: Date.now() + 24 * 60 * 60000 });
  if (fipeCache.size > 400) fipeCache.delete(fipeCache.keys().next().value);
  try { return await promise; } catch (err) {
    if (fipeCache.get(path)?.promise === promise) fipeCache.delete(path);
    throw err;
  }
}

function tipoCombustivelFipe(modelo, anoLabel) {
  const m = normalizarFipeEspaco(modelo);
  const a = normalizarFipeEspaco(anoLabel).replace(/^\d{4}\s*/, '');
  if (/\bDIESEL\b/.test(a)) return 'diesel';
  if (/\b(?:HIBRID[OA]|HYBRID|PHEV|MHEV|HEV)\b/.test(a + ' ' + m)) return 'hibrido';
  if (/\b(?:ELETRIC[OA]|ELECTRIC)\b/.test(a + ' ' + m)) return 'eletrico';
  if (/\b(?:ALCOOL|ETANOL)\b/.test(a)) return 'etanol';
  if (/\b(?:FLEX|BICOMBUSTIVEL|BIFUEL|TOTALFLEX)\b/.test(m + ' ' + a)) return 'flex';
  if (/\bGASOLINA\b/.test(a)) return 'gasolina';
  if (/\bDIESEL\b/.test(m)) return 'diesel';
  return null;
}
function faltouCombustivel(opcionais) {
  const lista = Array.isArray(opcionais) ? opcionais : [];
  return lista.some(o => /\bCONFIRMAR (?:O )?COMBUSTIVEL\b|\bCOMBUSTIVEL NAO INFORMAD[OA]\b/.test(normalizarFipeEspaco(o)));
}
function combustivelNoFormulario(v) {
  if (!COMBUSTIVEL_OPCOES.includes(v.combustivel)) return '';
  if (v.combustivel_confirmado === true) return v.combustivel;
  if (faltouCombustivel(v.opcionais)) return '';
  if (v.combustivel === 'flex' && !/\b(?:FLEX|BICOMBUSTIVEL|BIFUEL|TOTALFLEX)\b/.test(normalizarFipeEspaco([v.modelo,v.versao,v.descricao].filter(Boolean).join(' ')))) return '';
  return v.combustivel;
}
// 17/12: cambio vazio fica vazio (nao vira 'automatico'); com nota CONFIRMAR CAMBIO o valor gravado e provisorio
function faltouCambio(opcionais) {
  const lista = Array.isArray(opcionais) ? opcionais : [];
  return lista.some(o => /\bCONFIRMAR (?:O )?CAMBIO\b/.test(normalizarFipeEspaco(o)));
}
function notaCambio(o) {
  return /\bCONFIRMAR (?:O )?CAMBIO\b|\bCAMBIO DEDUZIDO\b/.test(normalizarFipeEspaco(o));
}
function cambioNoFormulario(v) {
  if (!CAMBIO_OPCOES.includes(v.cambio)) return '';
  if (faltouCambio(v.opcionais)) return '';
  return v.cambio;
}
function corCanonica(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const norm = normalizarFipeEspaco(raw);
  const aliases = { BRANCA: 'Branco', PRETA: 'Preto', VERMELHA: 'Vermelho', AMARELA: 'Amarelo', DOURADA: 'Dourado', ROXA: 'Roxo', ROSADA: 'Rosa', PRATEADA: 'Prata', PRATEADO: 'Prata', CASTANHO: 'Marrom', CASTANHA: 'Marrom' };
  return aliases[norm] || CORES_CADASTRO.find(c => normalizarFipeEspaco(c) === norm) || raw;
}
async function fipeCombustiveis(marca, modelo, ano) {
  const a = String(ano).trim();
  const words = normalizarFipeEspaco(modelo).split(' ').filter(Boolean);
  const brand = normalizarFipe(marca);
  if (!brand || !words.length || !/^(?:19|20)\d{2}$/.test(a)) return { combustiveis: [], parcial: false };
  const marcas = await fipeCatalogo('/marcas');
  const m = marcas.find(x => normalizarFipe(x.nome) === brand);
  if (!m) return { combustiveis: [], parcial: false };
  const catalog = await fipeCatalogo('/marcas/' + m.codigo + '/modelos');
  const entrada = words.join(' ');
  const family = words[0].length === 1 && /^\d/.test(words[1] || '') ? words[0]+words[1] : words[0];
  const candidates = (catalog.modelos || []).map(x => {
    const t = normalizarFipeEspaco(x.nome).split(' ').filter(Boolean);
    const norm = t.join(' ');
    const sameFamily = t[0] === family || (t.length > 1 && t[0] + t[1] === family);
    const score = norm === entrada ? 100 : (norm.startsWith(entrada + ' ') ? 25 : 0) + words.slice(1).filter(y => t.includes(y)).length;
    return { ...x, sameFamily, score };
  }).filter(x => x.sameFamily).sort((x,y)=>y.score-x.score);
  const selected = candidates.slice(0, 10);
  let parcial = candidates.length > selected.length;
  const result = new Set();
  for (let i=0; i<selected.length; i+=5) {
    const batch = await Promise.allSettled(selected.slice(i,i+5).map(async mod => {
      const anos = await fipeCatalogo('/marcas/' + m.codigo + '/modelos/' + mod.codigo + '/anos');
      return (Array.isArray(anos) ? anos : []).filter(y => String(y.nome || '').split(/\s+/)[0] === a).map(y => tipoCombustivelFipe(mod.nome, y.nome)).filter(Boolean);
    }));
    for (const res of batch) {
      if (res.status === 'fulfilled') res.value.forEach(t => result.add(t));
      else parcial = true;
    }
  }
  return { combustiveis: COMBUSTIVEL_OPCOES.filter(x => result.has(x)).map(value => ({ value, label: COMBUSTIVEL_LABELS[value] })), parcial };
}

app.get('/api/fipe/combustiveis', requireAuth, async (req, res) => {
  const { marca, modelo, ano } = req.query;
  if (typeof marca !== 'string' || typeof modelo !== 'string' || marca.length > 100 || modelo.length > 160 ||
      typeof ano !== 'string' || !/^(?:19|20)\d{2}$/.test(ano)) return res.status(400).json({ combustiveis: [] });
  try { res.json(await fipeCombustiveis(marca, modelo, ano)); }
  catch (err) { console.error('[Painel] FIPE combustíveis:', err.message); res.status(502).json({ combustiveis: [] }); }
});

// ---------- FIPE: listas de marca e modelo do formulário ----------
// Marca é gravada no mesmo padrão que o cadastro automático já usa:
// "GM - Chevrolet" -> "CHEVROLET", "VW - VolksWagen" -> "VOLKSWAGEN", "Kia Motors" -> "KIA".
function marcaParaSalvar(nomeFipe) {
  return String(nomeFipe || '').replace(/^[A-Za-z]{2,4}\s+-\s+/, '').replace(/\s+Motors$/i, '').replace(/\s+/g, ' ').trim().toUpperCase();
}
// Modelo é gravado com o nome da FIPE em maiúsculas (mesmo padrão dos registros atuais).
function modeloParaSalvar(nomeFipe) {
  return String(nomeFipe || '').replace(/\s+/g, ' ').trim().toUpperCase();
}
// Tokens para comparar modelos: "1.8" vira "18" dos dois lados, para não virar "1" e "8".
function tokensModelo(s) {
  return String(s || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/(\d)[.,](\d)/g, '$1$2').replace(/[^A-Z0-9]/g, ' ').split(' ').filter(Boolean);
}

async function fipeMarcasCadastro() {
  const marcas = await fipeCatalogo('/marcas');
  return (Array.isArray(marcas) ? marcas : [])
    .map((m) => ({ codigo: String(m.codigo), nome: String(m.nome || ''), valor: marcaParaSalvar(m.nome) }))
    .filter((m) => m.valor)
    .sort((a, b) => a.valor.localeCompare(b.valor, 'pt-BR'));
}

function acharMarcaFipe(marcas, marca) {
  const alvo = normalizarFipe(marca);
  if (!alvo) return null;
  return marcas.find((m) => normalizarFipe(m.valor) === alvo)
    || marcas.find((m) => normalizarFipe(m.nome) === alvo)
    || marcas.find((m) => normalizarFipe(m.nome).includes(alvo) || alvo.includes(normalizarFipe(m.valor)))
    || null;
}

// Pontua os modelos da FIPE contra o texto do cadastro. Só entra quem é da mesma família
// (primeira palavra, ex.: COROLLA, HB20, 320). Nome idêntico ganha sempre.
function pontuarModelosFipe(modelos, modeloTexto, cambio) {
  const palavras = tokensModelo(modeloTexto);
  if (!palavras.length) return [];
  const entrada = palavras.join(' ');
  const familia = palavras[0].length === 1 && /^\d/.test(palavras[1] || '') ? palavras[0] + palavras[1] : palavras[0];
  const resto = familia === palavras[0] ? palavras.slice(1) : palavras.slice(2);
  // "320 IA" no anúncio = "320iA" na FIPE: primeira e segunda palavra juntas também valem como família.
  const familiaJunta = familia === palavras[0] && palavras[1] ? palavras[0] + palavras[1] : null;
  const cambioFipe = cambio === 'manual' ? 'MEC' : (cambio ? 'AUT' : null);
  const pontuados = [];
  for (const m of modelos) {
    const t = tokensModelo(m.nome);
    if (!t.length) continue;
    const primeira = t.length > 1 && t[0] + t[1] === familia ? familia : t[0];
    if (familiaJunta && primeira === familiaJunta) {
      const acertosJ = 1 + palavras.slice(2).filter((p) => t.includes(p)).length;
      pontuados.push({ m, pontos: acertosJ + 0.5 - (t.length - acertosJ) * 0.01 + (cambioFipe && t.includes(cambioFipe) ? 0.2 : 0), acertos: acertosJ });
      continue;
    }
    const familiaExata = primeira === familia;
    const familiaPrefixo = !familiaExata && familia.length >= 3 && primeira.startsWith(familia);
    if (!familiaExata && !familiaPrefixo) continue;
    if (t.join(' ') === entrada) { pontuados.push({ m, pontos: 1000, acertos: resto.length }); continue; }
    const acertos = resto.filter((p) => t.includes(p)).length;
    const sobra = t.length - 1 - acertos;
    // Câmbio do cadastro só desempata versões iguais (ex.: Aut. x Mec.).
    const bonusCambio = cambioFipe && t.includes(cambioFipe) ? 0.2 : 0;
    pontuados.push({ m, pontos: acertos + (familiaExata ? 0.5 : 0) - sobra * 0.01 + bonusCambio, acertos });
  }
  return pontuados.sort((a, b) => b.pontos - a.pontos);
}

async function fipeModelosCadastro(marca, modeloTexto, ano, cambio) {
  const marcas = await fipeMarcasCadastro();
  const m = acharMarcaFipe(marcas, marca);
  if (!m) return { marca: null, modelos: [], sugestoes: [], sugerido: null, parcial: false };
  const catalogo = await fipeCatalogo('/marcas/' + m.codigo + '/modelos');
  const modelos = (catalogo.modelos || [])
    .map((x) => ({ codigo: String(x.codigo), nome: String(x.nome || ''), valor: modeloParaSalvar(x.nome) }))
    .filter((x) => x.valor);
  const vistos = new Set();
  const unicos = modelos.filter((x) => (vistos.has(x.valor) ? false : vistos.add(x.valor)));
  unicos.sort((a, b) => a.valor.localeCompare(b.valor, 'pt-BR'));

  let parcial = false;
  let candidatos = pontuarModelosFipe(unicos, modeloTexto, cambio).slice(0, 12);
  const anoAlvo = String(ano || '').trim();
  if (candidatos.length && /^(?:19|20)\d{2}$/.test(anoAlvo)) {
    // Entre os melhores, prefere quem existe na FIPE para o ano-modelo do carro.
    for (let i = 0; i < candidatos.length; i += 5) {
      const lote = await Promise.allSettled(candidatos.slice(i, i + 5).map(async (c) => {
        const anos = await fipeCatalogo('/marcas/' + m.codigo + '/modelos/' + c.m.codigo + '/anos');
        return (Array.isArray(anos) ? anos : []).some((y) => String(y.nome || '').split(/\s+/)[0] === anoAlvo);
      }));
      lote.forEach((r, j) => {
        const c = candidatos[i + j];
        if (r.status === 'fulfilled') { c.temAno = r.value; if (r.value) c.pontos += 5; }
        else parcial = true;
      });
    }
    candidatos.sort((a, b) => b.pontos - a.pontos);
  }
  const melhor = candidatos[0];
  const temDetalhe = tokensModelo(modeloTexto).length > 1;
  const confiavel = melhor && (melhor.pontos >= 1000 || melhor.acertos >= 1 || !temDetalhe) && melhor.temAno !== false;
  return {
    marca: m,
    modelos: unicos.map(({ codigo, nome, valor }) => ({ codigo, nome, valor })),
    sugestoes: candidatos.slice(0, 8).map((c) => c.m.valor),
    sugerido: confiavel ? melhor.m.valor : null,
    parcial,
  };
}

app.get('/api/fipe/marcas', requireAuth, async (req, res) => {
  const marca = typeof req.query.marca === 'string' ? req.query.marca.slice(0, 100) : '';
  try {
    const marcas = await fipeMarcasCadastro();
    const achada = marca ? acharMarcaFipe(marcas, marca) : null;
    res.json({ marcas, selecionada: achada ? achada.valor : null });
  } catch (err) {
    console.error('[Painel] FIPE marcas:', err.message);
    res.status(502).json({ marcas: [], selecionada: null });
  }
});

app.get('/api/fipe/modelos', requireAuth, async (req, res) => {
  const { marca, modelo, ano } = req.query;
  const cambio = CAMBIO_OPCOES.includes(req.query.cambio) ? req.query.cambio : '';
  if (typeof marca !== 'string' || !marca.trim() || marca.length > 100 ||
      (modelo != null && (typeof modelo !== 'string' || modelo.length > 160)) ||
      (ano != null && typeof ano !== 'string')) {
    return res.status(400).json({ marca: null, modelos: [], sugestoes: [], sugerido: null });
  }
  try { res.json(await fipeModelosCadastro(marca, modelo || '', ano || '', cambio)); }
  catch (err) {
    console.error('[Painel] FIPE modelos:', err.message);
    res.status(502).json({ marca: null, modelos: [], sugestoes: [], sugerido: null });
  }
});

async function fipeBuscarValor(marca, modelo, ano) {
  const marcas = await fipeFetch(`${FIPE_BASE}/marcas`);
  const alvoMarca = normalizarFipe(marca);
  let marcaMatch = marcas.find((m) => normalizarFipe(m.nome) === alvoMarca);
  if (!marcaMatch) marcaMatch = marcas.find((m) => normalizarFipe(m.nome).includes(alvoMarca) || alvoMarca.includes(normalizarFipe(m.nome)));
  if (!marcaMatch) return { encontrado: false, motivo: 'Marca não encontrada na tabela FIPE.' };

  const modelosResp = await fipeFetch(`${FIPE_BASE}/marcas/${marcaMatch.codigo}/modelos`);
  const modelos = modelosResp.modelos || [];
  const alvoPalavras = normalizarFipeEspaco(modelo).split(' ').filter(Boolean);
  // Modelo escolhido na lista da FIPE: usa o nome exato antes da pontuação por palavras.
  const exato = modelos.find((m) => normalizarFipeEspaco(m.nome).split(' ').filter(Boolean).join(' ') === alvoPalavras.join(' '));
  const pontuado = modelos.map((m) => {
    const nomeNorm = normalizarFipeEspaco(m.nome);
    const pontos = alvoPalavras.filter((p) => nomeNorm.includes(p)).length;
    return { m, pontos };
  });
  pontuado.sort((a, b) => b.pontos - a.pontos);
  const modeloMatch = exato || (pontuado[0] && pontuado[0].pontos > 0 ? pontuado[0].m : null);
  if (!modeloMatch) return { encontrado: false, motivo: 'Modelo não encontrado na tabela FIPE.', marcaNomeFipe: marcaMatch.nome };

  const anos = await fipeFetch(`${FIPE_BASE}/marcas/${marcaMatch.codigo}/modelos/${modeloMatch.codigo}/anos`);
  const anoAlvo = String(ano || '').split('/')[0].trim();
  let anoMatch = anos.find((a) => String(a.nome).startsWith(anoAlvo));
  // Não usamos o primeiro ano como substituto de um ano-modelo não encontrado.
  if (!anoMatch) return { encontrado: false, motivo: 'Ano não encontrado na tabela FIPE.', marcaNomeFipe: marcaMatch.nome, modeloNomeFipe: modeloMatch.nome };

  const valor = await fipeFetch(`${FIPE_BASE}/marcas/${marcaMatch.codigo}/modelos/${modeloMatch.codigo}/anos/${anoMatch.codigo}`);
  const valorStr = String(valor.Valor || '').replace('R$', '').trim();
  const valorNum = parseFloat(valorStr.replace(/\./g, '').replace(',', '.'));
  return {
    encontrado: true,
    valor: valorNum || null,
    codigoFipe: valor.CodigoFipe || null,
    marcaNomeFipe: marcaMatch.nome,
    modeloNomeFipe: modeloMatch.nome,
    anoNomeFipe: anoMatch.nome,
    combustivelFipe: valor.Combustivel || null,
  };
}

app.get('/api/fipe/buscar', requireAuth, async (req, res) => {
  const { marca, modelo, ano } = req.query;
  if (!marca || !modelo || !/^(19|20)[0-9]{2}$/.test(String(ano || ''))) {
    return res.status(400).json({ encontrado: false, motivo: 'Informe marca, modelo e ano-modelo.' });
  }
  try {
    const resultado = await fipeBuscarValor(marca, modelo, ano);
    res.json(resultado);
  } catch (err) {
    console.error('[Painel] Erro ao consultar FIPE:', err.message);
    res.status(502).json({ encontrado: false, motivo: 'Erro ao consultar a FIPE: ' + err.message });
  }
});

// ---------- Upload de fotos para o Supabase Storage ----------
async function enviarFotos(files) {
  const urls = [];
  for (const file of files || []) {
    const extPorMime = { 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
    const ext = extPorMime[file.mimetype] || 'jpg';
    const caminho = `manual-uploads/${Date.now()}-${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage.from(SUPABASE_BUCKET).upload(caminho, file.buffer, {
      contentType: file.mimetype,
      upsert: false,
    });
    if (error) throw new Error('Falha no upload da foto: ' + error.message);
    const { data } = supabase.storage.from(SUPABASE_BUCKET).getPublicUrl(caminho);
    urls.push(data.publicUrl);
  }
  return urls;
}

// ---------- Tratamento das fotos (borrar placa e identificação de loja) ----------
// Usa o mesmo serviço que o fluxo "Aprovar e publicar" do n8n já usa. Se o serviço falhar
// ou não tratar todas as fotos, quem chama manda o carro para "aguardando_publicacao"
// (fora do site) e o n8n tenta de novo antes de publicar. Foto crua nunca vai ao ar.
const BLUR_SERVICE_URL = process.env.BLUR_SERVICE_URL || 'https://a76-blur-service.onrender.com/process-batch';
const STATUS_NO_AR = ['disponivel', 'publicado', 'reservado'];

async function tratarFotos(urls) {
  const lista = [...new Set((urls || []).filter(Boolean))];
  if (!lista.length) return { ok: true, mapa: new Map() };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 150000);
    const r = await fetch(BLUR_SERVICE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageUrls: lista }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const mapa = new Map((Array.isArray(d.results) ? d.results : [])
      .filter((x) => x && x.ok && x.treatedUrl)
      .map((x) => [x.originalUrl, x.treatedUrl]));
    const ok = d.ok !== false && lista.every((u) => mapa.has(u));
    if (!ok) console.error(`[Painel] Tratamento incompleto: ${mapa.size}/${lista.length} fotos tratadas`);
    return { ok, mapa };
  } catch (err) {
    console.error('[Painel] Falha no serviço de tratamento de fotos:', err.message);
    return { ok: false, mapa: new Map() };
  }
}

// Aplica o tratamento ao registro. Se tudo deu certo, troca as URLs e marca fotos_tratadas.
// Se não, tira o carro do ar e deixa para o n8n tratar antes de publicar.
// Devolve true quando o carro foi mandado para a fila do n8n.
async function aplicarTratamento(registro, paraTratar, jaTratadas) {
  const { ok, mapa } = await tratarFotos(paraTratar);
  if (ok) {
    const troca = (u) => mapa.get(u) || u;
    if (Array.isArray(registro.fotos)) registro.fotos = registro.fotos.map(troca);
    if (registro.foto_capa) registro.foto_capa = troca(registro.foto_capa);
    registro.fotos_tratadas = jaTratadas || paraTratar.length > 0 ? true : registro.fotos_tratadas;
    return false;
  }
  registro.fotos_tratadas = false;
  if (STATUS_NO_AR.includes(registro.status) || registro.publicado) {
    registro.status = 'aguardando_publicacao';
    registro.publicado = false;
    return true;
  }
  return false;
}

// ---------- Login ----------
app.get('/login', (req, res) => {
  const erro = req.query.erro ? '<div class="erro">Senha incorreta.</div>' : '';
  res.send(
    layout(
      'Login',
      `<main><div class="login-box">
        <h1>Painel A76 Motors</h1>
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

// ---------- Página 1: aguardando preço (fluxo automático existente) ----------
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
          <a class="botao-secundario" href="/veiculos/${v.id}/editar">Editar tudo</a>
        </div>
      </div>`;
    })
    .join('');

  const body = `${navHeader('/')}
  <main>
    <h2 style="font-size:15px;color:#9aa0ad;font-weight:500;">Aguardando aprovação de preço (${(data || []).length})</h2>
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

  const { data: veiculoAtualizado, error } = await supabase
    .from('veiculos')
    .update({ preco, status: 'aguardando_publicacao' })
    .eq('id', id)
    .select('codigo')
    .maybeSingle();

  if (error) {
    return res.status(500).send(layout('Erro', `<main><p>Erro ao salvar: ${error.message}</p><p><a href="/">Voltar</a></p></main>`));
  }

  dispararPublicacaoInstantanea(veiculoAtualizado && veiculoAtualizado.codigo);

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

// ---------- Página 2: lista completa de veículos (administração) ----------
// ---------- Busca por código do anúncio ou nome do carro ----------
function normalizarBusca(txt) {
  return String(txt || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function textoBuscaVeiculo(v) {
  return normalizarBusca(
    [v.codigo, v.marca, v.modelo, v.versao, v.placa, v.ano_modelo, v.ano_fabricacao, v.cor].filter(Boolean).join(' ')
  );
}

function veiculoCombinaBusca(v, busca) {
  const termos = normalizarBusca(busca).split(/\s+/).filter(Boolean);
  if (termos.length === 0) return true;
  const texto = textoBuscaVeiculo(v);
  const textoCompacto = texto.replace(/[^a-z0-9]/g, '');
  return termos.every((t) => {
    if (texto.includes(t)) return true;
    const compacto = t.replace(/[^a-z0-9]/g, '');
    return compacto.length > 0 && textoCompacto.includes(compacto);
  });
}

app.get('/veiculos', requireAuth, async (req, res) => {
  const filtroStatus = req.query.status || '';
  const busca = String(req.query.q || '').trim();
  let query = supabase.from('veiculos').select('*').order('criado_em', { ascending: false });
  if (filtroStatus) query = query.eq('status', filtroStatus);

  const { data: dataTodos, error } = await query;
  if (error) {
    return res.status(500).send(layout('Erro', `<main><p>Erro ao buscar veículos: ${error.message}</p></main>`));
  }
  const data = (dataTodos || []).filter((v) => veiculoCombinaBusca(v, busca));

  const filtros = ['', ...STATUS_OPCOES]
    .map((s) => {
      const label = s === '' ? 'Todos' : STATUS_LABEL[s] || s;
      const ativo = filtroStatus === s ? ' ativo' : '';
      const params = new URLSearchParams();
      if (s) params.set('status', s);
      if (busca) params.set('q', busca);
      const qs = params.toString();
      return `<a class="botao-secundario${ativo}" style="padding:6px 12px;font-size:12px;" href="/veiculos${qs ? '?' + qs : ''}">${label}</a>`;
    })
    .join(' ');

  const linhas = (data || [])
    .map((v) => {
      const capa = v.foto_capa || (Array.isArray(v.fotos) && v.fotos[0]) || '';
      const thumb = capa ? `<img class="thumb" src="${capa}" loading="lazy">` : '<div class="thumb" style="background:#10131a;border-radius:4px;width:70px;height:50px;"></div>';
      const anoTxt = v.ano_fabricacao ? `${v.ano_fabricacao}/${v.ano_modelo || v.ano_fabricacao}` : '-';
      const badgeClasse = v.status === 'publicado' || v.publicado ? 'publicado' : v.status === 'descartado' ? 'descartado' : '';
      return `<tr data-busca="${escapeHtml(textoBuscaVeiculo(v))}">
        <td>${thumb}</td>
        <td><span class="codigo">${escapeHtml(v.codigo || '-')}</span></td>
        <td>${escapeHtml(v.marca || '')} ${escapeHtml(v.modelo || '')}</td>
        <td>${anoTxt}</td>
        <td>${v.preco ? 'R$ ' + Number(v.preco).toLocaleString('pt-BR') : '-'}</td>
        <td><span class="badge ${badgeClasse}">${escapeHtml(STATUS_LABEL[v.status] || v.status)}</span></td>
        <td>
          <div class="lista-acoes">
            <a class="link-editar" href="/veiculos/${v.id}/editar">Editar</a>
            <form class="excluir" method="POST" action="/veiculos/${v.id}/excluir" onsubmit="return confirm('Excluir ${escapeHtml(v.codigo || 'esse carro')} permanentemente? Essa ação não pode ser desfeita.')">
              <button type="submit">Excluir</button>
            </form>
          </div>
        </td>
      </tr>`;
    })
    .join('');

  const body = `${navHeader('/veiculos')}
  <main>
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:14px;">
      <h2 style="font-size:15px;color:#9aa0ad;font-weight:500;margin:0;">${busca ? 'Veículos encontrados' : 'Todos os veículos'} (<span id="contagem-veiculos">${(data || []).length}</span>${busca ? ' de ' + (dataTodos || []).length : ''})</h2>
      <div>${filtros}</div>
    </div>
    <form method="GET" action="/veiculos" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">
      ${filtroStatus ? `<input type="hidden" name="status" value="${escapeHtml(filtroStatus)}">` : ''}
      <input type="search" id="busca-veiculos" name="q" value="${escapeHtml(busca)}" placeholder="Buscar pelo código do anúncio (ex: 0319) ou pelo nome do carro" autocomplete="off" style="flex:1;min-width:240px;padding:10px 12px;border-radius:6px;border:1px solid #4a505c;background:#10131a;color:#fff;font-size:14px;">
      <button type="submit" class="botao-secundario">Buscar</button>
      ${busca ? `<a class="botao-secundario" href="/veiculos${filtroStatus ? '?status=' + encodeURIComponent(filtroStatus) : ''}">Limpar</a>` : ''}
    </form>
    ${
      (data || []).length
        ? `<div class="card" style="padding:0;overflow-x:auto;"><table class="lista">
            <thead><tr><th></th><th>Código</th><th>Carro</th><th>Ano</th><th>Preço</th><th>Status</th><th></th></tr></thead>
            <tbody>${linhas}</tbody>
          </table></div>
          <div class="vazio" id="busca-vazia" style="display:none;">Nenhum veículo encontrado.</div>`
        : `<div class="vazio">${busca ? 'Nenhum veículo encontrado para "' + escapeHtml(busca) + '".' : 'Nenhum veículo encontrado.'}</div>`
    }
  </main>
  <script>
    (function () {
      var campo = document.getElementById('busca-veiculos');
      if (!campo) return;
      function normalizar(t) {
        return String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      }
      function filtrar() {
        var termos = normalizar(campo.value).split(/\s+/).filter(Boolean);
        var linhas = document.querySelectorAll('table.lista tbody tr');
        var visiveis = 0;
        linhas.forEach(function (tr) {
          var texto = tr.getAttribute('data-busca') || '';
          var compacto = texto.replace(/[^a-z0-9]/g, '');
          var ok = termos.every(function (t) {
            if (texto.indexOf(t) !== -1) return true;
            var c = t.replace(/[^a-z0-9]/g, '');
            return c.length > 0 && compacto.indexOf(c) !== -1;
          });
          tr.style.display = ok ? '' : 'none';
          if (ok) visiveis++;
        });
        var cont = document.getElementById('contagem-veiculos');
        if (cont && linhas.length) cont.textContent = visiveis;
        var vazio = document.getElementById('busca-vazia');
        if (vazio) vazio.style.display = linhas.length && visiveis === 0 ? '' : 'none';
      }
      campo.addEventListener('input', filtrar);
    })();
  </script>`;

  res.send(layout('Todos os veículos', body));
});

// ---------- Formulário: novo veículo manual ----------
// Lista padrão de anos (do próximo ano até 1980) para escolher em vez de digitar.
// Um ano salvo fora da lista (ex.: digitado errado) continua aparecendo, marcado para conferir.
function opcoesAno(atual) {
  const max = new Date().getFullYear() + 1;
  const anos = [];
  for (let a = max; a >= 1980; a--) anos.push(a);
  const n = parseInt(atual, 10);
  const extra = n && !anos.includes(n) ? `<option value="${n}" selected>${n} (conferir)</option>` : '';
  return extra + anos.map((a) => `<option value="${a}"${a === n ? ' selected' : ''}>${a}</option>`).join('');
}

function formularioVeiculo({ titulo, acao, v, erro, ok }) {
  v = v || {};
  const fotos = Array.isArray(v.fotos) ? v.fotos : [];
  const fotosHtml = fotos.length
    ? `<div class="fotos">${fotos
        .map(
          (f, i) => `<div class="foto-item">
            <img src="${f}" loading="lazy">
            ${
              v.id
                ? `<form class="remover-foto-form" method="POST" action="/veiculos/${v.id}/remover-foto">
                    <input type="hidden" name="idx" value="${i}">
                    <button type="submit" title="Remover essa foto" onclick="return confirm('Remover essa foto?')">✕</button>
                  </form>`
                : ''
            }
          </div>`
        )
        .join('')}</div>`
    : '';

  const corEscolhida = corCanonica(v.cor);
  const coresVisiveis = [...CORES_CADASTRO];
  if (corEscolhida && !coresVisiveis.includes(corEscolhida)) coresVisiveis.push(corEscolhida);
  const tipoEscolhido = TIPOS_ANUNCIO.includes(v.tipo_anuncio) ? v.tipo_anuncio : 'estoque';
  const combustivelEscolhido = combustivelNoFormulario(v);
  return `<main>
    <p><a class="voltar-link" href="/veiculos">&larr; Voltar para a lista</a></p>
    <div class="card">
      <h2>${titulo}</h2>
      ${erro ? `<div class="erro">${escapeHtml(erro)}</div>` : ''}
      ${ok ? `<div class="ok">${escapeHtml(ok)}</div>` : ''}
      ${fotos.length ? `<p style="font-size:13px;color:#9aa0ad;">Fotos atuais:</p>${fotosHtml}` : ''}
      <form method="POST" action="${acao}" enctype="multipart/form-data">
        <div class="form-grid">
          <div class="campo"><label for="marca">Marca *</label><select id="marca" name="marca" required><option value="">Selecione</option>${v.marca ? `<option value="${escapeHtml(v.marca)}" selected>${escapeHtml(v.marca)}</option>` : ''}</select><div class="fipe-resultado" id="marca-fipe" aria-live="polite"></div></div>
          <div class="campo"><label for="modelo">Modelo *</label><select id="modelo" name="modelo" required><option value="">${v.marca ? 'Selecione' : 'Selecione a marca primeiro'}</option>${v.modelo ? `<option value="${escapeHtml(v.modelo)}" selected>${escapeHtml(v.modelo)}</option>` : ''}</select><div class="fipe-resultado" id="modelo-fipe" aria-live="polite"></div></div>
          <div class="campo"><label for="ano_fabricacao">Ano fabricação *</label><select id="ano_fabricacao" name="ano_fabricacao" required><option value="">Selecione</option>${opcoesAno(v.ano_fabricacao)}</select></div>
          <div class="campo"><label for="ano_modelo">Ano modelo</label><select id="ano_modelo" name="ano_modelo"><option value="">Igual ao de fabricação</option>${opcoesAno(v.ano_modelo)}</select></div>
          <div class="campo"><label>Km</label><input type="number" name="km" value="${v.km || 0}"></div>
          <div class="campo"><label for="cor">Cor</label><select id="cor" name="cor"><option value="">Não informada</option>${selectOptions(coresVisiveis, corEscolhida)}</select></div>
          <div class="campo"><label>Câmbio</label><select name="cambio"><option value="">Não informado</option>${selectOptions(CAMBIO_OPCOES, cambioNoFormulario(v))}</select></div>
          <div class="campo"><label for="combustivel">Combustível</label><select id="combustivel" name="combustivel"><option value="">Não informado</option>${selectOptions(COMBUSTIVEL_OPCOES, combustivelEscolhido, COMBUSTIVEL_LABELS)}</select><div class="fipe-resultado" id="combustiveis-fipe" aria-live="polite">Informe marca, modelo e ano-modelo para sugestões da FIPE.</div></div>
          <div class="campo"><label for="tipo_anuncio">Tipo de anúncio</label><select name="tipo_anuncio" id="tipo_anuncio">${selectOptions(TIPOS_ANUNCIO, tipoEscolhido, TIPO_LABELS)}</select></div>
          <div class="campo"><label>Placa</label><input type="text" name="placa" value="${escapeHtml(v.placa)}"></div>
          <div class="campo"><label>Fonte</label><input type="text" name="fonte" value="${escapeHtml(v.fonte || 'Cadastro manual')}"></div>
        </div>

        <div class="fipe-box">
          <strong>Consulta FIPE</strong> — usa a marca, modelo e ano acima pra buscar o valor automaticamente (mesma lógica do cadastro automático).
          <br><br>
          <button type="button" onclick="buscarFipe()">Buscar valor na FIPE</button>
          <div class="fipe-resultado" id="fipe-resultado"></div>
        </div>

        <div class="form-grid" style="margin-top:12px;">
          <div class="campo"><label>Preço FIPE</label><input type="number" step="0.01" name="preco_fipe" id="preco_fipe" value="${v.preco_fipe || ''}"></div>
          <div class="campo"><label>Preço de venda *</label><input type="number" step="0.01" name="preco" value="${v.preco || ''}" required></div>
          <div class="campo"><label>Status</label><select name="status">${selectOptions(STATUS_OPCOES, v.status || 'disponivel', STATUS_LABEL)}</select>
            ${v.id ? '<div style="font-size:11px;color:#9aa0ad;margin-top:4px;">Se o status atual for "Em preparação" e você mudar direto pra Disponível/Publicado aqui, o sistema vai tratar isso como uma aprovação: a publicação no site e no Instagram/Facebook será disparada normalmente (equivalente a usar "Aprovar e publicar").</div>' : ''}
          </div>
          <div class="campo" style="display:flex;align-items:flex-end;gap:16px;">
            <label class="campo-check"><input type="checkbox" name="publicado" value="1" ${v.publicado ? 'checked' : ''}> Publicado no site</label>
            <label class="campo-check"><input type="checkbox" name="destaque" value="1" ${v.destaque ? 'checked' : ''}> Destaque</label>
            <label class="campo-check"><input type="checkbox" name="aceita_troca" value="1" ${v.aceita_troca ? 'checked' : ''}> Aceita troca</label>
          </div>
        </div>

        <div class="campo full" style="margin-top:12px;">
          <label>Descrição</label>
          <textarea name="descricao">${escapeHtml(v.descricao)}</textarea>
        </div>

        <div class="campo full" style="margin-top:12px;">
          <label>${fotos.length ? 'Adicionar mais fotos' : 'Fotos'}</label>
          <input type="file" name="fotos" accept="image/*" multiple>
        </div>

        <div class="acoes-form">
          <button type="submit">Salvar</button>
          <a class="botao-secundario" href="/veiculos">Cancelar</a>
        </div>
      </form>
    </div>

    <script>
      const camposFipe = ['marca','modelo','ano_modelo','ano_fabricacao'].map(n => document.querySelector('[name='+n+']'));
      const comboCombustivel = document.getElementById('combustivel');
      const avisoCombustiveis = document.getElementById('combustiveis-fipe');
      const catalogoCombustiveis = ${JSON.stringify(COMBUSTIVEL_OPCOES.map(value=>({value,label:COMBUSTIVEL_LABELS[value]})))};
      let ultimaConsulta = '', consultaAtual;
      function anoParaFipe() { return camposFipe[2].value.trim() || camposFipe[3].value.trim(); }
      function reexibirCombustiveis(sugestoes) {
        const escolhido = comboCombustivel.value;
        const candidatos = new Set(sugestoes.map(x=>x.value));
        const primeiro = new Option('Não informado', '');
        const grupos = [];
        for (const [rotulo, valores] of [
          ['Possíveis na FIPE', catalogoCombustiveis.filter(x=>candidatos.has(x.value))],
          [candidatos.size ? 'Outros (seleção manual)' : 'Combustíveis', catalogoCombustiveis.filter(x=>!candidatos.has(x.value))]
        ]) {
          if (!valores.length) continue;
          const grupo = document.createElement('optgroup'); grupo.label = rotulo;
          valores.forEach(x=>grupo.appendChild(new Option(x.label,x.value)));
          grupos.push(grupo);
        }
        comboCombustivel.replaceChildren(primeiro,...grupos);
        comboCombustivel.value = escolhido;
      }
      async function consultarCombustiveis() {
        const marca=camposFipe[0].value.trim(), modelo=camposFipe[1].value.trim(), ano=anoParaFipe();
        const query = new URLSearchParams({marca,modelo,ano}).toString();
        if (query === ultimaConsulta) return;
        if (consultaAtual) consultaAtual.abort();
        ultimaConsulta = query;
        reexibirCombustiveis([]);
        if (!marca || !modelo || !/^(19|20)[0-9]{2}$/.test(ano)) { avisoCombustiveis.textContent='Informe marca, modelo e ano-modelo para sugestões da FIPE.'; return; }
        avisoCombustiveis.textContent = 'Buscando combustíveis na FIPE…';
        const ctrl = new AbortController(); consultaAtual=ctrl;
        try {
          const r = await fetch('/api/fipe/combustiveis?' + query, {signal:ctrl.signal});
          if (!r.ok) throw new Error('Consulta indisponível');
          const d = await r.json();
          if (ctrl.signal.aborted) return;
          const sug = Array.isArray(d.combustiveis) ? d.combustiveis : [];
          reexibirCombustiveis(sug);
          avisoCombustiveis.textContent = sug.length ? ('Ano-modelo ' + ano + ': ' + sug.map(x=>x.label).join(', ') + (d.parcial ? ' (consulta parcial)' : '') + '. Escolha o combustível deste carro.') : 'Sem sugestão da FIPE para este modelo e ano. Se souber, escolha manualmente.';
        } catch (err) {
          if (!ctrl.signal.aborted) { ultimaConsulta=''; avisoCombustiveis.textContent='FIPE indisponível agora. A lista manual continua disponível.'; }
        }
      }
      const comboAnoFab = document.getElementById('ano_fabricacao');
      const comboAnoMod = document.getElementById('ano_modelo');
      comboAnoFab.addEventListener('change', () => { if (!comboAnoMod.value) { comboAnoMod.value = comboAnoFab.value; consultarCombustiveis(); } });
      camposFipe.forEach(el=>el.addEventListener('change', consultarCombustiveis));
      consultarCombustiveis();

      // ---------- Marca e modelo: opções da FIPE, já pré-selecionadas ----------
      let comboMarca = document.getElementById('marca');
      let comboModelo = document.getElementById('modelo');
      const avisoMarca = document.getElementById('marca-fipe');
      const avisoModelo = document.getElementById('modelo-fipe');
      let consultaModelos;
      function grupoOpcoes(rotulo, itens) {
        const g = document.createElement('optgroup'); g.label = rotulo;
        itens.forEach(x => g.appendChild(new Option(x.texto, x.valor)));
        return g;
      }
      function virarTexto(combo, aviso, msg, valor) {
        // FIPE fora do ar: o campo volta a ser de digitar, para o cadastro não travar.
        if (combo.tagName !== 'SELECT') return combo;
        const input = document.createElement('input');
        input.type = 'text'; input.name = combo.name; input.id = combo.id; input.required = true;
        input.value = valor != null ? valor : combo.value;
        input.addEventListener('change', consultarCombustiveis);
        const i = camposFipe.indexOf(combo); if (i >= 0) camposFipe[i] = input;
        combo.replaceWith(input);
        aviso.textContent = msg;
        return input;
      }
      async function carregarModelos(modeloAtual) {
        if (comboModelo.tagName !== 'SELECT') return;
        const marca = comboMarca.value.trim();
        if (consultaModelos) consultaModelos.abort();
        if (!marca) {
          comboModelo.replaceChildren(new Option('Selecione a marca primeiro', ''));
          avisoModelo.textContent = '';
          consultarCombustiveis();
          return;
        }
        avisoModelo.textContent = 'Carregando modelos da FIPE…';
        const ctrl = new AbortController(); consultaModelos = ctrl;
        try {
          const cambioEl = document.querySelector('[name=cambio]');
          const query = new URLSearchParams({ marca: marca, modelo: modeloAtual || '', ano: anoParaFipe(), cambio: cambioEl ? cambioEl.value : '' }).toString();
          const r = await fetch('/api/fipe/modelos?' + query, { signal: ctrl.signal });
          if (!r.ok) throw new Error('Consulta indisponível');
          const d = await r.json();
          if (ctrl.signal.aborted) return;
          const modelos = Array.isArray(d.modelos) ? d.modelos : [];
          const valores = new Set(modelos.map(x => x.valor));
          const porValor = new Map(modelos.map(x => [x.valor, x]));
          const sugestoes = (Array.isArray(d.sugestoes) ? d.sugestoes : []).filter(x => valores.has(x));
          const setSug = new Set(sugestoes);
          const filhos = [new Option(modelos.length ? 'Selecione' : 'Nenhum modelo da FIPE para esta marca', '')];
          if (modeloAtual && !valores.has(modeloAtual)) filhos.push(grupoOpcoes('Como está no cadastro', [{ texto: modeloAtual, valor: modeloAtual }]));
          if (sugestoes.length) filhos.push(grupoOpcoes('Sugestões da FIPE', sugestoes.map(x => ({ texto: porValor.get(x).nome, valor: x }))));
          const resto = modelos.filter(x => !setSug.has(x.valor));
          if (resto.length) filhos.push(grupoOpcoes(sugestoes.length ? 'Todos os modelos da FIPE' : 'Modelos da FIPE', resto.map(x => ({ texto: x.nome, valor: x.valor }))));
          comboModelo.replaceChildren(...filhos);
          comboModelo.value = d.sugerido && valores.has(d.sugerido) ? d.sugerido : (modeloAtual || '');
          if (!modelos.length) avisoModelo.textContent = 'A FIPE não trouxe modelos para esta marca.';
          else if (d.sugerido && modeloAtual && d.sugerido !== modeloAtual) avisoModelo.textContent = 'Pré-selecionado pela FIPE. No cadastro estava: ' + modeloAtual + '.';
          else if (d.sugerido) avisoModelo.textContent = 'Modelo da FIPE pré-selecionado. Confira a versão.';
          else if (modeloAtual) avisoModelo.textContent = 'Não achei este modelo na FIPE com segurança. Ficou como está; escolha na lista se quiser trocar.';
          else avisoModelo.textContent = modelos.length + ' modelos na FIPE para esta marca.';
        } catch (err) {
          if (ctrl.signal.aborted) return;
          comboModelo = virarTexto(comboModelo, avisoModelo, 'FIPE indisponível agora. Digite o modelo.', modeloAtual || '');
        }
        consultarCombustiveis();
      }
      async function carregarMarcas() {
        const marcaAtual = comboMarca.value.trim();
        avisoMarca.textContent = 'Carregando marcas da FIPE…';
        try {
          const r = await fetch('/api/fipe/marcas?' + new URLSearchParams({ marca: marcaAtual }).toString());
          if (!r.ok) throw new Error('Consulta indisponível');
          const d = await r.json();
          const marcas = Array.isArray(d.marcas) ? d.marcas : [];
          if (!marcas.length) throw new Error('Lista vazia');
          const valores = new Set(marcas.map(x => x.valor));
          const filhos = [new Option('Selecione', '')];
          if (marcaAtual && !d.selecionada && !valores.has(marcaAtual)) filhos.push(grupoOpcoes('Como está no cadastro', [{ texto: marcaAtual, valor: marcaAtual }]));
          filhos.push(grupoOpcoes('Marcas da FIPE', marcas.map(x => ({ texto: x.nome, valor: x.valor }))));
          comboMarca.replaceChildren(...filhos);
          comboMarca.value = d.selecionada || marcaAtual || '';
          if (d.selecionada && marcaAtual && d.selecionada !== marcaAtual) avisoMarca.textContent = 'Pré-selecionada pela FIPE. No cadastro estava: ' + marcaAtual + '.';
          else if (marcaAtual && !d.selecionada) avisoMarca.textContent = 'Marca não encontrada na FIPE. Ficou como está.';
          else avisoMarca.textContent = '';
        } catch (err) {
          comboMarca = virarTexto(comboMarca, avisoMarca, 'FIPE indisponível agora. Digite a marca.', marcaAtual);
          comboModelo = virarTexto(comboModelo, avisoModelo, 'FIPE indisponível agora. Digite o modelo.');
          consultarCombustiveis();
          return;
        }
        comboMarca.addEventListener('change', () => carregarModelos(''));
        await carregarModelos(comboModelo.value.trim());
      }
      carregarMarcas();
      function buscarFipe() {
        const marca = document.querySelector('[name=marca]').value;
        const modelo = document.querySelector('[name=modelo]').value;
        const ano = anoParaFipe();
        const resultadoEl = document.getElementById('fipe-resultado');
        if (!marca || !modelo || !/^(19|20)[0-9]{2}$/.test(ano)) {
          resultadoEl.textContent = 'Preencha marca, modelo e ano-modelo antes de buscar.';
          return;
        }
        resultadoEl.textContent = 'Buscando na FIPE...';
        fetch('/api/fipe/buscar?marca=' + encodeURIComponent(marca) + '&modelo=' + encodeURIComponent(modelo) + '&ano=' + encodeURIComponent(ano || ''))
          .then((r) => r.json())
          .then((d) => {
            if (!d.encontrado) {
              resultadoEl.textContent = d.motivo || 'Não encontrado na FIPE.';
              return;
            }
            document.getElementById('preco_fipe').value = d.valor || '';
            resultadoEl.textContent = 'FIPE: ' + d.marcaNomeFipe + ' ' + d.modeloNomeFipe + ' (' + d.anoNomeFipe + ') — R$ ' + (d.valor ? d.valor.toLocaleString('pt-BR') : '?') + (d.codigoFipe ? ' — código ' + d.codigoFipe : '');
          })
          .catch(() => {
            resultadoEl.textContent = 'Erro ao consultar a FIPE.';
          });
      }
    </script>
  </main>`;
}

app.get('/veiculos/novo', requireAuth, (req, res) => {
  res.send(layout('Novo veículo', `${navHeader('/veiculos/novo')}${formularioVeiculo({ titulo: 'Cadastrar veículo manualmente', acao: '/veiculos/novo' })}`));
});

app.post('/veiculos/novo', requireAuth, upload.array('fotos', 20), async (req, res) => {
  const b = req.body;
  const erro = validarCamposVeiculo(b);
  if (erro) {
    return res.status(400).send(layout('Novo veículo', `${navHeader('/veiculos/novo')}${formularioVeiculo({ titulo: 'Cadastrar veículo manualmente', acao: '/veiculos/novo', v: b, erro })}`));
  }

  let fotos = [];
  try {
    fotos = await enviarFotos(req.files);
  } catch (err) {
    return res.status(500).send(layout('Novo veículo', `${navHeader('/veiculos/novo')}${formularioVeiculo({ titulo: 'Cadastrar veículo manualmente', acao: '/veiculos/novo', v: b, erro: err.message })}`));
  }

  const registro = montarRegistroVeiculo(b, fotos);
  registro.fotos_tratadas = false;
  let mandarParaFila = false;
  if (fotos.length) {
    mandarParaFila = await aplicarTratamento(registro, fotos, false);
  }

  const { data: criado, error } = await supabase.from('veiculos').insert(registro).select('id, codigo_seq, codigo').single();
  if (error) {
    return res.status(500).send(layout('Novo veículo', `${navHeader('/veiculos/novo')}${formularioVeiculo({ titulo: 'Cadastrar veículo manualmente', acao: '/veiculos/novo', v: b, erro: 'Erro ao salvar: ' + error.message })}`));
  }

  // codigo agora é gerado automaticamente pelo banco (coluna gerada a partir de codigo_seq) — não precisa setar manualmente.

  if (mandarParaFila) dispararPublicacaoInstantanea(criado?.codigo);

  res.redirect('/veiculos');
});

// ---------- Editar / excluir veículo existente ----------
app.get('/veiculos/:id/editar', requireAuth, async (req, res) => {
  const { data: v, error } = await supabase.from('veiculos').select('*').eq('id', req.params.id).single();
  if (error || !v) {
    return res.status(404).send(layout('Erro', '<main><p>Veículo não encontrado.</p><p><a href="/veiculos">Voltar</a></p></main>'));
  }
  res.send(layout('Editar veículo', `${navHeader('/veiculos')}${formularioVeiculo({ titulo: `Editar ${v.codigo || ''} — ${v.marca} ${v.modelo}`, acao: `/veiculos/${v.id}/editar`, v })}`));
});

app.post('/veiculos/:id/editar', requireAuth, upload.array('fotos', 20), async (req, res) => {
  const { id } = req.params;
  const b = req.body;
  const erro = validarCamposVeiculo(b);

  const { data: atual } = await supabase.from('veiculos').select('fotos, foto_capa, codigo, status, opcionais, tipo_anuncio, fotos_tratadas').eq('id', id).single();
  if (!atual) {
    return res.status(404).send(layout('Erro', '<main><p>Veículo não encontrado.</p><p><a href="/veiculos">Voltar</a></p></main>'));
  }

  if (erro) {
    return res.status(400).send(layout('Editar veículo', `${navHeader('/veiculos')}${formularioVeiculo({ titulo: `Editar ${atual.codigo || ''}`, acao: `/veiculos/${id}/editar`, v: { ...b, id, fotos: atual.fotos }, erro })}`));
  }

  let fotosNovas = [];
  try {
    fotosNovas = await enviarFotos(req.files);
  } catch (err) {
    return res.status(500).send(layout('Editar veículo', `${navHeader('/veiculos')}${formularioVeiculo({ titulo: `Editar ${atual.codigo || ''}`, acao: `/veiculos/${id}/editar`, v: { ...b, id, fotos: atual.fotos }, erro: err.message })}`));
  }

  // Se o veículo estava "em preparação" (ainda não passou pela aprovação/publicação) e o
  // usuário, ao editar, mudou o status direto pra algo que implica estar no ar (disponível,
  // publicado, aguardando_publicacao), tratamos isso como uma aprovação: forçamos a passagem
  // por "aguardando_publicacao" e disparamos o mesmo webhook do botão "Aprovar e publicar".
  // Sem isso, salvar via "Editar tudo" (por exemplo só pra corrigir a descrição) publicava o
  // carro no site mas pulava silenciosamente a publicação no Instagram/Facebook.
  let dispararPublicacaoAgora = false;
  if (atual.status === 'preparacao' && b.status && b.status !== 'preparacao' && b.status !== 'descartado') {
    b.status = 'aguardando_publicacao';
    dispararPublicacaoAgora = true;
  }

  const fotosExistentes = Array.isArray(atual.fotos) ? atual.fotos : [];
  const fotos = [...fotosExistentes, ...fotosNovas];
  const registro = montarRegistroVeiculo(b, fotos, atual);
  if (!registro.foto_capa) registro.foto_capa = atual.foto_capa || fotos[0] || null;

  // Trata as fotos novas. Se o carro ainda tinha fotos sem tratamento e vai ficar no ar,
  // trata todas. Carro em preparação ou indo para "aguardando_publicacao" fica com o n8n.
  const jaTratadas = atual.fotos_tratadas === true;
  const vaiFicarNoAr = STATUS_NO_AR.includes(registro.status) || registro.publicado;
  let paraTratar = [];
  if (registro.status !== 'aguardando_publicacao' && registro.status !== 'preparacao') {
    if (fotosNovas.length) paraTratar = jaTratadas ? fotosNovas : fotos;
    else if (!jaTratadas && vaiFicarNoAr && fotos.length) paraTratar = fotos;
  }
  if (paraTratar.length) {
    if (await aplicarTratamento(registro, paraTratar, jaTratadas)) dispararPublicacaoAgora = true;
  } else if (fotosNovas.length) {
    registro.fotos_tratadas = false;
  }
  // Na fila do n8n o carro fica fora do site até as fotos serem tratadas; o n8n volta a
  // marcar "publicado" quando terminar.
  if (registro.status === 'aguardando_publicacao' && !(jaTratadas && !fotosNovas.length)) {
    registro.publicado = false;
  }

  const { error: updateError } = await supabase.from('veiculos').update(registro).eq('id', id);
  if (updateError) {
    return res.status(500).send(layout('Editar veículo', `${navHeader('/veiculos')}${formularioVeiculo({ titulo: `Editar ${atual.codigo || ''}`, acao: `/veiculos/${id}/editar`, v: { ...b, id, fotos }, erro: 'Erro ao salvar: ' + updateError.message })}`));
  }

  if (dispararPublicacaoAgora) {
    dispararPublicacaoInstantanea(atual.codigo);
  }

  res.redirect('/veiculos');
});

app.post('/veiculos/:id/remover-foto', requireAuth, async (req, res) => {
  const { id } = req.params;
  const idx = parseInt(req.body.idx, 10);

  const { data: veiculo, error: fetchError } = await supabase.from('veiculos').select('fotos, foto_capa').eq('id', id).single();
  if (fetchError || !veiculo) {
    return res.redirect(`/veiculos/${id}/editar`);
  }

  const fotos = Array.isArray(veiculo.fotos) ? [...veiculo.fotos] : [];
  if (Number.isNaN(idx) || idx < 0 || idx >= fotos.length) {
    return res.redirect(`/veiculos/${id}/editar`);
  }

  const removida = fotos[idx];
  fotos.splice(idx, 1);
  const novaCapa = veiculo.foto_capa === removida ? fotos[0] || null : veiculo.foto_capa;

  await supabase.from('veiculos').update({ fotos, foto_capa: novaCapa }).eq('id', id);
  res.redirect(`/veiculos/${id}/editar`);
});

app.post('/veiculos/:id/excluir', requireAuth, async (req, res) => {
  const { id } = req.params;
  const { error } = await supabase.from('veiculos').delete().eq('id', id);
  if (error) {
    return res.status(500).send(layout('Erro', `<main><p>Erro ao excluir: ${error.message}</p><p><a href="/veiculos">Voltar</a></p></main>`));
  }
  res.redirect('/veiculos');
});

// ---------- Helpers de validação / montagem de registro ----------
function validarCamposVeiculo(b) {
  if (!b.marca || !String(b.marca).trim()) return 'Informe a marca.';
  if (!b.modelo || !String(b.modelo).trim()) return 'Informe o modelo.';
  if (!b.ano_fabricacao || Number.isNaN(parseInt(b.ano_fabricacao, 10))) return 'Informe o ano de fabricação.';
  if (!b.preco || Number.isNaN(parseFloat(b.preco)) || parseFloat(b.preco) <= 0) return 'Informe um preço de venda válido.';
  if (b.cambio && !CAMBIO_OPCOES.includes(b.cambio)) return 'Câmbio inválido.';
  if (b.combustivel && !COMBUSTIVEL_OPCOES.includes(b.combustivel)) return 'Combustível inválido.';
  if (b.status && !STATUS_OPCOES.includes(b.status)) return 'Status inválido.';
  if (b.tipo_anuncio && !TIPOS_ANUNCIO.includes(b.tipo_anuncio)) return 'Tipo de anúncio inválido.';
  if (b.cor != null && (typeof b.cor !== 'string' || b.cor.length > 100)) return 'Cor inválida.';
  return null;
}

function montarRegistroVeiculo(b, fotos, atual) {
  const anoFab = parseInt(b.ano_fabricacao, 10);
  const anoMod = b.ano_modelo && !Number.isNaN(parseInt(b.ano_modelo, 10)) ? parseInt(b.ano_modelo, 10) : anoFab;
  const registro = {
    marca: String(b.marca).trim(),
    modelo: String(b.modelo).trim(),
    ano_fabricacao: anoFab,
    ano_modelo: anoMod,
    km: b.km ? parseInt(String(b.km).replace(/[^0-9]/g, ''), 10) || 0 : 0,
    cambio: CAMBIO_OPCOES.includes(b.cambio) ? b.cambio : null,
    combustivel: COMBUSTIVEL_OPCOES.includes(b.combustivel) ? b.combustivel : null,
    combustivel_confirmado: COMBUSTIVEL_OPCOES.includes(b.combustivel),
    cor: corCanonica(b.cor) || null,
    placa: b.placa ? String(b.placa).trim() : null,
    preco: parseFloat(b.preco),
    preco_fipe: b.preco_fipe ? parseFloat(b.preco_fipe) : null,
    descricao: b.descricao || '',
    status: STATUS_OPCOES.includes(b.status) ? b.status : 'disponivel',
    publicado: b.publicado === '1',
    destaque: b.destaque === '1',
    aceita_troca: b.aceita_troca === '1',
    fonte: b.fonte ? String(b.fonte).trim() : 'Cadastro manual',
    tipo_anuncio: TIPOS_ANUNCIO.includes(b.tipo_anuncio) ? b.tipo_anuncio : (atual?.tipo_anuncio || 'estoque'),
  };
  if (Array.isArray(atual?.opcionais)) {
    let ops = atual.opcionais;
    if (registro.combustivel_confirmado) ops = ops.filter(o => !faltouCombustivel([o]));
    // cambio escolhido no painel: tira as notas de cambio a confirmar/deduzido
    if (registro.cambio) ops = ops.filter(o => !notaCambio(o));
    else if (!faltouCambio(ops)) ops = [...ops, 'CONFIRMAR CAMBIO - nao informado no anuncio'];
    if (ops.length !== atual.opcionais.length || ops.some((o, i) => o !== atual.opcionais[i])) registro.opcionais = ops;
  }
  if (fotos && fotos.length) {
    registro.fotos = fotos;
    registro.foto_capa = fotos[0];
  }
  return registro;
}

app.get('/health', (req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`[Painel A76] rodando na porta ${PORT}`);
});
