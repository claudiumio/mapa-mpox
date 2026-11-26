import { useMemo } from 'react';
import { desdeQuando, formatarData } from '../format';
import { URL_SES_RJ } from '../ses-rj';
import { TOTAL_MUNICIPIOS_RJ, idadeLegivel, situacaoSesRj } from '../ses';
import type { ColecaoGeo, Painel } from '../types';
import { Estatisticas, SerieTemporal } from '../components/Dashboard';
import Confianca from '../components/Confianca';
import Indicadores from '../components/Indicadores';
import IndicadoresSes from '../components/IndicadoresSes';
import MapaRJ from '../components/MapaRJ';
import Perfil from '../components/Perfil';
import SeletorAno from '../components/SeletorAno';
import StatusColeta from '../components/StatusColeta';
import TopMunicipios from '../components/TopMunicipios';

interface Props {
  painel: Painel | null;
  geojson: ColecaoGeo | null;
  erro: string | null;
  carregando: boolean;
  municipioFoco: string | null;
  selecionar: (codigo: string | null) => void;
}

function Fonte({
  nome,
  detalhe,
  href,
  alerta,
}: {
  nome: string;
  detalhe: string;
  href?: string;
  alerta?: string;
}) {
  return (
    <div className="fonte-linha">
      <span className="fonte-nome">
        {href ? (
          <a href={href} target="_blank" rel="noopener">
            {nome}
          </a>
        ) : (
          nome
        )}
      </span>
      <span className="fonte-detalhe">{detalhe}</span>
      {alerta && <span className="selo-defasagem">{alerta}</span>}
    </div>
  );
}

