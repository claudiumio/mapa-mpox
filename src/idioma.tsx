import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { idiomaInicial, type Idioma } from './idioma-inicial';

export type { Idioma };

const CHAVE = 'mapa-mpox-idioma';
const Contexto = createContext<{
  idioma: Idioma;
  definirIdioma: (idioma: Idioma) => void;
  t: (portugues: string, ingles: string) => string;
} | null>(null);

export function ProvedorIdioma({ children }: { children: ReactNode }) {
  const [idioma, definirIdiomaEstado] = useState<Idioma>(() => {
    let salvo: string | null = null;
    try {
      salvo = localStorage.getItem(CHAVE);
    } catch {
      salvo = null;
    }
    const linguagens = navigator.languages?.length ? navigator.languages : [navigator.language];
    return idiomaInicial(salvo, linguagens);
  });

  const definirIdioma = (novo: Idioma) => {
    definirIdiomaEstado(novo);
    try {
      localStorage.setItem(CHAVE, novo);
    } catch {
      // Armazenamento indisponível: a escolha vale só nesta visita.
    }
  };

  useEffect(() => {
    document.documentElement.lang = idioma;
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
