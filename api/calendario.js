// Calendário econômico — junta três fontes num formato só, pra aba CALENDÁRIO.
//
//   • Forex Factory (feed semanal público, sem chave): EUA e Zona do Euro, com importância,
//     consenso e anterior.
//     LIMITES: só a semana corrente (domingo a sábado — os feeds de semana seguinte/anterior dão
//     404, testado em 21/12/2026), sem o resultado ("actual"), e é um feed não oficial.
//   • IBGE (API oficial de calendário): IPCA, IPCA-15, PIB, PNAD, PMC, PMS, produção industrial.
//     Só data e hora, sem consenso. A hora vem em UTC (IPCA aparece como 12:00 = 9h de Brasília).
//   • Banco Central (calendários .ics oficiais): reuniões do Copom, atas, Focus, IBC-Br,
//     Relatório de Política Monetária e estatísticas fiscais. Horário de Brasília no próprio .ics.
//
// Cada fonte é buscada separadamente: se uma cair, as outras aparecem e a resposta traz um aviso.
// Nada aqui é chamado no ciclo de 60s — só quando a aba CALENDÁRIO é aberta (ou "atualizar").
//
// GET /api/calendario → { geradoEm, de, ate, globalAte, eventos: [...], avisos: [...] }
//   evento = { quando (ISO UTC), semHora (bool), horaTexto?, pais, titulo, importancia
//              ('alta'|'media'|'baixa'|'feriado'), consenso?, anterior?, fonte }

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36';
const DIA = 86400000;
const BRT = -3; // Brasília não tem horário de verão desde 2019.

// Janela: 3 dias pra trás (pra ver o que saiu) e 45 pra frente — o bastante pra sempre pegar a
// próxima reunião do Copom (são ~6 semanas entre elas). O global só vai até o fim da semana do
// Forex Factory.
const DIAS_ANTES = 3;
const DIAS_DEPOIS = 45;

// Cache em memória enquanto a função estiver quente + cache da CDN (Cache-Control abaixo). O
// Forex Factory pede pra não baixar o feed com frequência — 1 vez por hora é mais que suficiente.
let cache = null;
const CACHE_MS = 60 * 60 * 1000;

async function buscar(url, tipo = 'json') {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: tipo === 'json' ? 'application/json' : 'text/calendar, text/plain' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return tipo === 'json' ? r.json() : r.text();
}

// ── Forex Factory ──────────────────────────────────────────────────────────────────────────
// Só EUA e Zona do Euro (pedido do Daniel, 21/12/2026 — o feed traz também Reino Unido, Japão,
// China, Canadá, Austrália, Suíça e Nova Zelândia; pra voltar algum, é só incluir aqui e no
// CAL_PAISES do index.html).
const FF_PAIS = { USD: 'US', EUR: 'EU' };
const FF_IMPORTANCIA = { High: 'alta', Medium: 'media', Low: 'baixa', Holiday: 'feriado' };

async function forexFactory() {
  const d = await buscar('https://nfs.faireconomy.media/ff_calendar_thisweek.json');
  if (!Array.isArray(d)) throw new Error('formato inesperado');
  return d.filter((e) => FF_PAIS[e.country]).map((e) => {
    const quando = new Date(e.date);
    if (Number.isNaN(quando.getTime())) return null;
    // Feriado e evento "dia todo" vêm com hora 00:00 de Nova York — não é um horário real.
    const semHora = e.impact === 'Holiday' || /T00:00:00/.test(e.date);
    return {
      quando: quando.toISOString(), semHora,
      pais: FF_PAIS[e.country],
      titulo: e.title,
      importancia: FF_IMPORTANCIA[e.impact] || 'baixa',
      consenso: e.forecast || null,
      anterior: e.previous || null,
      fonte: 'Forex Factory',
    };
  }).filter(Boolean);
}

// O Forex Factory corta quem baixa o feed com frequência (HTTP 429 — aconteceu nos testes de
// 21/12/2026 depois de ~8 downloads em poucos minutos). Por isso: no máximo 1 download a cada
// 15 min por instância (nem o "atualizar" fura isso), e se o download falhar usa a última cópia
// boa, avisando de quando ela é.
let ffCache = null; // { ts, eventos }
const FF_INTERVALO_MS = 15 * 60 * 1000;

async function forexFactoryComCache() {
  if (ffCache && Date.now() - ffCache.ts < FF_INTERVALO_MS) return { eventos: ffCache.eventos };
  try {
    const eventos = await forexFactory();
    ffCache = { ts: Date.now(), eventos };
    return { eventos };
  } catch (e) {
    if (!ffCache) throw e;
    const hora = new Date(ffCache.ts - 3 * 3600000).toISOString().slice(11, 16);
    return { eventos: ffCache.eventos, aviso: `Forex Factory não respondeu agora (${e.message}); mostrando a cópia das ${hora}.` };
  }
}

