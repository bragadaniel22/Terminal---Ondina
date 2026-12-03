# Terminal Financeiro — Manual de Design

> Guia visual do `index.html`: paleta, tipografia, escalas, famílias de classe e as receitas
> dos padrões recorrentes. **Leia antes de criar componente novo** — o objetivo é que coisa
> nova nasça parecida com o que já existe, em vez de inventar um valor intermediário.
>
> Separado do `METODOLOGIA.md` (que cobre arquitetura, dados e APIs) para poder ser aberto
> direto. As referências cruzadas a "seção N" apontam para lá.
>
> Os números aqui foram **medidos no CSS**, não arbitrados. Mudando o CSS sem atualizar este
> arquivo, ele vira ficção — e ficção sobre design é pior que nenhuma documentação, porque
> alguém vai seguir.

---

## De onde veio este visual

O terminal nasceu "escuro estilo Bloomberg" e foi **repaginado por completo em out/2026** para
um visual claro, tipo fintech moderna. O Daniel forneceu um HTML de referência com o design
pronto, e a migração preservou 100% da lógica JS — confirmado por diff linha a linha do
`<script>` inteiro antes de trocar o arquivo.

Isso explica uma característica do CSS: ele foi **herdado**, não construído aos poucos. Não há
variáveis de tamanho ou espaçamento, só valores literais. As escalas abaixo foram extraídas
desses literais, não definidas antes.

## Variáveis de cor (`:root`)
```css
--ink: #0f172a;            /* header, rodapé, abas/pills ativas */
--ink-soft: #1e293b;
--page: #eeece7;           /* fundo da página — off-white, ajustado a pedido do usuário */
--card: #faf9f5;           /* fundo dos cards — off-white, mais claro que --page */
--border: #e2dfd7;
--border-strong: #c9c5b9;
--accent: #1d4ed8;         /* azul forte — links, foco, logo, destaques */
--accent-soft: rgba(29,78,216,.07);
--accent-soft-2: rgba(29,78,216,.14);
--green: #16a34a;
--red: #dc2626;
--text: #1f2430;
--dim: #6b7280;
--bright: #0b0e14;
```

**Histórico da cor off-white**: a primeira versão migrada usava `--page: #f1f2f5` (cinza frio) e
`--card: #ffffff` (branco puro). O usuário pediu explicitamente "um off white bem claro ao invés
do branco" — ajustado pra `--page: #eeece7` / `--card: #faf9f5` (tons mais quentes, ligeiramente
amarelados) e as bordas (`--border`, `--border-strong`) recalibradas pra combinar com a
temperatura de cor nova. Se pedirem pra ajustar de novo, mexer nessas 4 variáveis já cobre a
paleta inteira (cards, fundo, bordas).

## Tipografia
```css
--sans: 'IBM Plex Sans', -apple-system, BlinkMacSystemFont, sans-serif;   /* textos, labels */
--mono: 'JetBrains Mono', Consolas, Monaco, monospace;                    /* números */
```
Carregadas via Google Fonts (`<link>` no `<head>`, com `preconnect`) — **dependência de rede
externa nova**; sem internet, cai pro fallback do sistema (ainda funciona, só não fica idêntico).
`html { font-variant-numeric: tabular-nums; }` garante que números fiquem alinhados em coluna
(dígitos de largura fixa) mesmo em fontes proporcionais. **`--mono` trocou de `IBM Plex Mono`
pra `JetBrains Mono` numa sessão seguinte** (zero parecendo oito — ver seção 0 pro raciocínio
completo e as tentativas descartadas antes da fonte).

## Logo e favicon
Logo nova em `assets/icon.svg` (quadrado azul `--accent` com cantos arredondados + check branco)
usada no header e no popup da extensão. **Os favicons PNG (raiz e `assets/`) e os ícones da
extensão de Chrome (`chrome-extension/icons/`) continuam com a logo ANTIGA (laranja)** — são
arquivos raster, não dá pra editar via texto; ficou pendente gerar novos PNGs se quiserem
consistência visual total (ver seção 0, pendência 6).

