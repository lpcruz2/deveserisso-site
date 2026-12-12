/**
 * Engajamento (2026-12-06): registra na base propria do site o clique em links
 * que saem do site (plataforma de streaming, trailer, afiliado, rede social),
 * em links internos e em botoes da materia (tudo dentro de <main>) e em modulos
 * marcados com data-eng-modulo. O bloco e reconhecido pela classe do HTML, sem
 * precisar editar os posts (2026-12-12).
 *
 * Nao guarda IP, nao guarda a URL de destino (so o dominio) e nao usa cookie
 * nem identificador no navegador nesta fase. O envio e por sendBeacon, que nao
 * atrasa a navegacao.
 *
 * Em posts, mede tambem ate onde a materia foi lida (tipo 'exibicao').
 *
 * Marcacao opcional no HTML:
 *   data-filme="Titulo"        no link ou num ancestral: o filme do clique
 *   data-eng-modulo="nome"     no link ou num ancestral: de qual modulo veio
 *   data-eng-pos="3"           posicao do item no modulo (comeca em 1)
 */
( function () {
	'use strict';

	var cfg = window.dsiEng;
	if ( ! cfg || ! cfg.url ) { return; }

	var siteHost = location.hostname.replace( /^www\./, '' );
	var ultimo = { href: '', t: 0 };
	var PLATAFORMA_BUSCA = /(^|\.)(netflix|primevideo|disneyplus|globoplay\.globo|max|hbomax|telecine|telecineplay|paramountplus|mubi|justwatch)\./i;

	function texto( s, max ) {
		return String( s || '' ).replace( /\s+/g, ' ' ).trim().slice( 0, max );
	}

	// Copia para o Google Analytics (o Cloudflare Zaraz le o dataLayer). O bloco
	// vai no nome do evento para aparecer no relatorio sem configurar dimensao:
	// clique_box_netflix_assistir, botao_trailer. O texto clicado vai em
	// event_label, dimensao que a propriedade do GA4 ja tem cadastrada.
	function paraAnalytics( evento, rotulo ) {
		var nome = ( evento.tipo === 'acao' ? 'botao_' : 'clique_' ) + ( evento.modulo || 'saida' );
		window.dataLayer = window.dataLayer || [];
		window.dataLayer.push( {
			event: nome.replace( /[^a-z0-9_]/gi, '_' ).slice( 0, 40 ),
			destino: evento.alvo || evento.host || '',
			event_label: texto( rotulo, 100 ),
			filme: evento.filme || ''
		} );
	}

	function enviar( evento, rotulo ) {
		paraAnalytics( evento, rotulo );
		var corpo = JSON.stringify( { eventos: [ evento ] } );
		try {
			// text/plain: pedido simples, sem preflight; o servidor le o corpo cru.
			if ( navigator.sendBeacon && navigator.sendBeacon( cfg.url, new Blob( [ corpo ], { type: 'text/plain' } ) ) ) {
				return;
			}
		} catch ( e ) { /* cai no fetch */ }
		try {
			fetch( cfg.url, { method: 'POST', body: corpo, keepalive: true, headers: { 'Content-Type': 'text/plain' } } );
		} catch ( e ) { /* sem rede: perde o evento, sem erro na pagina */ }
	}

	// Filme do clique, do mais confiavel pro menos: atributo, busca na propria
	// URL de destino (?q=Titulo), titulo do cartao e, por fim, a propria critica.
	function filmeDo( a, url ) {
		var no = a.closest( '[data-filme]' );
		if ( no ) { return texto( no.getAttribute( 'data-filme' ), 160 ); }
		// A busca na URL so vale em plataforma conhecida: em outro site, ?q= pode
		// ser qualquer texto e nao e titulo de filme.
		if ( PLATAFORMA_BUSCA.test( url.hostname ) ) {
			var p = url.searchParams;
			var busca = p.get( 'q' ) || p.get( 'phrase' ) || p.get( 'query' ) || p.get( 'search' ) || p.get( 'k' );
			if ( busca ) { return texto( busca, 160 ); }
		}
		var cartao = a;
		for ( var i = 0; i < 4 && cartao.parentElement; i++ ) {
			cartao = cartao.parentElement;
			if ( cartao.tagName === 'BODY' || cartao.tagName === 'MAIN' ) { break; }
			// So vale um cartao: UM titulo e poucos links. Com varios titulos ou
			// links, o ancestral ja e uma secao inteira.
			var hs = cartao.querySelectorAll( 'h2, h3, h4' );
			if ( hs.length === 1 && cartao.querySelectorAll( 'a[href]' ).length <= 4 ) { return texto( hs[ 0 ].textContent, 160 ); }
			if ( hs.length > 1 ) { break; }
		}
		return texto( cfg.filme, 160 );
	}

	// De qual bloco veio o clique. A marca data-eng-modulo vale mais; sem ela, a
	// classe do bloco. '' = fora da materia (menu, rodape).
	var BLOCOS = [
		[ '.dsi-bh-painel, .dsi-bh-bolha', 'curador' ],
		[ '.dsi-parecidos', 'parecidos' ],
		[ '.dsi-related', 'relacionados' ],
		[ '.dsi-single__author-card, .dsi-single__byline', 'autor' ],
		[ '.dsi-single__tags', 'tags' ],
		[ '.dsi-aval-wrap', 'avaliacao' ],
		[ '.dsi-newsletter', 'newsletter' ],
		[ '.dsi-toc__link', 'sumario' ],
		[ '.lyte-wrapper', 'trailer' ],
		[ '.boxfilmes', 'boxfilmes' ],
		[ '.dsi-prose', 'texto' ],
		[ 'main', 'pagina' ]
	];

	function moduloDo( el ) {
		var marcado = el.closest( '[data-eng-modulo]' );
		if ( marcado ) { return marcado.getAttribute( 'data-eng-modulo' ); }
		// "Ver o Top 10 completo" fica fora da grade dos boxes.
		if ( el.matches( '.dsi-prose a.go' ) ) { return 'box_netflix_lista'; }
		// Box das listas da Netflix: separa por tipo de link.
		if ( el.closest( '.dsi-nf-card, .dsi-nf-grid' ) && ! el.closest( BLOCOS[ 3 ][ 0 ] + ', ' + BLOCOS[ 4 ][ 0 ] ) ) {
			if ( /netflix\.com$/i.test( el.hostname || '' ) ) { return 'box_netflix_assistir'; }
			if ( el.classList.contains( 'b' ) ) { return 'box_netflix_critica'; }
			return 'box_netflix_texto';
		}
		for ( var i = 0; i < BLOCOS.length; i++ ) {
			if ( el.closest( BLOCOS[ i ][ 0 ] ) ) { return BLOCOS[ i ][ 1 ]; }
		}
		return '';
	}

	function repetido( chave ) {
		// O mesmo clique pode chegar por click e auxclick: ignora repeticao em 1 s.
		var agora = Date.now();
		if ( ultimo.href === chave && agora - ultimo.t < 1000 ) { return true; }
		ultimo = { href: chave, t: agora };
		return false;
	}

	function posicaoDo( el ) {
		var no = el.closest( '[data-eng-pos]' );
		return no ? parseInt( no.getAttribute( 'data-eng-pos' ), 10 ) : null;
	}

	// Botao (voto, setas, trailer): so dentro da materia. Os do Curador ja vao
	// para o Google Analytics com nome proprio.
	function tratarBotao( b ) {
		if ( ! b.closest( 'main' ) ) { return; }
		var modulo = moduloDo( b );
		// Sem contador nem emoji no rotulo ("21 Gostei" vira "Gostei"). O player
		// do trailer guarda HTML no texto, entao vai so o nome do bloco.
		var bruto = modulo === 'trailer' ? modulo : b.getAttribute( 'aria-label' ) || b.textContent || modulo;
		var rotulo = texto( String( bruto ).replace( /[\ud800-\udbff][\udc00-\udfff]|[0-9]+/g, '' ).trim() || modulo, 80 );
		if ( repetido( modulo + '|' + rotulo ) ) { return; }
		enviar( {
			tipo: 'acao',
			modulo: modulo,
			posicao: posicaoDo( b ),
			alvo: rotulo,
			filme: texto( cfg.filme, 160 ),
			post_id: cfg.post || null,
			pagina: location.pathname,
			host: ''
		}, rotulo );
	}

	function tratar( e ) {
		if ( ! e.target || ! e.target.closest ) { return; }
		var a = e.target.closest( 'a[href]' );
		if ( ! a ) {
			var b = e.type === 'click' && e.target.closest( 'button, .lyte-wrapper' );
			if ( b ) { tratarBotao( b ); }
			return;
		}
		var url;
		try { url = new URL( a.href, location.href ); } catch ( x ) { return; }
		if ( url.protocol !== 'http:' && url.protocol !== 'https:' ) { return; }

		var externo = url.hostname.replace( /^www\./, '' ) !== siteHost;
		var modulo = moduloDo( a );
		// Interno fora da materia e navegacao comum (menu, rodape): nao conta.
		if ( ! externo && ! modulo ) { return; }
		if ( repetido( url.href ) ) { return; }

		var img = a.querySelector( 'img[alt]' );
		var ancora = texto( a.textContent, 100 ) || texto( a.getAttribute( 'aria-label' ) || ( img && img.alt ), 100 );
		// Foto de cartao nao tem texto: vale o titulo do cartao.
		var cartao = ! ancora && a.closest( '.dsi-card, .dsi-parecidos__card' );
		var titulo = cartao && cartao.querySelector( 'h2, h3, h4' );
		if ( titulo ) { ancora = texto( titulo.textContent, 100 ); }

		var evento = {
			tipo: externo ? 'clique_saida' : 'clique_interno',
			modulo: modulo,
			posicao: posicaoDo( a ),
			filme: filmeDo( a, url ),
			post_id: cfg.post || null,
			pagina: location.pathname
		};
		if ( externo ) { evento.host = url.hostname; }
		else {
			evento.host = '';
			// Para onde o link leva. No indice o destino e a propria pagina, entao
			// guarda o topico clicado.
			evento.alvo = modulo === 'sumario' ? texto( ancora, 80 ) : url.pathname + url.hash;
		}
		enviar( evento, ancora );
	}

	// Leitura da materia (2026-12-12): ate onde a pessoa chegou no texto e quais
	// intertitulos ficaram na tela. Cada marca vale depois de ~2 s parada na tela,
	// pra quem so desliza ate o fim nao contar como leitura. So em posts.
	function medirLeitura() {
		var corpo = cfg.post && document.querySelector( 'main .dsi-prose' );
		if ( ! corpo ) { return; }
		var marcas = [ 0, 25, 50, 75, 100 ];
		var titulos = Array.prototype.slice.call( corpo.querySelectorAll( 'h2' ) );
		var segundos = 0;
		var antes = { pct: -1, na_tela: [] };
		var fila = [];

		function registrar( modulo, alvo, posicao ) {
			fila.push( {
				tipo: 'exibicao', modulo: modulo, alvo: alvo, posicao: posicao,
				filme: texto( cfg.filme, 160 ), post_id: cfg.post, pagina: location.pathname, host: ''
			} );
		}

		function despachar() {
			if ( ! fila.length ) { return; }
			var lote = JSON.stringify( { eventos: fila.splice( 0, 20 ) } );
			try {
				if ( navigator.sendBeacon && navigator.sendBeacon( cfg.url, new Blob( [ lote ], { type: 'text/plain' } ) ) ) { return; }
			} catch ( e ) { /* cai no fetch */ }
			try {
				fetch( cfg.url, { method: 'POST', body: lote, keepalive: true, headers: { 'Content-Type': 'text/plain' } } );
			} catch ( e ) { /* sem rede: perde, sem erro na pagina */ }
		}

		var relogio = setInterval( function () {
			if ( document.visibilityState !== 'visible' ) { return; }
			segundos++;
			var altura = window.innerHeight;
			var r = corpo.getBoundingClientRect();
			var pct = r.height ? ( altura - r.top ) / r.height * 100 : -1;
			var firme = Math.min( pct, antes.pct ); // visto em duas batidas seguidas
			antes.pct = pct;
			// A marca 0 e "abriu e ficou 2 s", mesmo com o texto abaixo da primeira tela.
			while ( marcas.length && ( marcas[ 0 ] === 0 ? segundos >= 2 : firme >= marcas[ 0 ] ) ) {
				var m = marcas.shift();
				registrar( 'leitura', String( m ), Math.min( segundos, 999 ) );
				// No Google Analytics vao so as quatro marcas, sem os intertitulos.
				if ( m ) {
					window.dataLayer = window.dataLayer || [];
					window.dataLayer.push( { event: 'leitura_' + m, destino: String( m ), filme: texto( cfg.filme, 160 ) } );
				}
			}
			var na_tela = titulos.filter( function ( h ) {
				var t = h.getBoundingClientRect();
				return t.height && t.top >= 0 && t.bottom <= altura;
			} );
			na_tela.forEach( function ( h ) {
				if ( h.dsiVisto || antes.na_tela.indexOf( h ) < 0 ) { return; }
				h.dsiVisto = true;
				registrar( 'secao', texto( h.textContent, 80 ), titulos.indexOf( h ) + 1 );
			} );
			antes.na_tela = na_tela;
			// Junta por alguns segundos pra mandar menos pedidos ao servidor.
			if ( segundos % 5 === 0 ) { despachar(); }
			if ( segundos >= 900 ) { despachar(); clearInterval( relogio ); }
		}, 1000 );

		document.addEventListener( 'visibilitychange', function () {
			if ( document.visibilityState === 'hidden' ) { despachar(); }
		} );
		window.addEventListener( 'pagehide', despachar );
	}

	medirLeitura();
	document.addEventListener( 'click', tratar, true );
	document.addEventListener( 'auxclick', function ( e ) { if ( e.button === 1 ) { tratar( e ); } }, true );
} )();
