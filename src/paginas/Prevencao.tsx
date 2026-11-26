import { useEffect } from 'react';
import IndicePagina from '../components/IndicePagina';
import { useIdioma } from '../idioma';

/**
 * Página de prevenção. Todo o conteúdo vem de documentos oficiais: a FAQ e a
 * página da mpox do Ministério da Saúde, a Nota Técnica nº 29/2024-DATHI/SVSA/MS
 * e material da Fiocruz. Cada bloco cita a fonte de onde saiu, e nada aqui foi
 * escrito por dedução. Ao editar, mantenha essa regra: se a orientação não estiver
 * em documento oficial, ela não entra.
 */

interface SecaoProps {
  id: string;
  numero: string;
  titulo: string;
  children: React.ReactNode;
}

function Secao({ id, numero, titulo, children }: SecaoProps) {
  return (
    <section className="doc-secao" id={id} aria-labelledby={`${id}-titulo`}>
      <header className="doc-secao-topo">
        <span className="doc-numero" aria-hidden="true">
          {numero}
        </span>
        <h2 id={`${id}-titulo`}>{titulo}</h2>
      </header>
      {children}
    </section>
  );
}

function Fonte({ children }: { children: React.ReactNode }) {
  return <p className="doc-fonte">{children}</p>;
}

const INDICE = [
  { id: 'transmissao', pt: 'Como o vírus passa', en: 'How the virus spreads' },
  { id: 'dia-a-dia', pt: 'Proteção no dia a dia', en: 'Everyday protection' },
  { id: 'casa', pt: 'Cuidar de alguém em casa', en: 'Caring for someone at home' },
  { id: 'sintomas', pt: 'Se você tem sintomas', en: 'If you have symptoms' },
  { id: 'vacinacao', pt: 'Vacinação', en: 'Vaccination' },
  { id: 'risco', pt: 'Quem tem maior risco', en: 'Who is at higher risk' },
  { id: 'tratamento', pt: 'Tratamento', en: 'Treatment' },
  { id: 'onde', pt: 'Onde procurar no Rio', en: 'Where to get help in Rio' },
];

const FONTES = [
  {
    titulo: 'Mpox — perguntas frequentes',
    veiculo: 'Ministério da Saúde',
    url: 'https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/m/mpox/faq',
  },
  {
    titulo: 'Mpox',
    veiculo: 'Ministério da Saúde',
    url: 'https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/m/mpox',
  },
  {
    titulo: 'Nota Técnica nº 29/2024-DATHI/SVSA/MS',
    veiculo: 'Ministério da Saúde',
    url: 'https://www.gov.br/saude/pt-br/centrais-de-conteudo/publicacoes/notas-tecnicas/2024/nota-tecnica-no-29-2024-dathi-svsa-ms.pdf',
  },
  {
    titulo: 'Nota Técnica nº 202/2025-CGHA/DATHI/SVSA/MS',
    veiculo: 'Ministério da Saúde',
    url: 'https://www.gov.br/aids/pt-br/central-de-conteudo/notas-tecnicas/2025/nota-tecnica-202.pdf/@@display-file/file',
  },
  {
    titulo: 'Mpox — perguntas e respostas: prevenção',
    veiculo: 'Fiocruz',
    url: 'https://fiocruz.br/monkeypox-perguntas-e-respostas-prevencao',
  },
  {
    titulo: 'INI/Fiocruz é unidade de referência para casos de mpox',
    veiculo: 'Fiocruz',
    url: 'https://fiocruz.br/noticia/2026/11/ini-fiocruz-e-unidade-de-referencia-para-atendimento-de-casos-de-mpox',
  },
];

