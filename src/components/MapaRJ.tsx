import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { GeoJSON, MapContainer, TileLayer, useMap, useMapEvent } from 'react-leaflet';
import type { Feature, Geometry } from 'geojson';
import type { LatLngBounds, Layer, Map as MapaLeaflet } from 'leaflet';
import type { ColecaoGeo } from '../types';
import { useIdioma } from '../idioma';
import { centroideDoMunicipio, limitesDoMunicipio, type PontoRotulo } from '../geometria';

interface Agregado {
  casos: number;
  registros: number;
}

interface OficialAgregado {
  confirmados: number;
  notificacoes: number;
  provaveis: number;
}

/** Confirmados e incidência do município na publicação estadual. */
export interface DadoSesMapa {
  confirmados: number;
  incidencia: number;
}

export interface SinalNoticiaMapa {
  diferenca: number;
  noticiado: number;
  fonte: string | null;
  origemSinal?: string;
}

interface Props {
  geojson: ColecaoGeo;
  porMunicipio: Map<string, Agregado>;
  /** Contagem oficial do e-SUS Sinan; preenche onde a SES-RJ não publicou município. */
  oficialPorMunicipio: Map<string, OficialAgregado>;
  /**
   * Publicação municipal da SES-RJ; tem precedência sobre as demais fontes. Nula
   * quando não há retrato para o ano escolhido — e aí o mapa volta ao Sinan.
   */
  sesPorMunicipio: Map<string, DadoSesMapa> | null;
  /** Sinais precoces auditados ativos quando a camada "Oficial + Notícias" está ligada. */
  noticiasPorMunicipio?: Map<string, SinalNoticiaMapa> | null;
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

const SEM_DADO_SES = '#d8d2c2';

/** Escala sépia do boletim: papel para quem não tem caso, vinho para o topo. */
const FAIXAS: { intervalo: string; cor: string; min: number }[] = [
  { intervalo: '', cor: '#eae4d6', min: -1 },
  { intervalo: '1–9', cor: '#e3d3ae', min: 1 },
  { intervalo: '10–49', cor: '#d5b47f', min: 10 },
  { intervalo: '50–149', cor: '#bf8a52', min: 50 },
  { intervalo: '150–999', cor: '#9d5535', min: 150 },
  { intervalo: '1000+', cor: '#7a2318', min: 1000 },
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
  const { idioma, t } = useIdioma();
  const zoomInTitle = t('Aproximar', 'Zoom in');
  const zoomOutTitle = t('Afastar', 'Zoom out');
  useEffect(() => {
    aoPronto(mapa);
  }, [mapa, aoPronto]);
  useEffect(() => {
    const controle = L.control.zoom({ zoomInTitle, zoomOutTitle }).addTo(mapa);
    return () => { controle.remove(); };
  }, [mapa, zoomInTitle, zoomOutTitle]);
  useEffect(() => {
    mapa.getContainer().setAttribute('aria-label', idioma === 'en' ? 'Map of Rio de Janeiro municipalities' : 'Mapa dos municípios do Rio de Janeiro');
  }, [mapa, idioma]);
  return null;
}

/** Avisa o componente quando o zoom muda, para o polígono virar translúcido no nível de rua. */
function AcompanharZoom({ aoMudar }: { aoMudar: (zoom: number) => void }) {
  useMapEvent('zoomend', (evento) => aoMudar(evento.target.getZoom()));
  return null;
}
/**
 * Quantos candidatos entram na disputa por espaço em cada faixa de zoom. O
 * limite real é a colisão: quem cabe aparece, então este teto só evita varrer
 * 92 nomes sem chance alguma. No nível de rua os nomes cedem lugar às ruas e
 * apenas o município escolhido continua escrito.
 */
function rotulosVisiveis(zoom: number): number {
  if (zoom <= 7) return 30;
  if (zoom <= 9) return 60;
  if (zoom <= 11) return Number.POSITIVE_INFINITY;
  return 0;
}

interface RotulosProps {
  pontos: PontoRotulo[];
  zoom: number;
  selecionado: string | null;
  onSelect: (codigo: string | null) => void;
}

interface Caixa {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Medida real do rótulo, com a fonte e o preenchimento que o CSS aplica.
 *
 * A conta por caractere era calibrada para o texto de 11px e deixou de valer quando
 * o rótulo subiu para os 12px do piso: nome que desenha mais largo que a caixa
 * reservada encosta no vizinho. Uma sonda invisível dá a fonte, o espaçamento e o
 * preenchimento uma vez por estado; o resto é measureText no canvas, que não força
 * layout a cada nome.
 */
interface MedidaRotulo {
  fonte: string;
  espacamento: number;
  preenchimento: number;
  altura: number;
}

const medidasDoRotulo = new Map<boolean, MedidaRotulo>();
let medidor: CanvasRenderingContext2D | null | undefined;

function medirRotulo(ativo: boolean): MedidaRotulo {
  const guardada = medidasDoRotulo.get(ativo);
  if (guardada) return guardada;

  const sonda = document.createElement('span');
  sonda.className = ativo ? 'rotulo-municipio rotulo-ativo' : 'rotulo-municipio';
  sonda.textContent = 'M';
  sonda.style.position = 'absolute';
  sonda.style.visibility = 'hidden';
  sonda.style.pointerEvents = 'none';
  document.body.appendChild(sonda);
  const estilo = getComputedStyle(sonda);
  const medida: MedidaRotulo = {
    fonte: `${estilo.fontStyle} ${estilo.fontWeight} ${estilo.fontSize} ${estilo.fontFamily}`,
    espacamento: estilo.letterSpacing === 'normal' ? 0 : parseFloat(estilo.letterSpacing),
    preenchimento: parseFloat(estilo.paddingLeft) + parseFloat(estilo.paddingRight),
    altura: Math.ceil(
      parseFloat(estilo.lineHeight) + parseFloat(estilo.paddingTop) + parseFloat(estilo.paddingBottom),
    ),
  };
  sonda.remove();
  medidasDoRotulo.set(ativo, medida);
  return medida;
}

function larguraDoRotulo(texto: string, ativo: boolean): number {
  const medida = medirRotulo(ativo);
  if (medidor === undefined) medidor = document.createElement('canvas').getContext('2d');
  if (!medidor) return Math.ceil(texto.length * 7.2 + medida.preenchimento);
  medidor.font = medida.fonte;
  return Math.ceil(medidor.measureText(texto).width + medida.espacamento * texto.length + medida.preenchimento);
}

function colide(a: Caixa, b: Caixa): boolean {
  return !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
}

/**
 * Posições tentadas para o rótulo, em pixels: centro, acima, abaixo, esquerda e
 * direita. A Baixada Fluminense concentra municípios pequenos e vizinhos, e sem
 * deslocamento o nome do segundo maior sumiria só por encostar no do primeiro.
 */
const DESLOCAMENTOS: [number, number][] = [
  [0, 0],
  [0, -13],
  [0, 13],
  [-14, 0],
  [14, 0],
  [0, -26],
  [0, 26],
];

function Rotulos({ pontos, zoom, selecionado, onSelect }: RotulosProps) {
  const mapa = useMap();
  const grupoRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const grupo = L.layerGroup().addTo(mapa);
    grupoRef.current = grupo;
    return () => {
      mapa.removeLayer(grupo);
      grupoRef.current = null;
    };
  }, [mapa]);

