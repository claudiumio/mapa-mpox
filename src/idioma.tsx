import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Idioma = 'pt-BR' | 'en';

const CHAVE = 'mapa-mpox-idioma';
const Contexto = createContext<{
  idioma: Idioma;
  definirIdioma: (idioma: Idioma) => void;
  t: (portugues: string, ingles: string) => string;
} | null>(null);

export function ProvedorIdioma({ children }: { children: ReactNode }) {
  const [idioma, definirIdioma] = useState<Idioma>(() => {
    try {
      return localStorage.getItem(CHAVE) === 'en' ? 'en' : 'pt-BR';
    } catch {
      return 'pt-BR';
    }
  });

  useEffect(() => {
    document.documentElement.lang = idioma;
    try {
      localStorage.setItem(CHAVE, idioma);
    } catch {
      return;
    }
  }, [idioma]);

  return (
    <Contexto.Provider value={{ idioma, definirIdioma, t: (pt, en) => idioma === 'en' ? en : pt }}>
      {children}
    </Contexto.Provider>
  );
}

export function useIdioma() {
  const contexto = useContext(Contexto);
  if (!contexto) throw new Error('ProvedorIdioma ausente');
  return contexto;
}