export default function Prevencao() {
  const { t } = useIdioma();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const indice = INDICE.map(({ id, pt, en }) => ({ id, titulo: t(pt, en) }));

  return (
    <div className="pagina prevencao">
      <section className="abertura abertura-compacta">
        <p className="abertura-etiqueta">{t('Proteção e prevenção', 'Protection and prevention')}</p>
        <h1>{t('Como se proteger da mpox', 'How to protect yourself from mpox')}</h1>
        <p className="abertura-lede">
          {t(
            'Esta página reúne apenas orientações do Ministério da Saúde, de notas técnicas federais e da Fiocruz. Cada bloco informa o documento de onde saiu, para que qualquer pessoa possa conferir na fonte.',
            'This page only gathers guidance from the Brazilian Ministry of Health, federal technical notes and Fiocruz. Each section names the document it came from, so anyone can check it at the source.',
          )}
        </p>
        <p className="doc-aviso">
          {t(
            'Material informativo. Não substitui avaliação médica. Com sintomas, procure uma unidade de saúde.',
            'Informational material. It does not replace a medical assessment. If you have symptoms, seek a health facility.',
          )}
        </p>
      </section>

      <IndicePagina itens={indice} rotulo={t('Seções desta página', 'Sections on this page')} />

      <Secao id="transmissao" numero="01" titulo={t('Como o vírus passa', 'How the virus spreads')}>
        <p>
          {t('A via principal é o ', 'The main route is ')}
          <strong>{t('contato físico próximo e direto', 'close, direct physical contact')}</strong>
          {t(
            ', pele a pele, com as lesões, a pele, as secreções e os fluidos corporais de quem está infectado, como o pus e o sangue das lesões. Isso inclui o contato íntimo durante as relações sexuais. Lesões na boca também são infectantes, o que significa que o vírus pode passar pela saliva.',
            ', skin to skin, with the lesions, skin, secretions and body fluids of an infected person, such as the pus and blood from the lesions. This includes intimate contact during sex. Lesions in the mouth are also infectious, which means the virus can pass through saliva.',
          )}
        </p>
        <p className="doc-subtitulo">
          {t('Outras formas de transmissão', 'Other routes of transmission')}
        </p>
        <ul className="doc-lista">
          <li>
            {t(
              'Objetos recentemente contaminados, como roupas, toalhas, roupa de cama, utensílios e pratos.',
              'Recently contaminated objects, such as clothing, towels, bedding, utensils and dishes.',
            )}
          </li>
          <li>
            {t(
              'Gotículas respiratórias, em contato próximo e prolongado com a pessoa doente.',
              'Respiratory droplets, during close and prolonged contact with the sick person.',
            )}
          </li>
          <li>{t('Contato com animais infectados.', 'Contact with infected animals.')}</li>
        </ul>
        <div className="doc-ressalvas">
          <div>
            <strong>
              {t('Não é transmitida pelo ar a longa distância', 'It is not transmitted through the air over long distances')}
            </strong>
            {t(
              ', como a covid-19. A via principal é o contato próximo, especialmente pele a pele.',
              ', as covid-19 is. The main route is close contact, especially skin to skin.',
            )}
          </div>
          <div>
            <strong>{t('Não é uma IST.', 'It is not an STI.')}</strong>{' '}
            {t(
              'Pode passar durante o sexo, mas também pelo contato pele a pele em outras situações e por objetos contaminados.',
              'It can pass during sex, but also through skin-to-skin contact in other situations and through contaminated objects.',
            )}
          </div>
          <div>
            <strong>{t('A camisinha não protege completamente', 'Condoms do not fully protect you')}</strong>
            {t(
              ', porque o vírus pode estar em áreas da pele que o preservativo não cobre.',
              ', because the virus can be on areas of skin that a condom does not cover.',
            )}
          </div>
        </div>
        <p>
          {t(
            'O período de transmissão começa com o aparecimento dos sinais e sintomas e vai até a erupção de pele ter cicatrizado completamente.',
            'The transmission period starts with the onset of signs and symptoms and lasts until the skin rash has healed completely.',
          )}
        </p>
        <Fonte>
          {t('Ministério da Saúde', 'Ministry of Health')}, <em>{t('FAQ da mpox', 'mpox FAQ')}</em>;{' '}
          {t('Nota Técnica nº 29/2024-DATHI/SVSA/MS.', 'Technical Note No. 29/2024-DATHI/SVSA/MS.')}
        </Fonte>
      </Secao>

      <Secao id="dia-a-dia" numero="02" titulo={t('Proteção no dia a dia', 'Everyday protection')}>
        <p>
          {t(
            'O Ministério da Saúde resume a proteção individual em seis hábitos.',
            'The Ministry of Health sums up individual protection in six habits.',
          )}
        </p>
        <ol className="doc-passos">
          <li>
            {t(
              'Evite contato com pessoas com suspeita ou confirmação da doença.',
              'Avoid contact with people with suspected or confirmed mpox.',
            )}
          </li>
          <li>
            {t(
              'Não toque em lesões, crostas, roupas, toalhas ou lençóis de quem está doente.',
              "Do not touch the lesions, scabs, clothing, towels or sheets of someone who is sick.",
            )}
          </li>
          <li>{t('Não compartilhe objetos de uso pessoal.', 'Do not share personal items.')}</li>
          <li>
            {t(
              'Lave as mãos com frequência, com água e sabão ou álcool em gel.',
              'Wash your hands often, with soap and water or hand gel.',
            )}
          </li>
          <li>
            {t(
              'Procure atendimento ao apresentar sintomas e siga as orientações de isolamento.',
              'Seek care when symptoms appear and follow the isolation guidance.',
            )}
          </li>
          <li>
            {t(
              'Vacine-se, se estiver entre os públicos recomendados.',
              'Get vaccinated if you are in one of the recommended groups.',
            )}
          </li>
        </ol>
        <p>
          {t(
            'Aglomerações favorecem a proximidade e o contato pele a pele. Por isso devem ser evitadas por quem tem suspeita ou confirmação da doença e também por seus contatos.',
            'Crowded places encourage closeness and skin-to-skin contact. That is why they should be avoided by people with suspected or confirmed mpox and by their contacts.',
          )}
        </p>
        <Fonte>
          {t('Ministério da Saúde', 'Ministry of Health')}, <em>{t('FAQ da mpox', 'mpox FAQ')}</em>,{' '}
          {t(
            'resposta a “Como me proteger no dia a dia?”.',
            'answer to “How do I protect myself in daily life?”.',
          )}
        </Fonte>
      </Secao>

      <Secao id="casa" numero="03" titulo={t('Cuidar de alguém em casa', 'Caring for someone at home')}>
        <p>
          {t(
            'Quando o cuidado acontece dentro de casa, o risco está no contato e nos objetos compartilhados. A orientação oficial separa o que não pode ser dividido do que precisa de proteção.',
            'When care happens at home, the risk lies in contact and in shared objects. The official guidance separates what must not be shared from what needs protection.',
          )}
        </p>
        <div className="doc-duas-colunas">
          <div>
            <h3>{t('Não compartilhe', 'Do not share')}</h3>
            <ul className="doc-lista">
              <li>{t('Toalhas e roupas', 'Towels and clothing')}</li>
              <li>{t('Lençóis e roupa de cama', 'Sheets and bedding')}</li>
              <li>{t('Escovas de dente', 'Toothbrushes')}</li>
              <li>{t('Talheres e pratos', 'Cutlery and dishes')}</li>
            </ul>
            <p className="doc-nota">
              {t(
                'Até o fim do período de transmissão da pessoa doente.',
                "Until the sick person's transmission period ends.",
              )}
            </p>
          </div>
          <div>
            <h3>{t('Quando o contato é necessário', 'When contact is necessary')}</h3>
            <ul className="doc-lista">
              <li>{t('Luvas', 'Gloves')}</li>
              <li>{t('Máscara', 'Mask')}</li>
              <li>{t('Avental', 'Apron')}</li>
              <li>{t('Óculos de proteção', 'Eye protection')}</li>
            </ul>
            <p className="doc-nota">
              {t(
                'Vale para cuidadores, profissionais de saúde, familiares e parceiros. A Fiocruz orienta ainda que a própria pessoa doente use máscara cirúrgica durante a aproximação, sobretudo se tiver lesões na boca ou estiver tossindo.',
                'This applies to caregivers, health workers, family members and partners. Fiocruz also advises that the sick person wear a surgical mask during close contact, especially with mouth lesions or a cough.',
              )}
            </p>
          </div>
        </div>
        <p className="doc-subtitulo">{t('Higiene', 'Hygiene')}</p>
        <ul className="doc-lista">
          <li>
            {t(
              'Lave as mãos depois de tocar na pessoa, nas roupas, nos lençóis, nas toalhas, nos utensílios ou em superfícies que possam ter tido contato com lesões ou secreções.',
              'Wash your hands after touching the person, or their clothing, sheets, towels, utensils or any surface that may have had contact with lesions or secretions.',
            )}
          </li>
          <li>
            {t(
              'Lave roupas, toalhas, roupa de cama e talheres com água morna e detergente.',
              'Wash clothing, towels, bedding and cutlery with warm water and detergent.',
            )}
          </li>
          <li>
            {t(
              'Limpe e desinfete as superfícies contaminadas.',
              'Clean and disinfect contaminated surfaces.',
            )}
          </li>
          <li>
            {t(
              'Descarte corretamente os resíduos, como curativos.',
              'Dispose of waste such as dressings correctly.',
            )}
          </li>
          <li>
            {t(
              'Evite contato direto com animais domésticos, de estimação ou selvagens.',
              'Avoid direct contact with domestic, pet or wild animals.',
            )}
          </li>
        </ul>
        <Fonte>
          {t('Ministério da Saúde', 'Ministry of Health')}, <em>{t('FAQ da mpox', 'mpox FAQ')}</em>,{' '}
          {t('resposta a “Que cuidados ter em casa?”;', 'answer to “What care should I take at home?”;')}{' '}
          {t('Fiocruz', 'Fiocruz')}, <em>{t('Perguntas e respostas: prevenção', 'Questions and answers: prevention')}</em>.
        </Fonte>
      </Secao>

      <Secao id="sintomas" numero="04" titulo={t('Se você tem sintomas', 'If you have symptoms')}>
        <p>{t('Procure uma unidade de saúde, especialmente se você:', 'Seek a health facility, especially if you:')}</p>
        <ul className="doc-lista">
          <li>
            {t(
              'Apresentar lesões na pele associadas a febre ou ínguas;',
              'have skin lesions together with fever or swollen lymph nodes;',
            )}
          </li>
          <li>
            {t(
              'Teve contato próximo com caso suspeito ou confirmado;',
              'have had close contact with a suspected or confirmed case;',
            )}
          </li>
          <li>
            {t(
              'Pertence a um grupo com maior risco de complicações, como pessoas vivendo com HIV/aids, gestantes, transplantados, pacientes oncológicos, crianças e idosos.',
              'belong to a group at higher risk of complications, such as people living with HIV/aids, pregnant women, transplant recipients, cancer patients, children and older adults.',
            )}
          </li>
        </ul>
        <p>
          {t(
            'Informe o contato ao profissional de saúde.',
            'Tell the health worker about the contact.',
          )}
        </p>
        <p className="doc-subtitulo">
          {t('Enquanto espera a avaliação', 'While you wait for assessment')}
        </p>
        <ul className="doc-lista">
          <li>
            {t(
              'Evite contato próximo com outras pessoas, se possível.',
              'Avoid close contact with other people if possible.',
            )}
          </li>
          <li>{t('Não compartilhe objetos.', 'Do not share objects.')}</li>
          <li>{t('Higienize as mãos com frequência.', 'Clean your hands often.')}</li>
          <li>{t('Não esprema nem manipule as lesões.', 'Do not squeeze or touch the lesions.')}</li>
          <li>
            {t(
              'Siga as orientações sobre coleta de exame e isolamento.',
              'Follow the guidance on testing and isolation.',
            )}
          </li>
        </ul>
        <p>
          {t(
            'O isolamento é indicado para quem tem suspeita ou confirmação, conforme a orientação do serviço de saúde, e vai até o fim do período de transmissão. A notificação é obrigatória: os serviços de saúde devem comunicar casos suspeitos em até 24 horas.',
            'Isolation is recommended for suspected and confirmed cases, as advised by the health service, and lasts until the end of the transmission period. Notification is mandatory: health services must report suspected cases within 24 hours.',
          )}
        </p>
        <Fonte>
          {t('Ministério da Saúde', 'Ministry of Health')}, <em>{t('FAQ da mpox', 'mpox FAQ')}</em>{' '}
          {t('e página', 'and the')} <em>{t('Mpox', 'Mpox')}</em>{t('.', ' page.')}
        </Fonte>
      </Secao>

      <Secao id="vacinacao" numero="05" titulo={t('Vacinação', 'Vaccination')}>
        <p>
          {t(
            'A vacina existe e seu objetivo principal é reduzir o risco de formas graves da doença. Seguindo a recomendação da Organização Mundial da Saúde, o Brasil ',
            "A vaccine exists and its main purpose is to reduce the risk of severe disease. Following the World Health Organization's recommendation, Brazil ",
          )}
          <strong>{t('não realiza vacinação em massa', 'does not run mass vaccination')}</strong>
          {t(
            '. A aplicação é direcionada a grupos com maior risco de agravamento.',
            '. Doses go to groups at higher risk of severe illness.',
          )}
        </p>
        <p className="doc-subtitulo">
          {t('Público recomendado pelo Ministério da Saúde', 'Groups recommended by the Ministry of Health')}
        </p>
        <ul className="doc-lista">
          <li>
            {t(
              'Pessoas vivendo com HIV/aids, a partir dos 18 anos, com contagem de linfócitos T-CD4 inferior a 100 células/mm³;',
              'People living with HIV/aids, aged 18 or older, with a CD4 T-lymphocyte count below 100 cells/mm³;',
            )}
          </li>
          <li>
            {t(
              'Pessoas com contagem de CD4 inferior a 200 células/mm³;',
              'People with a CD4 count below 200 cells/mm³;',
            )}
          </li>
          <li>
            {t(
              'Usuários de profilaxia pré-exposição ao HIV (PrEP);',
              'People using HIV pre-exposure prophylaxis (PrEP);',
            )}
          </li>
          <li>
            {t(
              'Profissionais de laboratório que manipulam amostras de mpox;',
              'Laboratory workers who handle mpox samples;',
            )}
          </li>
          <li>
            {t(
              'Pessoas vivendo com HIV/aids, independentemente da contagem de CD4.',
              'People living with HIV/aids, regardless of CD4 count.',
            )}
          </li>
        </ul>
        <div className="doc-fichas">
          <div className="doc-ficha">
            <span className="doc-ficha-rotulo">{t('Esquema', 'Schedule')}</span>
            <p>
              {t(
                'Duas doses, com intervalo de 28 dias, para maiores de 18 anos.',
                'Two doses, 28 days apart, for people over 18.',
              )}
            </p>
          </div>
          <div className="doc-ficha">
            <span className="doc-ficha-rotulo">{t('Após exposição', 'After exposure')}</span>
            <p>
              {t(
                'Preferencialmente em até 4 dias do contato, podendo ser considerada até 14 dias, na ausência de sinais ou sintomas.',
                'Preferably within 4 days of contact, and possibly up to 14 days after it, in the absence of signs or symptoms.',
              )}
            </p>
          </div>
          <div className="doc-ficha">
            <span className="doc-ficha-rotulo">{t('Onde', 'Where')}</span>
            <p>
              {t(
                'Não é nas Unidades Básicas de Saúde. O público recomendado procura o serviço de referência onde já faz acompanhamento, para cadastro e agendamento.',
                'Not at primary care units (UBS). People in the recommended groups go to the reference service where they already receive care, to register and book an appointment.',
              )}
            </p>
          </div>
        </div>
        <p>
          {t(
            'Quem teve contato de médio ou alto risco com um caso deve procurar um serviço de saúde o mais breve possível, para que a vigilância avalie a indicação da vacinação pós-exposição. Há escassez mundial do imunizante, produzido por um único laboratório, e o Ministério da Saúde orienta estados e municípios a adotar a aplicação intradérmica, que amplia o número de pessoas vacinadas com uma mesma dose.',
            'Anyone who had medium- or high-risk contact with a case should go to a health service as soon as possible, so that surveillance can assess whether post-exposure vaccination is indicated. There is a global shortage of the vaccine, made by a single manufacturer, and the Ministry of Health advises states and municipalities to use intradermal administration, which allows more people to be vaccinated from the same dose.',
          )}
        </p>
        <Fonte>
          {t('Ministério da Saúde', 'Ministry of Health')}, <em>{t('FAQ da mpox', 'mpox FAQ')}</em>;{' '}
          {t(
            'Nota Técnica Conjunta nº 3/2025-DATHI/DPNI/CGLAB/SVSA/MS.',
            'Joint Technical Note No. 3/2025-DATHI/DPNI/CGLAB/SVSA/MS.',
          )}
        </Fonte>
      </Secao>

      <Secao id="risco" numero="06" titulo={t('Quem tem maior risco', 'Who is at higher risk')}>
        <p>
          {t(
            'A maioria dos casos evolui de forma leve a moderada, e os sintomas costumam desaparecer em duas a quatro semanas. O período pode ser mais longo em pessoas imunocomprometidas. O risco de forma grave é maior sobretudo entre pessoas com HIV avançado ou não controlado e pessoas com o sistema imunológico comprometido.',
            'Most cases are mild to moderate, and symptoms usually clear up within two to four weeks. It can take longer in immunocompromised people. The risk of severe disease is highest among people with advanced or uncontrolled HIV and people with a compromised immune system.',
          )}
        </p>
        <p>
          {t(
            'Viver com HIV não significa, por si só, que a doença será grave. O que pesa é o estado imunológico, e é justamente por isso que a vacinação é direcionada por faixa de CD4.',
            'Living with HIV does not by itself mean the disease will be severe. What matters is immune status, which is exactly why vaccination targets CD4 ranges.',
          )}
        </p>
        <Fonte>
          {t('Ministério da Saúde', 'Ministry of Health')}, <em>{t('FAQ da mpox', 'mpox FAQ')}</em>{' '}
          {t('e página', 'and the')} <em>{t('Mpox', 'Mpox')}</em>{t('.', ' page.')}
        </Fonte>
      </Secao>

      <Secao id="tratamento" numero="07" titulo={t('Tratamento', 'Treatment')}>
        <p>
          {t(
            'Não há medicamento específico contra a mpox. O tratamento é de suporte: alívio da dor, hidratação, cuidados com a pele e higiene das lesões, além da prevenção e do tratamento de complicações e sequelas. É por isso que o diagnóstico precoce importa: ele encurta o tempo até o cuidado e reduz o risco de transmissão para outras pessoas.',
            'There is no specific medicine for mpox. Treatment is supportive: pain relief, hydration, skin care and keeping the lesions clean, plus prevention and treatment of complications and after-effects. That is why early diagnosis matters: it shortens the time to care and lowers the risk of passing the virus to others.',
          )}
        </p>
        <Fonte>
          {t('Ministério da Saúde', 'Ministry of Health')}, <em>{t('FAQ da mpox', 'mpox FAQ')}</em>,{' '}
          {t('resposta a “Existe tratamento?”.', 'answer to “Is there a treatment?”.')}
        </Fonte>
      </Secao>

      <Secao
        id="onde"
        numero="08"
        titulo={t('Onde procurar no Rio de Janeiro', 'Where to get help in Rio de Janeiro')}
      >
        <div className="doc-duas-colunas">
          <div>
            <h3>{t('Unidade Básica de Saúde', 'Primary care unit (UBS)')}</h3>
            <p>
              {t(
                'É a primeira porta para avaliação de sintomas. A vacina, no entanto, não é aplicada nas UBS.',
                'This is the first stop for symptom assessment. The vaccine, however, is not given at primary care units.',
              )}
            </p>
          </div>
          <div>
            <h3>INI/Fiocruz</h3>
            <p>
              {t(
                'O Instituto Nacional de Infectologia Evandro Chagas é unidade de referência para casos suspeitos ou confirmados de mpox, com pronto atendimento 24 horas, todos os dias, na Avenida Brasil, 4.365.',
                'The Instituto Nacional de Infectologia Evandro Chagas is a reference centre for suspected and confirmed mpox cases, with 24-hour emergency care every day, at Avenida Brasil, 4.365.',
              )}
            </p>
          </div>
        </div>
        <Fonte>
          {t('Fiocruz', 'Fiocruz')},{' '}
          <em>
            {t(
              'INI/Fiocruz é unidade de referência para casos de mpox',
              'INI/Fiocruz is a reference centre for mpox cases',
            )}
          </em>
          ; {t('Ministério da Saúde', 'Ministry of Health')}, <em>{t('FAQ da mpox', 'mpox FAQ')}</em>.
        </Fonte>
      </Secao>

      <section className="doc-fontes" aria-labelledby="fontes-titulo">
        <h2 id="fontes-titulo">{t('Documentos consultados', 'Documents consulted')}</h2>
        <ul>
          {FONTES.map((f) => (
            <li key={f.url}>
              <a href={f.url} target="_blank" rel="noopener">
                {f.titulo}
              </a>
              <span>{f.veiculo}</span>
            </li>
          ))}
        </ul>
        <p className="doc-rodape">
          {t(
            'Esta página não contém recomendação própria. Se uma orientação mudar, ela muda primeiro no documento oficial e depois aqui.',
            'This page makes no recommendations of its own. If guidance changes, it changes in the official document first and here afterwards.',
          )}
        </p>
      </section>
    </div>
  );
}
