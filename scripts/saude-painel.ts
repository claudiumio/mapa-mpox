/**
 * Saúde do painel publicado, medida só por HTTP.
 *
 * Roda com:  pnpm saude [url] [--json]
 * (equivale a: node --experimental-strip-types scripts/saude-painel.ts)
 *
 * É o contrato da vigília de 2 h: nada de D1, nada de token, nada importado do
 * Worker. Cada checagem mede um número e devolve um veredito; a saída é 1 quando
 * qualquer checagem crítica falha — inclusive quando o site não responde, que é o
 * pior caso de todos.
 *
 * Códigos de saída: 0 = tudo passa ou só há avisos; 1 = alguma crítica falhou.
 */
const URL_PADRAO = 'https://mpox.aeglelabs.dev';
const ESPERA_MS = 15_000;
const MINIMO_HTML_BYTES = 5 * 1024;
const LIMITE_COLETA_H = 4;
const LIMITE_SES_RJ_H = 4;
const LIMITE_SINAN_H = 3;
// Julgamento operacional, não derivado de um prazo do código: uma varredura completa leva
// ~19 h, então 48 h dá folga para dois ciclos inteiros (~38 h) mais um atraso de cron. O
// que ele vigia é a guarda de publicação do Worker, que exige uma passagem dentro de
// 90%..110% do publicado e recusa indefinidamente fora disso — esta é a campainha dela.
const LIMITE_PUBLICACAO_SINAN_H = 48;
const LIMITE_ERRO_FONTES = 0.5;
const MUNICIPIOS_ESPERADOS = 92;

const CHAVES_CONTRATO = [
  'geradoEm',
  'listaMunicipios',
  'sesRj',
  'serie',
  'ocorrencias',
  'ultimaExecucao',
  'oficial',
  'fontes',
  'totalCasos',
];

type Nivel = 'ok' | 'aviso' | 'critico' | 'pulado';

interface Checagem {
  id: string;
  nome: string;
  nivel: Nivel;
  medido: string;
}

interface Painel {
  geradoEm?: unknown;
  totalCasos?: unknown;
  listaMunicipios?: unknown;
  serie?: unknown;
  ocorrencias?: { titulo?: unknown }[];
  ultimaExecucao?: {
    iniciada_em?: unknown;
    finalizada_em?: unknown;
    status?: unknown;
    fontes_ok?: unknown;
    fontes_erro?: unknown;
  } | null;
  sesRj?: {
    conferidoEm?: unknown;
    atualizadoEm?: unknown;
    totais?: { confirmados?: unknown };
    conferencia?: {
      status?: unknown;
      etapa?: unknown;
      resumo?: unknown;
      iniciadaEm?: unknown;
    } | null;
  } | null;
  oficial?: {
    progresso?: { atualizadoEm?: unknown } | null;
    estado?: { concluidaEm?: unknown } | null;
  } | null;
  fontes?: unknown;
}

interface Resposta {
  ok: true;
  status: number;
  tipo: string;
  bytes: number;
  texto: string;
}

type Resultado = Resposta | { ok: false; erro: string };

async function buscar(url: string): Promise<Resultado> {
  try {
    const resposta = await fetch(url, {
      signal: AbortSignal.timeout(ESPERA_MS),
      headers: { accept: '*/*' },
    });
    const corpo = await resposta.arrayBuffer();
    return {
      ok: true,
      status: resposta.status,
      tipo: resposta.headers.get('content-type') ?? '',
      bytes: corpo.byteLength,
      texto: new TextDecoder().decode(corpo),
    };
  } catch (erro) {
    return { ok: false, erro: descreverErro(erro) };
  }
}

function descreverErro(erro: unknown): string {
  if (!(erro instanceof Error)) return String(erro);
  if (erro.name === 'TimeoutError' || erro.name === 'AbortError') {
    return `sem resposta em ${ESPERA_MS / 1000} s`;
  }
  const codigo = (erro as Error & { cause?: { code?: string } }).cause?.code;
  return codigo ? `${erro.message} (${codigo})` : erro.message;
}

