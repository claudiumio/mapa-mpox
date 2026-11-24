/**
 * Auditoria do painel publicado. Confere as invariantes que, se quebrarem, fazem o
 * site mostrar quantidade errada — silenciosamente, que é o pior caso.
 *
 * Roda com:  node --experimental-strip-types scripts/auditar-painel.ts [url]
 */

const BASE = process.argv[2] ?? 'https://mpox.aeglelabs.dev';

const falhas: string[] = [];
const avisos: string[] = [];
let checagens = 0;

function conferir(condicao: boolean, mensagem: string) {
  checagens += 1;
  if (!condicao) falhas.push(mensagem);
}

function avisar(condicao: boolean, mensagem: string) {
  checagens += 1;
  if (!condicao) avisos.push(mensagem);
}

const soma = (lista: number[]) => lista.reduce((s, x) => s + (Number(x) || 0), 0);

interface OficialMunicipio {
  codigo: string;
  nome: string;
  confirmados: number;
  notificacoes: number;
  provaveis: number;
  descartados: number;
  semClassificacao: number;
  obitos: number;
  hospitalizados: number;
  emUti: number;
  encerrados: number;
  encerrados60d: number;
  populacao: number;
}

interface LinhaNoticia {
  codigo: string;
  nome: string;
  oficial: number;
  noticiado: number;
  diferenca: number;
  fonte: string | null;
  publicadoEm: string | null;
}

interface Painel {
  geradoEm: string;
  municipioFoco: string | null;
  listaMunicipios: { codigo: string; nome: string; confirmados: number; populacao: number }[];
  serie: { ano: number; semana: number; confirmados: number; notificacoes: number }[];
  estadualNoticiado: { total: number; fonte: string | null; publicadoEm: string | null } | null;
  noticias: {
    confirmados: { total: number; municipios: LinhaNoticia[] };
    suspeitos: { total: number; municipios: LinhaNoticia[] };
  };
  ocorrencias: {
    id: string;
    casos: number;
    casos_novos?: number;
    casos_suspeitos?: number;
    verificado_em?: string | null;
  }[];
  serieUltima: {
    ano: number;
    semana: number;
    inicio: string;
    fim: string;
  } | null;
  totalCasos: number;
  registros: number;
  municipiosAfetados: number;
  oficial: {
    estado: {
      confirmados: number;
      provaveis: number;
      notificacoes: number;
      registrosNacionais: number;
      comLacunas: number;
      obitos: number;
      hospitalizados: number;
      emUti: number;
      semClassificacao: number;
      descartados: number;
      encerrados: number;
      encerrados60d: number;
    } | null;
    porMunicipio: OficialMunicipio[];
    progresso: { pagina: number } | null;
    perfil: { porSexo: { grupo: string; casos: number }[]; porFaixa: { grupo: string; casos: number }[] };
  };
}

const inicio = Date.now();
const resposta = await fetch(`${BASE}/api/painel?_=${Date.now()}`);
const ms = Date.now() - inicio;

conferir(resposta.status === 200, `GET /api/painel deveria dar 200, deu ${resposta.status}`);
conferir(
  resposta.headers.get('content-type')?.includes('application/json') ?? false,
  'a resposta precisa ser JSON',
);
avisar(ms < 3000, `resposta em ${ms} ms; acima de 3 s incomoda no celular`);

// Cabeçalhos de segurança que a borda precisa entregar.
for (const nome of ['x-content-type-options', 'x-frame-options', 'referrer-policy']) {
  conferir(resposta.headers.get(nome) !== null, `falta o cabeçalho ${nome}`);
}

const p = (await resposta.json()) as Painel;
const estado = p.oficial.estado;

conferir(estado !== null, 'o estado oficial veio nulo: o painel ficaria sem números');

