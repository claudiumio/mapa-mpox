/**
 * Índice de âncoras das páginas de conteúdo (prevenção e metodologia). A grade tem
 * quatro colunas e fios de 1px; as células que sobram na última linha recebem um
 * preenchimento vazio para a grade não abrir buraco com a cor do fio.
 */

interface Item {
  id: string;
  titulo: string;
}

const COLUNAS = 4;

export default function IndicePagina({ itens, rotulo }: { itens: Item[]; rotulo: string }) {
  const faltam = (COLUNAS - (itens.length % COLUNAS)) % COLUNAS;

  return (
    <nav className="indice-pagina" aria-label={rotulo}>
      {itens.map((s, i) => (
        <a key={s.id} href={`#${s.id}`}>
          <span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
          {s.titulo}
        </a>
      ))}
      {Array.from({ length: faltam }, (_, i) => (
        <span key={`vazio-${i}`} className="indice-vazio" aria-hidden="true" />
      ))}
    </nav>
  );
}