function lerObjeto(texto: string): Painel | null {
  try {
    const valor: unknown = JSON.parse(texto);
    return valor !== null && typeof valor === 'object' && !Array.isArray(valor)
      ? (valor as Painel)
      : null;
  } catch {
    return null;
  }
}

function horasDesde(valor: unknown): number | null {
  if (typeof valor !== 'string') return null;
  const instante = Date.parse(valor);
  if (Number.isNaN(instante)) return null;
  return (Date.now() - instante) / 3_600_000;
}

const decimal = (valor: number) => valor.toFixed(1).replace('.', ',');

const emSaoPaulo = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'medium',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(iso));
const kilobytes = (bytes: number) => `${decimal(bytes / 1024)} kB`;

function recorte(texto: string, limite = 70): string {
  return texto.length <= limite ? texto : `${texto.slice(0, limite)}…`;
}

/**
 * A checagem 5 mede uma coisa e o rótulo dizia outra: "SES-RJ conferida há X h" se lê como
 * "o dado está velho" quando a fonte é que não publicou nada novo — em 27/11 o painel
 * publicava 26/11 11:00 e o retrato no banco era o mesmo das 00:37. A linha passa a mostrar
 * a data do retrato da fonte e, quando a última rodada falhou, a etapa e a mensagem do erro:
 * é a diferença entre "não conferimos" e "o número envelheceu".
 */
function conferirSesRj(sesRj: Painel['sesRj']): Checagem {
  const base = conferirFrescor(
    'ses-rj',
    'ses-rj',
    sesRj?.conferidoEm,
    LIMITE_SES_RJ_H,
    'SES-RJ conferida',
  );
  const partes = [base.medido];
  const retrato = typeof sesRj?.atualizadoEm === 'string' ? Date.parse(sesRj.atualizadoEm) : NaN;
  if (Number.isFinite(retrato)) {
    const quando = new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'America/Sao_Paulo',
    }).format(retrato);
    partes.push(`retrato da fonte de ${quando}`);
  }
  const falha = sesRj?.conferencia;
  if (falha && falha.status !== 'ok') {
    const hora = typeof falha.iniciadaEm === 'string' ? falha.iniciadaEm.slice(11, 16) : '?';
    if (falha.status === 'em_andamento') {
      partes.push(`rodada das ${hora} UTC não terminou`);
    } else {
      const etapa = falha.etapa ? String(falha.etapa) : 'etapa não registrada';
      partes.push(
        `rodada das ${hora} UTC falhou em ${etapa}: ${recorte(String(falha.resumo ?? 'sem resumo'), 80)}`,
      );
    }
  }
  return { ...base, medido: partes.join(' · ') };
}

/**
 * Checagem 6: a varredura em curso (`oficial.progresso`) fica ausente logo depois de toda
 * publicação aceita — `finalizar` apaga `sinan_sync` e a passagem nova só grava a primeira
 * linha no tick seguinte, cerca de uma hora. Ausência sozinha, portanto, não é sintoma: só é
 * crítica quando a publicação aceita também está velha (ou não existe), que é o congelamento
 * que a checagem 7 vigia pelo mesmo carimbo.
 */
function conferirAndamentoSinan(progresso: unknown, horasPublicacao: number | null): Checagem {
  const horas = horasDesde(progresso);
  if (horas !== null) {
    return {
      id: 'sinan',
      nome: 'sinan',
      nivel: horas <= LIMITE_SINAN_H ? 'ok' : 'critico',
      medido:
        `Sinan atualizado ${String(progresso).slice(11, 16)} UTC · ` +
        `${decimal(horas)} h atrás (limite ${LIMITE_SINAN_H} h)`,
    };
  }
  const semLinha = progresso === null || progresso === undefined;
  if (semLinha && horasPublicacao !== null && horasPublicacao <= LIMITE_PUBLICACAO_SINAN_H) {
    return {
      id: 'sinan',
      nome: 'sinan',
      nivel: 'ok',
      medido:
        `passagem nova ainda sem página · publicação aceita há ` +
        `${decimal(horasPublicacao)} h (limite ${LIMITE_PUBLICACAO_SINAN_H} h)`,
    };
  }
  // Data ilegível não é ausência: quem escreveu a linha gravou lixo, e tolerar isso com
  // publicação recente esconderia a corrupção durante a janela inteira de 48 h.
  const medido = semLinha
    ? `Sinan atualizado: ausente e sem publicação aceita dentro de ${LIMITE_PUBLICACAO_SINAN_H} h`
    : `Sinan atualizado: data inválida (${String(progresso)})`;
  return { id: 'sinan', nome: 'sinan', nivel: 'critico', medido };
}

