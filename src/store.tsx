import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { usePainel } from './usePainel';
import type { ColecaoGeo, Painel } from './types';

interface EstadoPainel {
  painel: Painel | null;
  geojson: ColecaoGeo | null;
  erro: string | null;
  carregando: boolean;
  /** Município que recorta o painel; null = estado inteiro. */
  municipioFoco: string | null;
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
 * própria. O recorte por município vale na página do painel e é limpo ao navegar,
 * para a página de notícias sempre listar o estado inteiro.
 */
export function ProvedorPainel({ children }: { children: ReactNode }) {
  const [municipioFoco, setMunicipioFoco] = useState<string | null>(null);
  // Padrão: ano corrente. O painel mostra a situação atual; o histórico é opt-in.
  const [ano, setAno] = useState<number | null>(new Date().getFullYear());
  const { pathname } = useLocation();
  const { painel, geojson, erro, carregando, recarregar } = usePainel(municipioFoco, ano);

  useEffect(() => {
    if (pathname !== '/') setMunicipioFoco(null);
  }, [pathname]);

  const valor = useMemo<EstadoPainel>(
    () => ({
      painel,
      geojson,
      erro,
      carregando,
      municipioFoco,
      selecionar: setMunicipioFoco,
      ano,
      escolherAno: setAno,
      recarregar,
    }),
    [painel, geojson, erro, carregando, municipioFoco, ano, recarregar],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function usePainelStore(): EstadoPainel {
  const valor = useContext(Contexto);
  if (!valor) throw new Error('usePainelStore precisa estar dentro de ProvedorPainel');
  return valor;
}
