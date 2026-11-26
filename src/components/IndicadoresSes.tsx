import type { IndicadorSesRj, PublicacaoSesRj } from '../ses-rj';
import { URL_SES_RJ } from '../ses-rj';
import { formatarData } from '../format';
import { useIdioma } from '../idioma';
import { ROTULO_INDICADOR, piramideDasLinhas, recorteDoIndicador, unidadeDoIndicador } from '../ses';

const ROTULO_EN: Record<IndicadorSesRj['id'], string> = {
  faixaEtaria: 'Age group',
  racaCor: 'Race / skin color',
  orientacaoSexual: 'Sexual orientation',
  sintomas: 'Symptoms',
  clados: 'Clades',
};

const CATEGORIA_EN = new Map([
  ['Masculino', 'Male'], ['Feminino', 'Female'],
  ['Ignorado', 'Unknown'], ['Sem informação', 'Not reported'],
  ['Branca', 'White'], ['Preta', 'Black'], ['Parda', 'Brown'],
  ['Amarela', 'Asian'], ['Indígena', 'Indigenous'],
  ['Heterossexual', 'Heterosexual'], ['Homossexual', 'Homosexual'],
  ['Bissexual', 'Bisexual'], ['Outra', 'Other'], ['Outros', 'Other'],
  ['Febre', 'Fever'], ['Dor de cabeça', 'Headache'], ['Cefaleia', 'Headache'],
  ['Erupção cutânea', 'Rash'], ['Lesões cutâneas', 'Skin lesions'],
  ['Dor muscular', 'Muscle pain'], ['Mialgia', 'Muscle pain'],
  ['Linfadenopatia', 'Swollen lymph nodes'], ['Calafrios', 'Chills'],
]);

function categoria(rotulo: string, idioma: string): string {
  if (idioma !== 'en') return rotulo;
  return rotulo.split(' · ').map((parte) =>
    CATEGORIA_EN.get(parte) ?? parte.replace(/\banos?\b/g, 'years'),
  ).join(' · ');
}

