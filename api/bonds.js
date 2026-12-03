// Lê "Bonds Terminal.xlsx" (raiz do repo, ao lado de index.html — mesmo padrão da NTN-B) —
// quatro abas usadas hoje:
// - "Controle Duration 2": foto do dia por papel (nome, ISIN, banco/dealer, volume, bid yield,
//   cupom, duration, spread over treasury).
// - "Bid Yield": histórico diário de bid yield por papel (~5 anos).
// - "Preços FactSet": histórico diário de preço (bid close) por papel — FONTE ATUAL do preço
//   (o Daniel trocou a origem dos preços pra FactSet; cada bloco tem o ID FactSet "<ISIN>-MTXX"
//   na linha 2). Só tem série pros papéis que já ganharam esse ID; os demais ficam com o bloco
//   vazio, e pra esses o histórico cai na aba antiga "Preços" (abaixo) até o ID ser preenchido.
//   A FactSet vem com 1 dia de atraso (último ponto = D-1).
// - "Preços" (reserva): a aba antiga de preços — só ~58 dos papéis de "Bid Yield" têm série.
// - "Treasury": histórico diário de yield de treasuries americanos por vencimento (3M/6M/1Y/
//   2Y/3Y/5Y/7Y/10Y) — pra comparar com o yield do papel na mesma data.
//
// As três abas de histórico usam o mesmo layout de blocos de 3 colunas (rótulo | valor | vazio)
// repetidos lado a lado, mas com pequenas diferenças de alinhamento de linha (ver BLOCK_SHEETS
// abaixo) — "Preços" não tem a linha de status ("#NOME?"/"Updated at...") entre o
// nome/ticker e o sub-cabeçalho, então cabeçalho e dados começam uma linha antes.
//
// O Daniel atualiza essa planilha manualmente e sobe pelo fluxo normal de upload no GitHub —
// nenhum código muda quando os números mudam.
//
// GET /api/bonds                              → snapshot (lista de papéis de "Controle Duration 2")
// GET /api/bonds?history=yield&name=...       → histórico de Bid Yield ("Bid Yield")
// GET /api/bonds?history=price&name=...       → histórico de preço/PU ("Preços")
// GET /api/bonds?history=treasury&maturity=2Y → histórico de yield do treasury ("Treasury")
//
// Cada linha de "Controle Duration 2" é tratada como uma entrada própria — não agrupamos por
// ISIN. Alguns papéis aparecem 2x com bancos/dealers diferentes (ex: "Banco do Brasil 26"
// banco C e "Banco do Brasil" banco B, mesmo ISIN) — parecem ser cotações de corretoras
// diferentes pro mesmo papel; sem regra ainda de qual é "a" cotação oficial, então mostramos
// como vêm na planilha (pendência, ver METODOLOGIA).

// nameRow/headerRow são só documentação (não usados na leitura em si, o bloco é localizado
// pelo texto na linha 1); dataStartRow é o que de fato importa pra achar onde os dados começam.
const BLOCK_SHEETS = {
  yield: { sheet: 'Bid Yield', dataStartRow: 5, valueField: 'value' },
  price: { sheet: 'Preços FactSet', fallbackSheet: 'Preços', dataStartRow: 4, valueField: 'value' },
  treasury: { sheet: 'Treasury', dataStartRow: 5, valueField: 'value' },
};

function colLetter(n) {
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

// Bug real encontrado nessa sessão: com `cellDates: true` (usado antes aqui), a lib `xlsx`
// decide se converte uma célula numérica pra Date com base no FORMATO da célula, não no valor —
// e o bloco de preço de "JP Morgan 33" tinha uma célula com formato de data/hora aplicado por
// engano (confirmado no Excel: o valor exibido lá é um preço normal, 102,0762, não uma data).
// Resultado: a lib devolvia um objeto Date bizarro (ex. "1900-04-11T04:56:11") em vez do preço,
// e a série toda parecia vazia (nenhum valor numérico encontrado). Corrigido lendo SEM
// `cellDates` — toda célula numérica volta como número puro, independente do formato exibido —
// e convertendo a coluna de Timestamp manualmente a partir do serial do Excel.
function excelSerialToBr(serial) {
  if (typeof serial !== 'number') return null;
  // Excel epoch: 30/12/1899 (compensa o bug histórico do 29/02/1900 herdado do Lotus 1-2-3).
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86400000));
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

