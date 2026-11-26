import { usePainelStore } from '../store';
import { useIdioma } from '../idioma';

/**
 * Filtro por ano epidemiológico.
 *
 * O painel acumula desde 2022, e o destaque sem recorte dava a impressão de que os
 * 2.061 casos eram a situação atual — 2026 tem 112, ou 5,4% do total. O filtro vale
 * para cartões, indicadores, mapa, ranking e gráfico, porque todos leem o mesmo
 * `oficial` recortado no servidor.
 *
 * "Tudo" mostra o acumulado histórico, que é contexto, não situação corrente.
 */
export default function SeletorAno() {
  const { painel, ano, escolherAno, carregando } = usePainelStore();
  const { t } = useIdioma();
  const anos = painel?.anos ?? [];

  if (anos.length === 0) return null;

  return (
    <div
      className="serie-janela seletor-ano"
      role="group"
      aria-label={t('Ano epidemiológico', 'Epidemiological year')}
    >
      {anos.map((a) => (
        <button
          key={a}
          type="button"
          onClick={() => escolherAno(a)}
          aria-pressed={ano === a}
          disabled={carregando && ano !== a}
        >
          {a}
        </button>
      ))}
      <button type="button" onClick={() => escolherAno(null)} aria-pressed={ano === null}>
        {t('Tudo', 'All')}
      </button>
    </div>
  );
}
