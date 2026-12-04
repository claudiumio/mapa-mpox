import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { caminhoMunicipio, resolverRotaMunicipio, type RotaMunicipio } from './municipios';
import { usePainel } from './usePainel';
import type { ColecaoGeo, Painel } from './types';

interface EstadoPainel {
  painel: Painel | null;
  geojson: ColecaoGeo | null;
  erro: string | null;
  carregando: boolean;
  /** Município que recorta o painel; null = estado inteiro. */
  municipioFoco: string | null;
  rotaMunicipio: RotaMunicipio;
  selecionar: (codigo: string | null) => void;
  /** Ano epidemiológico; null = acumulado desde 2022. */
  ano: number | null;
  escolherAno: (ano: number | null) => void;
  recarregar: () => void;
}

const Contexto = createContext<EstadoPainel | null>(null);

/**
 * Fonte única do painel para o site inteiro: o cabeçalho mostra a hora da
 * atualização e as páginas leem os mesmos dados, sem cada uma buscar por conta
 * própria. O recorte por município vem da rota `/municipio/:slug`, então sair
 * dela para notícias ou prevenção devolve o estado inteiro automaticamente.
 */
export function ProvedorPainel({ children }: { children: ReactNode }) {
  // Padrão: ano corrente. O painel mostra a situação atual; o histórico é opt-in.
  const [ano, setAno] = useState<number | null>(new Date().getFullYear());
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  const rotaMunicipio = useMemo(() => resolverRotaMunicipio(pathname), [pathname]);
  const municipioFoco = rotaMunicipio.tipo === 'municipio' ? rotaMunicipio.municipio.codigo : null;
  const { painel, geojson, erro, carregando, recarregar } = usePainel(municipioFoco, ano);

  // Slug antigo ou com acento e caixa diferentes: segue para o endereço atual sem empilhar histórico.
  useEffect(() => {
    if (rotaMunicipio.tipo === 'redirecionar') navigate(rotaMunicipio.destino, { replace: true });
  }, [rotaMunicipio, navigate]);

  useEffect(() => {
    if (pathname !== '/') return;
    const codigo = new URLSearchParams(search).get('municipio');
    const destino = codigo ? caminhoMunicipio(codigo) : null;
    if (destino) navigate(destino, { replace: true });
  }, [pathname, search, navigate]);

  const selecionar = useCallback(
    (codigo: string | null) => {
      if (codigo === null) {
        if (pathname !== '/') navigate('/');
        return;
      }
      const destino = caminhoMunicipio(codigo);
      if (destino && codigo !== municipioFoco) {
        navigate(destino);
      }
    },
    [municipioFoco, navigate, pathname],
  );

  const valor = useMemo<EstadoPainel>(
    () => ({
      painel,
      geojson,
      erro,
      carregando,
      municipioFoco,
      rotaMunicipio,
      selecionar,
      ano,
      escolherAno: setAno,
      recarregar,
    }),
    [painel, geojson, erro, carregando, municipioFoco, rotaMunicipio, selecionar, ano, recarregar],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function usePainelStore(): EstadoPainel {
  const valor = useContext(Contexto);
  if (!valor) throw new Error('usePainelStore precisa estar dentro de ProvedorPainel');
  return valor;
}