// A planilha tem ~4,3 MB e o XLSX.read dela custa ~2,3s de CPU. Sem cache, esse custo era pago
// EM TODA requisição — de longe a coisa mais cara do projeto (o /api/ai-news, o segundo
// colocado, gasta 843ms). Pior: XLSX.read é síncrono, então esses 2,3s travavam o event loop
// do Node inteiro e faziam TODO o resto do terminal (gráficos inclusive) esperar na fila.
//
// O arquivo só muda quando o Daniel sobe uma planilha nova pelo GitHub, e isso reinicia o
// processo de qualquer forma (novo deploy) — então guardar na memória pelo tempo de vida do
// processo é seguro e dispensa invalidação. O mtime ainda é conferido para o caso do servidor
// local, onde o arquivo pode ser trocado sem reiniciar o processo.
// Além do cache, há um segundo nível: scripts/build-bonds.mjs converte a planilha num
// data/bonds.json enxuto em tempo de build. Ler esse JSON custa ~125ms contra ~2535ms do
// XLSX.read — ~20x menos — e é isso que torna suportável a primeira abertura da aba Bonds
// num servidor com fatia de CPU pequena. Se o JSON não existir ou estiver mais velho que a
// planilha (build não rodou, ou xlsx trocado depois), caímos no xlsx como antes: o terminal
// nunca depende do passo de build para funcionar, só fica mais lento sem ele.
let wbCache = null; // { wb, mtimeMs, origem }