if (estado) {
  const mun = p.oficial.porMunicipio;

  // 1. O todo tem que ser a soma das partes. Se divergir, alguma escrita passou por
  //    cima de outra e o painel mostra dois totais diferentes na mesma tela.
  conferir(
    soma(mun.map((m) => m.confirmados)) === estado.confirmados,
    `soma dos municípios (${soma(mun.map((m) => m.confirmados))}) difere do estado (${estado.confirmados})`,
  );
  conferir(
    soma(mun.map((m) => m.obitos)) === estado.obitos,
    `soma de óbitos por município difere do estado`,
  );
  conferir(
    soma(mun.map((m) => m.notificacoes)) <= estado.notificacoes,
    'notificações por município somam mais que o estado',
  );
  conferir(
    soma(mun.map((m) => m.hospitalizados)) <= estado.confirmados,
    'internações somam mais que os confirmados',
  );

  // 2. A série é o gráfico. Se ela não somar o mesmo que o cartão, o leitor vê dois
  //    números diferentes para o mesmo dado na mesma página.
  const serieC = soma(p.serie.map((s) => s.confirmados));
  const serieN = soma(p.serie.map((s) => s.notificacoes));
  conferir(
    serieC === estado.confirmados,
    `série soma ${serieC} confirmados e o estado diz ${estado.confirmados}`,
  );
  conferir(
    serieN === estado.notificacoes,
    `série soma ${serieN} notificações e o estado diz ${estado.notificacoes}`,
  );

  // 3. Nenhuma semana fora da faixa que o calendário do Sinan admite.
  const semanaFora = p.serie.filter((s) => s.semana < 1 || s.semana > 53);
  conferir(semanaFora.length === 0, `série com semana fora de 1..53: ${semanaFora.length}`);

  // 4. A última semana da série tem que casar com o que a interface anuncia.
  const ultima = p.serie.at(-1);
  if (p.serieUltima && ultima) {
    conferir(
      p.serieUltima.ano === ultima.ano && p.serieUltima.semana === ultima.semana,
      'serieUltima não corresponde ao último ponto da série',
    );
    conferir(
      p.serieUltima.inicio <= p.serieUltima.fim,
      'intervalo da última semana está invertido',
    );
  }

  // 5. Coerência interna dos indicadores.
  conferir(
    estado.confirmados <= estado.notificacoes,
    'confirmados maiores que notificações',
  );
  conferir(
    estado.semClassificacao <= estado.notificacoes,
    'sem classificação maior que notificações',
  );
  conferir(
    estado.encerrados60d <= estado.encerrados + 1,
    'encerrados em 60 d maiores que encerrados',
  );
  avisar(estado.comLacunas === 0, `varredura marcada com ${estado.comLacunas} lacuna(s)`);

  // 6. O denominador populacional precisa existir em todos os 92 municípios, senão
  //    a incidência de alguém vira null sem aviso.
  conferir(
    p.oficial.porMunicipio.filter((m) => !m.populacao || m.populacao <= 0).length === 0,
    'há município sem população: incidência e mortalidade ficariam vazias',
  );
}

// 7. Lista do seletor e contagem de afetados.
conferir(p.listaMunicipios.length === 92, `a lista deveria ter 92 municípios, tem ${p.listaMunicipios.length}`);
conferir(
  p.listaMunicipios.filter((m) => m.confirmados > 0).length ===
    p.oficial.porMunicipio.filter((m) => m.confirmados > 0).length,
  'o seletor e o painel discordam sobre quantos municípios têm casos',
);

// 8. Drill-down: o recorte por município precisa fechar com o total daquele município.
const alvo = p.oficial.porMunicipio.find((m) => m.confirmados > 10);
if (alvo) {
  const focoResp = await fetch(`${BASE}/api/painel?municipio=${alvo.codigo}&_=${Date.now()}`);
  conferir(focoResp.status === 200, `drill-down deveria dar 200, deu ${focoResp.status}`);
  const foco = (await focoResp.json()) as Painel;
  conferir(foco.municipioFoco === alvo.codigo, 'drill-down não devolveu o município pedido');
  // O estado continua vindo inteiro de propósito: é a referência de comparação dos
  // indicadores. O que precisa fechar é a série, que é recortada pelo município.
  conferir(
    foco.oficial.estado?.confirmados === p.oficial.estado?.confirmados,
    'o total do estado não deveria mudar no drill-down; ele serve de referência',
  );
  conferir(
    soma(foco.serie.map((s) => s.confirmados)) === alvo.confirmados,
    `drill-down de ${alvo.nome}: série não fecha com o município`,
  );
  conferir(
    foco.listaMunicipios.length === 92,
    'a lista do seletor deve continuar completa sob drill-down',
  );
}

