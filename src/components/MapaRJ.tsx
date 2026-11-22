import { useCallback, useMemo, useRef } from 'react';
import { GeoJSON, MapContainer, TileLayer } from 'react-leaflet';
import type { Feature, Geometry } from 'geojson';
import type { Layer } from 'leaflet';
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

  const styleFn = useCallback(
    (feature?: Feature<Geometry>) => {
      const codigo = feature?.properties?.id as string | undefined;
      const agregado = codigo ? porMunicipioRef.current.get(codigo) : undefined;
      const oficial = codigo ? oficialRef.current.get(codigo) : undefined;
      const casos = oficial && oficial.confirmados > 0 ? oficial.confirmados : (agregado?.casos ?? 0);
      const ativo = codigo != null && codigo === selecionado;
      return {
        color: ativo ? '#0f6e8c' : '#ffffff',
        weight: ativo ? 2.5 : 1,
        fillColor: corCasos(casos),
        fillOpacity: agregado || oficial ? 0.9 : 0.55,
      };
    },
    [selecionado],
  );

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
      layer.on('click', () => onSelect(codigo));
    },
    [onSelect],
  );

  const dados = useMemo(() => geojson, [geojson]);

  return (
    <div className="mapa-container">
      <MapContainer
        center={[-22.45, -42.55]}
        zoom={7}
        minZoom={6}
        scrollWheelZoom={false}
        className="mapa"
        attributionControl
      >
        <TileLayer
          url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>'
        />
        <GeoJSON
          key={`${versao}-${selecionado ?? ''}`}
          data={dados}
          style={styleFn}
          onEachFeature={onEachFeature}
        />
      </MapContainer>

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