async function loadWorkbook() {
  const { readFileSync, statSync, existsSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const path = await import('node:path');
  const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const xlsxPath = path.join(raiz, 'Bonds Terminal.xlsx');
  const jsonPath = path.join(raiz, 'data', 'bonds.json');

  const mtimeMs = existsSync(xlsxPath) ? statSync(xlsxPath).mtimeMs : 0;
  if (wbCache && wbCache.mtimeMs === mtimeMs) return wbCache.wb;

  if (existsSync(jsonPath) && statSync(jsonPath).mtimeMs >= mtimeMs) {
    // Formato { "<aba>": { "A1": { v } } } — mesma forma que os handlers já acessam.
    const wb = { Sheets: JSON.parse(readFileSync(jsonPath, 'utf8')) };
    wbCache = { wb, mtimeMs, origem: 'json' };
    return wb;
  }

  const XLSX = await import('xlsx');
  const wb = XLSX.read(readFileSync(xlsxPath), { type: 'buffer' });
  wbCache = { wb, mtimeMs, origem: 'xlsx' };
  return wb;
}

// "Controle Duration 2": Bonds=A, Isin=B, Banco=C, Volume=D, Bid Yield=E, Cupom=F, Duration=G,
// Spread Over Treasury=H (sem coluna vazia entre Duration e Spread — diferente da extinta aba
// "Controle Duration", que tinha D/E/F/G/H/I/J/L com uma coluna K vazia no meio; a "2" trocou de
// aba em 2026-08-26 a pedido do Daniel, com as colunas 3 posições pra esquerda e sem esse gap).
// Cupom vem como fração (0,0503 = 5,03%); os demais campos numéricos já vêm na unidade certa.
//
// A planilha já organiza os papéis por região/categoria com linhas divisórias (nome na coluna
// A, ISIN vazio) — Brasil, Europa, US Consolidado, Preferred, África/Ásia/Latam, Fundos de
// Bonds. Detecta por essa lista fixa (não por "tem nome sem ISIN": alguns papéis de verdade
// também não têm ISIN preenchido, ex. "CLN Volkswagen" — esses continuam ignorados como antes,
// só não viram seção por engano).
const BONDS_SECTIONS = ['Brasil', 'Europa', 'US Consolidado', 'Preferred', 'África/Ásia/Latam', 'Fundos de Bonds'];

function handleSnapshot(wb, res) {
  const ws = wb.Sheets['Controle Duration 2'];
  if (!ws) return res.status(500).json({ error: 'Bonds Terminal.xlsx: aba "Controle Duration 2" não encontrada' });

  // A1 tem a data de referência do snapshot inteiro (serial do Excel, ex.: 46252 = 18/08/2026)
  // — na aba antiga era D1; a "2" trocou de posição junto com as demais colunas.
  const asOfRaw = ws['A1']?.v;
  const asOf = typeof asOfRaw === 'number' ? excelSerialToBr(asOfRaw) : null;

  const bonds = [];
  let section = null;
  for (let r = 3; r <= 186; r++) {
    const name = ws[`A${r}`]?.v;
    const isin = ws[`B${r}`]?.v;
    if (name != null && !isin && BONDS_SECTIONS.includes(String(name).trim())) {
      section = String(name).trim();
      continue;
    }
    if (!name || !isin) continue;
    const num = (cellVal) => (typeof cellVal === 'number' ? cellVal : null);
    bonds.push({
      name: String(name).trim(),
      isin: String(isin).trim(),
      section,
      banco: ws[`C${r}`]?.v ?? null,
      volumeUsd: num(ws[`D${r}`]?.v),
      bidYield: num(ws[`E${r}`]?.v),
      cupomPct: num(ws[`F${r}`]?.v) != null ? ws[`F${r}`].v * 100 : null,
      duration: num(ws[`G${r}`]?.v),
      spreadOverTreasury: num(ws[`H${r}`]?.v),
    });
  }
  return res.json({ asOf, bonds });
}

// Genérico pras três abas de histórico em bloco: blocos de 3 colunas (rótulo | valor | vazio)
// a partir da coluna A, rótulo (nome do papel ou vencimento do treasury) na linha 1, alinhado
// com a coluna de valor (não a de timestamp). Casa por texto exato (trim).
function readBlockSeries(ws, cfg, label) {
  if (!ws) return null;
  const target = String(label).trim();
  const MAX_BLOCKS = 90; // folga generosa sobre o nº de blocos atual de qualquer uma das abas

  for (let block = 0; block < MAX_BLOCKS; block++) {
    const tsCol = 1 + block * 3;
    const valCol = tsCol + 1;
    const headerLabel = ws[`${colLetter(valCol)}1`]?.v;
    if (headerLabel == null || String(headerLabel).trim() !== target) continue;

    const series = [];
    for (let r = cfg.dataStartRow; r <= cfg.dataStartRow + 1400; r++) {
      const dateCell = ws[`${colLetter(tsCol)}${r}`];
      if (typeof dateCell?.v !== 'number') break; // série é contígua — primeiro timestamp ausente marca o fim
      const valCell = ws[`${colLetter(valCol)}${r}`];
      const val = typeof valCell?.v === 'number' ? valCell.v : null;
      if (val == null) continue;
      series.push({ date: excelSerialToBr(dateCell.v), [cfg.valueField]: val });
    }
    return series;
  }
  return null;
}

// Devolve { series, sheet } (sheet = aba de onde a série realmente veio) ou null se o nome não
// existe em nenhuma aba. Quando a aba principal tem o bloco mas ele está VAZIO (papel ainda sem
// ID FactSet) e existe `fallbackSheet`, usa a série dela — senão o papel perderia o gráfico de
// preço que já tinha só por a FactSet ainda não cobri-lo. Se nem o fallback tiver dado, devolve
// a série vazia da principal (mesmo comportamento de antes pra papel sem histórico).
function findBlockSeries(wb, sheetKey, label) {
  const cfg = BLOCK_SHEETS[sheetKey];
  const primary = readBlockSeries(wb.Sheets[cfg.sheet], cfg, label);
  if (primary && primary.length) return { series: primary, sheet: cfg.sheet };
  if (cfg.fallbackSheet) {
    const fb = readBlockSeries(wb.Sheets[cfg.fallbackSheet], cfg, label);
    if (fb && fb.length) return { series: fb, sheet: cfg.fallbackSheet };
    if (primary == null && fb != null) return { series: fb, sheet: cfg.fallbackSheet };
  }
  return primary == null ? null : { series: primary, sheet: cfg.sheet };
}

// Alguns papéis são o MESMO bond que outro, só cotado por dealer diferente (mesma linha em
// "Controle Duration 2" duplicada, mesmo ISIN — ver comentário em handleSnapshot), mas não têm
// bloco próprio nas abas de histórico. Curado manualmente pelo Daniel um a um (não é regra
// automática por ISIN — nem toda duplicata de ISIN é isso): usa o histórico do papel
// equivalente já existente em vez de "sem histórico".
const HISTORY_NAME_ALIASES = {
  'Rede Dor 30 2': 'Rede Dor 30',
};

function handleHistory(wb, kind, key, res) {
  if (!key) return res.status(400).json({ error: `parâmetro "${kind === 'treasury' ? 'maturity' : 'name'}" obrigatório` });
  const resolvedKey = (kind === 'yield' || kind === 'price') ? (HISTORY_NAME_ALIASES[key] || key) : key;
  const found = findBlockSeries(wb, kind, resolvedKey);
  if (found == null) {
    const sheet = BLOCK_SHEETS[kind].sheet;
    return res.json({ history: [], warning: `não encontrado na aba "${sheet}"` });
  }
  // `source` diz de que aba a série veio (útil pra saber quais papéis ainda caem na aba antiga).
  return res.json({ history: found.series, source: found.sheet });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');

  try {
    const wb = await loadWorkbook();
    const kind = req.query.history;
    if (kind === 'yield' || kind === 'price') return handleHistory(wb, kind, req.query.name, res);
    if (kind === 'treasury') return handleHistory(wb, 'treasury', req.query.maturity, res);
    if (kind != null) return res.status(400).json({ error: 'history deve ser "yield", "price" ou "treasury"' });
    return handleSnapshot(wb, res);
  } catch (e) {
    return res.status(500).json({ error: `Bonds Terminal.xlsx: ${e.message}` });
  }
}