function conferirFrescor(
  id: string,
  nome: string,
  valor: unknown,
  limiteHoras: number,
  rotulo: string,
): Checagem {
  const horas = horasDesde(valor);
  if (horas === null) {
    const lido = valor === null || valor === undefined ? 'ausente' : `data inválida (${String(valor)})`;
    return { id, nome, nivel: 'critico', medido: `${rotulo}: ${lido}` };
  }
  return {
    id,
    nome,
    nivel: horas <= limiteHoras ? 'ok' : 'critico',
    medido: `${rotulo} ${String(valor).slice(11, 16)} UTC · ${decimal(horas)} h atrás (limite ${limiteHoras} h)`,
  };
}

const argumentos = process.argv.slice(2);
const emJson = argumentos.includes('--json');
const base = (argumentos.find((a) => !a.startsWith('--')) ?? URL_PADRAO).replace(/\/+$/, '');

const checagens: Checagem[] = [];
const anotar = (id: string, nome: string, nivel: Nivel, medido: string) => {
  checagens.push({ id, nome, nivel, medido });
};
const pular = (id: string, nome: string, motivo: string) => {
  anotar(id, nome, 'pulado', `não verificado: ${motivo}`);
};

const [home, api] = await Promise.all([buscar(`${base}/`), buscar(`${base}/api/painel`)]);

// 1. O site responde com o HTML de verdade.
if (!home.ok) {
  anotar('site', 'site', 'critico', `GET / falhou: ${home.erro}`);
} else if (home.status !== 200) {
  anotar('site', 'site', 'critico', `GET / devolveu ${home.status}`);
} else if (!home.tipo.includes('text/html')) {
  anotar('site', 'site', 'critico', `GET / veio como ${home.tipo || 'sem content-type'}, não HTML`);
} else if (home.bytes <= MINIMO_HTML_BYTES) {
  anotar('site', 'site', 'critico', `${kilobytes(home.bytes)} de HTML (mínimo 5 kB)`);
} else {
  anotar('site', 'site', 'ok', `${home.status} · ${kilobytes(home.bytes)} de HTML`);
}

// 2. A API responde JSON com o contrato inteiro.
let painel: Painel | null = null;
if (!api.ok) {
  anotar('api', 'api', 'critico', `GET /api/painel falhou: ${api.erro}`);
} else if (api.status !== 200) {
  anotar('api', 'api', 'critico', `GET /api/painel devolveu ${api.status}`);
} else {
  const lido = lerObjeto(api.texto);
  if (lido === null) {
    anotar('api', 'api', 'critico', 'GET /api/painel não devolveu um objeto JSON');
  } else {
    const faltando = CHAVES_CONTRATO.filter((chave) => lido[chave as keyof Painel] === undefined);
    if (faltando.length > 0) {
      anotar('api', 'api', 'critico', `JSON sem as chaves ${faltando.join(', ')}`);
    } else {
      painel = lido;
      anotar('api', 'api', 'ok', `200 · JSON · ${CHAVES_CONTRATO.length} chaves de contrato`);
    }
  }
}

const semApi = '/api/painel indisponível';

// 3. A malha municipal está inteira.
if (painel === null) {
  pular('municipios', 'municípios', semApi);
} else if (!Array.isArray(painel.listaMunicipios)) {
  anotar('municipios', 'municípios', 'critico', 'listaMunicipios ausente ou não é lista');
} else if (painel.listaMunicipios.length !== MUNICIPIOS_ESPERADOS) {
  anotar(
    'municipios',
    'municípios',
    'critico',
    `${painel.listaMunicipios.length} municípios (esperado ${MUNICIPIOS_ESPERADOS})`,
  );
} else {
  anotar('municipios', 'municípios', 'ok', `${painel.listaMunicipios.length} municípios`);
}

