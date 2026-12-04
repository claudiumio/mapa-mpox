type Anel = [number, number][];

export interface PontoRotulo {
  codigo: string;
  nome: string;
  lat: number;
  lng: number;
  casos: number;
}

/**
 * Extrai os anéis de um Polygon ou MultiPolygon do GeoJSON.
 *
 * No GeoJSON do IBGE deste projeto, municípios litorâneos como o Rio de Janeiro,
 * Angra dos Reis, Itaguaí, Macaé, Mangaratiba e Paraty vêm como um único `Polygon`
 * com vários anéis: ilhas e continente aparecem lado a lado, e o primeiro anel pode
 * ser uma ilha minúscula. Por isso todos os anéis entram. Num polígono comum, os
 * furos ficam dentro do anel externo e não mudam a caixa envolvente; o centróide
 * usa o anel de maior área.
 */
function aneisExternos(geometria: unknown): Anel[] {
  const g = geometria as { type?: string; coordinates?: unknown };
  if (!g?.coordinates) return [];
  if (g.type === 'Polygon') {
    const aneis = g.coordinates as Anel[];
    return aneis.filter((a): a is Anel => Array.isArray(a) && a.length > 0);
  }
  if (g.type === 'MultiPolygon') {
    const poligonos = g.coordinates as Anel[][];
    return poligonos.map((p) => p[0]).filter((a): a is Anel => Array.isArray(a) && a.length > 0);
  }
  return [];
}

/** Área com sinal, pela fórmula do laço. Serve para achar o anel dominante. */
function area(anel: Anel): number {
  let soma = 0;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    soma += anel[j][0] * anel[i][1] - anel[i][0] * anel[j][1];
  }
  return soma / 2;
}

/**
 * Centróide pela fórmula de área. Cai para a média dos vértices quando a área é
 * praticamente nula, o que acontece em anéis degenerados.
 */
function centroideDoAnel(anel: Anel): [number, number] {
  const a = area(anel);
  if (Math.abs(a) < 1e-9) {
    const soma = anel.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0]);
    return [soma[0] / anel.length, soma[1] / anel.length];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const fator = anel[j][0] * anel[i][1] - anel[i][0] * anel[j][1];
    cx += (anel[j][0] + anel[i][0]) * fator;
    cy += (anel[j][1] + anel[i][1]) * fator;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

/** Teste ponto em polígono por contagem de cruzamentos. */
function dentro(anel: Anel, lng: number, lat: number): boolean {
  let dentroDoAnel = false;
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i];
    const [xj, yj] = anel[j];
    const cruza = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (cruza) dentroDoAnel = !dentroDoAnel;
  }
  return dentroDoAnel;
}

/**
 * Ponto onde o rótulo do município fica legível. O centróide de um município
 * litorâneo pode cair na água, então o resultado é validado contra o próprio
 * anel e, quando necessário, corrigido em direção ao interior.
 */
/**
 * Ponto mais "interior" do polígono, aproximando o maior círculo inscrito por uma
 * grade. O centroide puro cai na Baía de Guanabara em municípios litorâneos, porque
 * o polígono do IBGE inclui a água; aqui a distância à borda vence a média.
 */
function centroideVisual(anel: Anel): [number, number] {
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of anel) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  // Amostrar a cada dois vértices basta para medir distância à borda.
  const borda: Anel = [];
  for (let i = 0; i < anel.length; i += 2) borda.push(anel[i]);

  const passos = 16;
  let melhor: [number, number] = [centroideDoAnel(anel)[0], centroideDoAnel(anel)[1]];
  let melhorFolga = -1;

  for (let i = 1; i < passos; i++) {
    for (let j = 1; j < passos; j++) {
      const lng = minLng + ((maxLng - minLng) * i) / passos;
      const lat = minLat + ((maxLat - minLat) * j) / passos;
      if (!dentro(anel, lng, lat)) continue;

      let folga = Infinity;
      for (const [bx, by] of borda) {
        const d = (bx - lng) * (bx - lng) + (by - lat) * (by - lat);
        if (d < folga) folga = d;
      }
      if (folga > melhorFolga) {
        melhorFolga = folga;
        melhor = [lng, lat];
      }
    }
  }

  return melhor;
}

export function centroideDoMunicipio(geometria: unknown): { lat: number; lng: number } | null {
  const aneis = aneisExternos(geometria);
  if (aneis.length === 0) return null;
  const principal = aneis.reduce((maior, atual) =>
    Math.abs(area(atual)) > Math.abs(area(maior)) ? atual : maior,
  );
  const [lng, lat] = centroideVisual(principal);
  return { lat, lng };
}

/** Confere se um ponto cai dentro do anel de maior área da geometria (útil para validar rótulos). */
export function pontoNoAnelDominante(
  geometria: unknown,
  ponto: { lat: number; lng: number },
): boolean {
  const aneis = aneisExternos(geometria);
  if (aneis.length === 0) return false;
  const principal = aneis.reduce((maior, atual) =>
    Math.abs(area(atual)) > Math.abs(area(maior)) ? atual : maior,
  );
  return dentro(principal, ponto.lng, ponto.lat);
}

/** Caixa envolvente [[sul, oeste], [norte, leste]] para aproximação direta sem depender do ciclo do Leaflet. */
export function limitesDoMunicipio(geometria: unknown): [[number, number], [number, number]] | null {
  const aneis = aneisExternos(geometria);
  if (aneis.length === 0) return null;

  let minLat = Infinity;
  let minLng = Infinity;
  let maxLat = -Infinity;
  let maxLng = -Infinity;

  for (const anel of aneis) {
    for (const [lng, lat] of anel) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  }

  if (!Number.isFinite(minLat)) return null;
  return [
    [minLat, minLng],
    [maxLat, maxLng],
  ];
}
