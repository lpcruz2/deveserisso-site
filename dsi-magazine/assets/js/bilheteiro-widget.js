/**
 * Widget flutuante do Bilheteiro, acessível de qualquer página do site.
 * Reaproveita 100% o backend da Jornada do Espectador (mesmos endpoints
 * REST usados pelo CineQuiz-deveserisso) -- aqui só muda a apresentação:
 * um chat flutuante em vez da jornada com Corredor/Emoção. Como nenhum
 * minigame roda antes, contexto_minigames sempre marca os dois como
 * pulados; o bilheteiro já sabe perguntar gênero/emoção direto
 * (dsi_bilheteiro_proxima_pergunta em functions.php, seção 31).
 */
( function () {
	'use strict';

	var BILHETEIRO_CHAT_ENDPOINT = 'https://deveserisso.com.br/wp-json/dsi/v1/bilheteiro-chat';
	var CINEQUIZ_ENDPOINT        = 'https://deveserisso.com.br/wp-json/dsi/v1/recomendar-filme';
	var FEEDBACK_ENDPOINT        = 'https://deveserisso.com.br/wp-json/dsi/v1/recomendacao-feedback';
	var PERGUNTAR_ENDPOINT       = 'https://deveserisso.com.br/wp-json/dsi/v1/bilheteiro-perguntar';
	// A2UI fase 1 (2026-09-29): cartao de avaliacao. O servidor descreve a
	// tela em JSON (protocolo A2UI v0.9) e este widget desenha so o catalogo
	// abaixo: Card, Column, Row, Image, Text, Button e a funcao openUrl.
	var CURADOR_ACAO_ENDPOINT    = 'https://deveserisso.com.br/wp-json/dsi/v1/curador-acao';
	var A2UI_CATALOGO            = 'https://deveserisso.com.br/a2ui/curador/v1';
	var A2UI_HOSTS_IMAGEM        = [ 'deveserisso.com.br', 'image.tmdb.org' ];
	var A2UI_HOSTS_LINK          = [ 'deveserisso.com.br' ];
	var NEWSLETTER_ENDPOINT      = 'https://deveserisso.com.br/wp-json/dsi/v1/bilheteiro-newsletter';
	// Conversa sobre o filme (2026-10-06): na pagina de um filme/serie com ficha
	// (window.dsiBhPagina, posto pelo tema), a pessoa escolhe entre conversar
	// sobre o titulo e pedir recomendacao. A resposta espera ao menos 3 s
	// (decisao do gestor) pra nao parecer metralhadora.
	var CONVERSA_FILME_ENDPOINT  = 'https://deveserisso.com.br/wp-json/dsi/v1/bilheteiro-conversa-filme';
	var ATRASO_CONVERSA_MS       = 3000;
	// A partir de quantas mensagens do usuario (qualquer tipo, preferencia
	// ou pergunta) o bot oferece cadastro na newsletter (2026-09-24, pedido
	// do gestor: "a pessoa pode falar infinitamente... mas não ganho nada
	// com isso"). Ver talvezPedirEmail() mais abaixo.
	// Descido de 10 pra 8 (2026-09-25, pedido do gestor apos a analise dos
	// ultimos 3 dias): nenhuma conversa real passou de 8 mensagens nesse
	// periodo, entao 10 nunca chegava a disparar de verdade.
	var LIMITE_MENSAGENS_PEDIR_EMAIL = 8;
	// A partir de quantas mensagens (sem email capturado) o bot avisa que a
	// conversa vai precisar reiniciar (2026-09-24, pedido do gestor).
	var LIMITE_MENSAGENS_AVISO = 15;
	var EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
	// Botoes de genero da abertura na LP -- sempre 6, grade de 3 por linha
	// (2026-09-25, pedido do gestor). Espelhado no HTML pre-carregado de
	// page-filme-serie-bom-assistir-hoje.php.
	var GENEROS_LP = [ 'Ação', 'Comédia', 'Terror', 'Romance', 'Drama', 'Suspense' ];

	function gerarSessaoId() {
		if ( window.crypto && crypto.randomUUID ) return crypto.randomUUID();
		return 'sessao-' + Date.now() + '-' + Math.random().toString( 36 ).slice( 2 );
	}

	function valorOuVazio( v ) {
		return ( v === null || v === undefined || v === '__sem_preferencia__' ) ? '' : v;
	}

	function escapeHtml( s ) {
		var d = document.createElement( 'div' );
		d.textContent = s || '';
		return d.innerHTML;
	}

	// Texto do modelo em paragrafos (2026-10-10): o servidor separa as ideias
	// com linha em branco; cada bloco vira um <p>. Recebe texto puro e escapa.
	function paragrafosHtml( texto ) {
		return String( texto || '' ).split( /\n\s*\n/ ).map( function ( p ) { return p.trim(); } ).filter( Boolean ).map( function ( p ) {
			return '<p class="dsi-bh-p">' + escapeHtml( p ) + '</p>';
		} ).join( '' );
	}

	// https e host na lista (ou subdominio) -- mesma regra do servidor
	// (dsi_a2ui_url_permitida). Imagem e link do cartao passam por aqui.
	function urlPermitida( url, hosts ) {
		if ( typeof url !== 'string' || url === '' || url.length > 500 ) return false;
		var u;
		try { u = new URL( url ); } catch ( e ) { return false; }
		if ( u.protocol !== 'https:' || u.username || u.password ) return false;
		return hosts.some( function ( h ) { return u.hostname === h || u.hostname.slice( -h.length - 1 ) === '.' + h; } );
	}

	// Resposta de "é bom?" traz o link da critica (2026-09-28). Roda sobre
	// texto ja escapado e so vira link endereco do proprio site.
	function linkarCriticas( htmlEscapado ) {
		return htmlEscapado.replace( /https:\/\/deveserisso\.com\.br\/[A-Za-z0-9\/_%.-]*[A-Za-z0-9\/_%-]/g, function ( url ) {
			return '<a href="' + url + '" target="_blank" rel="noopener">Ler a crítica</a>';
		} );
	}

	// Persistencia em localStorage (decisao do gestor 2026-09-21: "queria
	// salvar no local storage para a pessoa sempre ter as recomendacoes").
	// So client-side, nenhuma mudanca no backend -- guarda so preferencia de
	// filme (sem IP/PII, mesma regra do resto do projeto), isolado por
	// origem (so deveserisso.com.br le). Expira em 7 dias pra nao acumular
	// pra sempre; try/catch em tudo porque localStorage pode falhar
	// (navegacao anonima, storage bloqueado).
	var STORAGE_KEY = 'dsi_bh_estado_v1';
	var STORAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

	function carregarEstadoSalvo() {
		try {
			var bruto = localStorage.getItem( STORAGE_KEY );
			if ( ! bruto ) return null;
			var dados = JSON.parse( bruto );
			if ( ! dados || ! dados.salvoEm || ( Date.now() - dados.salvoEm ) > STORAGE_TTL_MS ) return null;
			return dados;
		} catch ( e ) {
			return null;
		}
	}
	function salvarEstadoFn( dados ) {
		try {
			localStorage.setItem( STORAGE_KEY, JSON.stringify( dados ) );
		} catch ( e ) { /* localStorage indisponivel -- degrada pra sessao sem persistencia */ }
	}
	function limparEstadoSalvo() {
		try {
			localStorage.removeItem( STORAGE_KEY );
		} catch ( e ) {}
	}

	// Flag durável e SEPARADA do estado da conversa (2026-09-24) -- guarda
	// so um booleano (nunca o email em si, mesma regra de nao guardar PII no
	// client), pra nao pedir de novo em visitas futuras nem depois de
	// "reiniciar" (que limpa STORAGE_KEY mas nao deve apagar isso).
	var STORAGE_KEY_EMAIL = 'dsi_bh_email_capturado_v1';
	function emailJaCapturado() {
		try {
			return localStorage.getItem( STORAGE_KEY_EMAIL ) === '1';
		} catch ( e ) {
			return false;
		}
	}
	function marcarEmailCapturado() {
		try {
			localStorage.setItem( STORAGE_KEY_EMAIL, '1' );
		} catch ( e ) {}
	}

	// Ate 2026-09-22 o site rodava GTM e isso empurrava {event:eventName,...}
	// pro dataLayer (convencao de "evento customizado" que so o GTM sabe
	// escutar). Trocado por GA4 via gtag.js direto em 2026-09-23 (ver secao
	// 36 de functions.php) -- sem GTM no meio, aquele push virava so um
	// objeto solto no array, nunca processado por nada (achado do gestor
	// 2026-09-25: "nao temos mais GTM"). gtag.js define window.gtag() como
	// wrapper de dataLayer.push(arguments) -- a chamada correta pra um
	// evento customizado em GA4 e gtag('event', nome, params), nao mais um
	// push manual no array. Sem isso nao existe NENHUM jeito de saber quantos
	// filmes foram clicados: o log do bilheteiro (wp_dsi_bilheteiro_log) so
	// guarda quais filmes foram recomendados e o like/dislike agregado da
	// rodada, nunca qual link especifico a pessoa abriu.
	function track( eventName, params ) {
		// 2026-12-12: o gtag.js saiu em 15/10 (GA4 vai pelo Cloudflare Zaraz), e
		// os eventos deixaram de chegar. O Zaraz le o dataLayer.
		var dados = {};
		for ( var k in ( params || {} ) ) { dados[ k ] = params[ k ]; }
		dados.event = eventName;
		window.dataLayer = window.dataLayer || [];
		window.dataLayer.push( dados );
	}

	function injetarEstilos() {
		if ( document.getElementById( 'dsi-bh-estilos' ) ) return;
		var style = document.createElement( 'style' );
		style.id = 'dsi-bh-estilos';
		style.textContent =
			'.dsi-bh-bolha{position:fixed;right:20px;bottom:20px;z-index:9999;height:52px;' +
			'border-radius:999px;border:none;background:#822c00;color:#fff;font-size:14px;font-weight:600;' +
			'cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.25);display:flex;align-items:center;' +
			'justify-content:center;gap:8px;padding:0 18px;font-family:Manrope,system-ui,sans-serif;}' +
			'.dsi-bh-bolha:hover{background:#5f240a;}' +
			'.dsi-bh-bolha .dsi-bh-bolha-emoji{font-size:20px;}' +
			/* .dsi-bh-painel comeca escondido (display:none) -- so o JS mostra,
			   trocando pra classe .aberto, ao clicar na bolha (achado do gestor
			   2026-09-20: o atributo HTML "hidden" sozinho nao bastava, porque
			   um display:flex direto no seletor da classe tem a mesma
			   especificidade e um CSS de autor sempre vence o estilo nativo do
			   navegador pro atributo hidden -- o painel ficava visivel na tela
			   mesmo com hidden=true por dentro). */
			'.dsi-bh-painel{position:fixed;right:20px;bottom:82px;z-index:9999;width:340px;max-width:calc(100vw - 32px);' +
			'height:480px;max-height:calc(100vh - 140px);background:#f4eee2;color:#1d1a14;border-radius:10px;' +
			'box-shadow:0 12px 40px rgba(0,0,0,.3);display:none;flex-direction:column;overflow:hidden;' +
			'font-family:Manrope,system-ui,sans-serif;font-size:13px;}' +
			'.dsi-bh-painel.aberto{display:flex;}' +
			/* Botao de expandir (2026-09-22, pedido do gestor: "falta um botao
			   na web pra expandir o chat") -- so faz sentido em tela grande, o
			   celular ja fica em tela cheia sozinho (media query mais abaixo). */
			'.dsi-bh-painel.expandido{width:520px;height:min(720px,calc(100vh - 100px));}' +
			'.dsi-bh-cabecalho{background:#1d1a14;color:#e8a83c;padding:12px 14px;display:flex;' +
			'align-items:center;justify-content:space-between;font-weight:600;}' +
			'.dsi-bh-fechar{background:none;border:none;color:#f4eee2;font-size:20px;cursor:pointer;line-height:1;}' +
			'.dsi-bh-reiniciar,.dsi-bh-expandir{background:none;border:none;color:#e8a83c;font-size:16px;cursor:pointer;' +
			'line-height:1;margin-right:8px;}' +
			'.dsi-bh-thread{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;}' +
			// Alvos do cabecalho (WCAG 2.5.8/2.5.5).
			'.dsi-bh-cabecalho button{min-width:44px;min-height:44px;}' +
			'.dsi-bh-cabecalho{padding-block:2px;}' +
			'.dsi-bh-msg{max-width:85%;padding:8px 11px;border-radius:10px;line-height:1.4;}' +
			'.dsi-bh-msg--bot{background:#ebe3d2;align-self:flex-start;border-bottom-left-radius:2px;}' +
			/* Paragrafos das respostas do modelo (2026-10-10). */
			'.dsi-bh-p{margin:0 0 10px;}.dsi-bh-p:last-child{margin-bottom:0;}' +
			'.dsi-bh-msg--user{background:#822c00;color:#fff;align-self:flex-end;border-bottom-right-radius:2px;' +
			'white-space:pre-wrap;}' +
			/* Boxes de indicacao (2026-09-22, pedido do gestor: "os boxes
			   precisam pegar a tela toda do chat") -- em vez de herdar o
			   limite de 85% do balao de texto comum, essas mensagens usam a
			   largura inteira do thread. Classe aplicada so nas mensagens que
			   carregam .dsi-bh-filmes (ver renderFilmes/renderSemResenha). */
			'.dsi-bh-msg--filmes{max-width:100%;align-self:stretch;background:none;padding:0;}' +
			/* Espaco extra so entre o box de avaliacao (fim do bloco com
			   resenha) e o bloco externo seguinte (2026-09-23, pedido do
			   gestor: "so dar mais espaco, nao precisa aumentar o bloco") --
			   margin-top em cima do gap:8px que ja existe entre mensagens,
			   sem mexer no padding/tamanho do proprio box. */
			'.dsi-bh-msg--externo{margin-top:16px;}' +
			'.dsi-bh-digitando{opacity:.6;}' +
			'.dsi-bh-form{display:flex;gap:6px;padding:10px;border-top:1px solid #bdb29c;}' +
			'.dsi-bh-input{flex:1;padding:8px 10px;border:1px solid #bdb29c;border-radius:6px;font:inherit;' +
			'line-height:1.4;resize:none;}' +
			'.dsi-bh-enviar{background:#822c00;color:#fff;border:none;border-radius:6px;padding:8px 12px;' +
			'font-weight:600;cursor:pointer;}' +
			/* Disclaimer fixo (2026-09-24, pedido do gestor: "tipo do
			   Gemini") -- sempre visivel embaixo do campo de digitar, nao
			   uma mensagem que soma ao historico. */
			'.dsi-bh-disclaimer{margin:0;padding:0 10px 8px;font-size:10px;line-height:1.3;' +
			'color:#4d4437;text-align:center;}' +
			'.dsi-bh-filmes{display:flex;flex-direction:column;gap:8px;margin-top:4px;}' +
			/* Boxes de filme mais altos (2026-09-23, pedido do gestor: "mais
			   espaco pro texto sobre o filme e ver resenha") -- padding
			   6px -> 12px so pra dar folga, sem mexer no tamanho do poster. */
			'.dsi-bh-filme{display:flex;gap:8px;text-decoration:none;color:inherit;background:#fff;' +
			'border-radius:8px;padding:12px;box-shadow:0 1px 4px rgba(0,0,0,.12);}' +
			/* Poster cresce junto com o texto (2026-09-23, pedido do gestor:
			   "boxes precisam mostrar pelo menos 3 linhas do resumo") --
			   46x68 ficava pequeno demais e desproporcional ao lado de um
			   bloco de texto mais alto (titulo + 3 linhas + "Ver resenha").
			   56x84 mantem a proporcao 2:3 de poster de verdade. */
			'.dsi-bh-filme img{width:56px;height:84px;object-fit:cover;border-radius:4px;flex-shrink:0;}' +
			'.dsi-bh-filme-sem-poster{width:56px;height:84px;background:#ebe3d2;border-radius:4px;' +
			'display:flex;align-items:center;justify-content:center;font-size:24px;flex-shrink:0;}' +
			/* Fontes da indicacao aumentadas (2026-09-22/23, pedido do
			   gestor: "a letra da indicacao esta muito pequena", depois
			   "titulo do filme, sinopse e ver resenha podem ser um pouco
			   maiores"). */
			'.dsi-bh-filme-info strong{display:block;font-size:14px;margin-bottom:2px;}' +
			/* 3 linhas de sinopse (2026-09-23, pedido do gestor), nao mais 2. */
			'.dsi-bh-filme-info p{margin:0;font-size:13px;color:#4d4437;' +
			'display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;}' +
			/* Titulos de secao (2026-09-23, pedido do gestor: "Minhas
			   indicacoes pra voce" antes da lista com resenha, "Voce tambem
			   pode gostar" antes da externa) -- em negrito, maior que os
			   cards, pra marcar visualmente a troca de bloco no chat. Fonte
			   subiu mais uma vez (15px -> 17px) a pedido do gestor, e o
			   espaco pro texto ate os boxes abaixo tambem (8px -> 14px). */
			'.dsi-bh-secao-titulo{margin:0 0 4px;font-size:17px;font-weight:700;}' +
			/* Texto de apoio (2026-09-23, pedido do gestor) abaixo do
			   titulo "Minhas indicacoes para voce" -- explica de onde vem a
			   recomendacao antes da lista de fato. */
			'.dsi-bh-secao-apoio{margin:0 0 14px;font-size:12px;color:#4d4437;}' +
			/* Fonte maior (2026-09-23, pedido do gestor: "precisa ter fonte
			   maior") -- 12px -> 14px. */
			'.dsi-bh-sem-resenha-titulo{margin:2px 0 8px;font-size:14px;color:#4d4437;font-weight:600;}' +
			'.dsi-bh-ver-resenha{display:inline-block;margin-top:2px;font-size:12px;font-weight:600;color:#822c00;}' +
			/* Link inline do aviso de limite de mensagens (2026-09-24) --
			   parece texto sublinhado, nao botao de navegador. */
			'.dsi-bh-link-reiniciar{background:none;border:none;padding:0;margin:0;' +
			'color:#822c00;text-decoration:underline;font:inherit;font-weight:700;cursor:pointer;}' +
			/* Avaliacao (2026-09-22, pedido do gestor: "precisam ter mais
			   espaco pra pessoas verem que eles existem") -- titulo em cima,
			   botoes numa linha so mas ocupando a largura inteira do box
			   (flex:1 em cada um), padding e fonte maiores que o resto do
			   card pra virar alvo de toque obvio, nao um detalhe pequeno.
			   2026-09-23: virou um box de verdade (fundo/borda/padding
			   proprios, nao so texto solto) pra ocupar mais espaco na tela
			   e o titulo "Gostou das indicacoes?" ficou negrito e maior. */
			'.dsi-bh-feedback{margin-top:12px;background:#fff;border-radius:8px;padding:14px;' +
			'box-shadow:0 1px 4px rgba(0,0,0,.12);}' +
			'.dsi-bh-feedback-titulo{display:block;margin-bottom:10px;font-size:15px;font-weight:700;}' +
			/* 2026-09-25 (pedido do gestor): botoes no mesmo visual dos
			   quebra-gelo (pilula bege tracejada), em grade de largura total. */
			'.dsi-bh-feedback-botoes{display:grid;grid-template-columns:1fr 1fr;gap:8px;}' +
			/* Cartao A2UI (2026-09-29): botoes no visual dos quebra-gelo/avaliacao. */
			'.dsi-bh-a2ui-card{background:#fff;border-radius:8px;padding:12px;box-shadow:0 1px 4px rgba(0,0,0,.12);}' +
			'.dsi-bh-a2ui-col{display:flex;flex-direction:column;gap:8px;min-width:0;}' +
			'.dsi-bh-a2ui-row{display:flex;gap:10px;align-items:flex-start;min-width:0;}' +
			'.dsi-bh-a2ui-img{width:72px;flex:0 0 72px;aspect-ratio:2/3;object-fit:cover;border-radius:4px;background:#ebe3d2;}' +
			'.dsi-bh-a2ui-h3{font-size:15px;font-weight:700;line-height:1.25;}' +
			'.dsi-bh-a2ui-caption{font-size:12px;color:#4d4437;}' +
			'.dsi-bh-a2ui-body{font-size:14px;line-height:1.4;}' +
			'.dsi-bh-a2ui-btn{flex:1 1 0;min-width:0;background:#ebe3d2;border:1px dashed #a89a7d;border-radius:999px;padding:10px 8px;' +
			'font:inherit;font-size:14px;font-weight:600;color:#1d1a14;cursor:pointer;text-align:center;}' +
			'.dsi-bh-a2ui-btn:hover{background:#e3d9c2;}' +
			'.dsi-bh-a2ui-col>.dsi-bh-a2ui-btn{flex:0 0 auto;}' +
			'.dsi-bh-a2ui-btn--primary{background:#822c00;border:1px solid #822c00;color:#fff;}' +
			'.dsi-bh-a2ui-btn--primary:hover{background:#1d1a14;}' +
			'.dsi-bh-a2ui-btn[disabled]{opacity:.6;cursor:default;}' +
			'.dsi-bh-email-form{margin-top:10px;display:grid;gap:8px;}' +
			'.dsi-bh-email-input{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:10px 12px;' +
			'border:1px solid #a89a7d;border-radius:8px;background:#fff;color:#1d1a14;}' +
			'.dsi-bh-email-erro{margin:0;font-size:13px;color:#a3321f;}' +
			'.dsi-bh-fb{background:#ebe3d2;border:1px dashed #a89a7d;border-radius:999px;padding:10px 8px;' +
			'font:inherit;font-size:14px;font-weight:600;color:#1d1a14;cursor:pointer;text-align:center;}' +
			'.dsi-bh-fb:hover{background:#e3d9c2;}' +
			/* No celular o painel flutuante pequeno fica ilegivel quando o
			   teclado abre pra digitar (achado do gestor 2026-09-21: "fica
			   dificil ler o que foi dito no chat") -- no lugar de um balao no
			   canto, ocupa a tela inteira. */
			'@media(max-width:480px){.dsi-bh-painel.aberto{position:fixed;inset:0;width:100%;height:100%;' +
			'max-width:100%;max-height:100%;border-radius:0;}}' +
			/* Botoes "quebra-gelo" (2026-09-25, LP de midia paga "Ache o
			   filme pra hoje") -- generos oferecidos como atalho pra
			   primeira resposta, no lugar de so texto livre. So aparecem
			   quando addQuebraGelo() e chamado (modo LP), nunca no balao
			   flutuante padrao. */
			/* Grade de 3 por linha ocupando a largura toda do chat, com mais
			   distancia da mensagem de cima (2026-09-25, pedido do gestor). */
			'.dsi-bh-quebra-gelo-wrap{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px;}' +
			'.dsi-bh-quebra-gelo{background:#ebe3d2;border:1px dashed #a89a7d;border-radius:999px;' +
			'padding:8px 6px;font:inherit;font-size:13px;font-weight:600;color:#1d1a14;cursor:pointer;text-align:center;}' +
			'.dsi-bh-quebra-gelo:hover{background:#e3d9c2;}' +
			/* Escolha da pagina de filme (2026-10-08): so dois botoes, entao dividem
			   a largura toda (a grade de 3 deixava cada um com 1/3 e texto espremido). */
			'.dsi-bh-quebra-gelo-wrap--opcoes{grid-template-columns:1fr 1fr;}' +
			'.dsi-bh-quebra-gelo-wrap--opcoes .dsi-bh-quebra-gelo{border-radius:18px;padding:14px 10px;font-size:14px;}' +
			/* Aviso "nao achei com esse ator" (2026-09-25): botoes dentro do
			   balao do bot, que ja tem o mesmo bege -- fundo branco pra
			   aparecerem como botao. */
			'.dsi-bh-aviso-ator-apoio{margin:10px 0 0;font-weight:600;}' +
			'.dsi-bh-aviso-ator-botoes{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px;}' +
			'.dsi-bh-aviso-ator-botoes .dsi-bh-quebra-gelo{background:#fff;}' +
			'.dsi-bh-aviso-ator-botoes .dsi-bh-quebra-gelo:hover{background:#f4eee2;}' +
			/* Modo LP: widget nasce embutido dentro de #dsi-bh-lp-slot (ver
			   page-filme-serie-bom-assistir-hoje.php), nao flutuante --
			   sobrescreve o posicionamento fixo do balao padrao. */
			'.dsi-bh-widget--lp .dsi-bh-bolha{display:none;}' +
			'.dsi-bh-widget--lp .dsi-bh-fechar{display:none;}' +
			'.dsi-bh-widget--lp .dsi-bh-painel{position:static;display:flex;width:100%;max-width:100%;' +
			'height:auto;border-radius:14px;box-shadow:0 16px 40px rgba(29,26,20,.18);}' +
			'.dsi-bh-widget--lp .dsi-bh-thread{max-height:420px;}' +
			/* Chat maior na LP (2026-09-25, pedido do gestor: "parece
			   pequeno, mesmo no mobile") -- fonte, respiros e altura minima
			   acima do balao padrao. Campo em 16px tambem evita o zoom
			   automatico do iPhone ao tocar. Espelhado no CSS pre-carga de
			   page-filme-serie-bom-assistir-hoje.php. */
			'.dsi-bh-widget--lp .dsi-bh-painel{font-size:15px;}' +
			'.dsi-bh-widget--lp .dsi-bh-cabecalho{padding:16px 18px;font-size:16px;}' +
			'.dsi-bh-widget--lp .dsi-bh-reiniciar,.dsi-bh-widget--lp .dsi-bh-expandir{font-size:20px;}' +
			'.dsi-bh-widget--lp .dsi-bh-thread{padding:16px;gap:10px;min-height:300px;}' +
			'.dsi-bh-widget--lp .dsi-bh-msg{padding:10px 14px;line-height:1.45;}' +
			/* Filmes e avaliacao vao de ponta a ponta (.dsi-bh-msg--filmes,
			   padding 0) -- sem isso a regra acima, mais especifica, dava
			   14px de recuo lateral neles tambem. */
			'.dsi-bh-widget--lp .dsi-bh-msg--filmes{padding:0;}' +
			'.dsi-bh-widget--lp .dsi-bh-quebra-gelo,.dsi-bh-widget--lp .dsi-bh-fb{font-size:14px;padding:10px 8px;}' +
			'.dsi-bh-widget--lp .dsi-bh-form{padding:12px;gap:8px;}' +
			'.dsi-bh-widget--lp .dsi-bh-input{font-size:16px;padding:10px 12px;}' +
			'.dsi-bh-widget--lp .dsi-bh-enviar{font-size:15px;padding:10px 18px;}' +
			'.dsi-bh-widget--lp .dsi-bh-disclaimer{font-size:11px;padding:0 12px 10px;}' +
			/* Com cards de filme na tela, 420px ficava apertado -- cresce
			   ate caber na janela (o card e sticky no desktop, entao nao
			   pode passar da altura da tela). */
			'.dsi-bh-widget--lp .dsi-bh-painel.com-filmes .dsi-bh-thread{max-height:max(420px,calc(100vh - 200px));}' +
			'@media(max-width:480px){.dsi-bh-widget--lp .dsi-bh-painel.aberto{position:static!important;' +
			'inset:auto!important;width:100%!important;height:auto!important;max-width:100%!important;' +
			'max-height:none!important;border-radius:14px!important;}}' +
			/* Altura pela tela (2026-09-29, pedido do gestor: "o chat fica
			   pequeno demais e nao consigo ver a tela inteira para digitar").
			   Antes o painel tinha altura fixa (~500px): em tela baixa o campo
			   de digitar ficava cortado e em tela alta sobrava espaco. Agora o
			   painel ocupa a janela (cabecalho + conversa + campo, tudo de uma
			   vez) e so a conversa rola. Celular: quase a tela toda; desktop:
			   a janela menos o cabecalho do site e o espaco acima do chat (220px). Espelhado no CSS pre-carga
			   do template da LP. */
			'.dsi-bh-widget--lp .dsi-bh-painel:not(.expandido){height:max(520px,calc(100vh - 32px))!important;' +
			'height:max(520px,calc(100dvh - 32px))!important;}' +
			'.dsi-bh-widget--lp .dsi-bh-painel:not(.expandido) .dsi-bh-thread{min-height:0;max-height:none;}' +
			'@media(min-width:900px){.dsi-bh-widget--lp .dsi-bh-painel:not(.expandido){' +
			'height:max(480px,calc(100vh - 220px))!important;height:max(480px,calc(100dvh - 220px))!important;}}' +
			/* Expandir na LP (2026-09-25, pedido do gestor): no desktop so
			   aumenta o chat na propria pagina (a pagina tira a coluna do
			   texto, ver body.dsi-bh-lp-expandido no template); abaixo de
			   900px (mesmo corte do layout da LP) ocupa a tela inteira.
			   TEM que ficar por ultimo: mesma especificidade das regras LP
			   acima (inclusive as !important do celular), a ultima vence. */
			'.dsi-bh-widget--lp .dsi-bh-painel.expandido{width:100%;height:auto;}' +
			'.dsi-bh-widget--lp .dsi-bh-painel.expandido .dsi-bh-thread{min-height:min(560px,calc(100vh - 260px));' +
			'max-height:calc(100vh - 200px);}' +
			'@media(max-width:899px){.dsi-bh-widget--lp .dsi-bh-painel.expandido{position:fixed!important;' +
			'inset:0!important;width:100%!important;height:100%!important;max-width:100%!important;' +
			'max-height:100%!important;border-radius:0!important;z-index:9999;}' +
			'.dsi-bh-widget--lp .dsi-bh-painel.expandido .dsi-bh-thread{min-height:0;max-height:none;}}';
		document.head.appendChild( style );
	}

	function montarWidget() {
		// Home e categorias nao mostram o balao (a home tem o proprio bloco
		// "O que voce quer ver hoje?"); 2026-12-19, pedido do gestor.
		if ( document.body.classList.contains( 'dsi-is-home' ) || document.body.classList.contains( 'dsi-is-archive' ) ) return;
		injetarEstilos();

		// Modo LP (2026-09-25): pagina de midia paga marca onde o chat deve
		// nascer -- ja embutido e aberto na dobra, sem balao flutuante.
		// Ver page-filme-serie-bom-assistir-hoje.php.
		var lpSlot = document.getElementById( 'dsi-bh-lp-slot' );
		var modoLP = !! lpSlot;

		// A LP ja vem com o chat renderizado no HTML (mesmo markup deste
		// widget, ver page-filme-serie-bom-assistir-hoje.php), pra aparecer
		// antes deste script carregar. O widget ADOTA esse DOM em vez de
		// trocar: substituir o <textarea> tiraria o foco de quem ja estava
		// digitando (no iPhone, fecha o teclado no meio da frase).
		var raiz = modoLP ? lpSlot.querySelector( '.dsi-bh-widget' ) : null;
		var adotouPreCarga = !! raiz;
		if ( modoLP ) window.dsiBhMontado = true;
		if ( ! raiz ) {
		raiz = document.createElement( 'div' );
		raiz.className = 'dsi-bh-widget' + ( modoLP ? ' dsi-bh-widget--lp' : '' );
		raiz.innerHTML =
			'<button class="dsi-bh-bolha" type="button" aria-expanded="false">' +
				'<span class="dsi-bh-bolha-emoji" aria-hidden="true">🎬</span> Fale com o curador' +
			'</button>' +
			'<div class="dsi-bh-painel">' +
				'<div class="dsi-bh-cabecalho">' +
					'<span>' + ( modoLP ? 'O Deveserisso te ajuda!' : 'Curadoria Deveserisso!' ) + '</span>' +
					'<span>' +
						'<button class="dsi-bh-reiniciar" type="button" title="Começar uma nova busca">↺</button>' +
						'<button class="dsi-bh-expandir" type="button" title="Expandir chat">⤢</button>' +
						'<button class="dsi-bh-fechar" type="button" aria-label="Fechar">×</button>' +
					'</span>' +
				'</div>' +
				'<div class="dsi-bh-thread"></div>' +
				'<form class="dsi-bh-form">' +
					'<textarea class="dsi-bh-input" rows="' + ( modoLP ? 2 : 1 ) + '" placeholder="Digite sua resposta..." ' +
						'autocomplete="off" enterkeyhint="send" aria-label="Digite sua resposta"></textarea>' +
					'<button type="submit" class="dsi-bh-enviar">Enviar</button>' +
				'</form>' +
				'<p class="dsi-bh-disclaimer">O Curador é uma IA e pode cometer erros. Considere checar informações importantes.</p>' +
			'</div>';
		if ( modoLP ) lpSlot.innerHTML = '';
		( lpSlot || document.body ).appendChild( raiz );
		}

		var bolha     = raiz.querySelector( '.dsi-bh-bolha' );
		var painel    = raiz.querySelector( '.dsi-bh-painel' );
		var fechar    = raiz.querySelector( '.dsi-bh-fechar' );
		var reiniciarBtn = raiz.querySelector( '.dsi-bh-reiniciar' );
		var expandirBtn  = raiz.querySelector( '.dsi-bh-expandir' );
		var thread    = raiz.querySelector( '.dsi-bh-thread' );
		var form      = raiz.querySelector( '.dsi-bh-form' );
		var input     = raiz.querySelector( '.dsi-bh-input' );

		// Nome e papel para leitor de tela. Na landing o chat faz parte da pagina,
		// nos outros lugares e uma janela sobre ela. Os botoes de simbolo precisam
		// de aria-label: o "title" perde para o proprio caractere.
		painel.setAttribute( 'role', modoLP ? 'region' : 'dialog' );
		painel.setAttribute( 'aria-label', 'Chat com o curador' );
		reiniciarBtn.setAttribute( 'aria-label', reiniciarBtn.title );
		expandirBtn.setAttribute( 'aria-label', expandirBtn.title );
		// Mensagem nova e anunciada sem tirar o foco do campo (WCAG 4.1.3).
		thread.setAttribute( 'role', 'log' );
		thread.setAttribute( 'aria-label', 'Conversa com o curador' );

		var iniciado        = false;
		var sessaoId        = gerarSessaoId();
		var estado          = {};
		var perguntasFeitas = 0;
		var rodadaAtual     = 1;
		var excluirFilmes   = [];
		var historico       = []; // replay da conversa pra restaurar do localStorage
		// Ultimo bloco com resenha do deveserisso renderizado -- mantem a
		// tela fixada nele em vez do fim da conversa (achado do gestor
		// 2026-09-23: no celular, abrir o widget com uma conversa salva
		// sempre mostrava a recomendacao externa primeiro, porque
		// ajustarParaTeclado() forcava scroll pro fim toda vez que rodava,
		// inclusive logo depois do restaurar() e a cada evento de teclado).
		// Zerada quando uma nova mensagem do usuario entra (renderUser) e
		// setada de novo quando um novo bloco com resenha aparece
		// (renderFilmes) -- ver ajustarParaTeclado abaixo.
		var ancoraComResenha = null;
		// Ids (no catalogo) dos filmes mostrados na ultima leva de
		// recomendacoes + flag "ja recomendei, proxima mensagem e pergunta
		// sobre o que mostrei, nao nova preferencia" (achado do relatorio
		// semanal 2026-09-23: "Todas essas produções possuem o De Niro?"
		// caia direto na extracao de preferencia de novo, sem responder
		// nada). Ver perguntarSobreRecomendacoes() e o branch em
		// form.addEventListener('submit', ...) abaixo.
		var ultimosItensRecomendados = [];
		// Titulo de que a conversa esta falando (devolvido pelo servidor); "e da pra alugar?" sem nome usa ele.
		var tituloFoco               = '';
		var perguntasEncerradas      = false;
		// Captura de email (2026-09-24): conta toda mensagem do usuario
		// (preferencia ou pergunta), independente do rate limit por IP --
		// ao bater o limite, oferece newsletter uma unica vez por conversa
		// (pedidoEmailMostrado); aguardandoEmail marca que a PROXIMA
		// mensagem deve ser tratada como tentativa de email, nao roteada
		// pro chat/pergunta normal. Ver talvezPedirEmail()/capturarEmail().
		var mensagensEnviadas   = 0;
		var pedidoEmailMostrado = false;
		var aguardandoEmail     = false;
		// Aviso de limite (2026-09-24, pedido do gestor): quem ignora o
		// pedido de email e continua batendo papo sem teto nenhum, alem do
		// rate limit por IP, nao gera valor nenhum (custa chamada a LLM de
		// graca). Aos LIMITE_MENSAGENS_AVISO, avisa uma unica vez e oferece
		// reiniciar -- nunca reseta sozinho, so oferece o link.
		var avisoLimiteMostrado = false;
		// Pedido de email vira passo proprio (2026-09-28, achado do gestor:
		// "ao fazer a pergunta do e-mail ele ja emenda outra pergunta e nao
		// faz o fluxo de registrar o e-mail"). A resposta do bot que viria
		// junto fica guardada aqui e so aparece depois que a pessoa cadastra
		// ou recusa -- ver liberarRespostaPendente().
		var respostaPendente = null;
		// Conversa sobre o filme da pagina. escolhaPaginaId = pagina (post) pra
		// qual a pessoa ja escolheu conversar/recomendacao; modoConversa vale
		// ate ela pedir recomendacao.
		var pagina            = ( ! modoLP && window.dsiBhPagina && window.dsiBhPagina.post_id ) ? window.dsiBhPagina : null;
		var modoConversa      = false;
		var conversaPostId    = 0;
		var conversaTitulo    = '';
		var turnosConversa    = [];
		var escolhaPaginaId   = 0;

		function salvarEstado() {
			salvarEstadoFn( {
				sessaoId: sessaoId,
				estado: estado,
				perguntasFeitas: perguntasFeitas,
				mensagensEnviadas: mensagensEnviadas,
				pedidoEmailMostrado: pedidoEmailMostrado,
				aguardandoEmail: aguardandoEmail,
				avisoLimiteMostrado: avisoLimiteMostrado,
				rodadaAtual: rodadaAtual,
				excluirFilmes: excluirFilmes,
				historico: historico,
				ultimosItensRecomendados: ultimosItensRecomendados,
				tituloFoco: tituloFoco,
				perguntasEncerradas: perguntasEncerradas,
				respostaPendente: respostaPendente,
				modoConversa: modoConversa,
				conversaPostId: conversaPostId,
				conversaTitulo: conversaTitulo,
				turnosConversa: turnosConversa,
				escolhaPaginaId: escolhaPaginaId,
				salvoEm: Date.now()
			} );
		}

		// No celular, "height:100%"/vh do CSS nao acompanha o teclado --
		// varios navegadores so encolhem o "visual viewport" (window.
		// visualViewport), nao o layout viewport que 100% usa como
		// referencia (achado do gestor 2026-09-21: "quando a tela encolhe
		// [...] o chat deveria acompanhar"). Ajusta altura/topo do painel
		// via JS seguindo o visualViewport de verdade, só no celular e só
		// com o painel aberto -- limpa o estilo inline no resto dos casos
		// pra nao atrapalhar o CSS normal (painel pequeno no canto).
		function limparAjusteTeclado() {
			painel.style.removeProperty( 'height' );
			painel.style.removeProperty( 'top' );
		}
		// El.offsetTop sozinho da a posicao relativa ao offsetParent mais
		// proximo (aqui, .dsi-bh-painel, ja que .dsi-bh-thread nao tem
		// position:relative) -- nao a posicao dentro do conteudo rolavel do
		// thread. Usar isso direto em thread.scrollTop desalinhava o alvo
		// (achado do gestor 2026-09-23: o texto da secao nao ficava no
		// comecinho da lista depois de rolar). getBoundingClientRect e
		// independente de quem e o offsetParent -- sempre da a posicao real
		// do elemento dentro do scroll do thread.
		function offsetDentroDoThread( el ) {
			return el.getBoundingClientRect().top - thread.getBoundingClientRect().top + thread.scrollTop;
		}
		function ajustarParaTeclado() {
			// No modo LP o painel e estatico dentro da pagina -- o ajuste de
			// teclado so vale quando ele foi expandido pra tela inteira
			// (abaixo de 900px, mesmo corte do CSS de expandido).
			var telaCheia = modoLP
				? painel.classList.contains( 'expandido' ) && window.innerWidth <= 899
				: window.innerWidth <= 480 && painel.classList.contains( 'aberto' );
			if ( ! window.visualViewport || ! telaCheia ) {
				limparAjusteTeclado();
				return;
			}
			var vv = window.visualViewport;
			// 'important': na LP o CSS de tela cheia usa !important (precisa
			// vencer o !important do modo estatico), e estilo inline comum
			// perde pra ele.
			painel.style.setProperty( 'height', vv.height + 'px', 'important' );
			painel.style.setProperty( 'top', vv.offsetTop + 'px', 'important' );
			thread.scrollTop = ancoraComResenha ? offsetDentroDoThread( ancoraComResenha ) : thread.scrollHeight;
		}
		if ( window.visualViewport ) {
			window.visualViewport.addEventListener( 'resize', ajustarParaTeclado );
			window.visualViewport.addEventListener( 'scroll', ajustarParaTeclado );
		}
		// Reforco: em alguns navegadores o resize do visualViewport demora um
		// pouco pra disparar depois do teclado abrir.
		input.addEventListener( 'focus', function () {
			autoExpandirNoCelular();
			setTimeout( ajustarParaTeclado, 50 );
		} );
		// Campo virou textarea (2026-09-25) -- Enter continua enviando
		// como no input antigo; Shift+Enter quebra linha. O beforeinput
		// cobre teclado virtual do Android, que manda o Enter no meio da
		// composicao do autocorretor (keydown com key "Unidentified"/229,
		// nao "Enter") -- sem ele, virava quebra de linha em vez de enviar.
		var quebraLinhaPedida = false;
		input.addEventListener( 'keydown', function ( e ) {
			if ( e.key !== 'Enter' ) return;
			if ( e.shiftKey ) { quebraLinhaPedida = true; return; }
			if ( e.isComposing ) return;
			e.preventDefault();
			enviarFormulario();
		} );
		input.addEventListener( 'beforeinput', function ( e ) {
			if ( e.inputType !== 'insertLineBreak' && e.inputType !== 'insertParagraph' ) return;
			if ( quebraLinhaPedida ) { quebraLinhaPedida = false; return; }
			e.preventDefault();
			enviarFormulario();
		} );
		function enviarFormulario() {
			if ( form.requestSubmit ) form.requestSubmit();
			else form.dispatchEvent( new Event( 'submit', { cancelable: true } ) );
		}

		function abrir() {
			painel.classList.add( 'aberto' );
			bolha.setAttribute( 'aria-expanded', 'true' );
			if ( ! iniciado ) {
				iniciado = true;
				var salvo = carregarEstadoSalvo();
				// Em pagina de filme, conversa salva em que a pessoa nao escreveu nada
				// (so saudacao e pergunta de abertura) nao vale restaurar: abre direto
				// com a escolha conversar/recomendar (achado do gestor 2026-10-06).
				var salvoSemFala = pagina && salvo && salvo.historico && ! salvo.historico.some( function ( i ) { return i.tipo === 'user'; } );
				if ( salvo && salvo.historico && salvo.historico.length && ! salvoSemFala ) {
					restaurar( salvo );
					// Quem recarregou a LP antes de responder o genero (nenhum
					// turno de verdade rodou ainda, perguntasFeitas continua
					// 0) precisa ver os botoes de novo -- eles nao entram no
					// historico persistido de proposito (ver addQuebraGelo).
					if ( modoLP && perguntasFeitas === 0 && ! perguntasEncerradas ) {
						addQuebraGelo( GENEROS_LP );
					}
					// Conversa salva noutra pagina: oferece a escolha para esta.
					if ( pagina && escolhaPaginaId !== pagina.post_id ) {
						oferecerEscolhaPagina( true );
					}
				} else if ( modoLP ) {
					iniciarLP();
				} else {
					iniciar();
				}
			}
			ajustarParaTeclado();
			// No modo LP o chat ja nasce aberto na dobra -- focar o input
			// sozinho abriria o teclado do celular assim que a pagina
			// carrega, antes da pessoa ler qualquer coisa.
			if ( ! modoLP ) input.focus();
		}
		function fecharPainel() {
			// Quem fecha com o teclado volta para o botao que abriu.
			var devolverFoco = painel.contains( document.activeElement );
			painel.classList.remove( 'aberto' );
			if ( devolverFoco ) bolha.focus();
			bolha.setAttribute( 'aria-expanded', 'false' );
			limparAjusteTeclado();
		}
		bolha.addEventListener( 'click', function () {
			if ( painel.classList.contains( 'aberto' ) ) fecharPainel(); else abrir();
		} );
		fechar.addEventListener( 'click', fecharPainel );
		function definirExpandido( expandido ) {
			painel.classList.toggle( 'expandido', expandido );
			var telaCheia = modoLP && expandido && window.innerWidth <= 899;
			// Em tela cheia no celular o ⤡ nao diz nada -- vira um "×" de
			// voltar pra pagina (so recolhe, nao fecha o chat).
			expandirBtn.textContent = telaCheia ? '×' : ( expandido ? '⤡' : '⤢' );
			expandirBtn.title = telaCheia ? 'Voltar para a página' : ( expandido ? 'Recolher chat' : 'Expandir chat' );
			expandirBtn.setAttribute( 'aria-label', expandirBtn.title );
			if ( modoLP ) {
				// Desktop: a pagina tira a coluna do texto e o chat ocupa a
				// largura toda (CSS do template). Celular: tela inteira, entao
				// trava a rolagem da pagina por tras -- uma rolagem so.
				document.body.classList.toggle( 'dsi-bh-lp-expandido', expandido );
				document.documentElement.style.overflow = telaCheia ? 'hidden' : '';
				ajustarParaTeclado();
				if ( ! telaCheia ) {
					var semAnimacao = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
					raiz.scrollIntoView( { behavior: semAnimacao ? 'auto' : 'smooth', block: 'start' } );
				}
				thread.scrollTop = ancoraComResenha ? offsetDentroDoThread( ancoraComResenha ) : thread.scrollHeight;
			}
		}
		expandirBtn.addEventListener( 'click', function () {
			definirExpandido( ! painel.classList.contains( 'expandido' ) );
		} );
		// No celular, a conversa vai pra tela inteira a cada interacao com o
		// chat (2026-09-25, decisao do gestor): chat embutido numa pagina que
		// tambem rola dava duas rolagens, e no celular o dedo "prendia" na
		// do chat. Recolher vale so ate a proxima interacao -- quem recolhe
		// quer olhar a pagina, quem volta a interagir quer conversar.
		// Desktop continua embutido.
		function autoExpandirNoCelular() {
			if ( ! modoLP || window.innerWidth > 899 || painel.classList.contains( 'expandido' ) ) return;
			definirExpandido( true );
		}
		// Girou o celular / redimensionou com o chat expandido: recalcula se
		// ainda e tela cheia (trava de rolagem e icone dependem disso).
		window.addEventListener( 'resize', function () {
			if ( modoLP && painel.classList.contains( 'expandido' ) ) definirExpandido( true );
		} );
		// Extraida do handler do botao (2026-09-24) pra poder ser chamada
		// tambem pelo link "clique aqui" dentro do aviso de limite de
		// mensagens (ver talvezAvisarLimite abaixo).
		function reiniciarConversa() {
			limparEstadoSalvo();
			sessaoId                 = gerarSessaoId();
			estado                   = {};
			perguntasFeitas          = 0;
			rodadaAtual              = 1;
			excluirFilmes            = [];
			historico                = [];
			ultimosItensRecomendados = [];
			tituloFoco               = '';
			perguntasEncerradas      = false;
			// Nao mexe em emailJaCapturado() -- e duravel, guardado numa
			// chave separada de proposito (nao repetir o pedido pra quem ja
			// deu o email, mesmo reiniciando a conversa).
			mensagensEnviadas    = 0;
			pedidoEmailMostrado  = false;
			aguardandoEmail      = false;
			avisoLimiteMostrado  = false;
			respostaPendente     = null;
			modoConversa         = false;
			conversaPostId       = 0;
			conversaTitulo       = '';
			turnosConversa       = [];
			escolhaPaginaId      = 0;
			thread.innerHTML = '';
			painel.classList.remove( 'com-filmes' );
			if ( modoLP ) iniciarLP(); else iniciar();
		}
		reiniciarBtn.addEventListener( 'click', reiniciarConversa );

		// render* so mexem no DOM (usados tambem pra restaurar do
		// localStorage, sem duplicar no historico). add*/registrarFilmes
		// alem de renderizar, gravam no historico e persistem.
		function renderBot( html ) {
			var el = document.createElement( 'div' );
			el.className = 'dsi-bh-msg dsi-bh-msg--bot';
			el.innerHTML = html;
			thread.appendChild( el );
			thread.scrollTop = thread.scrollHeight;
			return el;
		}
		function renderUser( texto ) {
			// Nova pergunta do usuario -- solta a ancora no bloco com resenha
			// anterior, volta a acompanhar o fim da conversa ate a proxima
			// recomendacao chegar (ver renderFilmes).
			ancoraComResenha = null;
			var el = document.createElement( 'div' );
			el.className = 'dsi-bh-msg dsi-bh-msg--user';
			el.textContent = texto;
			thread.appendChild( el );
			thread.scrollTop = thread.scrollHeight;
		}
		function addBot( html ) {
			var el = renderBot( html );
			historico.push( { tipo: 'bot', html: html } );
			salvarEstado();
			return el;
		}
		function addUser( texto ) {
			// Resposta digitada (ou "Quero parecido") em vez de clique num
			// genero -- os botoes de genero ja nao valem mais pra essa conversa.
			var quebraGelo = thread.querySelector( '.dsi-bh-quebra-gelo-wrap' );
			if ( quebraGelo ) quebraGelo.remove();
			renderUser( texto );
			historico.push( { tipo: 'user', texto: texto } );
			salvarEstado();
		}

		// Recoloca a conversa salva na tela (sem chamar a API de novo) --
		// so acontece na primeira abertura do painel, se tiver algo salvo
		// dentro do prazo de validade (ver carregarEstadoSalvo).
		function restaurar( dados ) {
			sessaoId                 = dados.sessaoId || sessaoId;
			estado                   = dados.estado || {};
			perguntasFeitas          = dados.perguntasFeitas || 0;
			rodadaAtual              = dados.rodadaAtual || 1;
			excluirFilmes            = dados.excluirFilmes || [];
			historico                = dados.historico || [];
			ultimosItensRecomendados = dados.ultimosItensRecomendados || [];
			tituloFoco               = dados.tituloFoco || '';
			perguntasEncerradas      = !! dados.perguntasEncerradas;
			mensagensEnviadas        = dados.mensagensEnviadas || 0;
			pedidoEmailMostrado      = !! dados.pedidoEmailMostrado;
			aguardandoEmail          = !! dados.aguardandoEmail;
			avisoLimiteMostrado      = !! dados.avisoLimiteMostrado;
			respostaPendente         = dados.respostaPendente || null;
			modoConversa             = !! dados.modoConversa;
			conversaPostId           = dados.conversaPostId || 0;
			conversaTitulo           = dados.conversaTitulo || '';
			turnosConversa           = dados.turnosConversa || [];
			escolhaPaginaId          = dados.escolhaPaginaId || 0;
			historico.forEach( function ( item ) {
				if ( item.tipo === 'bot' ) renderBot( item.html );
				else if ( item.tipo === 'user' ) renderUser( item.texto );
				else if ( item.tipo === 'filmes' ) renderFilmes( item.itens );
				else if ( item.tipo === 'sem_resenha' ) renderSemResenha( item.itens );
				else if ( item.tipo === 'feedback_pedido' ) renderFeedback();
				else if ( item.tipo === 'aviso_limite' ) renderAvisoLimite();
				else if ( item.tipo === 'aviso_ator' ) renderAvisoAtor( item );
				else if ( item.tipo === 'pedido_email' ) renderPedidoEmail( item );
				else if ( item.tipo === 'outro_titulo' ) renderOutroTitulo( item.item );
				else if ( item.tipo === 'a2ui' ) {
					// Mesmas mensagens de antes, redesenhadas; se falhar, o texto.
					try { renderA2ui( item.mensagens ); } catch ( err ) {
						if ( item.fallback === 'feedback' ) renderFeedback();
						else if ( item.fallback === 'aviso_ator' && item.dados ) renderAvisoAtor( { tipo: 'aviso_ator', aviso: item.dados.aviso, genero: item.dados.genero, usado: false } );
						else renderBot( item.html );
					}
				}
			} );
		}

		// Par do log 'bloqueio' do servidor: la da pra contar, aqui da pra
		// cruzar com a origem da sessao (utm da campanha) no GA4.
		function trackBloqueio( rota ) {
			track( 'widget_bloqueado', { rota: rota, sessao_id: sessaoId } );
		}

		function chamarBilheteiro( mensagem ) {
			return fetch( BILHETEIRO_CHAT_ENDPOINT, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( {
					mensagem: mensagem,
					sessao_id: sessaoId,
					estado: estado,
					perguntas_feitas: perguntasFeitas,
					// sem_minigames avisa o backend que essa entrada nao tem
					// Corredor/Emocao -- muda o conjunto de perguntas
					// obrigatorias pra genero/filmes-series/atores/plataforma
					// (decisao do gestor 2026-09-21), ver
					// dsi_bilheteiro_campos_obrigatorios em functions.php.
					contexto_minigames: { corredor_pulado: true, emocao_pulada: true, sem_minigames: true }
				} )
			} ).then( function ( r ) {
				return r.json().then( function ( body ) {
					if ( ! r.ok ) {
						if ( r.status === 429 ) trackBloqueio( 'chat' );
						// Mostra o motivo real (ex: "Muitas mensagens em pouco
						// tempo...", limite RNF3) em vez de um erro generico --
						// achado do gestor 2026-09-20: sem isso, um 429 e um erro
						// de verdade pareciam a mesma coisa pra quem tava usando.
						var erro = new Error( ( body && body.erro ) || ( 'http ' + r.status ) );
						erro.mensagemAmigavel = body && body.erro;
						throw erro;
					}
					return body;
				} );
			} );
		}

		function processarResposta( data ) {
			estado = data.estado || estado;
			perguntasFeitas = data.perguntas_feitas || perguntasFeitas;
			if ( data.pronto ) {
				// Mensagem sem nada novo depois de uma lista (2026-09-28): o
				// backend avisa, em vez de repetir a busca calado.
				if ( data.aviso ) addBot( escapeHtml( data.aviso ) );
				buscarRecomendacoes();
			} else {
				// Pedido de email/aviso ANTES da resposta de verdade
				// (2026-09-24, achado do gestor com transcript real: "ele
				// responde a duvida e so depois manda pedindo o email" ficava
				// estranho, com o pedido colado atras da resposta como se
				// fosse a ultima palavra da conversa). Assim a conversa
				// sempre termina no conteudo, nao no pedido.
				// Pergunta de genero pra quem ja disse um ator: botoes so com
				// os generos em que ele tem titulo (2026-09-25). So na LP --
				// quebra-gelo e exclusivo dela (decisao do gestor).
				// opcoes_rapidas (2026-09-28): "O Reino (série, 1994)"... quando o
				// titulo citado e ambiguo. Botoes tambem so na LP.
				var botoes = ( data.opcoes_rapidas && data.opcoes_rapidas.length ) ? data.opcoes_rapidas : data.sugestoes_genero;
				var resposta = {
					html: escapeHtml( data.mensagem ),
					sugestoes: ( modoLP && botoes && botoes.length ) ? botoes : null
				};
				if ( talvezPedirEmail( resposta ) ) return;
				talvezAvisarLimite();
				mostrarResposta( resposta );
			}
		}

		function iniciar() {
			if ( pagina ) { oferecerEscolhaPagina( false ); return; }
			// Mensagem de boas-vindas fixa, some na hora (nao depende da API) --
			// achado do gestor 2026-09-20: sem isso, o painel abria vazio ate a
			// primeira pergunta chegar, e quem tava usando nao entendia o que
			// fazer ali (ainda mais se a chamada demorasse ou desse 429).
			addBot( 'Oi! Sou o curador do Deveserisso. Posso conversar sobre um filme ou série e indicar títulos parecidos.' );
			var carregando = renderBot( '<span class="dsi-bh-digitando">...</span>' );
			chamarBilheteiro( '' ).then( function ( data ) {
				carregando.remove();
				processarResposta( data );
			} ).catch( function ( err ) {
				carregando.remove();
				addBot( ( err && err.mensagemAmigavel ) || 'Deu um probleminha aqui, tenta recarregar a página.' );
			} );
		}

		// Pagina de filme/serie: "conversar sobre este filme" ou "recomendacao".
		// Os botoes nao entram no historico (como os do quebra-gelo); ver abrir().
		function oferecerEscolhaPagina( retomada ) {
			var nome = '<strong>' + escapeHtml( pagina.titulo ) + '</strong>';
			addBot( retomada
				? 'Agora você está lendo sobre ' + nome + '. Quer conversar sobre ' + ( pagina.tipo === 'serie' ? 'essa série' : 'esse filme' ) + ' ou ver títulos parecidos?'
				: 'Oi! Sou o curador do Deveserisso. Posso conversar sobre ' + nome + ' ou sugerir títulos parecidos.' );
			addOpcoes( [
				{ rotulo: pagina.tipo === 'serie' ? 'Conversar sobre esta série' : 'Conversar sobre este filme', acao: escolherConversa },
				{ rotulo: 'Ver títulos parecidos', acao: escolherRecomendacao }
			] );
		}

		function addOpcoes( opcoes ) {
			var wrap = document.createElement( 'div' );
			wrap.className = 'dsi-bh-quebra-gelo-wrap dsi-bh-quebra-gelo-wrap--opcoes';
			opcoes.forEach( function ( opcao ) {
				var botao = document.createElement( 'button' );
				botao.type = 'button';
				botao.className = 'dsi-bh-quebra-gelo';
				botao.textContent = opcao.rotulo;
				botao.addEventListener( 'click', function () {
					wrap.remove();
					addUser( opcao.rotulo );
					opcao.acao();
				} );
				wrap.appendChild( botao );
			} );
			thread.appendChild( wrap );
			thread.scrollTop = thread.scrollHeight;
		}

		// Conta no servidor (relatorio do Curador) alem do GA4: escolha_conversa,
		// escolha_recomendacao, troca_para_recomendacao. Falha em silencio.
		function registrarEventoPagina( evento, postId ) {
			try {
				fetch( CURADOR_ACAO_ENDPOINT, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					keepalive: true,
					body: JSON.stringify( { sessao_id: sessaoId, action: { name: 'pagina_filme', context: { evento: evento, post_id: postId } } } )
				} ).catch( function () {} );
			} catch ( e ) {}
		}

		function escolherConversa() {
			registrarEventoPagina( 'escolha_conversa', pagina.post_id );
			track( 'widget_pagina_escolha', { escolha: 'conversa', filme_id: pagina.post_id, sessao_id: sessaoId } );
			escolhaPaginaId = pagina.post_id;
			modoConversa    = true;
			conversaPostId  = pagina.post_id;
			conversaTitulo  = pagina.titulo;
			turnosConversa  = [];
			salvarEstado();
			// Sem botao de voltar (pedido do gestor 2026-10-06): pedir indicacao
			// digitando ja troca de modo (quer_recomendacao).
			addBot( 'Vamos lá! Pode perguntar sobre a história, o elenco, o que a crítica achou... Quando quiser uma indicação, é só pedir.' );
		}

		function escolherRecomendacao() {
			registrarEventoPagina( 'escolha_recomendacao', pagina.post_id );
			track( 'widget_pagina_escolha', { escolha: 'recomendacao', filme_id: pagina.post_id, sessao_id: sessaoId } );
			escolhaPaginaId = pagina.post_id;
			comecarRecomendacao( pagina.titulo );
		}

		// "Nao gostei de nenhum" (bloco de parecidos no fim da critica, 2026-11-07):
		// abre o chat e pede outras sugestoes a partir do filme da pagina, sem
		// repetir os cartoes que a pessoa acabou de ver.
		window.dsiBhOutrasSugestoes = function ( mostrados ) {
			if ( ! pagina ) return;
			abrir();
			track( 'widget_pagina_escolha', { escolha: 'nao_gostei_de_nenhum', filme_id: pagina.post_id, sessao_id: sessaoId } );
			escolhaPaginaId = pagina.post_id;
			excluirFilmes   = ( mostrados || [] ).slice();
			comecarRecomendacao( pagina.titulo );
		};

		// Sai da conversa e abre o fluxo de recomendacao com o titulo da pagina
		// como referencia (estado.q), entao o Curador nao pergunta de novo.
		function comecarRecomendacao( tituloRef, jaAvisou ) {
			if ( modoConversa ) registrarEventoPagina( 'troca_para_recomendacao', conversaPostId );
			modoConversa        = false;
			estado              = { q: tituloRef };
			perguntasFeitas     = 0;
			perguntasEncerradas = false;
			salvarEstado();
			// Vindo da conversa, a propria resposta ja avisou da troca (ver conversarSobreFilme).
			if ( ! jaAvisou ) addBot( 'Boa! Vou usar ' + escapeHtml( tituloRef ) + ' como referência.' );
			var carregando = renderBot( '<span class="dsi-bh-digitando">...</span>' );
			chamarBilheteiro( '' ).then( function ( data ) {
				carregando.remove();
				processarResposta( data );
			} ).catch( function ( err ) {
				carregando.remove();
				addBot( ( err && err.mensagemAmigavel ) || 'Deu um probleminha aqui, pode tentar de novo?' );
			} );
		}

		function conversarSobreFilme( texto ) {
			var carregando = renderBot( '<span class="dsi-bh-digitando">...</span>' );
			var espera = new Promise( function ( ok ) { setTimeout( ok, ATRASO_CONVERSA_MS ); } );
			var chamada = fetch( CONVERSA_FILME_ENDPOINT, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { post_id: conversaPostId, pergunta: texto, historico: turnosConversa.slice( -6 ), sessao_id: sessaoId } )
			} ).then( function ( r ) {
				return r.json().then( function ( body ) {
					if ( ! r.ok ) {
						if ( r.status === 429 ) trackBloqueio( 'conversa' );
						var erro = new Error( ( body && body.erro ) || ( 'http ' + r.status ) );
						erro.mensagemAmigavel = body && body.erro;
						throw erro;
					}
					return body;
				} );
			} );
			Promise.all( [ chamada, espera ] ).then( function ( res ) {
				var data = res[0];
				carregando.remove();
				turnosConversa.push( { papel: 'user', texto: texto }, { papel: 'bot', texto: data.resposta } );
				turnosConversa = turnosConversa.slice( -12 );
				track( 'widget_conversa_mensagem', { filme_id: conversaPostId, com_cartao: data.cartao ? 1 : 0, sessao_id: sessaoId } );
				// Pedido de indicacao: a resposta do modelo (que as vezes lista titulos ou
				// termina em pergunta) sai e entra um aviso fixo da troca para as indicacoes
				// (2026-10-08, achado do gestor: conversa e quiz se contradiziam).
				var html = data.quer_recomendacao
					? 'Claro! Vou te indicar títulos parecidos com <strong>' + escapeHtml( conversaTitulo ) + '</strong>. Para acertar, preciso de umas respostas rápidas.'
					: paragrafosHtml( data.resposta );
				var resposta = { html: html, sugestoes: null, cartao: data.quer_recomendacao ? null : ( data.cartao || null ), quer_recomendacao: !! data.quer_recomendacao };
				if ( talvezPedirEmail( resposta ) ) return;
				talvezAvisarLimite();
				mostrarResposta( resposta );
			} ).catch( function ( err ) {
				carregando.remove();
				addBot( ( err && err.mensagemAmigavel ) || 'Não consegui responder isso agora, pode tentar de novo?' );
			} );
		}

		// Cartao de outro titulo do site citado na conversa.
		function renderOutroTitulo( item ) {
			var msgEl = renderBot( montarCardsFilmes( [ item ], 'Esse título está no site', 'Quer conhecer? A crítica está aqui:' ) );
			msgEl.classList.add( 'dsi-bh-msg--filmes' );
			ligarCliquesFilmes( msgEl );
			return msgEl;
		}
		function addOutroTitulo( item ) {
			var el = renderOutroTitulo( item );
			historico.push( { tipo: 'outro_titulo', item: item } );
			salvarEstado();
			return el;
		}

		// Abertura do modo LP (2026-09-25): a primeira pergunta ("genero")
		// e fixa e local, sem chamar o backend -- so pra poder oferecer os
		// botoes quebra-gelo junto dela. A partir da resposta (clique ou
		// texto livre) o fluxo volta a ser 100% igual ao balao padrao
		// (enviarParaExtracaoDePreferencia chama o mesmo endpoint de sempre).
		function iniciarLP() {
			addBot( 'Oi! Sou o seu curador pessoal e vou te ajudar a encontrar o que assistir hoje.' );
			addBot( 'Que gênero te chama mais atenção hoje? Escolha uma das opções abaixo ou digite livremente o que te parece mais interessante.' );
			addQuebraGelo( GENEROS_LP );
		}

		// Botoes de atalho pra primeira resposta (so modo LP). De proposito
		// nao entram no historico persistido -- ver o reforco em abrir()
		// pra quem recarrega antes de responder.
		function addQuebraGelo( opcoes ) {
			var wrap = document.createElement( 'div' );
			wrap.className = 'dsi-bh-quebra-gelo-wrap';
			opcoes.forEach( function ( opcao ) {
				var botao = document.createElement( 'button' );
				botao.type = 'button';
				botao.className = 'dsi-bh-quebra-gelo';
				botao.textContent = opcao;
				botao.addEventListener( 'click', function () {
					autoExpandirNoCelular();
					wrap.remove();
					addUser( opcao );
					mensagensEnviadas++;
					salvarEstado();
					enviarParaExtracaoDePreferencia( opcao );
				} );
				wrap.appendChild( botao );
			} );
			thread.appendChild( wrap );
			thread.scrollTop = thread.scrollHeight;
		}

		// Extraida do handler de submit (2026-09-23) pra poder ser chamada de
		// dois lugares: o fluxo normal de digitar, e o escape hatch quando
		// perguntarSobreRecomendacoes() descobre que a mensagem era pedido
		// de nova recomendacao, nao pergunta sobre o que ja foi mostrado.
		function enviarParaExtracaoDePreferencia( texto ) {
			var carregando = renderBot( '<span class="dsi-bh-digitando">...</span>' );
			chamarBilheteiro( texto ).then( function ( data ) {
				carregando.remove();
				processarResposta( data );
			} ).catch( function ( err ) {
				carregando.remove();
				addBot( ( err && err.mensagemAmigavel ) || 'Deu um probleminha aqui, pode tentar de novo?' );
			} );
		}

		function capturarEmail( email ) {
			aguardandoEmail = false;
			salvarEstado();
			var carregando = renderBot( '<span class="dsi-bh-digitando">...</span>' );
			fetch( NEWSLETTER_ENDPOINT, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { email: email, sessao_id: sessaoId } )
			} ).then( function ( r ) {
				if ( r.status === 429 ) trackBloqueio( 'newsletter' );
				return r.json();
			} ).then( function ( data ) {
				carregando.remove();
				if ( data && data.sucesso ) {
					marcarEmailCapturado();
					// Conversao do teste de midia paga (2026-09-25). Nunca o
					// email em si no evento -- so o fato de ter cadastrado.
					track( 'widget_email_capturado', { sessao_id: sessaoId } );
					fecharPedidoEmail();
					addBot( 'Prontinho, cadastro feito! 🎬 Vamos continuar de onde paramos.' );
					liberarRespostaPendente();
				} else {
					// Email recusado pelo servidor (invalido): o campo continua
					// aberto pra corrigir, a conversa segue esperando.
					aguardandoEmail = true;
					salvarEstado();
					addBot( ( data && data.mensagem ) || 'Não consegui cadastrar agora. Confere o e-mail e tenta de novo?' );
				}
			} ).catch( function () {
				carregando.remove();
				fecharPedidoEmail();
				addBot( 'Não consegui cadastrar agora, mas pode seguir aproveitando as recomendações!' );
				liberarRespostaPendente();
			} );
		}

		function mostrarResposta( resposta ) {
			// Cartao A2UI quando veio e desenhou; senao o texto de sempre.
			if ( resposta.a2ui && mostrarA2ui( resposta.a2ui, resposta.html ) ) return;
			addBot( resposta.html );
			if ( resposta.sugestoes ) addQuebraGelo( resposta.sugestoes );
			if ( resposta.cartao ) addOutroTitulo( resposta.cartao );
			if ( resposta.quer_recomendacao ) comecarRecomendacao( conversaTitulo, true );
		}

		// Mostra a resposta do bot que ficou guardada enquanto o pedido de
		// email estava aberto (ver respostaPendente).
		function liberarRespostaPendente() {
			var resposta = respostaPendente;
			respostaPendente = null;
			salvarEstado();
			if ( resposta ) {
				talvezAvisarLimite();
				mostrarResposta( resposta );
			}
		}

		function montarPedidoEmail( item ) {
			var html = 'Vi que você gosta de falar de filmes. Quer receber novidades e dicas de filmes e séries no seu e-mail?';
			if ( item.aberto ) {
				html += '<div class="dsi-bh-email-form">' +
					'<input type="email" class="dsi-bh-email-input" placeholder="seu@email.com" autocomplete="email" inputmode="email" aria-label="Seu e-mail">' +
					'<div class="dsi-bh-feedback-botoes">' +
					'<button type="button" class="dsi-bh-fb" data-email="sim">Quero receber</button>' +
					'<button type="button" class="dsi-bh-fb" data-email="nao">Agora não</button>' +
					'</div><p class="dsi-bh-email-erro" hidden></p></div>';
			}
			return html;
		}
		function renderPedidoEmail( item ) {
			var el = renderBot( montarPedidoEmail( item ) );
			el.classList.add( 'dsi-bh-pedido-email' );
			var campo = el.querySelector( '.dsi-bh-email-input' );
			if ( ! campo ) return el;
			var erro = el.querySelector( '.dsi-bh-email-erro' );
			function enviar() {
				var email = campo.value.trim();
				if ( ! EMAIL_REGEX.test( email ) ) {
					erro.textContent = 'Esse e-mail não parece válido.';
					erro.hidden = false;
					return;
				}
				erro.hidden = true;
				capturarEmail( email );
			}
			el.querySelector( '[data-email="sim"]' ).addEventListener( 'click', enviar );
			campo.addEventListener( 'keydown', function ( e ) {
				if ( e.key === 'Enter' ) { e.preventDefault(); enviar(); }
			} );
			el.querySelector( '[data-email="nao"]' ).addEventListener( 'click', recusarEmail );
			return el;
		}
		function addPedidoEmail() {
			var item = { tipo: 'pedido_email', aberto: true };
			historico.push( item );
			var el = renderPedidoEmail( item );
			salvarEstado();
			return el;
		}
		// Fecha o formulario (na tela e no historico) depois de cadastrar,
		// recusar ou a pessoa seguir a conversa sem responder.
		function fecharPedidoEmail() {
			aguardandoEmail = false;
			historico.forEach( function ( item ) {
				if ( item.tipo === 'pedido_email' ) item.aberto = false;
			} );
			thread.querySelectorAll( '.dsi-bh-email-form' ).forEach( function ( f ) { f.remove(); } );
			salvarEstado();
		}
		function recusarEmail() {
			track( 'widget_email_recusado', { sessao_id: sessaoId } );
			fecharPedidoEmail();
			addUser( 'Agora não' );
			liberarRespostaPendente();
		}

		// So oferece newsletter depois de N mensagens de verdade, uma unica
		// vez por conversa, e nunca de novo pra quem ja deu o email antes
		// nesse navegador (emailJaCapturado(), chave separada e duravel --
		// ver comentario dela acima). Chamada apos toda resposta do bot
		// terminar (ver os 3 pontos de chamada abaixo).
		// resposta (opcional): o que o bot ia dizer agora. Se o pedido
		// aparecer, ela fica guardada ate a pessoa cadastrar ou recusar, e a
		// funcao devolve true pra quem chamou nao mostrar nada por cima.
		function talvezPedirEmail( resposta ) {
			if ( pedidoEmailMostrado || aguardandoEmail || emailJaCapturado() ) return false;
			if ( mensagensEnviadas < LIMITE_MENSAGENS_PEDIR_EMAIL ) return false;
			pedidoEmailMostrado = true;
			aguardandoEmail     = true;
			respostaPendente    = resposta || null;
			// Solta a ancora no bloco com resenha -- o pedido de email e o
			// conteudo mais recente/acionavel agora, nao deve competir com
			// aquele scroll fixo (ver ancoraComResenha/ajustarParaTeclado
			// acima) quando o teclado do celular abrir pra responder.
			ancoraComResenha = null;
			salvarEstado();
			track( 'widget_email_pedido', { sessao_id: sessaoId } );
			addPedidoEmail();
			return true;
		}

		// Quem ignora o pedido de email (talvezPedirEmail acima) e segue
		// batendo papo sem gerar nenhum valor -- so custa chamada a LLM de
		// graca, sem teto alem do rate limit por IP (2026-09-24, pedido do
		// gestor). Avisa uma unica vez aos LIMITE_MENSAGENS_AVISO e oferece
		// reiniciar -- nunca reseta sozinho nem bloqueia mensagem nenhuma,
		// so avisa e deixa a pessoa escolher.
		function talvezAvisarLimite() {
			if ( avisoLimiteMostrado || emailJaCapturado() ) return;
			if ( mensagensEnviadas < LIMITE_MENSAGENS_AVISO ) return;
			avisoLimiteMostrado = true;
			ancoraComResenha = null; // mesmo motivo do talvezPedirEmail acima
			salvarEstado();
			addAvisoLimite();
		}

		form.addEventListener( 'submit', function ( e ) {
			e.preventDefault();
			var texto = input.value.trim();
			if ( ! texto ) return;
			addUser( texto );
			input.value = '';
			mensagensEnviadas++;
			salvarEstado();
			// Mensagem seguinte ao pedido de email (ver talvezPedirEmail) --
			// so intercepta se parecer um email de verdade; se a pessoa
			// ignorar e mandar outra coisa, segue o fluxo normal sem travar.
			// E-mail digitado no campo principal, sozinho ou no meio da frase
			// ("sim, é fulano@x.com"). Vale mesmo sem o pedido aberto (revisao
			// de 2026-09-28: "cadastra meu email ..." depois da lista caia na
			// rota de perguntas e era recusado) -- o chat nao tem outro uso pra
			// e-mail, e assim ele nem sai do navegador rumo ao modelo.
			var emailNoTexto = ! emailJaCapturado() ? texto.match( /[^\s@,;:<>()]+@[^\s@,;:<>()]+\.[^\s@,;:<>()]+/ ) : null;
			if ( emailNoTexto && EMAIL_REGEX.test( emailNoTexto[0].replace( /[.!?]+$/, '' ) ) ) {
				capturarEmail( emailNoTexto[0].replace( /[.!?]+$/, '' ) );
				return;
			}
			if ( aguardandoEmail && /^\W*(sim|quero|claro|pode|bora|ok|beleza|aceito)\b/i.test( texto ) ) {
				addBot( 'Ótimo! É só colocar seu e-mail no campo acima e tocar em Quero receber.' );
				return;
			}
			if ( aguardandoEmail && /^\W*(n[aã]o|agora n[aã]o|depois|dispenso|nem)\b/i.test( texto ) ) {
				track( 'widget_email_recusado', { sessao_id: sessaoId } );
				fecharPedidoEmail();
				liberarRespostaPendente();
				return;
			}
			// Seguiu a conversa sem responder o pedido: fecha o formulario e a
			// mensagem vai pro fluxo normal. A resposta guardada perde o
			// sentido (a pessoa ja respondeu outra coisa).
			if ( aguardandoEmail ) {
				fecharPedidoEmail();
				respostaPendente = null;
			}
			aguardandoEmail = false;
			// Depois que a recomendacao ja apareceu, a proxima mensagem e
			// PERGUNTA sobre o que foi mostrado ("tem o De Niro?"), nao nova
			// preferencia -- vai pra rota separada que responde com base nos
			// dados reais dos filmes, em vez de cair na extracao de
			// preferencia de novo (ver perguntasEncerradas acima).
			if ( modoConversa ) {
				conversarSobreFilme( texto );
				return;
			}
			if ( perguntasEncerradas ) {
				perguntarSobreRecomendacoes( texto );
				return;
			}
			enviarParaExtracaoDePreferencia( texto );
		} );

		function perguntarSobreRecomendacoes( texto ) {
			var carregando = renderBot( '<span class="dsi-bh-digitando">...</span>' );
			fetch( PERGUNTAR_ENDPOINT, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( {
					pergunta: texto, itens: ultimosItensRecomendados, sessao_id: sessaoId, rodada: rodadaAtual, titulo_foco: tituloFoco,
					// A2UI fase 1: diz ao servidor que este widget sabe desenhar o catalogo do Curador.
					a2ui_capacidades: { supportedCatalogIds: [ A2UI_CATALOGO ] }
				} )
			} ).then( function ( r ) {
				return r.json().then( function ( body ) {
					if ( ! r.ok ) {
						if ( r.status === 429 ) trackBloqueio( 'perguntar' );
						var erro = new Error( ( body && body.erro ) || ( 'http ' + r.status ) );
						erro.mensagemAmigavel = body && body.erro;
						throw erro;
					}
					return body;
				} );
			} ).then( function ( data ) {
				carregando.remove();
				if ( data && data.titulo_foco ) { tituloFoco = String( data.titulo_foco ); salvarEstado(); }
				// "como escolho outro gênero?"/"nova simulação" nao sao
				// pergunta sobre o elenco/genero dos filmes ja mostrados --
				// sao pedido de RECOMEÇAR (achado do gestor 2026-09-23: sem
				// isso, ficava preso numa recusa em loop, sem jeito de
				// voltar a digitar uma preferencia nova). Reabre a extracao
				// com a MESMA mensagem, sem pedir pra repetir.
				if ( data.pedir_nova_recomendacao ) {
					perguntasEncerradas = false;
					salvarEstado();
					enviarParaExtracaoDePreferencia( texto );
					return;
				}
				// "tem outros?" -- a mensagem ja esta na tela (addUser no submit).
				if ( data.mais_opcoes ) {
					pedirMaisOpcoes( '' );
					return;
				}
				// Pedido/aviso ANTES da resposta -- ver mesmo comentario em
				// processarResposta().
				var resposta = { html: linkarCriticas( paragrafosHtml( data.resposta ) ), sugestoes: null, a2ui: data.a2ui || null };
				if ( talvezPedirEmail( resposta ) ) return;
				talvezAvisarLimite();
				mostrarResposta( resposta );
			} ).catch( function ( err ) {
				carregando.remove();
				addBot( ( err && err.mensagemAmigavel ) || 'Não consegui responder isso agora, pode perguntar de outro jeito?' );
			} );
		}

		function notaHtml( nota ) {
			// nota vem so de post_id_gerado cruzado com a base TMDB -- cobertura
			// parcial, cresce sozinha (ver dsi_recomendar_filme). Sem nota nao
			// e erro, so nao mostra nada.
			return ( nota === null || nota === undefined ) ? '' : ' ⭐ ' + nota;
		}

		function montarCardsFilmes( itens, titulo, apoio ) {
			var html = '<p class="dsi-bh-secao-titulo">' + escapeHtml( titulo || 'Minhas indicações para você' ) + '</p>' +
				'<p class="dsi-bh-secao-apoio">' + escapeHtml( apoio || 'Com base nas suas respostas, acredito que você vai gostar dessas produções.' ) + '</p>' +
				'<div class="dsi-bh-filmes">';
			itens.forEach( function ( f, i ) {
				html += '<a class="dsi-bh-filme" href="' + f.link + '" target="_blank" rel="noopener" ' +
					'data-id="' + f.id + '" data-fonte="' + f.fonte + '" data-titulo="' + escapeHtml( f.titulo ) + '" data-posicao="' + ( i + 1 ) + '">' +
					( f.poster ? '<img src="' + f.poster + '" alt="">' : '<div class="dsi-bh-filme-sem-poster">🎬</div>' ) +
					'<div class="dsi-bh-filme-info"><strong>' + escapeHtml( f.titulo ) + notaHtml( f.nota ) + '</strong>' +
					'<p>' + escapeHtml( f.sinopse || '' ) + '</p>' +
					'<span class="dsi-bh-ver-resenha">Ver resenha →</span></div>' +
				'</a>';
			} );
			html += '</div>';
			return html;
		}

		// Lista sem resenha (2026-09-22): so existe no catalogo TMDB
		// importado, sem post no site ainda -- por isso sem link, sem botao
		// de feedback (nao tem id/fonte pra associar).
		function montarCardsSemResenha( itens ) {
			var html = '<p class="dsi-bh-secao-titulo">Você também pode gostar</p>' +
				'<p class="dsi-bh-sem-resenha-titulo">Também recomendamos (ainda sem resenha no site):</p>' +
				'<div class="dsi-bh-filmes">';
			itens.forEach( function ( f ) {
				html += '<div class="dsi-bh-filme dsi-bh-filme-sem-link">' +
					( f.poster_url ? '<img src="' + f.poster_url + '" alt="">' : '<div class="dsi-bh-filme-sem-poster">🎬</div>' ) +
					'<div class="dsi-bh-filme-info"><strong>' + escapeHtml( f.titulo ) + notaHtml( f.nota ) + '</strong>' +
					'<p>' + escapeHtml( f.sinopse || '' ) + '</p></div>' +
				'</div>';
			} );
			html += '</div>';
			return html;
		}

		function ligarCliquesFilmes( msgEl ) {
			msgEl.querySelectorAll( '.dsi-bh-filme' ).forEach( function ( link ) {
				link.addEventListener( 'click', function () {
					track( 'widget_filme_clicado', {
						filme_id: link.getAttribute( 'data-id' ),
						filme_fonte: link.getAttribute( 'data-fonte' ),
						filme_titulo: link.getAttribute( 'data-titulo' ),
						posicao: link.getAttribute( 'data-posicao' ),
						sessao_id: sessaoId,
						rodada: rodadaAtual
					} );
				} );
			} );
		}

		// render/add separados igual addBot/renderBot: renderFilmes so
		// desenha e liga os botoes (usado tambem ao restaurar do
		// localStorage); addFilmes tambem grava no historico e persiste.
		function renderFilmes( itens ) {
			var msgEl = renderBot( montarCardsFilmes( itens ) );
			msgEl.classList.add( 'dsi-bh-msg--filmes' );
			painel.classList.add( 'com-filmes' );
			ancoraComResenha = msgEl;
			ligarCliquesFilmes( msgEl );
			return msgEl;
		}
		function addFilmes( itens ) {
			var el = renderFilmes( itens );
			historico.push( { tipo: 'filmes', itens: itens } );
			salvarEstado();
			return el;
		}

		function renderSemResenha( itens ) {
			var msgEl = renderBot( montarCardsSemResenha( itens ) );
			msgEl.classList.add( 'dsi-bh-msg--filmes', 'dsi-bh-msg--externo' );
			painel.classList.add( 'com-filmes' );
			return msgEl;
		}
		function addSemResenha( itens ) {
			renderSemResenha( itens );
			historico.push( { tipo: 'sem_resenha', itens: itens } );
			salvarEstado();
		}

		// Extraido de montarCardsFilmes (2026-09-25, pedido do gestor: "a
		// pergunta pode ficar depois dos filmes externos, assim a pessoa ja
		// viu tudo -- hoje ele fica no meio e a pessoa pode ignorar"). Vira
		// mensagem propria, renderizada depois de com E sem resenha, em vez
		// de morar dentro do bloco com resenha e ficar espremida entre as
		// duas listas.
		function montarFeedback() {
			return '<div class="dsi-bh-feedback">' +
				'<span class="dsi-bh-feedback-titulo">Gostou das indicações?</span>' +
				'<div class="dsi-bh-feedback-botoes">' +
				'<button type="button" class="dsi-bh-fb" data-v="positivo">👍 Gostei</button>' +
				'<button type="button" class="dsi-bh-fb" data-v="negativo">👎 Não curti</button>' +
				// 2026-09-29: sem botao "Quero mais opcoes"; o 👎 pergunta se a
				// pessoa quer mais indicacoes ("sim" busca outra lista).
				'</div></div>';
		}
		function renderFeedback() {
			var el = renderBot( montarFeedback() );
			// Mesma classe dos blocos de filme: sem isso a mensagem fica
			// dentro do balao padrao de 85% de largura com fundo proprio,
			// brigando visualmente com o card branco do .dsi-bh-feedback por
			// dentro (antes nao precisava disso porque vivia junto do bloco
			// com resenha, que ja tinha a classe).
			el.classList.add( 'dsi-bh-msg--filmes' );
			ligarBotoesFeedback( el );
			return el;
		}
		function addFeedback() {
			var el = renderFeedback();
			historico.push( { tipo: 'feedback_pedido' } );
			salvarEstado();
			return el;
		}

		// Tipo de historico proprio (2026-09-24), nao um addBot() generico:
		// precisa religar o listener do link "clique aqui" toda vez que
		// renderiza, inclusive ao restaurar() uma conversa salva -- addBot/
		// renderBot puro so seta innerHTML, sem religar nada (funciona pra
		// texto simples, nao pra HTML com botao clicavel).
		function montarAvisoLimite() {
			return 'Infelizmente, já estamos conversando há algum tempo. Para seguirmos conversando vou ter de gerar uma nova lista de recomendações com esses novos direcionais ou teremos de encerrar a conversa. Para recomeçar, ' +
				'<button type="button" class="dsi-bh-link-reiniciar">clique aqui</button>.';
		}
		function renderAvisoLimite() {
			var el = renderBot( montarAvisoLimite() );
			var link = el.querySelector( '.dsi-bh-link-reiniciar' );
			if ( link ) link.addEventListener( 'click', reiniciarConversa );
			return el;
		}
		function addAvisoLimite() {
			var el = renderAvisoLimite();
			historico.push( { tipo: 'aviso_limite' } );
			salvarEstado();
			return el;
		}

		// Ator pedido que nao veio em nenhum resultado (2026-09-25, achado
		// com transcript real: "Ben Stiller" + terror trouxe so terrores sem
		// ele, calado). Diz isso antes da lista e oferece os generos em que
		// o ator tem titulo no catalogo. Tipo proprio no historico pra os
		// botoes voltarem funcionando ao restaurar a conversa.
		function montarAvisoAtor( item ) {
			var aviso  = item.aviso;
			var ator   = escapeHtml( aviso.ator );
			var genero = valorOuVazio( item.genero ) ? escapeHtml( String( item.genero ).toLowerCase() ) : '';
			var html;
			if ( aviso.tipo === 'sem_ator' ) {
				// Ator sem nenhum titulo no catalogo -- lista saiu pelo resto.
				html = 'Ainda não temos títulos com ' + ator + ' no nosso catálogo, então separei os ' +
					( genero ? 'de ' + genero + ' ' : '' ) + 'que mais combinam com o que você contou.';
			} else if ( aviso.tipo === 'genero_sem_ator' ) {
				// Varios atores citados, nenhum no genero pedido (2026-09-28):
				// o genero mandou na lista.
				html = 'Não achei ' + ( genero || 'títulos desse gênero' ) + ' com ' + ator +
					' no nosso catálogo, então separei os ' + ( genero ? 'de ' + genero + ' ' : '' ) +
					'que mais combinam com o que você contou.';
			} else if ( aviso.tipo === 'sem_genero' ) {
				// Lista so com o ator, mas nenhuma resenha dele no genero pedido.
				html = 'Não temos resenha de ' + ( genero || 'esse gênero' ) + ' com ' + ator +
					' no site, então separei os títulos com ' + ator + ' que temos por aqui.';
			} else {
				// Item salvo antes de 2026-09-25 (sem tipo) -- texto da epoca.
				html = genero
					? 'Não encontrei nenhum título de ' + genero + ' com ' + ator + ' no nosso catálogo, então separei os de ' + genero + ' que mais combinam com o que você contou.'
					: 'Não encontrei títulos com ' + ator + ' que combinem com o resto das suas respostas, então separei os mais próximos.';
			}
			var generos = aviso.generos_com_ator || [];
			if ( generos.length && ! item.usado ) {
				html += '<p class="dsi-bh-aviso-ator-apoio">Com ' + ator + ', temos títulos de:</p><div class="dsi-bh-aviso-ator-botoes">';
				generos.forEach( function ( g ) {
					html += '<button type="button" class="dsi-bh-quebra-gelo" data-genero="' + escapeHtml( g ) + '">' + escapeHtml( g ) + '</button>';
				} );
				html += '</div>';
			}
			return html;
		}
		function renderAvisoAtor( item ) {
			var el = renderBot( montarAvisoAtor( item ) );
			var wrap = el.querySelector( '.dsi-bh-aviso-ator-botoes' );
			if ( wrap ) {
				wrap.querySelectorAll( 'button' ).forEach( function ( botao ) {
					botao.addEventListener( 'click', function () {
						var genero = botao.getAttribute( 'data-genero' );
						wrap.remove();
						item.usado = true;
						addUser( 'Quero ' + genero.toLowerCase() + ' com ' + item.aviso.ator );
						mensagensEnviadas++;
						estado.genero = genero;
						rodadaAtual++;
						salvarEstado();
						buscarRecomendacoes();
					} );
				} );
			}
			return el;
		}
		function addAvisoAtor( aviso, generoPedido ) {
			var item = { tipo: 'aviso_ator', aviso: aviso, genero: generoPedido, usado: false };
			historico.push( item );
			var el = renderAvisoAtor( item );
			salvarEstado();
			return el;
		}

		function ligarBotoesFeedback( msgEl ) {
			var botoes = msgEl.querySelectorAll( '.dsi-bh-fb' );
			botoes.forEach( function ( btn ) {
				btn.addEventListener( 'click', function () {
					var veredito = btn.getAttribute( 'data-v' );
					// closest('.dsi-bh-feedback'), nao btn.parentNode: desde que
					// os botoes passaram a morar num sub-div (.dsi-bh-feedback-
					// botoes) pra ocupar a largura toda, parentNode so pegaria a
					// linha dos botoes e deixaria o titulo "Gostou..." pendurado.
					var linha = btn.closest( '.dsi-bh-feedback' );
					var enviado = fetch( FEEDBACK_ENDPOINT, {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify( { sessao_id: sessaoId, rodada: rodadaAtual, veredito: veredito } )
					} );
					if ( veredito === 'mais_opcoes' ) {
						linha.innerHTML = 'Separando mais opções pra você...';
						pedirMaisOpcoes( 'Quero mais opções' );
						return;
					}
					linha.innerHTML = veredito === 'positivo' ? 'Boa escolha! 🍿' : 'Poxa, vamos tentar de novo.';
					enviado.then( function ( r ) { return r.json(); } ).then( function ( resp ) {
						if ( veredito === 'positivo' ) return;
						rodadaAtual++;
						// "Quero outras": a proxima mensagem do usuario e NOVA
						// preferencia de novo (ex: "sem terror"), nao pergunta
						// sobre a recomendacao atual -- sem isso ela cairia
						// direto na rota de pergunta grounded em vez de voltar
						// pra extracao (ver perguntasEncerradas). Volta a virar
						// true quando a proxima leva de recomendacoes renderizar.
						perguntasEncerradas = false;
						salvarEstado();
						if ( resp.rodadas_negativas_consecutivas >= 3 ) {
							addBot( '3 tentativas sem sucesso, que tal recomeçar com outro gênero ou emoção? Me conta o que você quer agora.' );
						} else {
							addBot( escapeHtml( 'Quer que eu traga mais recomendações? Me conta o que não funcionou (outro gênero, ator, "sem terror"...) ou responda "sim" que eu busco outras com o que você já me contou.' ) );
						}
					} );
				} );
			} );
		}

		// Mesmas preferencias, sem os titulos ja mostrados (excluirFilmes ja
		// acumula tudo que apareceu). Vem do botao "Quero mais opções" ou de
		// frase tipo "tem outros?" (backend responde mais_opcoes).
		function pedirMaisOpcoes( textoUsuario ) {
			track( 'widget_mais_opcoes', { sessao_id: sessaoId, rodada: rodadaAtual } );
			if ( textoUsuario ) {
				addUser( textoUsuario );
				mensagensEnviadas++;
			}
			rodadaAtual++;
			salvarEstado();
			buscarRecomendacoes();
		}

		// ---- A2UI fase 1: desenhador do catalogo do Curador ----------------------
		// Componentes aceitos: Card, Column, Row, Image, Text, Button; funcao
		// openUrl; evento mais_parecidos. Qualquer outra coisa (catalogo
		// diferente, componente desconhecido, filho inexistente, sem root,
		// imagem ou link fora da lista) descarta a superficie inteira e o
		// chamador mostra o texto. Todo texto entra por textContent.
		function erroA2ui( codigo, caminho, mensagem ) {
			var e = new Error( mensagem );
			e.a2uiCodigo = codigo;
			e.a2uiCaminho = caminho;
			return e;
		}

		function valorA2ui( v, dados ) {
			if ( typeof v === 'string' ) return v;
			if ( v && typeof v === 'object' && typeof v.path === 'string' ) {
				var atual = dados;
				v.path.split( '/' ).filter( Boolean ).forEach( function ( parte ) {
					atual = ( atual !== null && typeof atual === 'object' ) ? atual[ parte ] : undefined;
				} );
				return typeof atual === 'string' ? atual : '';
			}
			return '';
		}

		function desenharA2ui( mensagens ) {
			var criar = null, atualizar = null, dados = {};
			if ( ! Array.isArray( mensagens ) || ! mensagens.length ) throw erroA2ui( 'SEM_MENSAGENS', '/', 'Nenhuma mensagem' );
			mensagens.forEach( function ( m, i ) {
				if ( ! m || m.version !== 'v0.9' ) throw erroA2ui( 'VERSAO_DESCONHECIDA', '/' + i, 'Versão do protocolo não suportada' );
				if ( m.createSurface ) criar = m.createSurface;
				else if ( m.updateComponents ) atualizar = m.updateComponents;
				else if ( m.updateDataModel ) {
					if ( m.updateDataModel.path === '/' && m.updateDataModel.value && typeof m.updateDataModel.value === 'object' ) dados = m.updateDataModel.value;
					else throw erroA2ui( 'DADOS_NAO_SUPORTADOS', '/' + i, 'Só a raiz do modelo de dados é aceita' );
				} else throw erroA2ui( 'MENSAGEM_DESCONHECIDA', '/' + i, 'Mensagem fora do protocolo' );
			} );
			if ( ! criar || criar.catalogId !== A2UI_CATALOGO ) throw erroA2ui( 'CATALOGO_DIFERENTE', '/createSurface', 'Catálogo fora do que o Curador desenha' );
			if ( ! atualizar || atualizar.surfaceId !== criar.surfaceId || ! Array.isArray( atualizar.components ) ) throw erroA2ui( 'SEM_COMPONENTES', '/updateComponents', 'Componentes ausentes' );

			var surfaceId = String( criar.surfaceId || '' ).slice( 0, 120 );
			var porId = {};
			atualizar.components.forEach( function ( c, i ) {
				if ( ! c || typeof c.id !== 'string' || typeof c.component !== 'string' ) throw erroA2ui( 'COMPONENTE_INVALIDO', '/components/' + i, 'Componente sem id ou tipo' );
				porId[ c.id ] = c;
			} );
			if ( ! porId.root ) throw erroA2ui( 'SEM_ROOT', '/components', 'Falta o componente root' );

			var usados = {};
			function filhoDe( id, caminho, profundidade ) {
				if ( profundidade > 8 ) throw erroA2ui( 'PROFUNDIDADE', caminho, 'Árvore funda demais' );
				var c = porId[ id ];
				if ( ! c ) throw erroA2ui( 'FILHO_INEXISTENTE', caminho, 'Filho inexistente: ' + String( id ).slice( 0, 40 ) );
				if ( usados[ id ] ) throw erroA2ui( 'CICLO_OU_REUSO', caminho, 'Componente usado mais de uma vez' );
				usados[ id ] = true;
				return construir( c, '/components/' + id, profundidade );
			}
			function construir( c, caminho, profundidade ) {
				var el, tipo = c.component;
				if ( tipo === 'Card' ) {
					el = document.createElement( 'div' );
					el.className = 'dsi-bh-a2ui-card';
					var f1 = filhoDe( c.child, caminho, profundidade + 1 );
					if ( f1 ) el.appendChild( f1 );
				} else if ( tipo === 'Column' || tipo === 'Row' ) {
					el = document.createElement( 'div' );
					el.className = tipo === 'Column' ? 'dsi-bh-a2ui-col' : 'dsi-bh-a2ui-row';
					( Array.isArray( c.children ) ? c.children : [] ).forEach( function ( id ) {
						var f = filhoDe( id, caminho, profundidade + 1 );
						if ( f ) el.appendChild( f );
					} );
				} else if ( tipo === 'Image' ) {
					var url = valorA2ui( c.url, dados );
					if ( url === '' ) return null;
					if ( ! urlPermitida( url, A2UI_HOSTS_IMAGEM ) ) throw erroA2ui( 'IMAGEM_NAO_PERMITIDA', caminho, 'Imagem fora dos domínios permitidos' );
					el = document.createElement( 'img' );
					el.className = 'dsi-bh-a2ui-img';
					el.alt = '';
					el.loading = 'lazy';
					el.src = url;
				} else if ( tipo === 'Text' ) {
					var variante = [ 'h1', 'h2', 'h3', 'h4', 'h5', 'caption', 'body' ].indexOf( c.variant ) >= 0 ? c.variant : 'body';
					el = document.createElement( 'div' );
					el.className = variante === 'caption' ? 'dsi-bh-a2ui-caption' : ( variante === 'body' ? 'dsi-bh-a2ui-body' : 'dsi-bh-a2ui-h3' );
					el.textContent = valorA2ui( c.text, dados );
				} else if ( tipo === 'Button' ) {
					el = document.createElement( 'button' );
					el.type = 'button';
					el.className = 'dsi-bh-a2ui-btn' + ( c.variant === 'primary' ? ' dsi-bh-a2ui-btn--primary' : '' );
					var rotulo = filhoDe( c.child, caminho, profundidade + 1 );
					if ( rotulo ) el.textContent = rotulo.textContent;
					var acao = c.action || {};
					if ( acao.functionCall && acao.functionCall.call === 'openUrl' ) {
						var destino = acao.functionCall.args && acao.functionCall.args.url;
						if ( ! urlPermitida( destino, A2UI_HOSTS_LINK ) ) throw erroA2ui( 'LINK_NAO_PERMITIDO', caminho, 'Link fora do site' );
						el.addEventListener( 'click', function () {
							track( 'widget_a2ui_acao', { acao: 'openUrl', componente: c.id, sessao_id: sessaoId } );
							window.open( destino, '_blank', 'noopener' );
						} );
					} else if ( acao.event && typeof acao.event.name === 'string' ) {
						var evento = { name: acao.event.name, context: acao.event.context || {} };
						el.addEventListener( 'click', function () {
							enviarAcaoA2ui( surfaceId, c.id, evento, el );
						} );
					} else {
						throw erroA2ui( 'ACAO_DESCONHECIDA', caminho, 'Botão sem ação conhecida' );
					}
				} else {
					throw erroA2ui( 'COMPONENTE_DESCONHECIDO', caminho, 'Tipo fora do catálogo do Curador' );
				}
				return el;
			}
			usados.root = true;
			return construir( porId.root, '/components/root', 0 );
		}

		// Desenha e so entao pendura na conversa: se falhar antes, nada fica pela metade.
		function renderA2ui( mensagens ) {
			var cartao = desenharA2ui( mensagens );
			var el = renderBot( '' );
			el.classList.add( 'dsi-bh-msg--filmes' );
			el.appendChild( cartao );
			el.setAttribute( 'data-a2ui-superficie', superficieDe( mensagens ) );
			return el;
		}

		function superficieDe( mensagens ) {
			try { return String( mensagens[ 0 ].createSurface.surfaceId || '' ); } catch ( e ) { return ''; }
		}

		// Mesma superficie com conteudo novo (createSurface com o mesmo id
		// substitui a anterior): redesenha no lugar e atualiza o historico. Se o
		// novo conteudo nao desenhar, fica o que estava.
		function atualizarSuperficie( mensagens ) {
			var id = superficieDe( mensagens );
			var cartao = desenharA2ui( mensagens );
			thread.querySelectorAll( '[data-a2ui-superficie]' ).forEach( function ( alvo ) {
				if ( alvo.getAttribute( 'data-a2ui-superficie' ) !== id ) return;
				alvo.innerHTML = '';
				alvo.appendChild( cartao );
			} );
			historico.forEach( function ( item ) {
				if ( item.tipo === 'a2ui' && superficieDe( item.mensagens ) === id ) item.mensagens = mensagens;
			} );
			salvarEstado();
		}

		function reportarErroA2ui( err, mensagens ) {
			var codigo = ( err && err.a2uiCodigo ) || 'ERRO_DE_DESENHO';
			var superficie = '';
			try { superficie = String( mensagens[ 0 ].createSurface.surfaceId || '' ); } catch ( e ) { /* sem superficie */ }
			track( 'widget_a2ui_erro', { codigo: codigo, sessao_id: sessaoId } );
			fetch( CURADOR_ACAO_ENDPOINT, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { sessao_id: sessaoId, version: 'v0.9', error: {
					code: codigo, surfaceId: superficie, path: ( err && err.a2uiCaminho ) || '', message: String( ( err && err.message ) || '' ).slice( 0, 200 )
				} } )
			} ).catch( function () { /* so telemetria */ } );
		}

		// true se desenhou (e gravou no historico); false = chamador mostra o texto.
		// Devolve o elemento desenhado (verdadeiro) ou false. $dados: o que a
		// tela antiga precisa pra ser redesenhada se o cartao nao puder (ao
		// restaurar a conversa).
		function mostrarA2ui( mensagens, htmlTexto, fallback, dados ) {
			var el;
			try {
				el = renderA2ui( mensagens );
			} catch ( err ) {
				reportarErroA2ui( err, mensagens );
				return false;
			}
			historico.push( { tipo: 'a2ui', mensagens: mensagens, html: htmlTexto, fallback: fallback || null, dados: dados || null } );
			salvarEstado();
			return el;
		}

		// Clique num botao com evento: vai ao servidor no formato "action" da
		// especificacao e executa o proximo passo que ele devolver.
		function enviarAcaoA2ui( surfaceId, componenteId, evento, botao ) {
			if ( botao ) botao.disabled = true;
			track( 'widget_a2ui_acao', { acao: evento.name, componente: componenteId, sessao_id: sessaoId } );
			fetch( CURADOR_ACAO_ENDPOINT, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify( { sessao_id: sessaoId, version: 'v0.9', action: {
					name: evento.name, surfaceId: surfaceId, sourceComponentId: componenteId,
					timestamp: new Date().toISOString(), context: evento.context
				} } )
			} ).then( function ( r ) {
				return r.json().then( function ( corpo ) {
					if ( r.status === 429 ) trackBloqueio( 'acao' );
					if ( ! r.ok ) throw new Error( ( corpo && corpo.erro ) || ( 'http ' + r.status ) );
					return corpo;
				} );
			} ).then( function ( corpo ) {
				// O servidor pode devolver a superficie ja atualizada (bloco de
				// avaliacao: botoes viram agradecimento).
				if ( corpo.a2ui ) {
					try { atualizarSuperficie( corpo.a2ui ); } catch ( e ) { reportarErroA2ui( e, corpo.a2ui ); }
				}
				var proximo = corpo.proximo || {};
				if ( proximo.tipo === 'nova_rodada' && proximo.q ) {
					// "Ver parecidos": mesmas preferencias, com o titulo como referencia.
					addUser( 'Ver parecidos com ' + proximo.q );
					mensagensEnviadas++;
					estado.q = proximo.q;
					estado.q_tmdb = null;
					rodadaAtual++;
					salvarEstado();
					buscarRecomendacoes();
				} else if ( proximo.tipo === 'nova_rodada_genero' && proximo.genero ) {
					// Botao de genero do aviso do ator: mesma pessoa, genero escolhido.
					addUser( proximo.texto || ( 'Quero ' + String( proximo.genero ).toLowerCase() ) );
					mensagensEnviadas++;
					estado.genero = proximo.genero;
					rodadaAtual++;
					salvarEstado();
					buscarRecomendacoes();
				} else if ( proximo.tipo === 'mais_opcoes' ) {
					pedirMaisOpcoes( 'Quero mais opções' );
				} else if ( proximo.tipo === 'esperar_preferencia' ) {
					// 👎: a proxima mensagem e preferencia nova, nao pergunta sobre a lista.
					rodadaAtual++;
					perguntasEncerradas = false;
					salvarEstado();
					addBot( escapeHtml( proximo.texto || '' ) );
				}
			} ).catch( function ( err ) {
				if ( botao ) botao.disabled = false;
				addBot( escapeHtml( ( err && err.message && err.message.indexOf( 'http' ) !== 0 ) ? err.message : 'Não consegui fazer isso agora, tenta de novo em instantes.' ) );
			} );
		}

		// O aviso do filtro aparece quando muda, nao a cada rodada (2026-10-11).
		var ultimoAvisoFiltros = '';
		function mostrarAvisoFiltros( data, forcar ) {
			if ( ! data || ! data.aviso_filtros ) return;
			if ( ! forcar && data.aviso_filtros === ultimoAvisoFiltros ) return;
			ultimoAvisoFiltros = data.aviso_filtros;
			addBot( escapeHtml( data.aviso_filtros ) );
		}

		function buscarRecomendacoes() {
			var carregando = renderBot( 'Só um instante, escolhendo uns filmes pra você...' );
			var url = new URL( CINEQUIZ_ENDPOINT );
			var params = { limite: 5, sessao_id: sessaoId, rodada: rodadaAtual };
			if ( valorOuVazio( estado.genero ) ) params.genero = estado.genero;
			if ( valorOuVazio( estado.emocao ) ) params.emocao = estado.emocao;
			if ( valorOuVazio( estado.plataforma ) ) params.plataforma = estado.plataforma;
			if ( valorOuVazio( estado.tipo ) ) params.tipo = estado.tipo;
			if ( estado.baseado_fatos_reais === true ) params.baseado_fatos_reais = 'sim';
			// Filtros por dados do TMDB (2026-10-11): protagonista feminina e idade de quem vai assistir.
			if ( estado.protagonista === 'feminina' ) params.protagonista = 'feminina';
			if ( estado.idade ) params.idade = estado.idade;
			if ( valorOuVazio( estado.q ) ) params.q = estado.q;
			// Obra exata escolhida quando o titulo era ambiguo, e epoca pedida (2026-09-28).
			if ( estado.q_tmdb ) params.q_tmdb = estado.q_tmdb;
			// A2UI: o bloco "Gostou das indicacoes?" vem do servidor se ele souber que este widget desenha o catalogo.
			params.a2ui_catalogo = A2UI_CATALOGO;
			if ( valorOuVazio( estado.ambientacao ) ) params.ambientacao = estado.ambientacao;
			if ( ( estado.temas || [] ).length ) params.temas = estado.temas.join( ',' );
			if ( ( estado.atores || [] ).length ) params.atores = estado.atores.join( ',' );
			// Atores exigidos pela pessoa (2026-09-28, classificados pelo Jev no chat).
			if ( ( estado.atores_principais || [] ).length ) params.atores_principais = estado.atores_principais.join( ',' );
			if ( ( estado.exclusoes || [] ).length ) params.exclusoes = estado.exclusoes.join( ',' );
			if ( estado.confirmacoes ) params.confirmacoes = JSON.stringify( estado.confirmacoes );
			if ( excluirFilmes.length ) params.excluir_filmes = JSON.stringify( excluirFilmes );
			Object.keys( params ).forEach( function ( k ) { url.searchParams.set( k, params[ k ] ); } );

			fetch( url.toString() ).then( function ( r ) { return r.json(); } ).then( function ( data ) {
				carregando.remove();
				var itens = ( data && data.itemListElement ) || [];
				var semResenha = ( data && data.sem_resenha ) || [];
				if ( ! itens.length && ! semResenha.length ) {
					mostrarAvisoFiltros( data, true );
					// Proxima mensagem volta a ser preferencia nova, nao pergunta
					// sobre a lista anterior (2026-09-28, junto do "mais opções").
					perguntasEncerradas = false;
					salvarEstado();
					addBot( excluirFilmes.length
						? 'Já te mostrei tudo o que tenho com essas preferências. Me conta outro gênero, ator ou clima que eu busco de novo.'
						: 'Não achei nada pra essa combinação ainda. Quer tentar outro gênero ou emoção?' );
					return;
				}
				mostrarAvisoFiltros( data, false );
				if ( data.aviso_ambientacao ) {
					var epoca = escapeHtml( data.aviso_ambientacao.ambientacao );
					addBot( data.aviso_ambientacao.tipo === 'sem_titulos'
						? 'Ainda não tenho títulos de ' + epoca + ' no catálogo, então separei os que mais combinam com o resto do que você contou.'
						: 'Tenho poucos títulos de ' + epoca + ' por aqui. Estes são os que encontrei:' );
				}
				// Aviso do ator: A2UI quando o servidor mandou e desenhou; senao o desenhado aqui.
				var avisoAtorEl = null;
				if ( data.aviso_atores ) {
					avisoAtorEl = ( data.a2ui_aviso_ator && mostrarA2ui( data.a2ui_aviso_ator, '', 'aviso_ator', { aviso: data.aviso_atores, genero: estado.genero } ) )
						|| addAvisoAtor( data.aviso_atores, estado.genero );
				}
				if ( itens.length ) {
					itens.forEach( function ( r ) { excluirFilmes.push( { id: r.id, fonte: r.fonte, titulo: r.titulo } ); } );
					addFilmes( itens ); // seta ancoraComResenha internamente
				}
				// Com aviso de ator, a tela para nele (e nao na lista), senao a
				// pessoa nem ve que o ator pedido nao veio.
				if ( avisoAtorEl ) ancoraComResenha = avisoAtorEl;
				if ( semResenha.length ) {
					// Achado ao vivo 2026-09-22: sem isso, "quero outras" so
					// trocava a lista com resenha -- os externos (sem_resenha)
					// nunca tinham exclusao nenhuma, entao repetiam sempre.
					semResenha.forEach( function ( r ) { excluirFilmes.push( { id: r.id, fonte: r.fonte, titulo: r.titulo } ); } );
					addSemResenha( semResenha );
				}
				// Pedido de feedback DEPOIS dos externos tambem (2026-09-25,
				// pedido do gestor: "hoje ele fica no meio e a pessoa pode
				// ignorar" -- ficava espremido entre a lista com resenha e a
				// lista externa). So pergunta quando houve algo com resenha
				// pra avaliar, mesmo comportamento de antes.
				// Desde 2026-09-28 tambem com so a lista externa: o botao
				// "Quero mais opções" mora aqui. Desde 2026-09-29 o bloco pode
				// vir do servidor em A2UI; se nao vier (ou nao desenhar), o
				// bloco antigo, desenhado aqui.
				if ( ! ( data.a2ui_feedback && mostrarA2ui( data.a2ui_feedback, '', 'feedback' ) ) ) {
					addFeedback();
				}
				if ( ancoraComResenha ) {
					// Achado ao vivo 2026-09-22 (pedido do gestor): renderBot
					// sempre rola pro fim -- com os dois blocos, a tela parava
					// nos externos (sem resenha) em vez de ficar nos posts do
					// deveserisso, que sao o conteudo prioritario (tem link
					// "Ver resenha"). Forca a rolagem de volta pro topo do
					// bloco com resenha depois que os dois ja renderizaram.
					thread.scrollTop = offsetDentroDoThread( ancoraComResenha );
				}
				// A partir daqui, a proxima mensagem do usuario e pergunta
				// sobre o que foi mostrado, nao nova preferencia (ver
				// perguntasEncerradas no topo). Guarda so os campos que a
				// resposta grounded precisa -- itemListElement (com resenha)
				// usa genero/elenco/ano, sem_resenha usa generos/atores/
				// ano_lancamento; manda os dois nomes quando existirem, o
				// backend normaliza (dsi_bilheteiro_normalizar_item_pergunta).
				tituloFoco = '';
				ultimosItensRecomendados = itens.concat( semResenha ).map( function ( f ) {
					return {
						titulo: f.titulo, sinopse: f.sinopse,
						ano: f.ano, ano_lancamento: f.ano_lancamento,
						genero: f.genero, generos: f.generos,
						direcao: f.direcao, atores: f.atores, elenco: f.elenco,
						// "é bom?" (2026-09-28): nota TMDB e link da critica.
						nota: f.nota, fonte: f.fonte, link: f.link,
						classificacao: f.classificacao_br, protagonista_feminina: f.protagonista_feminina,
						// poster do cartao A2UI (com resenha: poster; sem resenha: poster_url)
						poster: f.poster || f.poster_url
					};
				} );
				perguntasEncerradas = true;
				salvarEstado();
				talvezPedirEmail();
				talvezAvisarLimite();
			} ).catch( function () {
				carregando.remove();
				addBot( 'Não consegui buscar agora, tenta de novo em instantes.' );
			} );
		}

		// Modo LP: chat ja nasce aberto na dobra, sem esperar clique no
		// balao (que nem existe aqui -- ver CSS display:none acima).
		if ( modoLP ) {
			if ( adotouPreCarga ) {
				// Mensagens/botoes estaticos saem e sao recriados pelo
				// abrir() logo abaixo (mesmo frame, sem piscar); form e
				// textarea ficam intactos. Tirar a classe desliga o CSS
				// pre-carga do template -- daqui pra frente vale so o
				// CSS injetado por este script.
				thread.innerHTML = '';
				raiz.classList.remove( 'dsi-bh-pre-carga' );
				// HTML da LP em cache de antes do botao de expandir existir
				// ainda vem com ele escondido.
				expandirBtn.hidden = false;
				input.placeholder = 'Digite sua resposta...';
			}
			if ( chegadaNovaDeCampanha() ) limparEstadoSalvo();
			abrir();
			window.dsiBhPedirParecido = pedirParecido;
			// Tocou no campo antes do script carregar -- o foco nao dispara
			// de novo, entao expande aqui.
			if ( document.activeElement === input ) autoExpandirNoCelular();
			processarFilaPreCarga();
		}

		// "Quero parecido" do bloco Em alta no Curador (LP). Depois das
		// recomendacoes, a proxima mensagem cairia como pergunta sobre os
		// filmes mostrados -- mas aqui a intencao e busca nova, entao
		// recomeca. Antes disso, so entra na conversa atual (acrescenta a
		// referencia, sem perder o que ja foi respondido).
		function pedirParecido( texto, dados ) {
			track( 'widget_quero_parecido', {
				titulo: dados && dados.titulo,
				posicao: dados && dados.posicao,
				sessao_id: sessaoId
			} );
			if ( perguntasEncerradas ) reiniciarConversa();
			autoExpandirNoCelular();
			input.value = texto;
			enviarFormulario();
		}

		// Clique num genero ou envio feito na copia estatica, antes deste
		// script carregar (guardado em window.dsiBhFila pelo script inline
		// da LP) -- processa agora como se tivesse acontecido aqui.
		function processarFilaPreCarga() {
			var fila = window.dsiBhFila;
			window.dsiBhFila = null;
			if ( ! fila || ! fila.valor ) return;
			if ( fila.tipo === 'parecido' ) {
				pedirParecido( fila.valor, fila.dados );
				return;
			}
			if ( fila.tipo === 'botao' ) {
				// Conversa salva restaurada ja passou da pergunta de genero
				// (os botoes nao existem mais) -- mas a pessoa viu e clicou
				// num genero na tela, entao a intencao e busca nova com ele,
				// nao uma pergunta sobre os filmes que ela nem estava vendo.
				if ( ! thread.querySelector( '.dsi-bh-quebra-gelo' ) ) reiniciarConversa();
				var botoes = thread.querySelectorAll( '.dsi-bh-quebra-gelo' );
				for ( var i = 0; i < botoes.length; i++ ) {
					if ( botoes[ i ].textContent === fila.valor ) { botoes[ i ].click(); return; }
				}
			}
			input.value = fila.valor;
			enviarFormulario();
		}
	}

	// Quem chega de anuncio (UTM/click id na URL) comeca do zero em vez de
	// cair numa conversa antiga salva -- mas so uma vez por aba, senao um
	// simples recarregar (a URL continua com os parametros) apagaria a
	// conversa em andamento.
	function chegadaNovaDeCampanha() {
		var params = new URLSearchParams( window.location.search );
		var temCampanha = [ 'utm_source', 'utm_medium', 'utm_campaign', 'gclid', 'gbraid', 'wbraid', 'fbclid' ]
			.some( function ( p ) { return params.has( p ); } );
		if ( ! temCampanha ) return false;
		try {
			if ( sessionStorage.getItem( 'dsi_bh_lp_campanha_zerada' ) ) return false;
			sessionStorage.setItem( 'dsi_bh_lp_campanha_zerada', '1' );
		} catch ( e ) {}
		return true;
	}

	if ( document.readyState === 'loading' ) {
		document.addEventListener( 'DOMContentLoaded', montarWidget );
	} else {
		montarWidget();
	}
} )();
