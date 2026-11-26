/**
 * Prova que entidade HTML de feed sai decodificada do coletor até a tela.
 *
 * Roda com:  pnpm test:entidades
 *
 * Os casos são reais: os títulos com `&#231;` vieram do D1 em 26/11 ("Refor&#231;o
 * e preven&#231;&#227;o: …"), e o resumo escapado é o formato do Google News. O
 * teste chama o caminho de entrada — `interpretarFeed` e `decodificarEntidades` —
 * e confere o texto que chega ao banco e à tela, não a regex por dentro.
 */
import { decodificarEntidades } from '../src/entidades.ts';
import { limparTituloAgregador, trechoUtil } from '../src/texto.ts';
import { chaveTitulo, interpretarFeed, limparTextoFeed } from '../worker/coletor.ts';

const falhas: string[] = [];
const conferir = (condicao: boolean, mensagem: string) => {
  if (!condicao) falhas.push(mensagem);
};

const igual = (obtido: unknown, esperado: unknown, o_que: string) =>
  conferir(
    obtido === esperado,
    `${o_que}: esperado ${JSON.stringify(esperado)}, veio ${JSON.stringify(obtido)}`,
  );

// 1. Numéricas decimais e hexadecimais: o que os agregadores entregam.
igual(decodificarEntidades('Refor&#231;o'), 'Reforço', '&#231; decimal');
igual(decodificarEntidades('Refor&#xE7;o'), 'Reforço', '&#xE7; hexadecimal maiúsculo');
igual(decodificarEntidades('preven&#xe7;&#227;o'), 'prevenção', 'hexadecimal minúsculo');
igual(decodificarEntidades('vacina&#231;&#227;o'), 'vacinação', 'duas numéricas seguidas');

// 2. As nomeadas que os feeds em português usam.
igual(decodificarEntidades('vacina&ccedil;&atilde;o'), 'vacinação', '&ccedil; e &atilde;');
igual(decodificarEntidades('Mpox &amp; sa&uacute;de'), 'Mpox & saúde', '&amp; e &uacute;');
igual(decodificarEntidades('&ldquo;dose&rdquo;&nbsp;nova'), '“dose” nova', 'tipográficas e &nbsp;');

// 3. O que não se conhece fica como veio: inventar caractere seria pior.
igual(decodificarEntidades('&naoexiste;'), '&naoexiste;', 'entidade desconhecida');
igual(decodificarEntidades('&constructor;'), '&constructor;', 'nome herdado de Object.prototype');
igual(decodificarEntidades('R$ & sem entidade'), 'R$ & sem entidade', 'e comercial solto');
igual(decodificarEntidades('&#xD800;'), '&#xD800;', 'substituto Unicode fora da faixa');

// 4. Caminho de entrada do feed: título e resumo saem limpos, e o resumo escapado
//    (link do agregador + <font> do veículo) perde a marcação.
const xml = `<?xml version="1.0"?><rss><channel>
<item>
  <title>Refor&#231;o e preven&#231;&#227;o: Rio de Janeiro recebe novas doses de vacina contra a mpox</title>
  <link>https://exemplo.test/materia-1</link>
  <description>&lt;a href="https://news.google.com/rss/articles/CBMiMEXX"&gt;Refor&#231;o&lt;/a&gt;&amp;nbsp;&amp;nbsp;&lt;font color="#6f6f6f"&gt;Veículo&lt;/font&gt; A Secretaria recebeu 8 mil doses.</description>
  <pubDate>Wed, 26 Nov 2026 12:00:00 GMT</pubDate>
  <source>Veículo</source>
</item>
</channel></rss>`;

const [item] = interpretarFeed(xml, 'Fonte padrão');
igual(
  item.titulo,
  'Reforço e prevenção: Rio de Janeiro recebe novas doses de vacina contra a mpox',
  'título do feed',
);
conferir(!item.descricao.includes('<'), `resumo manteve marcação: ${item.descricao}`);
conferir(!item.descricao.includes('&#'), `resumo manteve entidade: ${item.descricao}`);
conferir(
  item.descricao.includes('A Secretaria recebeu 8 mil doses.'),
  `resumo perdeu o texto da matéria: ${item.descricao}`,
);

// 5. A chave de deduplicação nasce do título já decodificado — é ela que mantém o
//    mesmo caso reconhecido como o mesmo depois do backfill.
igual(
  chaveTitulo(item.titulo),
  chaveTitulo(
    'Reforço e prevenção: Rio de Janeiro recebe novas doses de vacina contra a mpox',
  ),
  'chave do título decodificado',
);
conferir(
  chaveTitulo('Refor&#231;o') !== chaveTitulo('Reforço'),
  'título sujo e limpo precisam gerar chaves diferentes; o backfill depende disso',
);

// 6. A limpeza do feed não come texto: só remove o que tem forma de tag.
igual(limparTextoFeed('Taxa &lt;100 por mil habitantes'), 'Taxa <100 por mil habitantes', 'menor-que no texto');
igual(limparTextoFeed('Sobe o número &lt;font color="#6f6f'), 'Sobe o número', 'tag cortada no meio');
igual(limparTextoFeed('Vacina aplicada &lt;'), 'Vacina aplicada', 'menor-que solto no fim');

// 7. A exibição limpa o que já estiver gravado sujo no banco.
igual(limparTituloAgregador('Refor&#231;o e preven&#231;&#227;o - Veículo'), 'Reforço e prevenção', 'título na tela');
igual(trechoUtil('Título', 'Vacina&#231;&#227;o retomada com 8 mil doses'), 'Vacinação retomada com 8 mil doses', 'trecho na tela');

if (falhas.length > 0) {
  console.error(`\nFALHOU em ${falhas.length} verificação(ões):`);
  for (const f of falhas) console.error('  ' + f);
  process.exit(1);
}

console.log('OK: entidade numérica e nomeada sai decodificada do feed, e o título sujo já gravado é limpo na tela.');
