import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GeoJSON, MapContainer, TileLayer, useMap, useMapEvent } from 'react-leaflet';
import type { Feature, Geometry } from 'geojson';
import type { LatLngBounds, Layer, Map as MapaLeaflet } from 'leaflet';
import type { ColecaoGeo } from '../types';

interface Agregado {
  casos: number;
  registros: number;
}

interface OficialAgregado {
  confirmados: number;
  notificacoes: number;
  provaveis: number;
}

interface Props {
  geojson: ColecaoGeo;
  porMunicipio: Map<string, Agregado>;
  /** Contagem oficial do e-SUS Sinan; tem precedência sobre as notícias. */
  oficialPorMunicipio: Map<string, OficialAgregado>;
  selecionado: string | null;
  /** Muda quando os dados mudam, para redesenhar as áreas do mapa */
  versao: string;
  onSelect: (codigo: string | null) => void;
}

const CENTRO_RJ: [number, number] = [-22.45, -42.55];
const ZOOM_ESTADO = 7;
const ZOOM_MINIMO = 5;
/** 18 é o teto dos tiles do OpenStreetMap. A partir de 12 já se lê bairro e logradouro. */
const ZOOM_MAXIMO = 18;
const ZOOM_AO_ABRIR_MUNICIPIO = 12;
/** A partir daqui o mapa mostra bairros e ruas, e o preenchimento cede lugar ao contorno. */
const ZOOM_NIVEL_DE_RUA = 12;

const FAIXAS: { rotulo: string; cor: string; min: number }[] = [
  { rotulo: 'Sem casos registrados', cor: '#e3e6e9', min: -1 },
  { rotulo: '1–9 casos', cor: '#fed976', min: 1 },
  { rotulo: '10–49 casos', cor: '#feb24c', min: 10 },
  { rotulo: '50–149 casos', cor: '#fd8d3c', min: 50 },
  { rotulo: '150–999 casos', cor: '#fc4e2a', min: 150 },
  { rotulo: '1000+ casos', cor: '#b10026', min: 1000 },
];

function corCasos(casos: number): string {
  for (let i = FAIXAS.length - 1; i >= 1; i--) {
    if (casos >= FAIXAS[i].min) return FAIXAS[i].cor;
  }
  return FAIXAS[0].cor;
}

/** Só as camadas vetoriais do Leaflet expõem limites; Polyline e Polygon herdam de Path. */
function limitesDe(layer: Layer): LatLngBounds | null {
  const candidato = layer as Layer & { getBounds?: () => LatLngBounds };
  return typeof candidato.getBounds === 'function' ? candidato.getBounds() : null;
}

/** Entrega a instância do mapa para quem está fora da árvore do MapContainer. */
function RegistrarMapa({ aoPronto }: { aoPronto: (mapa: MapaLeaflet) => void }) {
  const mapa = useMap();
  useEffect(() => {
    aoPronto(mapa);
  }, [mapa, aoPronto]);
  return null;
}

/** Avisa o componente quando o zoom muda, para o polígono virar translúcido no nível de rua. */
function AcompanharZoom({ aoMudar }: { aoMudar: (zoom: number) => void }) {
  useMapEvent('zoomend', (evento) => aoMudar(evento.target.getZoom()));
  return null;
}

