import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { desdeQuando } from './format';
import { useIdioma } from './idioma';
import { useMetaRota } from './seo';
import type { Painel } from './types';

interface Props {
  painel: Painel | null;
}

/**
 * Casca do site: cabeçalho com navegação, conteúdo da rota e rodapé institucional.
 * A navegação fica no topo porque o painel e as notícias são duas leituras do
 * mesmo dado, não seções de uma página longa.
 */
export default function Layout({ painel }: Props) {
  const { idioma, definirIdioma, t } = useIdioma();
  const { pathname } = useLocation();
  useMetaRota(painel);

  return (
    <div className="app">
      <header className="site-topo">
        <NavLink to="/" className="site-marca" aria-label={t('Aegle Labs — início', 'Aegle Labs — home')}>
          {/* O horizontal em PNG é RGB sem alfa e aparece como caixa branca no papel.
              Enquanto não houver versão transparente, o símbolo em SVG (que já é)
              carrega a marca e o nome entra em texto. */}
          <img src="/brand/logo-mark.svg" alt="" width={26} height={26} aria-hidden="true" />
          <span className="site-marca-nome">
            Aegle<span>Labs</span>
          </span>
        </NavLink>

        <nav className="site-nav" aria-label={t('Seções do painel', 'Dashboard sections')}>
          <NavLink
            to="/"
            end
            className={({ isActive }) => (isActive || pathname.startsWith('/municipio/') ? 'ativo' : undefined)}
          >
            {t('Painel', 'Dashboard')}
          </NavLink>
          <NavLink
            to="/noticias"
            className={({ isActive }) => (isActive ? 'ativo' : undefined)}
          >
            <span>
              {t('Notícias', 'News')}<span className="nav-extra">{t(' e boletins', ' and bulletins')}</span>
            </span>
          </NavLink>
          <NavLink
            to="/prevencao"
            className={({ isActive }) => (isActive ? 'ativo' : undefined)}
          >
            {t('Prevenção', 'Prevention')}
          </NavLink>
          <NavLink
            to="/metodologia"
            className={({ isActive }) => (isActive ? 'ativo' : undefined)}
          >
            {t('Metodologia', 'Methodology')}
          </NavLink>
        </nav>

        <a
          className="site-apoie"
          href="https://aeglelabs.dev/#apoiar"
          target="_blank"
          rel="noopener"
          aria-label={t('Apoie o projeto, no site da Aegle Labs', 'Support the project on the Aegle Labs site')}
        >
          {t('Apoie', 'Support')}
        </a>

        <div className="pill-status" title={t('Última atualização dos dados', 'Last data update')}>
          <span className="ponto" />
          <span>
            {painel
              ? `${t('atualizado', 'updated')} ${desdeQuando(painel.geradoEm, idioma)}`
              : t('conectando…', 'connecting…')}
          </span>
        </div>

        <select
          className="site-idioma"
          aria-label={t('Idioma', 'Language')}
          value={idioma}
          onChange={(event) => definirIdioma(event.target.value === 'en' ? 'en' : 'pt-BR')}
        >
          <option value="pt-BR" lang="pt-BR">Português</option>
          <option value="en" lang="en">English</option>
        </select>
      </header>

      <main>
        <Outlet />
      </main>

      <footer className="rodape">
        <div className="rodape-texto">
          <p>
            {t('Iniciativa da', 'An initiative by')} <strong>Aegle Labs</strong>{t(
              ', dedicada a estudar e desenvolver aplicações de inteligência artificial e aprendizado de máquina para a transformação tecnológica no Brasil.',
              ', which researches and develops artificial intelligence and machine learning applications to advance technology in Brazil.',
            )}
          </p>
          <p className="rodape-nota">
            {t(
              'Dados oficiais do e-SUS Sinan (Ministério da Saúde) e coleta automática de notícias e boletins. Nenhum número é digitado à mão. As notícias podem repetir totais já divulgados e são apresentadas como resumo, com link para a fonte.',
              'Official data from e-SUS Sinan (Brazilian Ministry of Health) and automated collection of news and bulletins. No figures are entered manually. News items may repeat previously published totals and are shown as summaries with links to the sources.',
            )}
          </p>
        </div>
        <p className="rodape-legal">
          <span>65.288.633 CLAUDIO DE OLIVEIRA ROCHA JUNIOR</span>
          <span>CNPJ 65.288.633/0001-92</span>
          <a href="mailto:claudioorjunior@gmail.com">claudioorjunior@gmail.com</a>
          <span className="rodape-legal-docs">
            <NavLink to="/termos">{t('Termos de uso', 'Terms of use')}</NavLink>
            <NavLink to="/privacidade">{t('Política de privacidade', 'Privacy policy')}</NavLink>
          </span>
          <a
            href="https://aeglelabs.dev/#apoiar"
            target="_blank"
            rel="noopener"
            aria-label={t('Apoie o projeto, no site da Aegle Labs', 'Support the project on the Aegle Labs site')}
          >
            {t('Apoie', 'Support')}
          </a>
        </p>
        <div className="creditos">
          <span>{t('Malha municipal: IBGE · Mapa base: OpenStreetMap', 'Municipal boundaries: IBGE · Base map: OpenStreetMap')}</span>
          <span className="desenvolvido">
            <a
              href="https://instagram.com/claudioorjunior"
              target="_blank"
              rel="noopener"
              aria-label={t('@claudioorjunior no Instagram', '@claudioorjunior on Instagram')}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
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
              aria-label={t('@claudioorjunior no X', '@claudioorjunior on X')}
            >
              <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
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
