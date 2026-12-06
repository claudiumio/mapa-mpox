/**
 * Consolidação anti-duplicação da camada de notícias auditadas.
 *
 * Separa dois tipos de número noticiado com riscos distintos de dupla contagem:
 * 1. Acumulado ("Município chega a 14 casos"): usa MAX(oficial, noticiado), nunca soma.
 *    Vários jornais repetindo o mesmo total ou o portal oficial alcançando o número
 *    produzem diferença zero automaticamente.
 * 2. Incremento ("Município confirma 2 novos casos"): só entra na janela aberta
 *    (publicado_em estritamente posterior à data do último dado oficial), usando MAX
 *    na janela (nunca soma entre jornais) e expirando automaticamente assim que entra
 *    um boletim oficial mais recente.
 *
 * A política de incrementos é configurável (`somar_na_janela` = opção 2 ativa;
 * `apenas_alerta` = opção 1 conservadora pronta como fallback sem reescrita).
 */

export type PoliticaIncrementos = 'somar_na_janela' | 'apenas_alerta';

export type OrigemSinal = 'acumulado' | 'incremento' | 'ambos';

export interface OcorrenciaAuditada {
  id: string;
  codigo: string | null;
  nome: string | null;
  natureza: string | null;
  casos: number;
  novos: number;
  suspeitos: number;
  publicadoEm: string;
  fonte: string;
  confianca: number;
}

export interface LinhaNoticia {
  codigo: string;
  nome: string;
  oficial: number;
  noticiado: number;
  diferenca: number;
  fonte: string | null;
  publicadoEm: string | null;
  origemSinal: OrigemSinal;
  novosNaJanela: number;
  confianca: number;
  ocorrenciaId: string | null;
}

export interface BlocoNoticias {
  total: number;
  municipiosComDado: number;
  atualizadoEm: string | null;
  politica: PoliticaIncrementos;
  dataCorteOficial: string | null;
  municipios: LinhaNoticia[];
}

export interface LinhaEstadual {
  total: number;
  fonte: string | null;
  publicadoEm: string | null;
}

export interface ResultadoConsolidacao {
  confirmados: BlocoNoticias;
  suspeitos: BlocoNoticias;
  estadual: { confirmado: LinhaEstadual | null; suspeito: LinhaEstadual | null };
}

/**
 * Compara a data de publicação da notícia com a data do último dado oficial.
 * Compara pelo dia calendário (YYYY-MM-DD) para que uma notícia do mesmo dia do
 * boletim oficial não seja somada por cima do próprio boletim que ela está cobrindo.
 */
export function ehPosteriorAoCorte(publicadoEm: string | null, dataCorteOficial: string | null): boolean {
  if (!publicadoEm) return false;
  if (!dataCorteOficial) return true;
  const diaNoticia = publicadoEm.slice(0, 10);
  const diaCorte = dataCorteOficial.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(diaNoticia) || !/^\d{4}-\d{2}-\d{2}$/.test(diaCorte)) {
    return publicadoEm > dataCorteOficial;
  }
  return diaNoticia > diaCorte;
}

export function resolverPoliticaIncrementos(valor?: string | null): PoliticaIncrementos {
  return valor === 'apenas_alerta' ? 'apenas_alerta' : 'somar_na_janela';
}