// 4, 5 e 6. Frescor das três coletas.
const execucao = painel?.ultimaExecucao ?? null;
// A data da publicação aceita serve a duas checagens: a 6 tolera progresso ausente quando
// ela é recente, e a 7 mede a idade dela. Por isso ela é lida aqui em cima.
const publicadaEm = painel?.oficial?.estado?.concluidaEm;
const horasPublicacao = horasDesde(publicadaEm);
// A última linha de `execucoes` pode ser uma rodada ainda aberta: aí o frescor se mede pelo
// início dela, e a rodada fica crítico sozinha se passar do limite sem fechar.
const rodadaAberta = execucao?.status === 'em_andamento';
if (painel === null) {
  pular('coleta', 'coleta', semApi);
  pular('ses-rj', 'ses-rj', semApi);
  pular('sinan', 'sinan', semApi);
} else {
  checagens.push(
    conferirFrescor(
      'coleta',
      'coleta',
      rodadaAberta ? execucao?.iniciada_em : execucao?.finalizada_em,
      LIMITE_COLETA_H,
      rodadaAberta ? 'rodada em andamento desde' : 'coleta finalizada',
    ),
    conferirSesRj(painel.sesRj),
    conferirAndamentoSinan(painel.oficial?.progresso?.atualizadoEm, horasPublicacao),
  );
}

// 7. A camada oficial tem publicação *aceita* e recente.
//
// O check acima mede `oficial.progresso`, que é a varredura em curso: ela continua fresca
// mesmo quando a guarda do Worker recusa toda publicação, e aí o painel fica semanas nos
// mesmos números sem nenhum alarme. O que o painel mostra é `oficial.estado.concluidaEm`,
// a data da última publicação aceita — e ela vem nula quando o ano corrente não tem
// camada publicada, que é um estado crítico por si só.
//
// Limite conhecido: essa data é a da publicação global (`sinan_estado`), que avança mesmo
// quando só o recorte por ano é recusado — o recorte anual não carrega data própria no
// payload. Um ano congelado com a camada ainda presente não é distinguível daqui; esse
// caso fica no log do Worker (`[publicacao] recorte por ano descartado`) até a tabela
// anual ganhar um carimbo de tempo.
if (painel === null) {
  pular('publicacao-sinan', 'publicação Sinan', semApi);
} else if (horasPublicacao === null) {
  anotar(
    'publicacao-sinan',
    'publicação Sinan',
    'critico',
    'sem camada oficial publicada para o ano corrente',
  );
} else {
  anotar(
    'publicacao-sinan',
    'publicação Sinan',
    horasPublicacao <= LIMITE_PUBLICACAO_SINAN_H ? 'ok' : 'critico',
    `última publicação aceita ${String(publicadaEm).slice(11, 16)} UTC · ` +
      `${decimal(horasPublicacao)} h atrás (limite ${LIMITE_PUBLICACAO_SINAN_H} h)`,
  );
}

// 8. Proporção de fontes com erro na última rodada.
if (painel === null) {
  pular('fontes', 'fontes', semApi);
} else if (execucao === null) {
  anotar('fontes', 'fontes', 'critico', 'nenhuma execução de coleta registrada');
} else if (rodadaAberta) {
  pular('fontes', 'fontes', 'rodada de coleta em andamento, contadores ainda zerados');
} else {
  const ok = Number(execucao.fontes_ok ?? 0);
  const erro = Number(execucao.fontes_erro ?? 0);
  const lidas = ok + erro;
  if (lidas === 0) {
    anotar('fontes', 'fontes', 'critico', 'nenhuma fonte lida na última rodada');
  } else if (ok === 0) {
    anotar('fontes', 'fontes', 'critico', `nenhuma fonte respondeu (${erro} com erro)`);
  } else {
    const razao = erro / lidas;
    anotar(
      'fontes',
      'fontes',
      razao > LIMITE_ERRO_FONTES ? 'aviso' : 'ok',
      `${ok} ok / ${erro} erro = ${decimal(razao * 100)}% de erro (limite 50%)`,
    );
  }
}

