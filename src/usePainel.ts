import { useCallback, useEffect, useRef, useState } from 'react';
import { getJSON } from './api';
import type { ColecaoGeo, Painel } from './types';

const INTERVALO_ATUALIZACAO_MS = 180000;

interface Resultado {
  painel: Painel | null;
  geojson: ColecaoGeo | null;
  erro: string | null;
  carregando: boolean;
  recarregar: () => void;
}

/**
 * Busca o painel e a malha municipal, mantendo a atualização automática.
 * O filtro por município é resolvido no servidor: quem chama recebe o painel já
 * recortado, em vez de esconder linhas no cliente.
 */
export function usePainel(municipioFoco: string | null): Resultado {
  const [painel, setPainel] = useState<Painel | null>(null);
  const [geojson, setGeojson] = useState<ColecaoGeo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);

  const buscar = useCallback(async () => {
    try {
      const sufixo = municipioFoco ? `?municipio=${municipioFoco}` : '';
      const dados = await getJSON<Painel>(`/api/painel${sufixo}`);
      setPainel(dados);
      setErro(null);
    } catch {
      setErro('Não foi possível falar com a API do painel. Tentando de novo em instantes.');
    } finally {
      setCarregando(false);
    }
  }, [municipioFoco]);

  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;

  useEffect(() => {
    setCarregando(true);
    buscar();
  }, [buscar]);

  useEffect(() => {
    getJSON<ColecaoGeo>('/rj-municipios.geojson')
      .then(setGeojson)
      .catch(() => setGeojson(null));

    const timer = window.setInterval(() => buscarRef.current(), INTERVALO_ATUALIZACAO_MS);
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') buscarRef.current();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, []);

  return { painel, geojson, erro, carregando, recarregar: buscar };
}