// 9. Código inválido não pode virar entrada nova de cache nem quebrar.
const invalido = await fetch(`${BASE}/api/painel?municipio=0000000&_=${Date.now()}`);
conferir(invalido.status === 200, `município inválido deveria cair no estado inteiro, deu ${invalido.status}`);
const corpoInvalido = (await invalido.json()) as Painel;
conferir(corpoInvalido.municipioFoco === null, 'município inválido deveria virar estado inteiro');

// 10. Endpoints administrativos precisam recusar sem token.
for (const rota of ['/api/execucoes']) {
  const r = await fetch(`${BASE}${rota}`);
  conferir(r.status === 401 || r.status === 403, `${rota} sem token deveria recusar, deu ${r.status}`);
}
for (const rota of ['/api/coletar', '/api/sincronizar-sinan']) {
  const r = await fetch(`${BASE}${rota}`, { method: 'POST' });
  conferir(r.status === 401 || r.status === 403, `${rota} sem token deveria recusar, deu ${r.status}`);
  const r2 = await fetch(`${BASE}${rota}`);
  conferir(r2.status === 405, `${rota} com GET deveria dar 405, deu ${r2.status}`);
}

// 11. Trilha de auditoria.
const dec = await fetch(`${BASE}/api/decisions?_=${Date.now()}`);
conferir(dec.status === 200, `GET /api/decisions deveria dar 200, deu ${dec.status}`);
const decCorpo = (await dec.json()) as { resumo?: { total?: number } };
conferir(typeof decCorpo.resumo?.total === 'number', '/api/decisions sem resumo.total');

// 12. Perfil sexo/idade: soma tem que fechar com os confirmados do recorte.
if (estado) {
  const sexo = soma(p.oficial.perfil.porSexo.map((l) => l.casos));
  const faixa = soma(p.oficial.perfil.porFaixa.map((l) => l.casos));
  if (sexo === 0 && faixa === 0) {
    avisar(false, 'perfil sexo/idade vazio: tabela ainda não populada (rode a varredura completa)');
  } else {
    conferir(
      sexo === estado.confirmados,
      `perfil por sexo soma ${sexo}, estado diz ${estado.confirmados}`,
    );
    conferir(
      faixa === estado.confirmados,
      `perfil por idade soma ${faixa}, estado diz ${estado.confirmados}`,
    );
  }
}

// 13. Camada de notícias: municipal soma por município, estadual fica separado.
conferir(
  p.noticias.confirmados.total >= 0 && p.noticias.suspeitos.total >= 0,
  'blocos de notícias com total negativo',
);
for (const l of [...p.noticias.confirmados.municipios, ...p.noticias.suspeitos.municipios]) {
  conferir(!!l.fonte, `município ${l.nome} na camada de notícias sem fonte`);
}
if (p.estadualNoticiado) {
  conferir(
    p.estadualNoticiado.total > 0,
    'linha estadual noticiada presente mas zerada',
  );
}
const verificadas = p.ocorrencias.filter((o) => o.verificado_em).length;
if (p.ocorrencias.length > 0) {
  avisar(
    verificadas > 0,
    'nenhuma matéria com verificado_em: o juiz ainda não passou ou a trilha quebrou',
  );
}

// 14. Páginas e arquivos de descoberta.
for (const rota of ['/', '/noticias', '/prevencao', '/metodologia', '/robots.txt', '/sitemap.xml', '/llms.txt']) {
  const r = await fetch(`${BASE}${rota}`);
  conferir(r.status === 200, `${rota} deveria dar 200, deu ${r.status}`);
}

const robots = await (await fetch(`${BASE}/robots.txt`)).text();
conferir(!/User-agent: GPTBot\s*\n\s*Disallow: \//.test(robots), 'robots.txt está bloqueando GPTBot');
conferir(robots.includes('Sitemap:'), 'robots.txt sem referência ao sitemap');

console.log(`checagens: ${checagens}`);
console.log(`resposta do painel: ${ms} ms`);

if (avisos.length > 0) {
  console.log(`\nAvisos (${avisos.length}):`);
  for (const a of avisos) console.log('  · ' + a);
}

if (falhas.length > 0) {
  console.error(`\nFALHOU em ${falhas.length} verificação(ões):`);
  for (const f of falhas) console.error('  X ' + f);
  process.exit(1);
}

console.log('\nOK: números, séries, drill-down, segurança e descoberta conferem.');

// Marca o arquivo como módulo: sem isso o TypeScript recusa o await de topo.
export {};
