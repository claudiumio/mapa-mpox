import { useEffect } from 'react';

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
    <section className="prev-secao" id={id} aria-labelledby={`${id}-titulo`}>
      <header className="prev-secao-topo">
        <span className="prev-numero" aria-hidden="true">
          {numero}
        </span>
        <h2 id={`${id}-titulo`}>{titulo}</h2>
      </header>
      {children}
    </section>
  );
}

function Fonte({ children }: { children: React.ReactNode }) {
  return <p className="prev-fonte">{children}</p>;
}

const INDICE = [
  { id: 'transmissao', titulo: 'Como o vírus passa' },
  { id: 'dia-a-dia', titulo: 'Proteção no dia a dia' },
  { id: 'casa', titulo: 'Cuidar de alguém em casa' },
  { id: 'sintomas', titulo: 'Se você tem sintomas' },
  { id: 'vacinacao', titulo: 'Vacinação' },
  { id: 'risco', titulo: 'Quem tem maior risco' },
  { id: 'tratamento', titulo: 'Tratamento' },
  { id: 'onde', titulo: 'Onde procurar no Rio' },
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
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="pagina prevencao">
      <section className="abertura abertura-compacta">
        <p className="abertura-etiqueta">Proteção e prevenção</p>
        <h1>Como se proteger da mpox</h1>
        <p className="abertura-lede">
          Esta página reúne apenas orientações do Ministério da Saúde, de notas técnicas federais e
          da Fiocruz. Cada bloco informa o documento de onde saiu, para que qualquer pessoa possa
          conferir na fonte.
        </p>
        <p className="prev-aviso">
          Material informativo. Não substitui avaliação médica. Com sintomas, procure uma unidade de
          saúde.
        </p>
      </section>

      <nav className="prev-indice" aria-label="Seções desta página">
        {INDICE.map((s, i) => (
          <a key={s.id} href={`#${s.id}`}>
            <span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
            {s.titulo}
          </a>
        ))}
      </nav>

      <Secao id="transmissao" numero="01" titulo="Como o vírus passa">
        <p>
          A via principal é o <strong>contato físico próximo e direto</strong>, pele a pele, com as
          lesões, a pele, as secreções e os fluidos corporais de quem está infectado, como o pus e o
          sangue das lesões. Isso inclui o contato íntimo durante as relações sexuais. Lesões na boca
          também são infectantes, o que significa que o vírus pode passar pela saliva.
        </p>
        <p className="prev-subtitulo">Outras formas de transmissão</p>
        <ul className="prev-lista">
          <li>Objetos recentemente contaminados, como roupas, toalhas, roupa de cama, utensílios e pratos.</li>
          <li>Gotículas respiratórias, em contato próximo e prolongado com a pessoa doente.</li>
          <li>Contato com animais infectados.</li>
        </ul>
        <div className="prev-ressalvas">
          <div>
            <strong>Não é transmitida pelo ar a longa distância</strong>, como a covid-19. A via
            principal é o contato próximo, especialmente pele a pele.
          </div>
          <div>
            <strong>Não é uma IST.</strong> Pode passar durante o sexo, mas também pelo contato pele a
            pele em outras situações e por objetos contaminados.
          </div>
          <div>
            <strong>A camisinha não protege completamente</strong>, porque o vírus pode estar em
            áreas da pele que o preservativo não cobre.
          </div>
        </div>
        <p>
          O período de transmissão começa com o aparecimento dos sinais e sintomas e vai até a
          erupção de pele ter cicatrizado completamente.
        </p>
        <Fonte>
          Ministério da Saúde, <em>FAQ da mpox</em>; Nota Técnica nº 29/2024-DATHI/SVSA/MS.
        </Fonte>
      </Secao>

      <Secao id="dia-a-dia" numero="02" titulo="Proteção no dia a dia">
        <p>O Ministério da Saúde resume a proteção individual em seis hábitos.</p>
        <ol className="prev-passos">
          <li>Evite contato com pessoas com suspeita ou confirmação da doença.</li>
          <li>
            Não toque em lesões, crostas, roupas, toalhas ou lençóis de quem está doente.
          </li>
          <li>Não compartilhe objetos de uso pessoal.</li>
          <li>Lave as mãos com frequência, com água e sabão ou álcool em gel.</li>
          <li>Procure atendimento ao apresentar sintomas e siga as orientações de isolamento.</li>
          <li>Vacine-se, se estiver entre os públicos recomendados.</li>
        </ol>
        <p>
          Aglomerações favorecem a proximidade e o contato pele a pele. Por isso devem ser evitadas
          por quem tem suspeita ou confirmação da doença e também por seus contatos.
        </p>
        <Fonte>
          Ministério da Saúde, <em>FAQ da mpox</em>, resposta a “Como me proteger no dia a dia?”.
        </Fonte>
      </Secao>

      <Secao id="casa" numero="03" titulo="Cuidar de alguém em casa">
        <p>
          Quando o cuidado acontece dentro de casa, o risco está no contato e nos objetos
          compartilhados. A orientação oficial separa o que não pode ser dividido do que precisa de
          proteção.
        </p>
        <div className="prev-duas-colunas">
          <div>
            <h3>Não compartilhe</h3>
            <ul className="prev-lista">
              <li>Toalhas e roupas</li>
              <li>Lençóis e roupa de cama</li>
              <li>Escovas de dente</li>
              <li>Talheres e pratos</li>
            </ul>
            <p className="prev-nota">
              Até o fim do período de transmissão da pessoa doente.
            </p>
          </div>
          <div>
            <h3>Quando o contato é necessário</h3>
            <ul className="prev-lista">
              <li>Luvas</li>
              <li>Máscara</li>
              <li>Avental</li>
              <li>Óculos de proteção</li>
            </ul>
            <p className="prev-nota">
              Vale para cuidadores, profissionais de saúde, familiares e parceiros. A Fiocruz
              orienta ainda que a própria pessoa doente use máscara cirúrgica durante a aproximação,
              sobretudo se tiver lesões na boca ou estiver tossindo.
            </p>
          </div>
        </div>
        <p className="prev-subtitulo">Higiene</p>
        <ul className="prev-lista">
          <li>
            Lave as mãos depois de tocar na pessoa, nas roupas, nos lençóis, nas toalhas, nos
            utensílios ou em superfícies que possam ter tido contato com lesões ou secreções.
          </li>
          <li>Lave roupas, toalhas, roupa de cama e talheres com água morna e detergente.</li>
          <li>Limpe e desinfete as superfícies contaminadas.</li>
          <li>Descarte corretamente os resíduos, como curativos.</li>
          <li>
            Evite contato direto com animais domésticos, de estimação ou selvagens.
          </li>
        </ul>
        <Fonte>
          Ministério da Saúde, <em>FAQ da mpox</em>, resposta a “Que cuidados ter em casa?”;
          Fiocruz, <em>Perguntas e respostas: prevenção</em>.
        </Fonte>
      </Secao>

      <Secao id="sintomas" numero="04" titulo="Se você tem sintomas">
        <p>Procure uma unidade de saúde, especialmente se você:</p>
        <ul className="prev-lista">
          <li>Apresentar lesões na pele associadas a febre ou ínguas;</li>
          <li>Teve contato próximo com caso suspeito ou confirmado;</li>
          <li>
            Pertence a um grupo com maior risco de complicações, como pessoas vivendo com HIV/aids,
            gestantes, transplantados, pacientes oncológicos, crianças e idosos.
          </li>
        </ul>
        <p>Informe o contato ao profissional de saúde.</p>
        <p className="prev-subtitulo">Enquanto espera a avaliação</p>
        <ul className="prev-lista">
          <li>Evite contato próximo com outras pessoas, se possível.</li>
          <li>Não compartilhe objetos.</li>
          <li>Higienize as mãos com frequência.</li>
          <li>Não esprema nem manipule as lesões.</li>
          <li>Siga as orientações sobre coleta de exame e isolamento.</li>
        </ul>
        <p>
          O isolamento é indicado para quem tem suspeita ou confirmação, conforme a orientação do
          serviço de saúde, e vai até o fim do período de transmissão. A notificação é obrigatória: os
          serviços de saúde devem comunicar casos suspeitos em até 24 horas.
        </p>
        <Fonte>
          Ministério da Saúde, <em>FAQ da mpox</em> e página <em>Mpox</em>.
        </Fonte>
      </Secao>

      <Secao id="vacinacao" numero="05" titulo="Vacinação">
        <p>
          A vacina existe e seu objetivo principal é reduzir o risco de formas graves da doença.
          Seguindo a recomendação da Organização Mundial da Saúde, o Brasil <strong>não realiza
          vacinação em massa</strong>. A aplicação é direcionada a grupos com maior risco de
          agravamento.
        </p>
        <p className="prev-subtitulo">Público recomendado pelo Ministério da Saúde</p>
        <ul className="prev-lista">
          <li>
            Pessoas vivendo com HIV/aids, a partir dos 18 anos, com contagem de linfócitos T-CD4
            inferior a 100 células/mm³;
          </li>
          <li>Pessoas com contagem de CD4 inferior a 200 células/mm³;</li>
          <li>Usuários de profilaxia pré-exposição ao HIV (PrEP);</li>
          <li>Profissionais de laboratório que manipulam amostras de mpox;</li>
          <li>Pessoas vivendo com HIV/aids, independentemente da contagem de CD4.</li>
        </ul>
        <div className="prev-fichas">
          <div className="prev-ficha">
            <span className="prev-ficha-rotulo">Esquema</span>
            <p>Duas doses, com intervalo de 28 dias, para maiores de 18 anos.</p>
          </div>
          <div className="prev-ficha">
            <span className="prev-ficha-rotulo">Após exposição</span>
            <p>
              Preferencialmente em até 4 dias do contato, podendo ser considerada até 14 dias, na
              ausência de sinais ou sintomas.
            </p>
          </div>
          <div className="prev-ficha">
            <span className="prev-ficha-rotulo">Onde</span>
            <p>
              Não é nas Unidades Básicas de Saúde. O público recomendado procura o serviço de
              referência onde já faz acompanhamento, para cadastro e agendamento.
            </p>
          </div>
        </div>
        <p>
          Quem teve contato de médio ou alto risco com um caso deve procurar um serviço de saúde o
          mais breve possível, para que a vigilância avalie a indicação da vacinação pós-exposição.
          Há escassez mundial do imunizante, produzido por um único laboratório, e o Ministério da
          Saúde orienta estados e municípios a adotar a aplicação intradérmica, que amplia o número
          de pessoas vacinadas com uma mesma dose.
        </p>
        <Fonte>
          Ministério da Saúde, <em>FAQ da mpox</em>; Nota Técnica Conjunta nº 3/2025-DATHI/DPNI/CGLAB/SVSA/MS.
        </Fonte>
      </Secao>

      <Secao id="risco" numero="06" titulo="Quem tem maior risco">
        <p>
          A maioria dos casos evolui de forma leve a moderada, e os sintomas costumam desaparecer em
          duas a quatro semanas. O período pode ser mais longo em pessoas imunocomprometidas. O risco
          de forma grave é maior sobretudo entre pessoas com HIV avançado ou não controlado e pessoas
          com o sistema imunológico comprometido.
        </p>
        <p>
          Viver com HIV não significa, por si só, que a doença será grave. O que pesa é o estado
          imunológico, e é justamente por isso que a vacinação é direcionada por faixa de CD4.
        </p>
        <Fonte>
          Ministério da Saúde, <em>FAQ da mpox</em> e página <em>Mpox</em>.
        </Fonte>
      </Secao>

      <Secao id="tratamento" numero="07" titulo="Tratamento">
        <p>
          Não há medicamento específico contra a mpox. O tratamento é de suporte: alívio da dor,
          hidratação, cuidados com a pele e higiene das lesões, além da prevenção e do tratamento de
          complicações e sequelas. É por isso que o diagnóstico precoce importa: ele encurta o tempo
          até o cuidado e reduz o risco de transmissão para outras pessoas.
        </p>
        <Fonte>
          Ministério da Saúde, <em>FAQ da mpox</em>, resposta a “Existe tratamento?”.
        </Fonte>
      </Secao>

      <Secao id="onde" numero="08" titulo="Onde procurar no Rio de Janeiro">
        <div className="prev-duas-colunas">
          <div>
            <h3>Unidade Básica de Saúde</h3>
            <p>
              É a primeira porta para avaliação de sintomas. A vacina, no entanto, não é aplicada nas
              UBS.
            </p>
          </div>
          <div>
            <h3>INI/Fiocruz</h3>
            <p>
              O Instituto Nacional de Infectologia Evandro Chagas é unidade de referência para casos
              suspeitos ou confirmados de mpox, com pronto atendimento 24 horas, todos os dias, na
              Avenida Brasil, 4.365.
            </p>
          </div>
        </div>
        <Fonte>
          Fiocruz, <em>INI/Fiocruz é unidade de referência para casos de mpox</em>; Ministério da
          Saúde, <em>FAQ da mpox</em>.
        </Fonte>
      </Secao>

      <section className="prev-fontes" aria-labelledby="fontes-titulo">
        <h2 id="fontes-titulo">Documentos consultados</h2>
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
        <p className="prev-rodape-texto">
          Esta página não contém recomendação própria. Se uma orientação mudar, ela muda primeiro no
          documento oficial e depois aqui.
        </p>
      </section>
    </div>
  );
}
