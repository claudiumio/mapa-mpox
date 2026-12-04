import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './Layout';
import { ProvedorIdioma, useIdioma } from './idioma';
import Noticias from './paginas/Noticias';
import PainelRJ from './paginas/PainelRJ';
import Metodologia from './paginas/Metodologia';
import Prevencao from './paginas/Prevencao';
import Privacidade from './paginas/Privacidade';
import Termos from './paginas/Termos';
import { ProvedorPainel, usePainelStore } from './store';

function PaginaNaoEncontrada() {
  const { t } = useIdioma();
  return (
    <div className="pagina">
      <section className="card">
        <h1>{t('Página não encontrada', 'Page not found')}</h1>
        <p className="nota">
          {t(
            'Este endereço não corresponde a nenhuma página do painel.',
            'This address does not match any page of the dashboard.',
          )}
        </p>
        <div style={{ marginTop: 14 }}>
          <Link to="/" className="faixa-foco-voltar">
            {t('Voltar ao painel do estado', 'Back to state dashboard')}
          </Link>
        </div>
      </section>
    </div>
  );
}

function Conteudo() {
  const { painel, geojson, erro, carregando, municipioFoco, rotaMunicipio, selecionar } = usePainelStore();

  return (
    <Routes>
      <Route element={<Layout painel={painel} />}>
        <Route
          element={
            <PainelRJ
              painel={painel}
              geojson={geojson}
              erro={erro}
              carregando={carregando}
              municipioFoco={municipioFoco}
              rotaMunicipio={rotaMunicipio}
              selecionar={selecionar}
            />
          }
        >
          <Route index element={null} />
          <Route path="/municipio/:slug" element={null} />
          <Route path="/municipio/*" element={null} />
        </Route>
        <Route path="/municipio" element={<Navigate to="/" replace />} />
        <Route
          path="/noticias"
          element={<Noticias painel={painel} carregando={carregando} erro={erro} />}
        />
        <Route path="/prevencao" element={<Prevencao />} />
        <Route path="/metodologia" element={<Metodologia />} />
        <Route path="/termos" element={<Termos />} />
        <Route path="/privacidade" element={<Privacidade />} />
        <Route path="*" element={<PaginaNaoEncontrada />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ProvedorIdioma>
        <ProvedorPainel>
          <Conteudo />
        </ProvedorPainel>
      </ProvedorIdioma>
    </BrowserRouter>
  );
}