// ── IBGE ───────────────────────────────────────────────────────────────────────────────────
// Só as pesquisas que mexem com mercado. A chave é o `nome_produto` exato da API.
const IBGE_PRODUTOS = {
  'Índice Nacional de Preços ao Consumidor Amplo': ['IPCA', 'alta'],
  'Índice Nacional de Preços ao Consumidor Amplo 15': ['IPCA-15', 'alta'],
  'Sistema de Contas Nacionais Trimestrais': ['PIB trimestral', 'alta'],
  'Divulgação mensal#pnadc1': ['PNAD Contínua (desemprego)', 'media'],
  'Pesquisa Mensal de Comércio': ['Vendas no varejo (PMC)', 'media'],
  'Pesquisa Mensal de Serviços': ['Volume de serviços (PMS)', 'media'],
  'PIM-PF Brasil#pimpf1': ['Produção industrial (PIM)', 'media'],
  'Índice Nacional de Preços ao Consumidor': ['INPC', 'baixa'],
};
const dataIbgeApi = (ms) => { const d = new Date(ms); return `${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}-${d.getUTCFullYear()}`; };

async function ibge(deMs, ateMs) {
  const d = await buscar(`https://servicodados.ibge.gov.br/api/v3/calendario/?qtd=500&de=${dataIbgeApi(deMs)}&ate=${dataIbgeApi(ateMs)}`);
  const itens = d?.items;
  if (!Array.isArray(itens)) throw new Error('formato inesperado');
  return itens.map((x) => {
    const prod = IBGE_PRODUTOS[x.nome_produto];
    const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/.exec(x.data_divulgacao || '');
    if (!prod || !m) return null;
    // A hora da API é UTC (IPCA = 12:00 → 9h em Brasília).
    const quando = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5]));
    let titulo = prod[0];
    if (prod[0] === 'PIB trimestral' && x.mes_referencia_fim > 0) {
      titulo += ` (${Math.ceil(x.mes_referencia_fim / 3)}T${String(x.ano_referencia_fim).slice(-2)})`;
    }
    return { quando: quando.toISOString(), semHora: false, pais: 'BR', titulo, importancia: prod[1], consenso: null, anterior: null, fonte: 'IBGE' };
  }).filter(Boolean);
}

// ── Banco Central (.ics) ───────────────────────────────────────────────────────────────────
const BCB_LISTAS = [
  // [nome da lista no BC, título no terminal, importância]
  ['Reuniões do Copom', 'Copom: decisão da Selic', 'alta'],
  ['Atas e Comunicados do Copom', 'Ata do Copom', 'alta'],
  ['Relatório de Política Monetária', 'Relatório de Política Monetária', 'media'],
  ['Índice de atividade econômica (IBC-Br)', 'IBC-Br (prévia do PIB)', 'media'],
  ['Focus', 'Boletim Focus', 'baixa'],
  ['Estatísticas fiscais', 'Resultado fiscal (primário)', 'baixa'],
];

