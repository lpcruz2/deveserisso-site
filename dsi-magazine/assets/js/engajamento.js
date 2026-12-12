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
	// clique_box_netflix_assistir, botao_trailer.
	function paraAnalytics( evento ) {
		var nome = ( evento.tipo === 'acao' ? 'botao_' : 'clique_' ) + ( evento.modulo || 'saida' );
		window.dataLayer = window.dataLayer || [];
		window.dataLayer.push( {
			event: nome.replace( /[^a-z0-9_]/gi, '_' ).slice( 0, 40 ),
			destino: evento.alvo || evento.host || '',
			filme: evento.filme || ''
		} );
	}

	function enviar( evento ) {
		paraAnalytics( evento );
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
		} );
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
			evento.alvo = url.pathname + url.hash; // para onde o link leva
		}
		enviar( evento );
	}

	document.addEventListener( 'click', tratar, true );
	document.addEventListener( 'auxclick', function ( e ) { if ( e.button === 1 ) { tratar( e ); } }, true );
} )();