## Estrutura visual
- **Header/rodapé**: navy sólido (`--ink`), texto branco/cinza-claro.
- **Corpo**: fundo off-white (`--page`), cards off-white mais claro (`--card`) com borda sutil e
  sombra leve (`box-shadow: 0 1px 2px rgba(15,23,42,.04)`), cantos arredondados (`border-radius`
  na maioria dos elementos — cards, botões, pills, inputs).
- **Abas e filtros de range** (`.tab-btn`, `.range-btn`, `.subtab-btn`): pílulas — fundo
  transparente/cinza claro quando inativo, `background: var(--ink)` + texto branco quando ativo.
  Substituíram o padrão antigo de texto sublinhado em laranja.
- **Negrito** aplicado em nomes de ativos e valores mais relevantes (`.rname`, `.rval` usam
  `font-weight: 700`), reforçando hierarquia visual sem depender só de cor.

## Responsividade mobile
Bloco `@media (max-width: 640px)` no final do CSS, aditivo — grid principal → 1 coluna, header
empilha, gráficos reduzem altura, modal ocupa 95vw.

## Escalas de fato usadas (medidas no CSS, não inventadas)

Não existem variáveis CSS para tamanho/espaçamento — os valores são literais. Esta é a
contagem real das regras no `index.html`, fora do bloco mobile. **Ao criar componente novo,
escolher dentro destas escalas** em vez de inventar um valor intermediário.

**Tamanho de fonte** — o terminal é denso, quase tudo vive entre 9,5px e 13px:

| Tamanho | Onde |
|---|---|
| 26px | relógio do cabeçalho (único) |
| 17px | título da ficha da empresa |
| 13px / 13,5px | valores numéricos principais (`.rval`, `.co-val`, `.pm-val`) |
| 12px – 12,5px | nomes de ativo, texto de parágrafo |
| 11px – 11,5px | sub-rótulos, tabelas |
| 10px – 10,5px | metadados, tickers, legendas |
| 9,5px | rótulos em caixa alta de cabeçalho de tabela |

**Peso**: `700` para valores e nomes (23 usos), `600` para rótulos e botões (16), `500` em
texto secundário, `400` raríssimo. Não há `800`/`900` nem `300`.

**Raio de borda**: `10px` em cards e caixas grandes, `5px`–`8px` em elementos pequenos
(badges, botões, células), `999px` em pílulas (abas, chips, botão Buscar), `50%` em pontos
coloridos. Não usar valores fora disso.

**Espaçamento**: padding de container quase sempre `Npx 16px` (`8px 16px`, `10px 16px`,
`12px 16px`, `14px 16px`); `gap` tipicamente `6px` (interno) ou `12px`–`16px` (entre blocos).

**Sombra**: existe só uma, em cards — `box-shadow: 0 1px 2px rgba(15,23,42,.04)`. A segunda
(`0 0 0 3px var(--accent-soft)`) é anel de foco, não elevação. Modais usam sombra própria,
bem mais forte. **Não introduzir níveis novos de elevação.**

**Letter-spacing**: `.2px`–`.3px` em títulos; `.04em`–`.08em` em rótulos CAIXA ALTA pequenos,
que é o padrão para cabeçalho de tabela e etiqueta.

## Famílias de classe (todas as 20)

Cada feature usa um prefixo próprio. **Prefixo novo para feature nova** — não pendurar em
família existente, senão o CSS vira um emaranhado.

