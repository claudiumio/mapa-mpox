import type { Painel } from '../types';
import { useIdioma } from '../idioma';
import { MUNICIPIO_POR_CODIGO } from '../municipios';

/**
 * Quem são os casos: distribuição por sexo e faixa etária.
 *
 * É SEMPRE dado oficial (e-SUS Sinan), do mesmo recorte de ano e município do resto
 * do painel. Notícia não traz sexo nem idade, e forçar a camada de notícias nesse
 * recorte criaria números que não fecham com os cartões — por isso a camada de
 * notícias fica de fora daqui, e o bloco declara a origem no título.
 *
 * Segue a prática da OPAS, que apresenta todo perfil de país com sexo, idade e
 * hospitalização: barras com contagem e percentual sobre os confirmados do recorte.
 */
function Barra({ rotulo, casos, total }: { rotulo: string; casos: number; total: number }) {
  const { idioma } = useIdioma();
  const pct = total > 0 ? (casos / total) * 100 : 0;
  const largura = total > 0 ? `${Math.max(2, Math.round(pct))}%` : '0%';
  return (
    <div className="perfil-linha">
      <span className="perfil-rotulo">{rotulo}</span>
      <span className="perfil-barra" aria-hidden="true">
        <span className="perfil-preenchida" style={{ width: largura }} />
      </span>
      <span className="perfil-valor">
        {casos.toLocaleString(idioma)}
        <small>
          {' '}
          {pct.toLocaleString(idioma, { maximumFractionDigits: 1 })}%
        </small>
      </span>
    </div>
  );
}

export default function Perfil({ painel }: { painel: Painel | null }) {
  const { t } = useIdioma();
  const perfil = painel?.oficial?.perfil;
  if (!perfil) return null;

  const totalSexo = perfil.porSexo.reduce((s, l) => s + l.casos, 0);
  const totalFaixa = perfil.porFaixa.reduce((s, l) => s + l.casos, 0);
  if (totalSexo === 0 && totalFaixa === 0) return null;

  const onde = painel?.municipioFoco
    ? (MUNICIPIO_POR_CODIGO.get(painel.municipioFoco)?.nome ??
      painel.oficial?.porMunicipio.find((m) => m.codigo === painel.municipioFoco)?.nome ??
      '')
    : t('no RJ', 'in RJ');
  const ano = painel?.ano;
  const recorte = `${onde ? ` ${onde}` : ''}${ano ? t(` em ${ano}`, ` in ${ano}`) : t(' desde 2022', ' since 2022')}`;
  const semInformacao = t('Sem informação', 'Not reported');
  const rotuloSexo: Record<string, string> = { M: t('Masculino', 'Male'), F: t('Feminino', 'Female'), NI: semInformacao };

  return (
    <section className="card perfil">
      <div className="card-cabecalho">
        <h2>{t('Quem são os casos', 'Case demographics')}</h2>
        <span className="dica">e-SUS Sinan · {t('casos confirmados', 'confirmed cases')}{recorte}</span>
      </div>
      <div className="perfil-grupos">
        {perfil.porSexo.length > 0 && (
          <div>
            <h3>{t('Por sexo', 'By sex')}</h3>
            {perfil.porSexo.map((l) => (
              <Barra
                key={l.grupo}
                rotulo={rotuloSexo[l.grupo] ?? l.grupo}
                casos={l.casos}
                total={totalSexo}
              />
            ))}
          </div>
        )}
        {perfil.porFaixa.length > 0 && (
          <div>
            <h3>{t('Por idade', 'By age')}</h3>
            {perfil.porFaixa.map((l) => (
              <Barra
                key={l.grupo}
                rotulo={l.grupo === 'NI' ? semInformacao : t(`${l.grupo} anos`, `${l.grupo} years`)}
                casos={l.casos}
                total={totalFaixa}
              />
            ))}
          </div>
        )}
      </div>
      <p className="nota">
        {t(
          'Sexo e idade existem só no registro oficial, então este bloco não inclui a camada de notícias — por isso o total aqui é o do Sinan, não o do cartão de confirmados.',
          'Sex and age are only available in the official records, so this section excludes news reports. The total here comes from Sinan, not the confirmed cases card.',
        )}
      </p>
    </section>
  );
}