export function consolidarCamadaNoticias(params: {
  ocorrencias: OcorrenciaAuditada[];
  oficialPorMunicipio: Map<string, { nome: string; confirmados: number }>;
  acumuladoPorMunicipio: Map<string, number>;
  ano: number | null;
  dataCorteOficial: string | null;
  politica?: PoliticaIncrementos;
}): ResultadoConsolidacao {
  const {
    ocorrencias,
    oficialPorMunicipio,
    acumuladoPorMunicipio,
    ano,
    dataCorteOficial,
    politica = 'somar_na_janela',
  } = params;

  interface Agregado {
    nome: string;
    acum: number;
    acumFonte: string | null;
    acumPublicadoEm: string | null;
    acumConfianca: number;
    acumId: string | null;
    novosJanela: number;
    novosFonte: string | null;
    novosPublicadoEm: string | null;
    novosConfianca: number;
    novosId: string | null;
    susp: number;
    suspFonte: string | null;
    suspPublicadoEm: string | null;
    suspConfianca: number;
    suspId: string | null;
  }

  const porMunicipio = new Map<string, Agregado>();
  const estadual = {
    confirmado: { total: 0, fonte: null as string | null, publicadoEm: null as string | null },
    suspeito: { total: 0, fonte: null as string | null, publicadoEm: null as string | null },
  };

  for (const r of ocorrencias) {
    const casos = r.casos ?? 0;
    const novos = r.novos ?? 0;
    const susp = Math.max(
      r.suspeitos ?? 0,
      // Ponte com o passado: antes dos campos separados, o número suspeito morava
      // em `casos` com natureza='suspeito'.
      r.natureza === 'suspeito' && novos === 0 ? casos : 0,
    );
    const acum = r.natureza === 'suspeito' && novos === 0 && (r.suspeitos ?? 0) === 0 ? 0 : casos;

    if (!r.codigo) {
      if (acum > estadual.confirmado.total) {
        estadual.confirmado = { total: acum, fonte: r.fonte, publicadoEm: r.publicadoEm };
      }
      if (susp > estadual.suspeito.total) {
        estadual.suspeito = { total: susp, fonte: r.fonte, publicadoEm: r.publicadoEm };
      }
      continue;
    }

    const atual = porMunicipio.get(r.codigo) ?? {
      nome: r.nome ?? r.codigo,
      acum: 0,
      acumFonte: null,
      acumPublicadoEm: null,
      acumConfianca: 0,
      acumId: null,
      novosJanela: 0,
      novosFonte: null,
      novosPublicadoEm: null,
      novosConfianca: 0,
      novosId: null,
      susp: 0,
      suspFonte: null,
      suspPublicadoEm: null,
      suspConfianca: 0,
      suspId: null,
    };

    if (acum > atual.acum) {
      atual.acum = acum;
      atual.acumFonte = r.fonte;
      atual.acumPublicadoEm = r.publicadoEm;
      atual.acumConfianca = r.confianca;
      atual.acumId = r.id;
    }

    // Incremento só vale se publicado estritamente após o último dado oficial.
    // Entre múltiplos jornais na mesma janela aberta, prevalece o maior (nunca soma).
    if (novos > 0 && ehPosteriorAoCorte(r.publicadoEm, dataCorteOficial) && novos > atual.novosJanela) {
      atual.novosJanela = novos;
      atual.novosFonte = r.fonte;
      atual.novosPublicadoEm = r.publicadoEm;
      atual.novosConfianca = r.confianca;
      atual.novosId = r.id;
    }

    if (susp > atual.susp) {
      atual.susp = susp;
      atual.suspFonte = r.fonte;
      atual.suspPublicadoEm = r.publicadoEm;
      atual.suspConfianca = r.confianca;
      atual.suspId = r.id;
    }

    if (r.nome) atual.nome = r.nome;
    porMunicipio.set(r.codigo, atual);
  }

  const confirmados: LinhaNoticia[] = [];
  const suspeitos: LinhaNoticia[] = [];

  for (const [codigo, a] of porMunicipio) {
    const mun = oficialPorMunicipio.get(codigo);
    if (!mun) continue;

    const porAcumulado = a.acum > mun.confirmados ? a.acum : mun.confirmados;
    const porIncremento =
      politica === 'somar_na_janela' && a.novosJanela > 0
        ? mun.confirmados + a.novosJanela
        : mun.confirmados;

    let efetivo = Math.max(porAcumulado, porIncremento);
    if (mun.confirmados >= 50 && efetivo > mun.confirmados * 3) {
      console.error(
        `[noticias] desvio descartado em ${mun.nome}: oficial ${mun.confirmados}, noticiado ${efetivo}`,
      );
      efetivo = mun.confirmados;
    }
    const acumulado = acumuladoPorMunicipio.get(codigo) ?? 0;
    if (ano !== null && efetivo > acumulado && acumulado > 0) {
      console.error(
        `[noticias] ${mun.nome}: noticiado ${efetivo} passa do acumulado ${acumulado}; usa o oficial`,
      );
      efetivo = mun.confirmados;
    }

    if (efetivo > mun.confirmados) {
      const veioDeAcum = porAcumulado > mun.confirmados && porAcumulado >= porIncremento;
      const veioDeInc = porIncremento > mun.confirmados && porIncremento >= porAcumulado;
      const origemSinal: OrigemSinal =
        veioDeAcum && veioDeInc ? 'ambos' : veioDeInc ? 'incremento' : 'acumulado';
      const usaIncremento = origemSinal === 'incremento';

      confirmados.push({
        codigo,
        nome: mun.nome ?? a.nome,
        oficial: mun.confirmados,
        noticiado: efetivo,
        diferenca: efetivo - mun.confirmados,
        fonte: usaIncremento ? a.novosFonte : a.acumFonte,
        publicadoEm: usaIncremento ? a.novosPublicadoEm : a.acumPublicadoEm,
        origemSinal,
        novosNaJanela: a.novosJanela,
        confianca: usaIncremento ? a.novosConfianca : a.acumConfianca,
        ocorrenciaId: usaIncremento ? a.novosId : a.acumId,
      });
    }

    if (a.susp > 0) {
      suspeitos.push({
        codigo,
        nome: mun.nome ?? a.nome,
        oficial: mun.confirmados,
        noticiado: a.susp,
        diferenca: a.susp,
        fonte: a.suspFonte,
        publicadoEm: a.suspPublicadoEm,
        origemSinal: 'incremento',
        novosNaJanela: 0,
        confianca: a.suspConfianca,
        ocorrenciaId: a.suspId,
      });
    }
  }

  const montar = (linhas: LinhaNoticia[]): BlocoNoticias => {
    linhas.sort((x, y) => y.diferenca - x.diferenca);
    return {
      total: linhas.reduce((s, l) => s + l.diferenca, 0),
      municipiosComDado: linhas.length,
      atualizadoEm: linhas.reduce<string | null>(
        (maior, l) => (l.publicadoEm && (!maior || l.publicadoEm > maior) ? l.publicadoEm : maior),
        null,
      ),
      politica,
      dataCorteOficial,
      municipios: linhas.slice(0, 20),
    };
  };

  return {
    confirmados: montar(confirmados),
    suspeitos: montar(suspeitos),
    estadual: {
      confirmado: estadual.confirmado.total > 0 ? estadual.confirmado : null,
      suspeito: estadual.suspeito.total > 0 ? estadual.suspeito : null,
    },
  };
}
