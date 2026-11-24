import { useMemo } from 'react';
import { desdeQuando, formatarData } from '../format';
import type { ColecaoGeo, Painel } from '../types';
import { Estatisticas, SerieTemporal } from '../components/Dashboard';
import Confianca from '../components/Confianca';
import Perfil from '../components/Perfil';
import SeletorAno from '../components/SeletorAno';
import Indicadores from '../components/Indicadores';
import MapaRJ from '../components/MapaRJ';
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

  const versaoMapa = painel
    ? `${painel.registros}-${painel.oficial?.estado?.confirmados ?? 0}-${painel.geradoEm}`
    : 'vazio';

  const nomeMunicipioFoco = useMemo(() => {
    if (!codigoFoco) return null;
    return (
      painel?.oficial?.porMunicipio?.find((m) => m.codigo === codigoFoco)?.nome ??
      painel?.ocorrencias?.find((o) => o.municipio_codigo === codigoFoco)?.municipio_nome ??
      codigoFoco
    );
  }, [codigoFoco, painel]);

  return (
    <div className="pagina">
      <section className="abertura">
        <div className="abertura-texto">
          <p className="abertura-etiqueta">Monitoramento em saúde pública</p>
          <h1>
            Mpox no <span>Rio de Janeiro</span>
          </h1>
          <p className="abertura-lede">
            Este painel acompanha a situação da mpox nos <strong>92 municípios</strong> do Estado
            do Rio de Janeiro. Os números vêm de duas fontes: os microdados oficiais do{' '}
            <strong>e-SUS Sinan</strong>, do Ministério da Saúde, e o monitoramento automático de
            notícias e boletins — porque a base oficial atrasa e a imprensa continua publicando.
            Nenhum dado é digitado à mão.
          </p>
          <p className="abertura-lede abertura-navegavel">
            Os filtros por ano e por município recortam todo o painel — cartões, mapa,
            indicadores e gráfico — para facilitar estudos, pesquisas e a tomada de decisão. O
            histórico completo desde 2022 continua disponível.
          </p>
          <p className="abertura-iniciativa">
            O painel é uma iniciativa da <strong>Aegle Labs</strong>, dedicada a estudar e
            desenvolver aplicações de inteligência artificial e aprendizado de máquina para a
            transformação tecnológica no Brasil. O objetivo é ampliar a conscientização sobre a
            doença e oferecer aos gestores públicos uma base confiável para a tomada de decisão.
          </p>
        </div>

        <div className="abertura-estado">
          <div className="corte">
            <span>
              <strong>dados oficiais</strong>{' '}
              {painel?.oficial?.estado
                ? `sincronizados ${desdeQuando(painel.oficial.estado.concluidaEm)}`
                : 'primeira sincronização em andamento'}
            </span>
            <span>
              <strong>notícias e boletins</strong>{' '}
              {painel?.ultimaExecucao
                ? `coletados ${desdeQuando(
                    painel.ultimaExecucao.finalizada_em ?? painel.ultimaExecucao.iniciada_em,
                  )}`
                : 'primeira coleta em andamento'}
            </span>
          </div>
          <div className="abertura-fontes">
            <span className="selo-fonte">e-SUS Sinan · atualização horária</span>
            <span className="selo-fonte">Notícias · atualização a cada 3 h</span>
          </div>
        </div>
      </section>

      {erro && <div className="alerta">{erro}</div>}
      {carregando && !painel && <p className="aviso">Carregando o painel…</p>}
      {painel?.manual && (
        <div className="alerta alerta-manual" role="status">
          Dados complementares atualizados manualmente em{' '}
          {formatarData(painel.manual.em.slice(0, 10))}, válidos até{' '}
          {formatarData(painel.manual.ate.slice(0, 10))}. A base oficial do e-SUS Sinan
          segue inalterada.
        </div>
      )}

      {nomeMunicipioFoco && (
        <div className="faixa-foco">
          <div className="faixa-foco-texto">
            <span className="faixa-foco-rotulo">Município</span>
            <strong>{nomeMunicipioFoco}</strong>
            <span className="faixa-foco-dica">
              indicadores, mapa e notícias recortados para esta cidade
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
        <Estatisticas painel={painel} />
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
              selecionado={codigoFoco}
              versao={versaoMapa}
              onSelect={selecionar}
            />
          ) : (
            <p className="aviso">Carregando o mapa…</p>
          )}
          <p className="nota">
            Cores por casos confirmados oficiais (e-SUS Sinan, município de residência). Sem
            registro oficial, o mapa usa o maior total noticiado. Ampliando até o nível de rua
            aparecem os bairros do OpenStreetMap, mas sem cor por casos: os microdados oficiais
            trazem apenas o município de residência, não o bairro.
          </p>
        </section>

        <div className="coluna-lateral">
          <Indicadores painel={painel} />
          <TopMunicipios painel={painel} />
        </div>
      </div>

      <Perfil painel={painel} />

      <SerieTemporal painel={painel} />

      <Confianca municipioFoco={codigoFoco} />

      <StatusColeta painel={painel} />
    </div>
  );
}
