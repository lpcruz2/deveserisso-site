/**
 * Engajamento (2026-12-06): registra na base propria do site o clique em links
 * que saem do site (plataforma de streaming, trailer, afiliado, rede social) e
 * o clique em modulos internos marcados com data-eng-modulo.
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

	function enviar( evento ) {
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

	function tratar( e ) {
		var a = e.target && e.target.closest ? e.target.closest( 'a[href]' ) : null;
		if ( ! a ) { return; }
		var url;
		try { url = new URL( a.href, location.href ); } catch ( x ) { return; }
		if ( url.protocol !== 'http:' && url.protocol !== 'https:' ) { return; }

		var modulo = a.closest( '[data-eng-modulo]' );
		var externo = url.hostname.replace( /^www\./, '' ) !== siteHost;
		// Interno so conta dentro de modulo marcado; sem marca, e navegacao comum.
		if ( ! externo && ! modulo ) { return; }

		// O mesmo clique pode chegar por click e auxclick: ignora repeticao em 1 s.
		var agora = Date.now();
		if ( ultimo.href === url.href && agora - ultimo.t < 1000 ) { return; }
		ultimo = { href: url.href, t: agora };

		var posNo = a.closest( '[data-eng-pos]' );
		var evento = {
			tipo: externo ? 'clique_saida' : 'clique_interno',
			modulo: modulo ? modulo.getAttribute( 'data-eng-modulo' ) : '',
			posicao: posNo ? parseInt( posNo.getAttribute( 'data-eng-pos' ), 10 ) : null,
			filme: filmeDo( a, url ),
			post_id: cfg.post || null,
			pagina: location.pathname
		};
		if ( externo ) { evento.host = url.hostname; }
		else { evento.host = ''; }
		enviar( evento );
	}

	document.addEventListener( 'click', tratar, true );
	document.addEventListener( 'auxclick', function ( e ) { if ( e.button === 1 ) { tratar( e ); } }, true );
} )();
