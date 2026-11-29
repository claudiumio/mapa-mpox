import { useEffect, type ReactNode } from 'react';
import { useIdioma } from '../idioma';

/**
 * Política de privacidade do painel, escrita sob a LC 95 e o Manual de Redação
 * da Presidência. Cada artigo trata de um assunto só e nenhum passa de quatro
 * linhas de prosa.
 *
 * O conteúdo descreve o que o código faz: o limite de taxa em
 * worker/seguranca.ts grava IP, rota e janela no D1, o idioma fica em
 * localStorage na chave de src/idioma.tsx, a borda injeta o beacon do Web
 * Analytics e o mapa carrega tiles do OpenStreetMap. Se uma dessas coisas
 * mudar, esta página muda na mesma alteração.
 */

const ATUALIZADO = '28 de novembro de 2026';
const EMAIL = 'claudioorjunior@gmail.com';

export default function Privacidade() {
  const { t } = useIdioma();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const artigos: { id: string; titulo: string; corpo: ReactNode; lista?: string[] }[] = [
    {
      id: 'objeto',
      titulo: t('Objeto', 'Purpose'),
      corpo: t(
        'Esta política descreve o tratamento de dados pessoais no Painel Mpox RJ.',
        'This policy describes how personal data is handled in the Mpox RJ Dashboard.',
      ),
    },
    {
      id: 'controlador',
      titulo: t('Controlador', 'Controller'),
      corpo: t(
        'O controlador é 65.288.633 CLAUDIO DE OLIVEIRA ROCHA JUNIOR, CNPJ 65.288.633/0001-92, microempreendedor individual com domicílio em Nova Iguaçu, Rio de Janeiro. O contato está no art. 24.',
        'The controller is 65.288.633 CLAUDIO DE OLIVEIRA ROCHA JUNIOR, tax ID (CNPJ) 65.288.633/0001-92, a sole trader based in Nova Iguaçu, Rio de Janeiro, Brazil. Contact details are in art. 24.',
      ),
    },
    {
      id: 'encarregado',
      titulo: t('Encarregado', 'Data protection officer'),
      corpo: t(
        'O encarregado pelo tratamento de dados pessoais, de que trata o art. 41 da Lei nº 13.709, de 14 de agosto de 2018, é o próprio controlador, no mesmo endereço de contato.',
        'The data protection officer under art. 41 of Law No. 13,709 of 14 August 2018 is the controller himself, at the same contact address.',
      ),
    },
    {
      id: 'nao-faz',
      titulo: t('O que o painel não faz', 'What the dashboard does not do'),
      corpo: t(
        'Não há cadastro, formulário, área restrita nem lista de e-mail. O painel não vende, não aluga e não cede dado de visitante a terceiro para publicidade.',
        'There is no sign-up, form, restricted area or mailing list. The dashboard does not sell, rent or share visitor data with third parties for advertising.',
      ),
    },
    {
      id: 'sensivel',
      titulo: t('Dado de saúde é dado sensível', 'Health data is sensitive data'),
      corpo: t(
        'Dado de saúde é dado pessoal sensível, na forma do art. 5º, II, da Lei nº 13.709, de 2018. O painel não trata dado sensível de pessoa identificada: trabalha com contagem agregada, e nenhuma informação sobre quem visita o painel é usada para produzir os números publicados.',
        'Health data is sensitive personal data under art. 5, II of Law No. 13,709 of 2018. The dashboard does not process sensitive data of identified individuals: it works with aggregate counts, and no information about visitors is used to produce the published figures.',
      ),
    },
    {
      id: 'dado-saude',
      titulo: t('Como o dado de saúde é tratado', 'How health data is handled'),
      corpo: t(
        'A coleta baixa os microdados do e-SUS Sinan para contar casos. A contagem acontece durante a execução e o banco guarda apenas totais por município, ano, semana, sexo e faixa etária. Esse dado já foi tornado público pelo órgão que o produziu, e o acesso a ele é regido pela Lei nº 12.527, de 18 de novembro de 2011.',
        'Collection downloads e-SUS Sinan microdata to count cases. Counting happens during the run and the database stores only totals by municipality, year, week, sex and age group. That data has already been made public by the body that produced it, and access to it is governed by Law No. 12,527 of 18 November 2011.',
      ),
    },
    {
      id: 'reidentificacao',
      titulo: t('Sem reidentificação e sem cruzamento', 'No reidentification, no cross-referencing'),
      corpo: t(
        'O painel não tenta identificar pessoa a partir do dado agregado, não cruza bases para chegar a um indivíduo e não recebe dado de paciente de nenhuma fonte. O que publica não amplia o que a fonte publicou.',
        'The dashboard does not attempt to identify anyone from aggregate data, does not cross-reference databases to reach an individual and does not receive patient data from any source. What it publishes does not extend what the source published.',
      ),
    },
    {
      id: 'ip',
      titulo: t('Endereço IP no servidor do painel', 'IP address on the dashboard server'),
      corpo: t(
        'Para conter abuso e preservar a cota do serviço, as chamadas que não são atendidas pelo cache da borda gravam o IP de quem chama, com a rota e a janela de tempo. A consulta de execuções, uma rota de diagnóstico, não passa por esse limite e exige token de coleta. Sem o limite, um script trivial derruba o painel.',
        'To contain abuse and preserve the service quota, calls that the edge cache does not answer store the caller’s IP address together with the route and the time window. The executions query, a diagnostic route, does not go through that limit and requires a collection token. Without the limit, a trivial script takes the dashboard down.',
      ),
    },
    {
      id: 'infraestrutura',
      titulo: t('Registros da infraestrutura', 'Infrastructure logs'),
      corpo: t(
        'O painel roda na Cloudflare, que processa metadados de requisição para entregar a página, executar a API e proteger o serviço contra ataque. Esses metadados incluem endereço IP, hora e caminho pedido, e a retenção segue a política da própria Cloudflare.',
        'The dashboard runs on Cloudflare, which processes request metadata to deliver the page, run the API and protect the service against attacks. That metadata includes IP address, time and requested path, and retention follows Cloudflare’s own policy.',
      ),
    },
    {
      id: 'cookie',
      titulo: t('Cookie de segurança da borda', 'Edge security cookie'),
      corpo: t(
        'A proteção contra bots da Cloudflare pode gravar o cookie cf_clearance no domínio .aeglelabs.dev, inacessível a script de página. Ele atesta que o navegador passou pela verificação e não é usado para perfil de navegação.',
        'Cloudflare’s bot protection may set the cf_clearance cookie on the .aeglelabs.dev domain, unreadable by page scripts. It attests that the browser passed the check and is not used to profile browsing.',
      ),
    },
    {
      id: 'audiencia',
      titulo: t('Medição de audiência', 'Audience measurement'),
      corpo: t(
        'A Cloudflare injeta no HTML entregue o beacon do Cloudflare Web Analytics, em toda página do domínio. O painel não escreve esse código: quem mede é a Cloudflare. A medição é agregada e cobre página, país e tipo de aparelho, e o painel recebe contagem, não visitante individual. O beacon não usa cookie nem impressão digital do navegador.',
        'Cloudflare injects the Web Analytics beacon into the HTML it delivers, on every page of the domain. The dashboard does not write that code: Cloudflare does the measuring. Measurement is aggregate and covers page, country and device type, and the dashboard gets counts, not individual visitors. The beacon uses neither cookies nor fingerprinting.',
      ),
    },
    {
      id: 'navegador',
      titulo: t('O que fica no seu navegador', 'What is stored in your browser'),
      corpo: t(
        'A escolha de idioma fica no armazenamento local do navegador, na chave mapa-mpox-idioma. Serve para abrir o painel no idioma escolhido e pode ser apagada pelo próprio navegador a qualquer momento. Fora essa chave, o painel não grava dado no navegador.',
        'The language choice is kept in the browser’s local storage, under the key mapa-mpox-idioma. It opens the dashboard in the chosen language and can be cleared by the browser at any time. Apart from that key, the dashboard stores nothing in the browser.',
      ),
    },
    {
      id: 'terceiros',
      titulo: t('Terceiros que veem seu endereço IP', 'Third parties that see your IP address'),
      corpo: t(
        'A Cloudflare entrega as páginas, executa a API e serve o beacon do art. 11. No mapa, os tiles vêm do OpenStreetMap, cujo servidor recebe o IP de quem carrega o mapa.',
        'Cloudflare delivers the pages, runs the API and serves the beacon in art. 11. On the map, tiles come from OpenStreetMap, whose server receives the IP address of whoever loads the map.',
      ),
    },
    {
      id: 'transferencia',
      titulo: t('Transferência internacional', 'International transfer'),
      corpo: t(
        'A infraestrutura da Cloudflare opera fora do Brasil, então os metadados do art. 9º podem ser tratados em outro país, com as salvaguardas contratuais da própria Cloudflare.',
        'Cloudflare’s infrastructure operates outside Brazil, so the metadata in art. 9 may be processed in another country, under Cloudflare’s own contractual safeguards.',
      ),
    },
    {
      id: 'finalidades',
      titulo: t('Finalidades', 'Purposes'),
      corpo: t('O tratamento de dado de visitante serve a quatro finalidades:', 'Visitor data is processed for four purposes:'),
      lista: [
        t('entregar as páginas e responder às chamadas da API;', 'delivering pages and answering API calls;'),
        t('conter abuso e manter o serviço disponível;', 'containing abuse and keeping the service available;'),
        t('medir audiência de forma agregada;', 'measuring audience in aggregate;'),
        t('responder quem escreve para o contato do art. 24.', 'replying to whoever writes to the contact in art. 24.'),
      ],
    },
    {
      id: 'bases-legais',
      titulo: t('Bases legais', 'Legal bases'),
      corpo: t(
        'Entrega das páginas, segurança e medição agregada se apoiam no legítimo interesse do controlador, previsto no art. 7º, IX, da Lei nº 13.709, de 2018. O que você envia por e-mail é tratado para responder ao seu pedido, com base no art. 7º, I, da mesma lei.',
        'Page delivery, security and aggregate measurement rely on the controller’s legitimate interest, under art. 7, IX of Law No. 13,709 of 2018. Whatever you send by e-mail is processed to answer your request, based on art. 7, I of the same law.',
      ),
    },
    {
      id: 'retencao-ip',
      titulo: t('Retenção do endereço IP', 'IP address retention'),
      corpo: t(
        'O IP do art. 8º dura a janela de contagem mais um minuto. A limpeza das janelas vencidas é oportunista, então a linha pode permanecer por mais tempo enquanto o tráfego estiver baixo.',
        'The IP address in art. 8 lasts the counting window plus one minute. Expired windows are cleared opportunistically, so a row may remain longer while traffic is low.',
      ),
    },
    {
      id: 'series',
      titulo: t('Séries agregadas', 'Aggregate series'),
      corpo: t(
        'As séries agregadas de saúde ficam guardadas sem prazo, porque são o histórico público que o painel publica.',
        'Aggregate health series are kept indefinitely, because they are the public history the dashboard publishes.',
      ),
    },
    {
      id: 'mensagens',
      titulo: t('Mensagens por e-mail', 'E-mail messages'),
      corpo: t(
        'Mensagem recebida por e-mail fica guardada enquanto a conversa for pertinente e pode ser apagada a pedido, ressalvado o que a lei obrigar a manter.',
        'Messages received by e-mail are kept while the conversation remains relevant and can be deleted on request, except where the law requires retention.',
      ),
    },
    {
      id: 'direitos',
      titulo: t('Direitos do titular', 'Data subject rights'),
      corpo: t(
        'Nos termos do art. 18 da Lei nº 13.709, de 2018, você pode pedir confirmação de tratamento, acesso, correção, anonimização, bloqueio ou eliminação, portabilidade, informação sobre compartilhamento e revogação de consentimento.',
        'Under art. 18 of Law No. 13,709 of 2018, you may request confirmation of processing, access, correction, anonymization, blocking or deletion, portability, information about sharing, and withdrawal of consent.',
      ),
    },
    {
      id: 'exercer',
      titulo: t('Como exercer os direitos', 'How to exercise your rights'),
      corpo: t(
        'O pedido é feito pelo e-mail do art. 24 e respondido em até 15 dias, na forma do art. 19 da mesma lei.',
        'Requests go to the e-mail in art. 24 and are answered within 15 days, as provided in art. 19 of the same law.',
      ),
    },
    {
      id: 'seguranca',
      titulo: t('Segurança', 'Security'),
      corpo: t(
        'O painel serve tudo por conexão cifrada, restringe o que o navegador pode executar e não guarda credencial no código da página. O acesso ao banco fica limitado ao próprio serviço.',
        'The dashboard serves everything over an encrypted connection, restricts what the browser may execute and keeps no credentials in page code. Database access is limited to the service itself.',
      ),
    },
    {
      id: 'alteracoes',
      titulo: t('Alterações e vigência', 'Changes and validity'),
      corpo: t(
        'Esta política vigora a partir de 28 de novembro de 2026, data desta versão. Mudança que altere direito do titular é anunciada nesta página, com nova data de atualização.',
        'This policy is in force from 28 November 2026, the date of this version. Any change affecting a data subject’s rights is announced on this page, with a new update date.',
      ),
    },
    {
      id: 'contato',
      titulo: t('Contato', 'Contact'),
      corpo: (
        <>
          {t('Pedido sobre seus dados, dúvida sobre esta política ou reclamação sobre tratamento: ', 'Requests about your data, questions about this policy or complaints about processing: ')}
          <a href={`mailto:${EMAIL}`}>{EMAIL}</a>.
        </>
      ),
    },
  ];

  return (
    <div className="pagina">
      <section className="abertura abertura-compacta">
        <p className="abertura-etiqueta">{t('Privacidade', 'Privacy')}</p>
        <h1>{t('Política de privacidade do Painel Mpox RJ', 'Mpox RJ Dashboard — privacy policy')}</h1>
        <p className="abertura-lede">
          {t(
            'O que o painel registra de quem visita, com que finalidade, por quanto tempo e como exercer seus direitos sob a LGPD.',
            'What the dashboard records about visitors, for which purpose, for how long, and how to exercise your rights under the LGPD.',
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
              <h2 id={`${artigo.id}-titulo`}>
                <span className="doc-numero">{`Art. ${numero}${numero < 10 ? 'º' : ''}`}</span>{' — '}
                {artigo.titulo}
              </h2>
            </header>
            <p>{artigo.corpo}</p>
            {artigo.lista && (
              <ul className="doc-lista">
                {artigo.lista.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