/** Comparação lado a lado das duas séries de um indicador, com a faixa no meio. */
function Piramide({
  indicador,
  piramide,
}: {
  indicador: IndicadorSesRj;
  piramide: NonNullable<ReturnType<typeof piramideDasLinhas>>;
}) {
  const { idioma, t } = useIdioma();
  const rotulo = t(ROTULO_INDICADOR[indicador.id], ROTULO_EN[indicador.id]);
  const esquerda = categoria(piramide.series[0], idioma);
  const direita = categoria(piramide.series[1], idioma);
  const unidade = indicador.unidade === 'percentual' ? '%' : 'casos';
  const teto = Math.max(1, ...indicador.linhas.map((l) => l.valor));

  const valor = (n: number) =>
    indicador.unidade === 'percentual'
      ? n.toLocaleString(idioma, { maximumFractionDigits: 1 })
      : n.toLocaleString(idioma);

  // O valor fica na borda de fora e a barra encostada no eixo, nos dois lados: é o
  // que faz a pirâmide ficar espelhada. Com o valor sempre antes da barra, o lado
  // direito começava uma largura de valor mais longe do centro que o esquerdo.
  const lado = (n: number | null, sentido: 'esquerda' | 'direita') => {
    const barra = (
      <span className="ses-barra" aria-hidden="true">
        {n !== null && <span style={{ width: `${Math.max(1.5, (n / teto) * 100)}%` }} />}
      </span>
    );
    const texto = (
      <span className="ses-valor">
        {n === null ? '—' : valor(n)}
        {n !== null && unidade === '%' && <small>%</small>}
      </span>
    );
    return (
      <span className={`ses-lado ${sentido}`}>
        {sentido === 'esquerda' ? texto : barra}
        {sentido === 'esquerda' ? barra : texto}
      </span>
    );
  };

  return (
    <>
      <div className="ses-piramide-eixo" aria-hidden="true">
        <span>{esquerda}</span>
        <span>{direita}</span>
      </div>
      <ul
        className="ses-linhas ses-piramide"
        aria-label={t(`${rotulo}: valores de ${esquerda} à esquerda e de ${direita} à direita`, `${rotulo}: ${esquerda} values on the left and ${direita} values on the right`)}
      >
        {piramide.faixas.map((faixa) => (
          <li key={faixa.rotulo}>
            {lado(faixa.valores[0], 'esquerda')}
            <span className="ses-rotulo">{categoria(faixa.rotulo, idioma)}</span>
            {lado(faixa.valores[1], 'direita')}
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * Grupos que a SES-RJ publica e o Sinan não expõe no mesmo recorte: faixa etária,
 * raça/cor, orientação sexual, sintomas e clados. O painel reproduz o boletim, sem
 * recalcular, e marca cada grupo que é um widget estático da fonte — esse não
 * acompanha o filtro de ano, e dizer "2026" nele seria inventar recorte.
 */
function Grupo({ indicador, ano }: { indicador: IndicadorSesRj; ano: number }) {
  const { idioma, t } = useIdioma();
  const unidade = indicador.unidade === 'percentual' ? '%' : 'casos';
  const teto =
    indicador.unidade === 'percentual'
      ? 100
      : Math.max(1, ...indicador.linhas.map((l) => l.valor));
  const recorte = t(recorteDoIndicador(indicador, ano), indicador.recorte === 'fonte' ? 'source-defined period' : String(ano));
  const piramide = piramideDasLinhas(indicador.linhas);

  const valor = (n: number) =>
    indicador.unidade === 'percentual'
      ? n.toLocaleString(idioma, { maximumFractionDigits: 1 })
      : n.toLocaleString(idioma);

  return (
    <div className="ses-grupo">
      <h3>
        <span className="ses-grupo-nome">{t(ROTULO_INDICADOR[indicador.id], ROTULO_EN[indicador.id])}</span>
        <span className="ses-grupo-meta">
          <span className={indicador.recorte === 'fonte' ? 'estatico' : undefined}>{recorte}</span>
          {' · '}
          {t(unidadeDoIndicador(indicador), indicador.unidade === 'casos' ? 'cases' : indicador.id === 'faixaEtaria' ? '% within each sex' : '% of cases')}
        </span>
      </h3>
      {piramide ? (
        <Piramide indicador={indicador} piramide={piramide} />
      ) : (
        <ul className="ses-linhas">
          {indicador.linhas.map((linha) => (
            <li key={linha.grupo}>
              <span className="ses-rotulo">{categoria(linha.grupo, idioma)}</span>
              <span className="ses-barra" aria-hidden="true">
                <span style={{ width: `${Math.max(1.5, (linha.valor / teto) * 100)}%` }} />
              </span>
              <span className="ses-valor">
                {valor(linha.valor)}
                {unidade === '%' && <small>%</small>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function IndicadoresSes({ publicacao }: { publicacao: PublicacaoSesRj }) {
  const { idioma, t } = useIdioma();
  if (publicacao.indicadores.length === 0) return null;

  return (
    <section className="card indicadores-ses">
      <div className="card-cabecalho">
        <h2>{t('Perfil dos casos na publicação estadual', 'Case profile in the state publication')}</h2>
        <span className="dica">
          SES-RJ ·{' '}
          <a href={URL_SES_RJ} target="_blank" rel="noopener">
            cisshiny.saude.rj.gov.br/mpox
          </a>{' '}
          · {formatarData(publicacao.atualizadoEm, idioma)}
        </span>
      </div>
      <div className="ses-grupos">
        {publicacao.indicadores.map((indicador) => (
          <Grupo key={indicador.id} indicador={indicador} ano={publicacao.ano} />
        ))}
      </div>
      <p className="nota">
        {t('Valores como publicados pela SES-RJ, sem recálculo. Grupo marcado', 'Values are shown as published by SES-RJ, without recalculation. A group marked')}{' '}
        <strong>{t('recorte da fonte', 'source-defined period')}</strong>{' '}
        {t(
          `é um painel estático do boletim, que não acompanha o filtro de ano do site; os demais são do ano ${publicacao.ano}. Percentuais usam o denominador da própria fonte. Na faixa etária cada lado soma 100% dentro do seu sexo, então o comprimento de um lado não se compara ao do outro.`,
          `is a static chart from the bulletin and does not follow the site's year filter; the other groups show data for ${publicacao.ano}. Percentages use the source's own denominators. In the age chart, each side adds up to 100% within its sex, so bar lengths should not be compared across sides.`,
        )}
      </p>
    </section>
  );
}
