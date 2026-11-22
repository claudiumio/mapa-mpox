import { useCallback, useEffect, useMemo, useState } from 'react';
import { getJSON } from './api';
import { desdeQuando } from './format';
import type { ColecaoGeo, Painel } from './types';
import { Estatisticas, SerieTemporal } from './components/Dashboard';
import ListaOcorrencias from './components/ListaOcorrencias';
import MapaRJ from './components/MapaRJ';
import StatusColeta from './components/StatusColeta';
import TopMunicipios from './components/TopMunicipios';

const INTERVALO_ATUALIZACAO_MS = 30000;

export default function App() {
  const [painel, setPainel] = useState<Painel | null>(null);
  const [geojson, setGeojson] = useState<ColecaoGeo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [selecionado, setSelecionado] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    try {
      const dados = await getJSON<Painel>('/api/painel');
      setPainel(dados);
      setErro(null);
    } catch {
      setErro('Não foi possível falar com a API do painel. Tentando de novo em instantes.');
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    carregar();
    getJSON<ColecaoGeo>('/rj-municipios.geojson')
      .then(setGeojson)
      .catch(() => setGeojson(null));

    const timer = window.setInterval(carregar, INTERVALO_ATUALIZACAO_MS);
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') carregar();
    };
    document.addEventListener('visibilitychange', aoVoltar);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [carregar]);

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

  return (
    <div className="app">
      <header className="topo">
        <div>
          <img
            src="/brand/logo-horizontal-ink@2x.png"
            alt="Aegle Labs"
            className="marca-topo"
            width={132}
            height={40}
          />
          <p className="kicker-topo">Monitoramento epidemiológico automático</p>
          <h1>
            Painel Mpox <span>Rio de Janeiro</span>
          </h1>
          <p className="lede">
            Situação da mpox nos 92 municípios fluminenses a partir de{' '}
            <strong>dados oficiais do e-SUS Sinan</strong> e de monitoramento automático de
            notícias e boletins. Nenhum número é digitado à mão.
          </p>
        </div>
        <div className="pill-status">
          <span className="ponto" />
          <span>
            {painel
              ? `atualizado às ${new Date(painel.geradoEm).toLocaleTimeString('pt-BR')}`
              : 'conectando…'}
          </span>
        </div>
      </header>

      {erro && <div className="alerta">{erro}</div>}
      {carregando && <p className="aviso">Carregando o painel…</p>}

      <div className="corte">
        <span>
          <strong>dados oficiais</strong> e-SUS Sinan —{' '}
          {painel?.oficial?.estado
            ? `sincronizados ${desdeQuando(painel.oficial.estado.concluidaEm)}`
            : 'primeira sincronização em andamento'}
        </span>
        <span>
          <strong>notícias e boletins</strong> —{' '}
          {painel?.ultimaExecucao
            ? `coletados ${desdeQuando(painel.ultimaExecucao.finalizada_em ?? painel.ultimaExecucao.iniciada_em)}`
            : 'primeira coleta em andamento'}
        </span>
        <span>atualização automática · dados a cada 1 h · notícias a cada 3 h</span>
      </div>

      <p className="secao-kicker">
        <span className="num-secao">01</span>Panorama epidemiológico
      </p>

      <Estatisticas painel={painel} />

      <div className="grid-mapa">
        <section className="card mapa-card">
          <div className="card-cabecalho">
            <h2>
              <span className="num-secao">02</span>Mapa por município
            </h2>
            <span className="dica">
              clique no município para aproximar e filtrar as notícias · role para ampliar até a rua
            </span>
          </div>
          {geojson ? (
            <MapaRJ
              geojson={geojson}
              porMunicipio={porMunicipio}
              oficialPorMunicipio={oficialPorMunicipio}
              selecionado={selecionado}
              versao={versaoMapa}
              onSelect={setSelecionado}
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
          <TopMunicipios painel={painel} />
          <StatusColeta painel={painel} />
        </div>
      </div>

      <SerieTemporal painel={painel} />

      <ListaOcorrencias
        ocorrencias={painel?.ocorrencias ?? []}
        selecionado={selecionado}
        onLimparFiltro={() => setSelecionado(null)}
      />

      <footer className="rodape">
        <span>
          As notícias vêm de coleta automática e podem repetir totais já divulgados. Nenhum
          número é digitado à mão.
        </span>
        <div className="creditos">
          <span>Malha municipal: IBGE · Mapa base: OpenStreetMap e CARTO</span>
          <span className="desenvolvido">
            Desenvolvido por <strong>Aegle Labs</strong>
            <a
              href="https://instagram.com/claudioorjunior"
              target="_blank"
              rel="noopener"
              aria-label="@claudioorjunior no Instagram"
              title="@claudioorjunior no Instagram"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                <rect x="3" y="3" width="18" height="18" rx="5" />
                <circle cx="12" cy="12" r="4.2" />
                <circle cx="17.2" cy="6.8" r="1.15" fill="currentColor" stroke="none" />
              </svg>
              @claudioorjunior
            </a>
            <a
              href="https://x.com/claudioorjunior"
              target="_blank"
              rel="noopener"
              aria-label="@claudioorjunior no X"
              title="@claudioorjunior no X"
            >
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
              @claudioorjunior
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
