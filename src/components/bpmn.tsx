/**
 * Primitivas de BPMN em SVG, só o subconjunto que os diagramas da página de
 * metodologia usam: raias, tarefas, gateways exclusivos, eventos e fluxos
 * ortogonais com ponta de seta. O desenho fica no CSS (styles.css), então a
 * paleta do boletim vale também aqui, e o markup carrega só a topologia.
 *
 * Coordenadas são absolutas, em um viewBox de 1000 de largura. É o que permite
 * ler o layout no código: cada elemento declara onde está, sem cálculo escondido.
 */

import { createContext, useContext, useId } from 'react';

/**
 * Avanço de linha e corpo do texto dentro do viewBox de 1000 unidades.
 *
 * O diagrama nunca renderiza abaixo de 720px de largura, então a escala mínima
 * é 0,72. O corpo de 16,7 unidades (--bpmn-texto em styles.css) dá os 12px do
 * piso tipográfico na tela, e este avanço, 1,25 vez o corpo, mantém a entrelinha
 * na mesma proporção — em 13 unidades o glifo de 12px encostava no da linha de
 * baixo. Mudar um exige mudar o outro.
 */
const AVANCO = 21;

const Marcador = createContext('ponta-fluxo');

interface DiagramaProps {
  altura: number;
  titulo: string;
  descricao: string;
  children: React.ReactNode;
}

export function Diagrama({ altura, titulo, descricao, children }: DiagramaProps) {
  // Um marcador por diagrama: dois SVGs no mesmo documento não podem compartilhar id.
  const marcador = `ponta-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  return (
    <figure className="bpmn">
      <div className="bpmn-rolagem">
        <svg viewBox={`0 0 1000 ${altura}`} role="img" aria-label={descricao}>
          <title>{titulo}</title>
          <defs>
            <marker
              id={marcador}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" className="bpmn-ponta" />
            </marker>
          </defs>
          <Marcador.Provider value={marcador}>{children}</Marcador.Provider>
        </svg>
      </div>
      <figcaption>{titulo}</figcaption>
    </figure>
  );
}

export function Raia({ y, altura, titulo }: { y: number; altura: number; titulo: string }) {
  return (
    <g className="bpmn-raia">
      <rect x={0} y={y} width={1000} height={altura} className="bpmn-raia-fundo" />
      <rect x={0} y={y} width={40} height={altura} className="bpmn-raia-faixa" />
      <text
        x={20}
        y={y + altura / 2}
        className="bpmn-raia-titulo"
        textAnchor="middle"
        transform={`rotate(-90 20 ${y + altura / 2})`}
      >
        {titulo}
      </text>
    </g>
  );
}

export function Tarefa({
  x,
  y,
  w = 136,
  h = 54,
  linhas,
  tipo = 'servico',
}: {
  x: number;
  y: number;
  w?: number;
  h?: number;
  linhas: string[];
  tipo?: 'servico' | 'usuario' | 'regra' | 'dados';
}) {
  const centroY = y + h / 2;
  return (
    <g className={`bpmn-tarefa bpmn-${tipo}`}>
      <rect x={x} y={y} width={w} height={h} rx={8} />
      {linhas.map((linha, i) => (
        <text
          key={i}
          x={x + w / 2}
          y={centroY + (i - (linhas.length - 1) / 2) * AVANCO + 6}
          textAnchor="middle"
        >
          {linha}
        </text>
      ))}
    </g>
  );
}

export function Gateway({
  cx,
  cy,
  rotulo,
  rotuloAbaixo = true,
}: {
  cx: number;
  cy: number;
  rotulo: string;
  rotuloAbaixo?: boolean;
}) {
  const r = 21;
  return (
    <g className="bpmn-gateway">
      <polygon points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`} />
      <text x={cx} y={cy + 4} textAnchor="middle" className="bpmn-gateway-sinal">
        ×
      </text>
      <text
        x={cx}
        y={rotuloAbaixo ? cy + r + 15 : cy - r - 11}
        textAnchor="middle"
        className="bpmn-rotulo"
      >
        {rotulo}
      </text>
    </g>
  );
}

export function Evento({
  cx,
  cy,
  tipo,
  rotulo,
  rotuloAbaixo = true,
}: {
  cx: number;
  cy: number;
  tipo: 'inicio' | 'fim' | 'timer';
  rotulo?: string;
  rotuloAbaixo?: boolean;
}) {
  const r = 17;
  return (
    <g className={`bpmn-evento bpmn-${tipo}`}>
      <circle cx={cx} cy={cy} r={r} />
      {tipo === 'fim' && <circle cx={cx} cy={cy} r={r - 4.5} />}
      {tipo === 'timer' && (
        <g className="bpmn-relogio">
          <circle cx={cx} cy={cy} r={r - 5} />
          <path d={`M ${cx} ${cy - 8} L ${cx} ${cy} L ${cx + 6} ${cy + 2}`} />
        </g>
      )}
      {rotulo && (
        <text
          x={cx}
          y={rotuloAbaixo ? cy + r + 14 : cy - r - 7}
          textAnchor="middle"
          className="bpmn-rotulo"
        >
          {rotulo}
        </text>
      )}
    </g>
  );
}

export function Fluxo({
  pontos,
  tracejado = false,
  rotulo,
  rotuloEm,
}: {
  pontos: [number, number][];
  tracejado?: boolean;
  rotulo?: string;
  /** Coordenada do rótulo, quando a seta precisa de "sim", "não" ou um nome. */
  rotuloEm?: [number, number];
}) {
  const marcador = useContext(Marcador);
  const d = pontos.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0]} ${p[1]}`).join(' ');
  return (
    <g className="bpmn-fluxo">
      <path
        d={d}
        markerEnd={`url(#${marcador})`}
        className={tracejado ? 'bpmn-linha-tracejada' : undefined}
      />
      {rotulo && rotuloEm && (
        <text x={rotuloEm[0]} y={rotuloEm[1]} textAnchor="middle" className="bpmn-rotulo">
          {rotulo}
        </text>
      )}
    </g>
  );
}

export function Nota({ x, y, linhas }: { x: number; y: number; linhas: string[] }) {
  return (
    <g className="bpmn-nota">
      <path d={`M ${x} ${y - AVANCO * 0.75} h -14 v ${(linhas.length - 1) * AVANCO + AVANCO * 1.15} h 14`} />
      {linhas.map((linha, i) => (
        <text key={i} x={x} y={y + i * AVANCO}>
          {linha}
        </text>
      ))}
    </g>
  );
}
