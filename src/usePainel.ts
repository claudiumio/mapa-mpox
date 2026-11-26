import { useCallback, useEffect, useRef, useState } from 'react';
import { ErroApi, getJSON } from './api';
import { useIdioma } from './idioma';
import type { ColecaoGeo, Painel } from './types';

const INTERVALO_ATUALIZACAO_MS = 180000;
/** Teto do recuo quando a API pede para esperar. */
const INTERVALO_MAXIMO_MS = 900000;

interface Resultado {
  painel: Painel | null;
  geojson: ColecaoGeo | null;
  erro: string | null;
  carregando: boolean;
  recarregar: () => void;
}

/**
 * Busca o painel e a malha municipal, mantendo a atualização automática.
 *
 * O plano gratuito do Workers dá 100 mil requisições por dia, e cada chamada à
 * API consome uma. Por isso o polling para quando a aba está oculta (o dado não
 * muda mais rápido que isso), recua quando a API responde 429 e respeita o
 * Retry-After que o servidor manda.
 */
export function usePainel(municipioFoco: string | null, ano: number | null = null): Resultado {
  const { t } = useIdioma();
  const [painel, setPainel] = useState<Painel | null>(null);
  const [geojson, setGeojson] = useState<ColecaoGeo | null>(null);
  const [falha, setFalha] = useState<'limite' | 'conexao' | null>(null);
  const [carregando, setCarregando] = useState(true);

  const intervaloRef = useRef(INTERVALO_ATUALIZACAO_MS);
  const timerRef = useRef<number | null>(null);
  const ativoRef = useRef(true);

  const buscar = useCallback(async () => {
    try {
      const parametros = new URLSearchParams();
      if (municipioFoco) parametros.set('municipio', municipioFoco);
      // Nulo aqui significa "Tudo" escolhido pelo usuário (o padrão inicial é o ano
      // em número). Sem o parâmetro explícito, a API aplicaria o padrão anual e o
      // botão "Tudo" não mudaria nada — além de poder cair numa entrada de cache
      // antiga da mesma chave sem parâmetro.
      if (ano === null) parametros.set('ano', 'tudo');
      else if (ano) parametros.set('ano', String(ano));
      const sufixo = parametros.toString() ? `?${parametros}` : '';
      const dados = await getJSON<Painel>(`/api/painel${sufixo}`);
      setPainel(dados);
      setFalha(null);
      intervaloRef.current = INTERVALO_ATUALIZACAO_MS;
    } catch (e) {
      if (e instanceof ErroApi && e.status === 429) {
        const espera = (e.retryAfterSegundos ?? 60) * 1000;
        intervaloRef.current = Math.min(INTERVALO_MAXIMO_MS, Math.max(INTERVALO_ATUALIZACAO_MS, espera));
        setFalha('limite');
      } else {
        // Recuo progressivo: não insiste a cada 3 min num servidor que já recusou.
        intervaloRef.current = Math.min(INTERVALO_MAXIMO_MS, intervaloRef.current * 2);
        setFalha('conexao');
      }
    } finally {
      setCarregando(false);
    }
  }, [municipioFoco, ano]);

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
  }, []);

  // Um único temporizador que se reprograma com o intervalo corrente. Enquanto a
  // aba estiver oculta não há agendamento, então visitante com a aba de fundo não
  // consome cota nenhuma.
  useEffect(() => {
    const parar = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const agendar = () => {
      parar();
      if (!ativoRef.current) return;
      timerRef.current = window.setTimeout(async () => {
        await buscarRef.current();
        agendar();
      }, intervaloRef.current);
    };

    const aoMudarVisibilidade = () => {
      ativoRef.current = document.visibilityState === 'visible';
      if (ativoRef.current) {
        // Voltou para a aba: atualiza uma vez e reprograma.
        buscarRef.current().then(agendar);
      } else {
        parar();
      }
    };

    document.addEventListener('visibilitychange', aoMudarVisibilidade);
    if (document.visibilityState === 'visible') agendar();

    return () => {
      parar();
      document.removeEventListener('visibilitychange', aoMudarVisibilidade);
    };
  }, []);

  const erro = falha === 'limite'
    ? t('Muitas consultas em pouco tempo. O painel volta a atualizar sozinho em instantes.', 'Too many requests. The dashboard will retry automatically shortly.')
    : falha === 'conexao'
      ? t('Não foi possível falar com a API do painel. Tentando de novo em instantes.', 'Could not reach the dashboard API. Retrying shortly.')
      : null;
  return { painel, geojson, erro, carregando, recarregar: buscar };
}
