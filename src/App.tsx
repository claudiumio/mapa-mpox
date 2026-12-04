import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './Layout';
import { ProvedorIdioma } from './idioma';
import Noticias from './paginas/Noticias';
import PainelRJ from './paginas/PainelRJ';
import Metodologia from './paginas/Metodologia';
import Prevencao from './paginas/Prevencao';
import Privacidade from './paginas/Privacidade';
import Termos from './paginas/Termos';
import { ProvedorPainel, usePainelStore } from './store';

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