| Prefixo | Seção | Para quê |
|---|---|---|
| `.brand-*` | — | logo e título no cabeçalho |
| `.hsearch` | 24 | botão "Buscar" (lupa) do cabeçalho |
| `.tab-*` / `.subtab-*` | — | navegação de abas e sub-abas, em pílula |
| `.row` / `.row-click` | — | linha de métrica genérica; `-click` abre modal |
| `.ntnb-*` | 6.7 | grade de células da NTN-B, reusada pelos cards de Single Names |
| `.pf-*` | 11 | cards e gráficos do Portfólio |
| `.etf-*` | 13 | holdings dos ETFs internos e o banner de aviso |
| `.heatmap-*` | 10 | treemap |
| `.ainews-*` | 15.1 | layout "capa de jornal" das notícias |
| `.news-*` | 15.1.7 | itens de notícia e o pop-up de alerta |
| `.feed-*` | 9.1 | campo de busca dentro de uma aba |
| `.close-*` | 6.8 | relatório de Fechamento |
| `.bonds-*` | 16.2 | filtros da aba BONDS |
| `.sources-*` | 17 | modal de fontes e o texto clicável que o abre |
| `.modal-*` | 8 | modal genérico (`-overlay`, `-box`, `-close`, `-header`) |
| `.co-*` | 23 | ficha da empresa (25 regras, a maior família) |
| `.cmdk-*` | 24 | busca rápida |
| `.cmp-*` | 25 | chips de comparação de ativos |
| `.pm-*` | — | sub-aba de pré-mercado |
| `.sn-*` | 9 | botão de notícias nas células de Single Names |

**Semânticas, sem prefixo**: `.pos` / `.neg` (verde/vermelho de variação), `.hl` (destaque),
`.dim2` (texto apagado), `.err` (erro), `.lock` (mercado fechado).

## Receitas dos padrões recorrentes

Copiar daqui ao criar componente novo, em vez de reinventar:

**Grade de indicadores** (ficha da empresa) — células com borda de 1px entre elas, feita com
`gap: 1px` sobre um fundo `var(--border)`, truque que evita bordas duplicadas:
```css
.co-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(135px, 1fr));
           gap: 1px; background: var(--border); border: 1px solid var(--border); }
.co-cell { background: var(--card); padding: 8px 10px; }
```

**Rótulo em caixa alta** (cabeçalho de tabela, etiqueta):
```css
font-size: 9.5px; text-transform: uppercase; letter-spacing: .04em;
color: var(--dim); font-weight: 600;
```

**Linha de tabela com colunas alinhadas**: usar **CSS Grid com `grid-template-columns`
idêntico** no cabeçalho e nas linhas (ver `.pm-linha` e `.etf-holding-row`). **Nunca** `flex`
com `justify-content: space-between` quando cabeçalho e linha têm número diferente de filhos —
foi exatamente isso que desalinhou a coluna de peso dos ETFs (seção 13.5).

**Pílula/chip**: `border-radius: 999px`, `font-size: 10.5px`, `font-weight: 600`,
`padding: 3px 10px`. Ativa: `background: var(--ink)`, texto branco.

## Alvo de toque e telas pequenas

Item de lista clicável no celular precisa de **`min-height: 44px`** (alvo de toque do iOS) —
ver `.cmdk-item`. E realce por `hover` só deve ser ligado em quem tem mouse, porque no toque
ele fica "grudado" no último item tocado:
```js
if (window.matchMedia('(hover: hover)').matches) { /* liga o hover */ }
```

O bloco `@media (max-width: 640px)` no fim do CSS é **aditivo**: grid principal vira 1 coluna,
cabeçalho empilha, gráficos encolhem, modal ocupa 95vw, e grades de muitas colunas perdem as
menos importantes (`.pm-linha` passa de 4 para 3 colunas, escondendo a hora).

> **Lição que custou caro** (seção 24.1): a primeira versão da busca rápida tinha Ctrl+K como
> **única** porta de entrada e era inacessível no iPhone. Todo recurso novo precisa de um
> caminho que funcione no toque; atalho de teclado é complemento, nunca o único acesso.

## Onde os nomes de fonte aparecem fora do CSS

`var(--mono)` **não** cobre tudo. O nome da fonte está escrito literalmente em dois outros
lugares, que precisam ser trocados junto numa mudança de tipografia:
- `font: { family: 'JetBrains Mono', size: 9 }` nas configurações do Chart.js
- `ctx.font = "...px 'JetBrains Mono'"` no desenho em `<canvas>` (Heatmap, seção 6.8.2)