  useEffect(() => {
    const grupo = grupoRef.current;
    if (!grupo) return;
    grupo.clearLayers();

    // Duas camadas de rótulo no mesmo lugar viram um borrão, então cada nome só é
    // escrito se a sua caixa não encostar numa já aceita. A ordem é por casos, ou
    // seja, quem tem mais incidência ganha o espaço e os demais cedem. Município
    // sem caso não entra: o mapa já traz o nome dele na base e repetir só polui.
    const limite = rotulosVisiveis(zoom);
    const comCasos = pontos.filter((p) => p.casos > 0);
    const base = comCasos.length > 0 ? comCasos : pontos;
    const candidatos = selecionado
      ? [...pontos.filter((p) => p.codigo === selecionado), ...base.slice(0, limite)]
      : base.slice(0, limite);

    const tamanho = mapa.getSize();
    const aceitas: Caixa[] = [];
    const vistos = new Set<string>();

    for (const ponto of candidatos) {
      if (vistos.has(ponto.codigo)) continue;
      const ativo = ponto.codigo === selecionado;

      const largura = larguraDoRotulo(ponto.nome, ativo);
      const altura = medirRotulo(ativo).altura;
      const centro = mapa.latLngToContainerPoint(L.latLng(ponto.lat, ponto.lng));

      // Rótulo que sai do container não é desenhado: meio nome na borda lê pior que
      // nome nenhum, e o deslocamento lateral empurrava a caixa para fora do mapa.
      const dentroDoMapa = (caixa: Caixa): boolean =>
        caixa.x1 >= 0 &&
        caixa.y1 >= 0 &&
        caixa.x2 <= tamanho.x &&
        caixa.y2 <= tamanho.y;

      let escolhido: { caixa: Caixa; dx: number; dy: number } | null = null;
      for (const [dx, dy] of DESLOCAMENTOS) {
        const caixa: Caixa = {
          x1: centro.x + dx - largura / 2,
          y1: centro.y + dy - altura / 2,
          x2: centro.x + dx + largura / 2,
          y2: centro.y + dy + altura / 2,
        };
        if (dentroDoMapa(caixa) && !aceitas.some((outra) => colide(caixa, outra))) {
          escolhido = { caixa, dx, dy };
          break;
        }
      }

      // O município em foco mantém o nome mesmo que encoste em outro, mas a caixa
      // é puxada para dentro do container em vez de vazar pela borda.
      if (!escolhido) {
        if (!ativo) continue;
        const deslocar = (centroEixo: number, minimo: number, maximo: number, metade: number) => {
          const menor = minimo + metade;
          const maior = maximo - metade;
          if (menor > maior) return minimo - centroEixo + metade;
          return Math.min(Math.max(centroEixo, menor), maior) - centroEixo;
        };
        const dx = deslocar(centro.x, 0, tamanho.x, largura / 2);
        const dy = deslocar(centro.y, 0, tamanho.y, altura / 2);
        const caixa: Caixa = {
          x1: centro.x + dx - largura / 2,
          y1: centro.y + dy - altura / 2,
          x2: centro.x + dx + largura / 2,
          y2: centro.y + dy + altura / 2,
        };
        escolhido = { caixa, dx, dy };
      }

      vistos.add(ponto.codigo);
      aceitas.push(escolhido.caixa);

      const marcador = L.marker([ponto.lat, ponto.lng], {
        keyboard: false,
        icon: L.divIcon({
          className: 'rotulo-camada',
          iconSize: [largura, altura],
          iconAnchor: [largura / 2 - escolhido.dx, altura / 2 - escolhido.dy],
          html: `<span class="rotulo-municipio${ativo ? ' rotulo-ativo' : ''}">${ponto.nome}</span>`,
        }),
      });
      marcador.on('click', () => onSelect(ponto.codigo));
      grupo.addLayer(marcador);
    }
  }, [pontos, zoom, selecionado, onSelect, mapa]);

