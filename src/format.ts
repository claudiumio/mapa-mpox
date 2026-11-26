import type { Idioma } from './idioma';

const dataIngles = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
});
const tempoIngles = new Intl.RelativeTimeFormat('en', { numeric: 'always' });

export function formatarData(iso: string | null, idioma: Idioma = 'pt-BR'): string {
  if (!iso) return '—';
  const data = iso.slice(0, 10);
  if (idioma === 'en') {
    const instante = Date.parse(`${data}T00:00:00Z`);
    return Number.isNaN(instante) ? iso : dataIngles.format(instante);
  }
  const [a, m, d] = data.split('-');
  return d && m && a ? `${d}/${m}/${a}` : iso;
}

export function formatarDataHora(iso: string | null, idioma: Idioma = 'pt-BR'): string {
  if (!iso) return '—';
  if (idioma === 'en') {
    const quando = new Date(iso);
    const hora = quando.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    return `${dataIngles.format(quando)}, ${hora}`;
  }
  return new Date(iso).toLocaleString(idioma, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function desdeQuando(iso: string | null, idioma: Idioma = 'pt-BR'): string {
  if (!iso) return '—';
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms)) return '—';
  const minutos = Math.floor(ms / 60000);
  if (idioma === 'en') {
    if (minutos < 1) return 'just now';
    if (minutos < 60) return tempoIngles.format(-minutos, 'minute');
    if (minutos < 1440) return tempoIngles.format(-Math.floor(minutos / 60), 'hour');
    return tempoIngles.format(-Math.floor(minutos / 1440), 'day');
  }
  if (minutos < 1) return 'agora mesmo';
  if (minutos < 60) return `há ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `há ${dias} dia${dias > 1 ? 's' : ''}`;
}