export default function MapaRJ({
  geojson,
  porMunicipio,
  oficialPorMunicipio,
  selecionado,
  versao,
  onSelect,
}: Props) {
  const porMunicipioRef = useRef(porMunicipio);
  porMunicipioRef.current = porMunicipio;
  const oficialRef = useRef(oficialPorMunicipio);
  oficialRef.current = oficialPorMunicipio;
  const mapaRef = useRef<MapaLeaflet | null>(null);
  const [zoom, setZoom] = useState(ZOOM_ESTADO);

  const styleFn = useCallback(
    (feature?: Feature<Geometry>) => {
      const codigo = feature?.properties?.id as string | undefined;
      const agregado = codigo ? porMunicipioRef.current.get(codigo) : undefined;
      const oficial = codigo ? oficialRef.current.get(codigo) : undefined;
      const casos = oficial && oficial.confirmados > 0 ? oficial.confirmados : (agregado?.casos ?? 0);
      const ativo = codigo != null && codigo === selecionado;
      // No nível de rua o preenchimento forte esconderia a cidade, então ele vira um tint leve
      // e o contorno do município passa a delimitar a área.
      const nivelDeRua = zoom >= ZOOM_NIVEL_DE_RUA;
      return {
        color: ativo ? '#0f6e8c' : nivelDeRua ? '#8b95a1' : '#ffffff',
        weight: ativo ? 2.5 : nivelDeRua ? 2 : 1,
        fillColor: corCasos(casos),
        fillOpacity: nivelDeRua ? 0.18 : agregado || oficial ? 0.9 : 0.55,
      };
    },
    [selecionado, zoom],
  );

  const abrirMunicipio = useCallback((layer: Layer) => {
    const mapa = mapaRef.current;
    const limites = mapa && limitesDe(layer);
    if (!mapa || !limites) return;
    mapa.flyToBounds(limites, {
      padding: [28, 28],
      maxZoom: ZOOM_AO_ABRIR_MUNICIPIO,
      duration: 0.9,
    });
  }, []);

  const onEachFeature = useCallback(
    (feature: Feature<Geometry>, layer: Layer) => {
      const codigo = feature.properties?.id as string;
      const nome = feature.properties?.name ?? codigo;
      layer.bindTooltip(() => {
        const oficial = oficialRef.current.get(codigo);
        const agregado = porMunicipioRef.current.get(codigo);
        const linhas = [`<b>${nome}</b>`];
        if (oficial && (oficial.confirmados > 0 || oficial.notificacoes > 0)) {
          linhas.push(
            `Oficial (e-SUS Sinan): <b>${oficial.confirmados}</b> confirmado${oficial.confirmados === 1 ? '' : 's'} · ${oficial.notificacoes} notificação${oficial.notificacoes === 1 ? '' : 'ões'}`,
          );
        }
        if (agregado) {
          linhas.push(
            `Notícias: ${agregado.casos} caso${agregado.casos === 1 ? '' : 's'} em ${agregado.registros} matéria${agregado.registros === 1 ? '' : 's'}`,
          );
        }
        if (linhas.length === 1) linhas.push('sem registros');
        return linhas.join('<br>');
      }, { sticky: true, className: 'tooltip-mapa' });
      layer.on('click', () => {
        onSelect(codigo);
        abrirMunicipio(layer);
      });
    },
    [abrirMunicipio, onSelect],
  );

  const voltarAoEstado = useCallback(() => {
    onSelect(null);
    mapaRef.current?.flyTo(CENTRO_RJ, ZOOM_ESTADO, { duration: 0.8 });
  }, [onSelect]);

  const dados = useMemo(() => geojson, [geojson]);

  return (
    <div className="mapa-container">
      <MapContainer
        center={CENTRO_RJ}
        zoom={ZOOM_ESTADO}
        minZoom={ZOOM_MINIMO}
        maxZoom={ZOOM_MAXIMO}
        scrollWheelZoom
        className="mapa"
        attributionControl
      >
        <RegistrarMapa
          aoPronto={useCallback((mapa: MapaLeaflet) => {
            mapaRef.current = mapa;
            setZoom(mapa.getZoom());
          }, [])}
        />
        <AcompanharZoom aoMudar={setZoom} />
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={ZOOM_MAXIMO}
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        />
        <GeoJSON
          key={`${versao}-${selecionado ?? ''}`}
          data={dados}
          style={styleFn}
          onEachFeature={onEachFeature}
        />
      </MapContainer>

      {selecionado && (
        <button type="button" className="mapa-voltar" onClick={voltarAoEstado}>
          Ver o estado inteiro
        </button>
      )}

      <div className="legenda">
        <strong>Casos confirmados por município</strong>
        {FAIXAS.map((faixa) => (
          <div className="legenda-item" key={faixa.rotulo}>
            <span className="quadrado" style={{ background: faixa.cor }} />
            <span>{faixa.rotulo}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