  return null;
}

export default function MapaRJ({
  geojson,
  porMunicipio,
  oficialPorMunicipio,
  sesPorMunicipio,
  noticiasPorMunicipio = null,
  selecionado,
  versao,
  onSelect,
}: Props) {
  const { idioma, t } = useIdioma();
  const idiomaRef = useRef({ idioma, t });
  idiomaRef.current = { idioma, t };
  const porMunicipioRef = useRef(porMunicipio);
  porMunicipioRef.current = porMunicipio;
  const oficialRef = useRef(oficialPorMunicipio);
  oficialRef.current = oficialPorMunicipio;
  const sesRef = useRef(sesPorMunicipio);
  sesRef.current = sesPorMunicipio;
  const noticiasRef = useRef(noticiasPorMunicipio);
  noticiasRef.current = noticiasPorMunicipio;
  const mapaRef = useRef<MapaLeaflet | null>(null);
  const limitesRef = useRef(new Map<string, LatLngBounds>());
  const [mapaInstancia, setMapaInstancia] = useState<MapaLeaflet | null>(null);
  const [zoom, setZoom] = useState(ZOOM_ESTADO);
  const selecaoAnteriorRef = useRef<string | null>(selecionado);

  const limitesPorCodigo = useMemo(() => {
    const mapa = new Map<string, LatLngBounds>();
    for (const feature of geojson.features) {
      const codigo = feature.properties?.id as string | undefined;
      const caixa = codigo ? limitesDoMunicipio(feature.geometry) : null;
      if (codigo && caixa) mapa.set(codigo, L.latLngBounds(caixa[0], caixa[1]));
    }
    return mapa;
  }, [geojson]);

  // Um ponto por município, ordenado por casos, para o mapa escolher quais nomes
  // escrever conforme o zoom.
  const pontos = useMemo<PontoRotulo[]>(() => {
    const lista: PontoRotulo[] = [];
    for (const feature of geojson.features) {
      const codigo = feature.properties?.id;
      const nome = feature.properties?.name;
      if (!codigo || !nome) continue;
      const centro = centroideDoMunicipio(feature.geometry);
      if (!centro) continue;
      const ses = sesPorMunicipio?.get(codigo);
      const oficial = oficialPorMunicipio.get(codigo);
      const sinal = noticiasPorMunicipio?.get(codigo);
      const base = ses ? ses.confirmados : (oficial?.confirmados ?? 0);
      const casos = base + (sinal?.diferenca ?? 0);
      lista.push({ codigo, nome, lat: centro.lat, lng: centro.lng, casos });
    }
    return lista.sort((a, b) => b.casos - a.casos || a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [geojson, sesPorMunicipio, oficialPorMunicipio, noticiasPorMunicipio]);

  const styleFn = useCallback(
    (feature?: Feature<Geometry>) => {
      const codigo = feature?.properties?.id as string | undefined;
      const agregado = codigo ? porMunicipioRef.current.get(codigo) : undefined;
      const oficial = codigo ? oficialRef.current.get(codigo) : undefined;
      const sesAtivo = sesRef.current !== null;
      const ses = codigo ? sesRef.current?.get(codigo) : undefined;
      const sinal = codigo ? noticiasRef.current?.get(codigo) : undefined;
      // Com a SES-RJ no comando, município ausente da planilha fica sem cor de caso e
      // recebe contorno tracejado — exceto quando a camada de notícias auditadas está ativa
      // e traz sinal confirmado para aquele município.
      const base = ses ? ses.confirmados : (oficial?.confirmados ?? 0);
      const casos = base + (sinal?.diferenca ?? 0);
      const ausente = sesAtivo && !ses && !sinal;
      const ativo = codigo != null && codigo === selecionado;
      // No nível de rua o preenchimento forte esconderia a cidade, então ele vira um tint leve
      // e o contorno do município passa a delimitar a área.
      const nivelDeRua = zoom >= ZOOM_NIVEL_DE_RUA;
      return {
        color: ativo ? '#7a2318' : nivelDeRua ? '#9c9384' : ausente ? '#a99f8b' : '#f7f5f0',
        weight: ativo ? 2.2 : nivelDeRua ? 1.4 : ausente ? 1 : 0.8,
        dashArray: ausente && !nivelDeRua ? '2 3' : undefined,
        fillColor: ausente ? SEM_DADO_SES : corCasos(casos),
        fillOpacity: nivelDeRua ? 0.22 : ausente ? 0.55 : oficial || ses ? 0.92 : 0.6,
      };
    },
    [selecionado, zoom],
  );

  // Aproximar faz parte da seleção: vale tanto para o clique no polígono quanto no
  // rótulo ou na abertura direta de `/municipio/:slug`, então depende da instância do
  // mapa e dos limites calculados a partir do GeoJSON em memória.
  useEffect(() => {
    if (!mapaInstancia || !selecionado) return;
    const limites = limitesPorCodigo.get(selecionado) ?? limitesRef.current.get(selecionado);
    if (!limites) return;
    mapaInstancia.flyToBounds(limites, {
      padding: [28, 28],
      maxZoom: ZOOM_AO_ABRIR_MUNICIPIO,
      duration: 0.9,
    });
  }, [selecionado, mapaInstancia, limitesPorCodigo]);

  const onEachFeature = useCallback(
    (feature: Feature<Geometry>, layer: Layer) => {
      const codigo = feature.properties?.id as string;
      const nome = feature.properties?.name ?? codigo;
      const limites = limitesDe(layer);
      if (limites) limitesRef.current.set(codigo, limites);
      layer.bindTooltip(() => {
        const { idioma, t } = idiomaRef.current;
        const oficial = oficialRef.current.get(codigo);
        const agregado = porMunicipioRef.current.get(codigo);
        const ses = sesRef.current?.get(codigo);
        const sinal = noticiasRef.current?.get(codigo);
        const linhas = [`<b>${nome}</b>`];
        if (sinal) {
          linhas.push(
            `${t('Oficial + Notícias auditadas', 'Official + Audited news')}: <b>${sinal.noticiado.toLocaleString(idioma)}</b> (+${sinal.diferenca.toLocaleString(idioma)}${sinal.fonte ? ` · ${sinal.fonte}` : ''})`,
          );
        }
        if (sesRef.current) {
          linhas.push(
            ses
              ? `SES-RJ: <b>${ses.confirmados.toLocaleString(idioma)}</b> ${ses.confirmados === 1 ? t('confirmado', 'confirmed case') : t('confirmados', 'confirmed cases')} · ${ses.incidencia.toLocaleString(idioma, { maximumFractionDigits: 1 })}${t('/100 mil', '/100,000')}`
              : t('SES-RJ: sem dado municipal na planilha — ausência não é zero', 'SES-RJ: no municipal data in the spreadsheet — missing data does not mean zero cases'),
          );
        }
        if (oficial && (oficial.confirmados > 0 || oficial.notificacoes > 0)) {
          linhas.push(
            `e-SUS Sinan: <b>${oficial.confirmados.toLocaleString(idioma)}</b> ${oficial.confirmados === 1 ? t('confirmado', 'confirmed case') : t('confirmados', 'confirmed cases')} · ${oficial.notificacoes.toLocaleString(idioma)} ${oficial.notificacoes === 1 ? t('notificação', 'notification') : t('notificações', 'notifications')}`,
          );
        }
        if (agregado) {
          linhas.push(
            `${t('Notícias', 'News')}: ${agregado.casos.toLocaleString(idioma)} ${agregado.casos === 1 ? t('caso', 'case') : t('casos', 'cases')} ${t('em', 'in')} ${agregado.registros.toLocaleString(idioma)} ${agregado.registros === 1 ? t('matéria', 'article') : t('matérias', 'articles')}`,
          );
        }
        if (linhas.length === 1) linhas.push(t('sem registros', 'no records'));
        return linhas.join('<br>');
      }, { sticky: true, className: 'tooltip-mapa' });
      layer.on('click', () => onSelect(codigo));
    },
    [onSelect],
  );

  // Voltar ao estado é um controle único, na faixa do topo. Só dispara quando havia
  // município ativo antes, evitando animar no carregamento inicial de `/`.
  useEffect(() => {
    const anterior = selecaoAnteriorRef.current;
    selecaoAnteriorRef.current = selecionado;
    if (selecionado || anterior === null) return;
    mapaInstancia?.flyTo(CENTRO_RJ, ZOOM_ESTADO, { duration: 0.8 });
  }, [selecionado, mapaInstancia]);

  const dados = useMemo(() => geojson, [geojson]);

  return (
    <div className="mapa-container">
      <MapContainer
        center={CENTRO_RJ}
        zoom={ZOOM_ESTADO}
        minZoom={ZOOM_MINIMO}
        maxZoom={ZOOM_MAXIMO}
        scrollWheelZoom
        zoomControl={false}
        className="mapa"
        attributionControl
      >
        <RegistrarMapa
          aoPronto={useCallback((mapa: MapaLeaflet) => {
            mapaRef.current = mapa;
            setMapaInstancia(mapa);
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
        <Rotulos
          pontos={pontos}
          zoom={zoom}
          selecionado={selecionado}
          onSelect={onSelect}
        />
      </MapContainer>

      <div className="legenda">
        <strong>
          {t('Casos confirmados por município', 'Confirmed cases by municipality')} ·{' '}
          {sesPorMunicipio ? 'SES-RJ' : 'e-SUS Sinan'}
          {noticiasPorMunicipio && ` + ${t('Notícias auditadas', 'Audited news')}`}
        </strong>
        {FAIXAS.map((faixa) => (
          <div className="legenda-item" key={faixa.min}>
            <span className="quadrado" style={{ background: faixa.cor }} />
            <span>{faixa.intervalo ? `${faixa.intervalo} ${t('casos', 'cases')}` : t('Sem casos registrados', 'No recorded cases')}</span>
          </div>
        ))}
        {sesPorMunicipio && (
          <div className="legenda-item">
            <span className="quadrado tracejado" style={{ background: SEM_DADO_SES }} />
            <span>
              {noticiasPorMunicipio
                ? t('Sem dado na SES-RJ nem em notícias auditadas', 'No data from SES-RJ or audited news')
                : t('Sem dado municipal na SES-RJ', 'No municipal data from SES-RJ')}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