export default function PainelRJ({
  painel,
  geojson,
  erro,
  carregando,
  municipioFoco: codigoFoco,
  selecionar,
}: Props) {
  const porMunicipio = useMemo(() => {
    const mapa = new Map<string, { casos: number; registros: number }>();
    for (const m of painel?.porMunicipio ?? []) {
      mapa.set(m.codigo, { casos: m.casos, registros: m.registros });
    }
    return mapa;
  }, [painel]);

  const oficialPorMunicipio = useMemo(() => {
    const mapa = new Map<string, { confirmados: number; notificacoes: number; provaveis: number }>();
    for (const m of painel?.oficial?.porMunicipio ?? []) {
      mapa.set(m.codigo, {
        confirmados: m.confirmados,
        notificacoes: m.notificacoes,
        provaveis: m.provaveis,
      });
    }
    return mapa;
  }, [painel]);

  const situacaoSes = situacaoSesRj(painel?.sesRj, painel?.ano ?? null);
  const ses = situacaoSes?.publicacao ?? null;

  const sesPorMunicipio = useMemo(() => {
    if (!ses) return null;
    return new Map(
      ses.municipios.map((m) => [m.codigo, { confirmados: m.confirmados, incidencia: m.incidencia }]),
    );
  }, [ses]);

  const versaoMapa = painel
    ? `${painel.registros}-${painel.oficial?.estado?.confirmados ?? 0}-${ses?.atualizadoEm ?? ''}-${painel.geradoEm}`
    : 'vazio';

  const nomeMunicipioFoco = useMemo(() => {
    if (!codigoFoco) return null;
    return (
      ses?.municipios.find((m) => m.codigo === codigoFoco)?.nome ??
      painel?.oficial?.porMunicipio?.find((m) => m.codigo === codigoFoco)?.nome ??
      painel?.ocorrencias?.find((o) => o.municipio_codigo === codigoFoco)?.municipio_nome ??
      codigoFoco
    );
  }, [codigoFoco, painel, ses]);

  const territorio = codigoFoco
    ? (nomeMunicipioFoco ?? 'Município selecionado')
    : 'Estado do Rio de Janeiro';

  return (
    <div className="pagina">
      <section className="abertura">
        <div className="abertura-texto">
          <p className="abertura-etiqueta">Monitoramento em saúde pública</p>
          <h1>
            Mpox no <span>Rio de Janeiro</span>
          </h1>
          <p className="abertura-lede">
            A situação da mpox nos <strong>{TOTAL_MUNICIPIOS_RJ} municípios</strong> fluminenses,
            a partir da publicação municipal da <strong>SES-RJ</strong> e dos microdados do{' '}
            <strong>e-SUS Sinan</strong>. O filtro de ano e o município em foco recortam cartões,
            mapa, ranking e série — e cada bloco informa a fonte e a data do número que mostra.
          </p>
          <p className="abertura-lede abertura-navegavel">
            Notícias e boletins ficam na seção própria e não entram nestes totais.
          </p>
        </div>

        <div className="abertura-estado">
          <h2 className="fontes-titulo">Fontes e data</h2>
          <div className="fontes-linhas">
            <Fonte
              nome="SES-RJ · Painel de Monitoramento"
              href={URL_SES_RJ}
              detalhe={
                ses
                  ? `publicado em ${formatarData(ses.atualizadoEm)} · ${idadeLegivel(situacaoSes?.horas ?? 0)}`
                  : 'sem retrato para este recorte — o painel usa o Sinan'
              }
              alerta={
                situacaoSes?.defasada
                  ? `última conferência, defasada ${idadeLegivel(situacaoSes.horas)}`
                  : undefined
              }
            />
            <Fonte
              nome="e-SUS Sinan · Ministério da Saúde"
              detalhe={
                painel?.oficial?.estado?.concluidaEm
                  ? `sincronizado ${desdeQuando(painel.oficial.estado.concluidaEm)}`
                  : 'primeira sincronização em andamento'
              }
            />
            <Fonte
              nome="Notícias e boletins"
              detalhe={
                painel?.ultimaExecucao
                  ? `coletados ${desdeQuando(
                      painel.ultimaExecucao.finalizada_em ?? painel.ultimaExecucao.iniciada_em,
                    )}`
                  : 'primeira coleta em andamento'
              }
            />
          </div>
        </div>
      </section>

      {erro && <div className="alerta">{erro}</div>}
      {carregando && !painel && <p className="aviso">Carregando o painel…</p>}
      {painel?.manual && (
        <div className="alerta alerta-manual" role="status">
          Dados complementares atualizados manualmente em{' '}
          {formatarData(painel.manual.em.slice(0, 10))}, válidos até{' '}
          {formatarData(painel.manual.ate.slice(0, 10))}. A base oficial do e-SUS Sinan segue
          inalterada.
        </div>
      )}

      {nomeMunicipioFoco && (
        <div className="faixa-foco">
          <div className="faixa-foco-texto">
            <span className="faixa-foco-rotulo">Município</span>
            <strong>{nomeMunicipioFoco}</strong>
            <span className="faixa-foco-dica">
              cartões, indicadores, mapa e ranking recortados para esta cidade
            </span>
          </div>
          <button type="button" onClick={() => selecionar(null)}>
            Ver o estado inteiro
          </button>
        </div>
      )}

      <section className="bloco">
        <div className="panorama-topo">
          <h2 className="secao-titulo">Panorama epidemiológico</h2>
          <SeletorAno />
        </div>
        {painel ? (
          <Estatisticas painel={painel} />
        ) : (
          <p className="aviso">Carregando os números…</p>
        )}
      </section>

      <div className="grid-mapa">
        <section className="card mapa-card">
          <div className="card-cabecalho">
            <h2>Mapa por município</h2>
            <span className="dica">
              clique no município para aproximar e recortar o painel · role para ampliar até a rua
            </span>
          </div>
          {geojson ? (
            <MapaRJ
              geojson={geojson}
              porMunicipio={porMunicipio}
              oficialPorMunicipio={oficialPorMunicipio}
              sesPorMunicipio={sesPorMunicipio}
              selecionado={codigoFoco}
              versao={versaoMapa}
              onSelect={selecionar}
            />
          ) : (
            <p className="aviso">Carregando o mapa…</p>
          )}
          <p className="nota">
            {ses ? (
              <>
                Cores pela publicação municipal da SES-RJ, por município de residência: a planilha
                cobre {ses.municipios.length} dos {TOTAL_MUNICIPIOS_RJ} municípios, e o ausente
                aparece tracejado, sem cor de caso — ausência de dado não é zero. Sinan e notícias
                ficam no tooltip, identificados.
              </>
            ) : (
              <>
                Cores pelos casos confirmados oficiais do e-SUS Sinan, por município de residência.
                Sem retrato municipal da SES-RJ para este recorte, o mapa não mistura fontes na
                mesma escala.{' '}
                {painel?.oficial?.estado?.concluidaEm
                  ? 'Cada passagem só publica quando termina, então município zerado aqui é zero na última varredura completa — não página ainda não lida.'
                  : 'A varredura do Sinan ainda não publicou uma passagem completa: zero aqui é ausência de publicação, não ausência de caso.'}
              </>
            )}{' '}
            Ampliando até o nível de rua aparecem os bairros do OpenStreetMap, mas sem cor por
            casos: os microdados oficiais trazem apenas o município de residência, não o bairro.
          </p>
        </section>

        <div className="coluna-lateral">
          <Indicadores painel={painel} />
          <TopMunicipios painel={painel} />
        </div>
      </div>

      {ses && <IndicadoresSes publicacao={ses} />}

      <Perfil painel={painel} />

      {painel && <SerieTemporal painel={painel} territorio={territorio} />}

      <Confianca municipioFoco={codigoFoco} />

      <StatusColeta painel={painel} />
    </div>
  );
}
