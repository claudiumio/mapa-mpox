import { NavLink, Outlet } from 'react-router-dom';
import { desdeQuando } from './format';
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
  useMetaRota();

  return (
    <div className="app">
      <header className="site-topo">
        <NavLink to="/" className="site-marca" aria-label="Aegle Labs — início">
          {/* O horizontal em PNG é RGB sem alfa e aparece como caixa branca no papel.
              Enquanto não houver versão transparente, o símbolo em SVG (que já é)
              carrega a marca e o nome entra em texto. */}
          <img src="/brand/logo-mark.svg" alt="" width={26} height={26} aria-hidden="true" />
          <span className="site-marca-nome">
            Aegle<span>Labs</span>
          </span>
        </NavLink>

        <nav className="site-nav" aria-label="Seções do painel">
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'ativo' : undefined)}>
            Painel
          </NavLink>
          <NavLink
            to="/noticias"
            className={({ isActive }) => (isActive ? 'ativo' : undefined)}
          >
            <span>
              Notícias<span className="nav-extra"> e boletins</span>
            </span>
          </NavLink>
          <NavLink
            to="/prevencao"
            className={({ isActive }) => (isActive ? 'ativo' : undefined)}
          >
            Prevenção
          </NavLink>
          <NavLink
            to="/metodologia"
            className={({ isActive }) => (isActive ? 'ativo' : undefined)}
          >
            Metodologia
          </NavLink>
        </nav>

        <div className="pill-status" title="Última atualização dos dados">
          <span className="ponto" />
          <span>
            {painel
              ? `atualizado ${desdeQuando(painel.geradoEm)}`
              : 'conectando…'}
          </span>
        </div>
      </header>

      <main>
        <Outlet />
      </main>

      <footer className="rodape">
        <div className="rodape-texto">
          <p>
            Iniciativa da <strong>Aegle Labs</strong>, dedicada a estudar e desenvolver aplicações de
            inteligência artificial e aprendizado de máquina para a transformação tecnológica no
            Brasil.
          </p>
          <p className="rodape-nota">
            Dados oficiais do e-SUS Sinan (Ministério da Saúde) e coleta automática de notícias e
            boletins. Nenhum número é digitado à mão. As notícias podem repetir totais já
            divulgados e são apresentadas como resumo, com link para a fonte.
          </p>
        </div>
        <div className="creditos">
          <span>Malha municipal: IBGE · Mapa base: OpenStreetMap</span>
          <span className="desenvolvido">
            <a
              href="https://instagram.com/claudioorjunior"
              target="_blank"
              rel="noopener"
              aria-label="@claudioorjunior no Instagram"
              title="@claudioorjunior no Instagram"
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
              aria-label="@claudioorjunior no X"
              title="@claudioorjunior no X"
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
