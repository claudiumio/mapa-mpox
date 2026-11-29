import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useIdioma } from '../idioma';

/**
 * Termos de uso do painel, escritos sob a LC 95 e o Manual de Redação da
 * Presidência: um assunto por artigo, remissão em "art. X" e nenhum artigo
 * acima de quatro linhas de prosa. A página descreve o que o painel faz hoje —
 * se a coleta, o limite de taxa ou o rodapé mudarem, este texto muda na mesma
 * alteração, como a página de metodologia.
 */

const ATUALIZADO = '28 de novembro de 2026';
const EMAIL = 'claudioorjunior@gmail.com';

export default function Termos() {
  const { t } = useIdioma();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const artigos: { id: string; titulo: string; corpo: ReactNode }[] = [
    {
      id: 'objeto',
      titulo: t('Objeto', 'Purpose'),
      corpo: t(
        'Estes termos regem o acesso e o uso do Painel Mpox RJ, publicado em mpox.aeglelabs.dev.',
        'These terms govern access to and use of the Mpox RJ Dashboard, published at mpox.aeglelabs.dev.',
      ),
    },
    {
      id: 'responsavel',
      titulo: t('Quem responde pelo painel', 'Who is responsible'),
      corpo: t(
        'O painel é operado por 65.288.633 CLAUDIO DE OLIVEIRA ROCHA JUNIOR, CNPJ 65.288.633/0001-92, microempreendedor individual com domicílio em Nova Iguaçu, Rio de Janeiro. O contato está no art. 14.',
        'The dashboard is operated by 65.288.633 CLAUDIO DE OLIVEIRA ROCHA JUNIOR, tax ID (CNPJ) 65.288.633/0001-92, a sole trader based in Nova Iguaçu, Rio de Janeiro, Brazil. Contact details are in art. 14.',
      ),
    },
    {
      id: 'nao-oficial',
      titulo: t('O painel não é fonte oficial', 'Not an official source'),
      corpo: t(
        'O painel reúne e organiza números publicados por órgãos públicos. Não é serviço oficial de vigilância e não substitui o e-SUS Sinan, a Secretaria de Estado de Saúde do Rio de Janeiro nem o Ministério da Saúde.',
        'The dashboard gathers and organizes figures published by public bodies. It is not an official surveillance service and does not replace e-SUS Sinan, the Rio de Janeiro State Health Department or the Ministry of Health.',
      ),
    },
    {
      id: 'origem',
      titulo: t('Origem do dado', 'Where the data comes from'),
      corpo: t(
        'Os números vêm dos microdados de notificação do e-SUS Sinan e do painel da Secretaria de Estado de Saúde do Rio de Janeiro, lidos de forma automática. A data de cada retrato aparece junto do número que ele sustenta.',
        'Figures come from e-SUS Sinan notification microdata and from the Rio de Janeiro State Health Department dashboard, both read automatically. Each snapshot date appears next to the number it supports.',
      ),
    },
    {
      id: 'conferencia',
      titulo: t('Conferência do que é publicado', 'Validation before publication'),
      corpo: t(
        'Cada passagem pela fonte é conferida antes de ser publicada. Quando a fonte não responde, o painel mostra o último retrato aceito, identificado com a data dele.',
        'Every read of the source is checked before publication. When the source does not respond, the dashboard shows the last accepted snapshot, labelled with its date.',
      ),
    },
    {
      id: 'publicado',
      titulo: t('O que é publicado', 'What is published'),
      corpo: t(
        'O painel publica totais por município, por ano e por semana epidemiológica. Os indicadores são calculados a partir desses totais, com a fórmula publicada na página de metodologia.',
        'The dashboard publishes totals by municipality, year and epidemiological week. Indicators are calculated from those totals, using the formula published on the methodology page.',
      ),
    },
    {
      id: 'individual',
      titulo: t('Dado individual não é publicado', 'No individual records'),
      corpo: t(
        'O painel não publica notificação individual, não identifica pessoa e não cruza bases para chegar a um caso. O que existe publicado aqui é contagem agregada.',
        'The dashboard does not publish individual notifications, does not identify anyone and does not cross-reference databases to reach a case. What is published here is aggregate counts.',
      ),
    },
    {
      id: 'uso-permitido',
      titulo: t('Uso permitido', 'Permitted use'),
      corpo: t(
        'Você pode ler, guardar, citar e redistribuir os números, inclusive em trabalho próprio, com a atribuição Painel Mpox RJ, mpox.aeglelabs.dev e a data de acesso. Os links podem ser compartilhados livremente.',
        'You may read, store, quote and redistribute the figures, including in your own work, with the attribution Mpox RJ Dashboard, mpox.aeglelabs.dev and the access date. Links may be shared freely.',
      ),
    },
    {
      id: 'uso-proibido',
      titulo: t('Uso não permitido', 'Prohibited use'),
      corpo: t(
        'Não é permitido apresentar o painel como fonte oficial, alterar o sentido de um número, esconder a atribuição do art. 8º nem submeter o serviço a coleta automatizada que o torne indisponível para os demais.',
        'It is not permitted to present the dashboard as an official source, to change the meaning of a figure, to hide the attribution required by art. 8, or to subject the service to automated collection that makes it unavailable to others.',
      ),
    },
    {
      id: 'disponibilidade',
      titulo: t('Disponibilidade', 'Availability'),
      corpo: t(
        'O painel depende de serviços de terceiros, entre eles a Cloudflare, o e-SUS Sinan, o painel da SES-RJ e as imagens de mapa do OpenStreetMap. Ele pode ficar fora do ar ou mudar sem aviso: não há garantia de disponibilidade contínua nem de ausência de erro.',
        'The dashboard depends on third-party services, including Cloudflare, e-SUS Sinan, the SES-RJ dashboard and OpenStreetMap map images. It may go offline or change without notice: there is no guarantee of continuous availability or freedom from error.',
      ),
    },
    {
      id: 'correcao',
      titulo: t('Correção de erro', 'Error correction'),
      corpo: t(
        'Divergência entre o painel e a fonte oficial deve ser apontada no e-mail do art. 14, com número, município e período. O recebimento é confirmado em até 5 dias úteis e a resposta conclusiva sai em até 30 dias corridos, com a correção publicada ou a razão técnica que sustenta o número do painel.',
        'A discrepancy between the dashboard and the official source should be reported to the e-mail in art. 14, with the figure, the municipality and the period. Receipt is confirmed within 5 business days and a conclusive answer follows within 30 calendar days, with either the published correction or the technical reason why the dashboard figure is supported.',
      ),
    },
    {
      id: 'privacidade',
      titulo: t('Privacidade', 'Privacy'),
      corpo: (
        <>
          {t('O tratamento de dados de quem visita o painel está na ', 'How visitor data is handled is described in the ')}
          <Link to="/privacidade">{t('Política de privacidade', 'Privacy policy')}</Link>
          {t(', que integra estes termos.', ', which forms part of these terms.')}
        </>
      ),
    },
    {
      id: 'alteracoes',
      titulo: t('Alterações', 'Changes'),
      corpo: t(
        'Estes termos podem mudar. A data no topo desta página indica a versão em vigor, e mudança que altere direito do leitor é anunciada nesta mesma página.',
        'These terms may change. The date at the top of this page states the version in force, and any change affecting a reader’s rights is announced on this same page.',
      ),
    },
    {
      id: 'contato',
      titulo: t('Contato', 'Contact'),
      corpo: (
        <>
          {t('Correção de número, dúvida sobre a metodologia ou qualquer assunto destes termos: ', 'Figure corrections, questions about the methodology or any matter covered by these terms: ')}
          <a href={`mailto:${EMAIL}`}>{EMAIL}</a>.
        </>
      ),
    },
  ];

  return (
    <div className="pagina">
      <section className="abertura abertura-compacta">
        <p className="abertura-etiqueta">{t('Termos de uso', 'Terms of use')}</p>
        <h1>{t('Termos de uso do Painel Mpox RJ', 'Mpox RJ Dashboard — terms of use')}</h1>
        <p className="abertura-lede">
          {t(
            'As regras de uso do painel: de onde vem o número, o que ele não é, o que pode ser feito com ele e como apontar um erro.',
            'The rules for using the dashboard: where each figure comes from, what it is not, what may be done with it, and how to report an error.',
          )}
        </p>
        <p className="doc-nota">
          {t(`Última atualização: ${ATUALIZADO}.`, `Last updated: ${ATUALIZADO}.`)}{' '}
          {t('A versão em português prevalece.', 'The Portuguese version prevails.')}
        </p>
      </section>

      {artigos.map((artigo, indice) => {
        const numero = indice + 1;
        return (
          <section className="doc-secao" id={artigo.id} key={artigo.id} aria-labelledby={`${artigo.id}-titulo`}>
            <header className="doc-secao-topo">
              <span className="doc-numero" aria-hidden="true">
                {`Art. ${numero}${numero < 10 ? 'º' : ''}`}
              </span>
              <h2 id={`${artigo.id}-titulo`}>{artigo.titulo}</h2>
            </header>
            <p>{artigo.corpo}</p>
          </section>
        );
      })}
    </div>
  );
}
