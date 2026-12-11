# Mpox Dashboard — Rio de Janeiro

[Versão em português](README.md)

Mpox monitoring dashboard for the 92 municipalities of Rio de Janeiro state, published at
https://mpox.aeglelabs.dev. The number shown on the map comes from three data layers
collected automatically: the Rio de Janeiro State Health Department (SES-RJ) dashboard,
the e-SUS Sinan individual records from the Ministry of Health, and an audited news layer.
No number is entered by hand.

## The three data sources

```
Cron 17 */3h ─── news and bulletins (8 of 22 sources per run, 15 h full cycle)
Cron 37 */3h ─── SES-RJ dashboard (retry every 15 min when a run fails)
Cron 5 * * * ─── e-SUS Sinan (4 pages of 1,000 records per hour)
                  D1 ──► API (/api/painel) ──► Dashboard (React + Leaflet + Recharts)
```

### SES-RJ, the official state snapshot

The [SES-RJ dashboard](https://cisshiny.saude.rj.gov.br/mpox/) publishes the state's
year-to-date totals, confirmed cases by municipality of residence, the weekly series by
epidemiological week, and case profiles (age group, race or skin color, sexual orientation,
symptoms, and clades). It is the preferred source for every indicator it publishes in the
same slice.

The page has no API. Every three hours the Worker opens the dashboard in a browser and
reads what any visitor would see, without recalculating anything. Before publishing, the
totals must reconcile with the published classifications (confirmed, ruled out, probable,
and under investigation add up to all notifications, and deaths cannot exceed confirmed
cases), every municipality must exist in the IBGE boundaries without duplicates, with
population and incidence consistent with the published cases, and the municipal subtotal
cannot exceed the state total.

Publication is atomic per year. An incomplete snapshot, an invalid one, or one dated
earlier than the current publication never replaces the last valid snapshot. The source
date appears on screen. When the state total and the municipal sum diverge, the difference
is not assigned to any city.

### e-SUS Sinan, the federal microdata

The Ministry of Health open data API serves individual mpox notifications with final
classification, outcome, hospitalization, and dates, and it does not filter by state. There
are about 76,000 nationwide records in 76 pages of 1,000, and a single Worker invocation
cannot download them all. The scan is therefore continuous: each hour the system reads 4
pages, aggregates only Rio de Janeiro residents, and saves its progress. A full pass closes
in about 19 hours and only then publishes the totals, all at once.

Three guards exist because of past incidents. A 240-second lock prevents two scans from
running at the same time. A page that fails does not advance the pointer, so a scan is
never published incomplete. And a pass that reads less than 90% of the previous pass's
nationwide records is discarded, so a truncated source cannot rewrite the dashboard
downward.

The result is municipal totals including municipalities with no cases, the series by
epidemiological week, the profiles, and surveillance indicators (case closure,
hospitalization, intensive care). Sinan takes over whenever the state publication does not
cover the slice.

### News and bulletins, the audited layer

There are 22 sources: Bing News RSS searches (statewide, the 12 most populous
municipalities, and the official sites of SES-RJ, the Ministry of Health, Rio's city hall,
and Fiocruz), plus the direct feeds from Agência Brasil, G1 Rio, and CONASS. Each run reads
8 sources, and a full cycle takes 15 hours. Google News answers 503 to Cloudflare IPs, so
the aggregator in use is Bing News RSS.

Extraction looks for municipality, total, new cases, suspected cases, count type, and
geographic scope in each article. Heuristics run first; when they fail, a language model
reads the headline and summary. Every extracted number goes through the audit described
below.

This layer is not an official source and never enters an official total. It lives in the
news section, in the map tooltip, and in an optional overlay that the reader turns on.

## What the map shows

By default, each municipality shades the confirmed cases from the SES-RJ publication when
one exists for the selected year. Without a state publication for that year, the color
comes from e-SUS Sinan. Municipal cards fall back to Sinan municipality by municipality.

A municipality outside the state spreadsheet appears dashed, with no case color, even if
Sinan has cases for it. Absence of data is not zero.

The optional **Official + Audited news** layer is off by default. When the reader turns it
on, audited signals enter the map and the overview with an explicit label and source, using
`MAX` for cumulative totals and only increments published after the last official bulletin.
In the state card with SES-RJ active, only deltas for municipalities present in the
spreadsheet enter, to avoid double counting against the state residual. Confirmed and
suspected cases live in separate blocks and are never added together.

## The audit behind every number

Every number extracted from news passes through two instances: a set of deterministic
rules that blocks what is impossible, and a decision model that checks whether the excerpt
really states that total for that municipality. The result becomes a decision with a
verdict, a confidence score, and a reason, stored in the `decisoes` table and exposed at
`/api/decisions`.

### Deterministic rules

They reject what cannot be true:

- total above the municipality's population;
- total above 5 million cases;
- an article about dengue, Zika, chikungunya, influenza, COVID, or measles that does not
  mention mpox;
- a text with no numeric total.

They send to review what may be right but needs human eyes:

- a number shaped like a year, between 1990 and 2100;
- a number that appears only spelled out or inferred, except explicit single-case reports
  ("confirms case") and partial ordinals ("first case"), which still go to the model;
- a number tied to vaccine doses rather than cases;
- a headline citing a year different from the article's publication year;
- a total below half the highest previously reported for the municipality, unless the text
  states an explicit time window;
- a number that looks like new cases when a cumulative total was expected, or the reverse.

They confirm the expected case: a total equal to the highest on record, which is how
cumulative bulletins repeat their number.

### Decision model

The model reads the headline and excerpt and answers whether the article is about mpox,
whether the number appears associated with cases, whether it is the municipality's
cumulative total, whether it belongs to the same year, whether it is attributed to an
official body, and whether the number is partial or cumulative. It can only lower
confidence or send the item to review. It never promotes above what the rules allow, so a
hallucination cannot turn bad data into trusted data.

A news item enters the consolidated layer only when every condition holds: it has a case,
new case, or suspected case greater than zero; its latest decision is `confirmada`
(confirmed); confidence is at least 0.7; and the occurrence was not marked
`nao_confirmado` (not confirmed) after 21 days in the retrospective validation against
official data.

### The second opinion

The `revisar` (review) queue gets a second read from a model outside the judge's chain. It
is stored as a new row with its own scope and a reference to the original decision. The
judge's row is not changed, and nothing is promoted or demoted.

The second opinion always starts in `revisar`, with confidence capped at 0.5, and records
in `concordaComJuiz` whether the other model corroborates the doubt (`true`) or disagrees
with it and sustains the number (`false`). The judge still decides, and after the judge, a
human review does. Each run processes at most 5 queued items, and a unique index prevents
the same second opinion from being written twice by the two Workers that run the same cron.
When the judge had fallen back to the reserve model, the row records that the second
opinion did not come from an independent model.

## Extraction rules

Real data exposed pitfalls that the collector handles explicitly:

- **"Rio de Janeiro" is both a state and a city.** The name is assigned to the capital only
  when no other municipality is cited and there is no statewide marker ("state total",
  "the whole state", "SES-RJ").
- **Regional totals do not belong to one city.** "Niterói, São Gonçalo, and Maricá add up
  to 50 cases" becomes a statewide occurrence, not a São Gonçalo one.
- **A case number is neither an age nor a year.** "a 28-year-old man" and "2026" are
  discarded; "confirms a case" counts as 1.
- **A vehicle suffix is not a place.** "… - Diário de Petrópolis" does not make the article
  about Petrópolis.
- **News from another state is discarded.** The headline must mention Rio or a municipality
  in Rio de Janeiro state.
- **News is not summed across outlets.** In the news section, each municipality shows the
  highest reported number, not the sum: successive bulletins repeat the same cumulative
  total.

## Known limitations

What the dashboard does not do is part of the methodology, not an omission.

- **There is no neighborhood breakdown.** The official microdata carries only the
  municipality of residence.
- **Residence is not the place of infection.** A case notified in Rio may have been
  infected in another municipality or another state.
- **The SES-RJ municipal spreadsheet does not cover the whole state.** A municipality
  outside it appears without shading, and the difference between the state total and the
  municipal sum stays unassigned.
- **Underreporting and reporting delays exist.** The dashboard reflects what was entered
  in the official system, not what actually occurred.
- **The Sinan scan takes about 19 hours.** That lag sits between the Ministry's release and
  the dashboard update. The source records themselves are updated monthly.
- **The series is replaced on every scan.** The dashboard keeps the most recent snapshot,
  not a version history of the same data.
- **A new year opens empty.** The default filter is the calendar year, and the year's slice
  only exists after the first complete scan is published.
- **The news cycle takes 15 hours.** A municipality in the interior may wait the whole
  cycle for an article.
- **Incidence and mortality are crude.** There is no age adjustment or standardization,
  which limits comparison with coefficients from epidemiological publications.
- **Some bulletin panels are static.** Groups marked as source snapshots do not follow the
  year filter.
- **Homonyms become the wrong municipality.** "Niterói" is also a neighborhood in Minas
  Gerais. Such articles can appear in `/noticias`, but with zero cases they do not change
  any number.
- **Municipality names that are common words**, such as Carmo, Mendes, Areal, Valença,
  Cambuci, and Natividade, become a municipality on a single mention.
- **The headline is the only gate of the Rio filter.** An article whose headline omits the
  state is discarded even if its description cites a municipality in Rio de Janeiro state.
- **Deduplication by headline can swallow a distinct article.** Two headlines reduced to
  the same radical collide on the unique index, and the second is discarded.
- **Most occurrences do not add up.** In the 26 November 2026 sample, 79 of 106
  occurrences had `casos = 0`. They exist as evidence and for the suspected count.
- **Google News answers 503 to Cloudflare IPs**, which is why the aggregator is Bing News
  RSS. Direct feeds always run.

## Running locally

```bash
pnpm install
pnpm build
npx wrangler d1 migrations apply mpox-rj --local
npx wrangler dev --port 8787
```

Create `.dev.vars` with one line, `COLLECT_TOKEN=<value>`, to trigger collection on demand.
Git ignores the file.

```bash
header="x-coletar-token: ${COLLECT_TOKEN}"
curl -X POST http://localhost:8787/api/coletar -H "$header"
```

The token never goes into the command, the code, or the repository: in production it is a
Worker secret (`wrangler secret put`), and locally it lives in `.dev.vars`, which git
ignores.

## Deploy

```bash
npx wrangler login
npx wrangler d1 create mpox-rj            # copy the database_id into wrangler.jsonc
npx wrangler d1 migrations apply mpox-rj --remote
npx wrangler secret put COLLECT_TOKEN     # protects on-demand collection
pnpm deploy
```

Crons declared in `wrangler.jsonc`: `17 */3 * * *` (news), `37 */3 * * *` (SES-RJ),
`*/15 * * * *` (SES-RJ retry when a run fails), and `5 * * * *` (Sinan, 4 pages per
invocation to save Workers credits).

## API

| Method | Route              | Description                                                     |
| ------ | ------------------ | --------------------------------------------------------------- |
| GET    | `/api/painel`      | Aggregates, occurrences, last collection status, and sources     |
| GET    | `/api/decisions`   | Audit trail for the numbers: verdict, confidence, and reason     |
| GET    | `/api/validacao`   | Retrospective validation of press signals against official data |
| GET    | `/api/execucoes`   | History of the last 20 collector runs (token)                   |
| POST   | `/api/coletar`     | Triggers a news collection now (token)                          |
| POST   | `/api/sincronizar-sinan` | Advances the official sync (token, up to 12 pages)        |

## Documentation

The wiki in [`wiki/`](wiki/README.md) is the engineering documentation: architecture, the
22 sources and the extraction pipeline, the official sync, the data model, the API, the
frontend, the operations runbook, and the list of known pitfalls.

## Structure

```
worker/
  index.ts        Routes, cron, and collection orchestration
  coletor.ts      Sources, RSS parsing, municipality/case/count-type extraction
  sinan.ts        Sync of the Ministry of Health microdata
  ses-rj.ts       Browser read of the state dashboard
  decisoes.ts     Deterministic rules and decision model
  revisor.ts      Second opinion on the review queue
  municipios.ts   The 92 IBGE municipalities + name recognition in text
  tipos.ts        Shared types
migrations/       D1 schema
src/              Frontend (React + Vite + TypeScript)
public/           Municipal boundaries (IBGE GeoJSON)
```

## Licenses and credits

- **Code under Apache-2.0** ([LICENSE](LICENSE)). The license requires keeping the copyright
  notice and the `NOTICE` file, when present.
- **Texts and wiki under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)**, with
  attribution to this repository.
- **Displayed data** comes from the SES-RJ dashboard and from e-SUS Sinan (Ministry of
  Health), with attribution to the producers. This repository is not an official service of
  either.
- **Municipal boundaries** in [`public/rj-municipios.geojson`](public/rj-municipios.geojson):
  IBGE municipal territorial boundaries.
- **Map tiles** come from `tile.openstreetmap.org`, with the OpenStreetMap attribution shown
  on the map ([MapaRJ.tsx](src/components/MapaRJ.tsx#L489)). Use follows the OpenStreetMap
  Foundation [tile usage policy](https://operations.osmfoundation.org/policies/tiles/).
- **Fonts** Inter and Source Serif 4 are installed through
  [Fontsource](https://fontsource.org/), under the SIL Open Font License 1.1.
- Other dependencies follow the licenses recorded in `pnpm-lock.yaml`.

## How to cite

Use [`CITATION.cff`](CITATION.cff), which GitHub reads to build the citation. In text:

ROCHA JUNIOR, Claudio. Painel Mpox — Rio de Janeiro. 2026. Available at
https://mpox.aeglelabs.dev.
