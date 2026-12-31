/**
 * menu-lista.js — menu flutuante das matérias com índice
 * Uma bolinha com o play abre "Índice" e "Fale com o curador". O índice é um
 * painel que sobe de baixo, com rótulos curtos, e substitui o índice do topo.
 */
(function () {
  'use strict';

  const content = document.getElementById('dsi-post-content');
  if (!content) return;
  const titulos = Array.from(content.querySelectorAll('h2[id]')); // ids vêm do post-toc.js
  if (titulos.length < 2) return;

  // Rótulos curtos e grupos só nas listas; nas demais matérias o título vai inteiro.
  const lista = document.body.classList.contains('dsi-lista-topo');
  const maiuscula = s => s.charAt(0).toUpperCase() + s.slice(1);

  // ---- Rótulo curto e grupo de cada H2 ----
  const itens = titulos.map(h => {
    const t = h.textContent.trim();
    const curto = (rotulo, grupo) => ({ alvo: h, rotulo, grupo });
    let m;
    if (!lista) return curto(t, 'materia');
    if (/^Novidades/i.test(t)) return curto('Novidades', 'lista');
    if ((m = t.match(/mais (vistos|vistas)/i))) return curto('Mais ' + m[1].toLowerCase(), 'lista');
    if (/^(Lista de )?melhores .*por gênero/i.test(t)) return curto('Por gênero', 'lista');
    // "Melhores comédias na Netflix" vira "Comédias"; "Melhores filmes de ação…" vira "Ação".
    if (/^Melhores/i.test(t)) {
      const genero = t.replace(/\s+(na|da) Netflix( no Brasil)?|\s+(no|do) Globoplay|\s+(no|do) (Amazon )?Prime Video/gi, '')
        .replace(/^Melhores\s+((filmes|séries)\s+(de\s+)?(?=\S))?/i, '');
      return curto(/^(filmes|séries)?$/i.test(genero) ? 'Melhores' : maiuscula(genero), 'lista');
    }
    if (/^Originais/i.test(t)) return curto('Originais', 'lista');
    if ((m = t.match(/^Lançamentos.*?(20\d\d)/i))) return curto('Lançamentos ' + m[1], 'lista');
    if ((m = t.match(/^Como encontrar .*?(Netflix|Globoplay|Prime Video)/i))) return curto('Como buscar na ' + m[1], 'ajuda');
    if (/^O que (é|quer dizer)/i.test(t)) return curto('Sobre o gênero', 'ajuda');
    if (/^Como selecionamos/i.test(t)) return curto('Como escolhemos', 'ajuda');
    if (/^Quanto custa/i.test(t)) return curto('Preço da assinatura', 'ajuda');
    const limpo = t.replace(/\s+(na|da) Netflix( no Brasil)?|\s+(no|do) Globoplay/gi, '');
    if (/^(Como|Perguntas|Mais listas|Veja)/i.test(t)) return curto(limpo, 'ajuda');
    return curto(limpo, 'generos');
  });

  // "Ação e aventura", "Ação e crime"… viram "Aventura", "Crime" sob um título só
  let tituloGeneros = 'Seções';
  const generos = itens.filter(i => i.grupo === 'generos');
  const prefixo = generos.length > 2 && generos[0].rotulo.match(/^(.+?) e /);
  if (prefixo && generos.every(i => i.rotulo.startsWith(prefixo[0]))) {
    tituloGeneros = prefixo[1] + ' e outros gêneros';
    generos.forEach(i => { i.rotulo = maiuscula(i.rotulo.slice(prefixo[0].length)); });
  }

  // ---- Monta o menu ----
  const el = (tag, classe, texto) => {
    const n = document.createElement(tag);
    if (classe) n.className = classe;
    if (texto) n.textContent = texto;
    return n;
  };
  const botao = (classe, texto) => {
    const b = el('button', classe, texto);
    b.type = 'button';
    return b;
  };

  const raiz   = el('div', 'dsi-menu');
  const fundo  = el('div', 'dsi-menu__fundo');
  const bola   = botao('dsi-menu__bola');
  const cartao = el('div', 'dsi-menu__cartao');
  const abrir  = botao('dsi-menu__opcao', '☰ Índice');
  const curador = botao('dsi-menu__opcao dsi-menu__opcao--curador', 'Fale com o curador');
  const folha  = el('div', 'dsi-menu__folha');
  const fechar = botao('dsi-menu__fechar', '✕ Fechar índice');

  cartao.append(el('p', 'dsi-menu__titulo', 'Como posso ajudar?'), abrir, curador);
  folha.setAttribute('role', 'dialog');
  folha.setAttribute('aria-label', 'Índice do artigo');

  [['materia', 'Nesta matéria'], ['lista', 'Na lista'], ['generos', tituloGeneros], ['ajuda', 'Ajuda']].forEach(([grupo, nome]) => {
    const doGrupo = itens.filter(i => i.grupo === grupo);
    if (!doGrupo.length) return;
    const grade = el('div', 'dsi-menu__grade' + (grupo === 'ajuda' || (grupo === 'materia' && doGrupo.length <= 10) ? ' dsi-menu__grade--uma' : ''));
    doGrupo.forEach(i => {
      const a = el('a', '', i.rotulo);
      a.href = '#' + i.alvo.id;
      a.dataset.engModulo = 'sumario';
      a.addEventListener('click', e => {
        e.preventDefault();
        estado('');
        const topo = () => i.alvo.getBoundingClientRect().top + window.scrollY - 80;
        window.scrollTo({ top: topo(), behavior: 'smooth' });
        // Imagem e vídeo carregando no caminho empurram o título: um acerto só,
        // cancelado se o leitor tocar na tela antes.
        const acerto = setTimeout(() => {
          if (Math.abs(i.alvo.getBoundingClientRect().top - 80) > 8) window.scrollTo({ top: topo(), behavior: 'smooth' });
        }, 1200);
        window.addEventListener('touchstart', () => clearTimeout(acerto), { once: true, passive: true });
        if (history.pushState && location.hash !== '#' + i.alvo.id) {
          history.pushState(null, '', '#' + i.alvo.id);
        }
      });
      grade.appendChild(a);
    });
    folha.append(el('p', 'dsi-menu__titulo', nome), grade);
  });
  folha.appendChild(fechar);
  raiz.append(fundo, cartao, folha, bola);

  // ---- Estados: '' (fechado), 'opcoes', 'indice' ----
  function estado(qual) {
    raiz.dataset.aberto = qual;
    bola.setAttribute('aria-expanded', qual ? 'true' : 'false');
    bola.setAttribute('aria-label', qual ? 'Fechar menu' : 'Abrir índice e curador');
  }
  estado('');

  bola.addEventListener('click', () => {
    // O curador é montado por outro script; sem ele, a opção some.
    curador.hidden = !document.querySelector('.dsi-bh-bolha');
    estado(raiz.dataset.aberto ? '' : 'opcoes');
  });
  abrir.addEventListener('click', () => { estado('indice'); folha.querySelector('a').focus(); });
  fechar.addEventListener('click', () => { estado(''); bola.focus(); });
  fundo.addEventListener('click', () => estado(''));
  curador.addEventListener('click', () => {
    estado('');
    const chat = document.querySelector('.dsi-bh-bolha');
    if (chat) chat.click();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && raiz.dataset.aberto) { estado(''); bola.focus(); }
  });

  document.body.appendChild(raiz);
  document.body.classList.add('dsi-menu-ativo');
})();