function lerIcs(texto) {
  // Desdobra linhas continuadas (RFC 5545: quebra seguida de espaço/tab).
  const t = texto.replace(/\r?\n[ \t]/g, '');
  return t.split('BEGIN:VEVENT').slice(1).map((e) => {
    const m = /^DTSTART[^:\n]*:(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/m.exec(e);
    if (!m) return null;
    return { a: +m[1], me: +m[2], d: +m[3], h: m[4] != null ? +m[4] : 0, mi: m[5] != null ? +m[5] : 0 };
  }).filter(Boolean);
}

async function bancoCentral(deMs, ateMs) {
  const res = await Promise.allSettled(BCB_LISTAS.map(([lista]) =>
    buscar(`https://www.bcb.gov.br/api/exportarics/sitebcb/agendaics?lista=${encodeURIComponent(lista)}`, 'texto')));
  const eventos = [], falhas = [];
  res.forEach((r, i) => {
    const [lista, titulo, importancia] = BCB_LISTAS[i];
    if (r.status !== 'fulfilled') { falhas.push(`${lista}: ${r.reason?.message || r.reason}`); return; }
    let datas = lerIcs(r.value);
    if (lista === 'Reuniões do Copom') {
      // A reunião tem dois dias e o .ics marca os dois (sem hora). A decisão sai no SEGUNDO dia,
      // à noite — fica só o dia cujo dia anterior também está na lista.
      const chave = (x) => Date.UTC(x.a, x.me - 1, x.d);
      const dias = new Set(datas.map(chave));
      datas = datas.filter((x) => dias.has(chave(x) - DIA));
    }
    for (const x of datas) {
      const copom = lista === 'Reuniões do Copom';
      // Horário de Brasília → UTC. A decisão do Copom não tem hora no .ics: guarda 18h como
      // referência de ordenação e mostra "após 18h".
      const quando = new Date(Date.UTC(x.a, x.me - 1, x.d, (copom ? 18 : x.h) - BRT, copom ? 0 : x.mi));
      const ms = quando.getTime();
      if (ms < deMs || ms > ateMs) continue;
      eventos.push({
        quando: quando.toISOString(), semHora: copom, horaTexto: copom ? 'após 18h' : undefined,
        pais: 'BR', titulo, importancia, consenso: null, anterior: null, fonte: 'Banco Central',
      });
    }
  });
  if (falhas.length === BCB_LISTAS.length) throw new Error(falhas[0]);
  return { eventos, falhas };
}

// ── Junta tudo ─────────────────────────────────────────────────────────────────────────────
async function montar() {
  // "Hoje" em Brasília, à meia-noite local, expresso em UTC.
  const agoraBrt = new Date(Date.now() + BRT * 3600000);
  const hojeMs = Date.UTC(agoraBrt.getUTCFullYear(), agoraBrt.getUTCMonth(), agoraBrt.getUTCDate()) - BRT * 3600000;
  const deMs = hojeMs - DIAS_ANTES * DIA;
  const ateMs = hojeMs + (DIAS_DEPOIS + 1) * DIA - 1;

  const [ff, ib, bc] = await Promise.allSettled([forexFactoryComCache(), ibge(deMs, ateMs), bancoCentral(deMs, ateMs)]);
  const avisos = [];
  let eventos = [];
  let globalAte = null;

  if (ff.status === 'fulfilled') {
    const ffEventos = ff.value.eventos;
    if (ff.value.aviso) avisos.push(ff.value.aviso);
    eventos.push(...ffEventos);
    // Fim da semana do feed: o Forex Factory publica de domingo a sábado no horário de Nova York.
    // Parte do primeiro evento, volta pro domingo e soma 7 dias (00:00 NY ≈ 05:00 UTC).
    const primeiro = ffEventos.reduce((m, e) => Math.min(m, Date.parse(e.quando)), Infinity);
    if (Number.isFinite(primeiro)) {
      const ny = new Date(primeiro - 5 * 3600000);
      const domingo = Date.UTC(ny.getUTCFullYear(), ny.getUTCMonth(), ny.getUTCDate() - ny.getUTCDay());
      globalAte = new Date(domingo + 7 * DIA + 5 * 3600000 - 1).toISOString();
    }
  } else avisos.push(`Eventos internacionais (Forex Factory) indisponíveis agora (${ff.reason?.message || ff.reason}). O Brasil segue normal; tente "atualizar" em uns 15 minutos.`);

  if (ib.status === 'fulfilled') eventos.push(...ib.value);
  else avisos.push(`Calendário do IBGE indisponível agora: ${ib.reason?.message || ib.reason}`);

  if (bc.status === 'fulfilled') {
    eventos.push(...bc.value.eventos);
    if (bc.value.falhas.length) avisos.push(`Parte do calendário do BC falhou: ${bc.value.falhas.join(' · ')}`);
  } else avisos.push(`Calendário do Banco Central indisponível agora: ${bc.reason?.message || bc.reason}`);

  if (ff.status !== 'fulfilled' && ib.status !== 'fulfilled' && bc.status !== 'fulfilled') {
    throw new Error(avisos.join(' · '));
  }

  eventos = eventos
    .filter((e) => { const ms = Date.parse(e.quando); return ms >= deMs && ms <= ateMs; })
    .sort((a, b) => Date.parse(a.quando) - Date.parse(b.quando));

  return {
    geradoEm: new Date().toISOString(),
    de: new Date(deMs).toISOString(),
    ate: new Date(ateMs).toISOString(),
    globalAte,
    eventos,
    avisos,
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const forcar = req.query?.force != null;
  try {
    if (!forcar && cache && Date.now() - cache.ts < CACHE_MS) {
      res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=3600');
      return res.json(cache.dados);
    }
    const dados = await montar();
    // Só guarda em cache uma resposta completa; com aviso, tenta de novo na próxima abertura.
    if (!dados.avisos.length) cache = { ts: Date.now(), dados };
    res.setHeader('Cache-Control', dados.avisos.length ? 'no-store' : 'public, s-maxage=1800, stale-while-revalidate=3600');
    return res.json(dados);
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
}