// 9. Nenhum título com entidade HTML crua — defeito visível de dado.
if (painel === null) {
  pular('titulos', 'títulos', semApi);
} else {
  const ocorrencias = Array.isArray(painel.ocorrencias) ? painel.ocorrencias : [];
  const sujas = ocorrencias.filter((o) => typeof o.titulo === 'string' && o.titulo.includes('&#'));
  if (sujas.length > 0) {
    const exemplo = recorte(String(sujas[0].titulo));
    anotar(
      'titulos',
      'títulos',
      'critico',
      `${sujas.length} de ${ocorrencias.length} matérias com &#… (ex.: "${exemplo}")`,
    );
  } else {
    anotar('titulos', 'títulos', 'ok', `0 de ${ocorrencias.length} matérias com &#…`);
  }
}

// 10. Os números fecham: total positivo e confirmados da SES-RJ presentes.
if (painel === null) {
  pular('coerencia', 'coerência', semApi);
} else {
  const total = typeof painel.totalCasos === 'number' ? painel.totalCasos : null;
  const confirmados = painel.sesRj?.totais?.confirmados;
  const semTotal = total === null || total <= 0;
  const semConfirmados = !!painel.sesRj && typeof confirmados !== 'number';
  const partes = [total === null ? 'totalCasos ausente' : `totalCasos ${total}`];
  if (!painel.sesRj) partes.push('sem bloco sesRj');
  else if (semConfirmados) partes.push('sesRj.totais.confirmados ausente');
  else partes.push(`SES-RJ ${String(confirmados)} confirmados`);
  anotar(
    'coerencia',
    'coerência',
    semTotal || semConfirmados ? 'critico' : 'ok',
    partes.join(' · '),
  );
}

const criticas = checagens.filter((c) => c.nivel === 'critico').length;
const avisos = checagens.filter((c) => c.nivel === 'aviso').length;
const puladas = checagens.filter((c) => c.nivel === 'pulado').length;
const aprovadas = checagens.filter((c) => c.nivel === 'ok').length;
const codigo = criticas > 0 ? 1 : 0;

const relatorio = {
  url: base,
  verificadoEm: new Date().toISOString(),
  ok: codigo === 0,
  codigoSaida: codigo,
  totais: { ok: aprovadas, aviso: avisos, critico: criticas, pulado: puladas },
  checagens,
};

if (emJson) {
  console.log(JSON.stringify(relatorio, null, 2));
} else {
  const rotulo: Record<Nivel, string> = { ok: 'OK', aviso: 'AVISO', critico: 'CRÍTICO', pulado: 'PULADO' };
  console.log(`saúde do painel — ${base}`);
  console.log(`verificado em ${emSaoPaulo(relatorio.verificadoEm)} (America/Sao_Paulo)`);
  console.log('');
  checagens.forEach((c, i) => {
    const titulo = `${i + 1}. ${c.nome}`.padEnd(21);
    console.log(`  ${rotulo[c.nivel].padEnd(8)} ${titulo}${c.medido}`);
  });
  console.log('');
  const placar = [`${aprovadas} ok`];
  if (avisos > 0) placar.push(`${avisos} aviso${avisos > 1 ? 's' : ''}`);
  if (puladas > 0) placar.push(`${puladas} não verificado${puladas > 1 ? 's' : ''}`);
  if (criticas > 0) placar.push(`${criticas} crítica${criticas > 1 ? 's' : ''}`);
  const conclusao = codigo === 0 ? 'nada crítico' : 'há falha crítica';
  console.log(`resultado: ${placar.join(', ')} — ${conclusao} (saída ${codigo})`);
}

process.exitCode = codigo;

// Marca o arquivo como módulo: sem isso o TypeScript recusa o await de topo.
export {};
