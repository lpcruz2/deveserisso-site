<?php
/**
 * Plugin Name: DSI — Markdown para agentes de IA
 * Description: Serve uma versão em Markdown de posts/páginas via sufixo .md na URL, e registra quem pediu.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'template_redirect', 'dsi_agentmd_maybe_serve' );
add_action( 'wp_head', 'dsi_agentmd_alternate_link' );

// Autodescoberta: declara a versao Markdown de qualquer post/pagina na
// propria tag <head>, pra agentes que chegam direto na URL HTML (nao so
// via llms.txt) saberem que a alternativa .md existe. A home entra aqui
// tambem (achado do audit "Ora": agente que cai frio na home, sem ter
// lido o llms.txt antes, nao tinha como saber que /index.md existe).
function dsi_agentmd_alternate_link(): void {
	if ( is_front_page() ) {
		printf(
			'<link rel="alternate" type="text/markdown" href="%s">' . "\n",
			esc_url( home_url( '/index.md' ) )
		);
		return;
	}

	if ( is_category() && ! is_paged() ) {
		$url = rtrim( get_category_link( get_queried_object_id() ), '/' ) . '.md';
		printf( '<link rel="alternate" type="text/markdown" href="%s">' . "\n", esc_url( $url ) );
		return;
	}

	if ( ! is_singular( [ 'post', 'page' ] ) || post_password_required() ) {
		return;
	}

	$url = rtrim( get_permalink(), '/' ) . '.md';
	printf( '<link rel="alternate" type="text/markdown" href="%s">' . "\n", esc_url( $url ) );
}

function dsi_agentmd_maybe_serve(): void {
	if ( is_front_page() && isset( $_GET['mode'] ) && $_GET['mode'] === 'agent' ) {
		dsi_agentmd_send_agent_mode_view();
		return;
	}

	if ( isset( $_GET['dsi_markdown'] ) ) {
		dsi_agentmd_serve_via_md_suffix();
		return;
	}

	// Negociacao por Accept SO na home (pedido do audit, 2026-10-15). Posts e
	// paginas seguem so com o sufixo .md. Resposta sem cache e com Vary: Accept.
	if ( is_front_page() && dsi_agentmd_prefers_markdown() ) {
		dsi_agentmd_send_homepage_markdown( true );
		return;
	}

	if ( is_404() && dsi_agentmd_accepts_markdown() ) {
		dsi_agentmd_send_404_markdown();
		return;
	}

	dsi_agentmd_maybe_log_html();
}

/** text/markdown aceito com q >= ao de text/html (navegador comum nao manda text/markdown). */
function dsi_agentmd_prefers_markdown(): bool {
	$accept = (string) ( $_SERVER['HTTP_ACCEPT'] ?? '' );
	$q      = [ 'text/markdown' => null, 'text/html' => null ];
	foreach ( explode( ',', $accept ) as $parte ) {
		$campos = array_map( 'trim', explode( ';', strtolower( $parte ) ) );
		$tipo   = array_shift( $campos );
		if ( ! array_key_exists( $tipo, $q ) ) {
			continue;
		}
		$peso = 1.0;
		foreach ( $campos as $c ) {
			if ( strpos( $c, 'q=' ) === 0 ) {
				$peso = (float) substr( $c, 2 );
			}
		}
		$q[ $tipo ] = $peso;
	}
	if ( $q['text/markdown'] === null || $q['text/markdown'] <= 0 ) {
		return false;
	}
	return $q['text/html'] === null || $q['text/markdown'] >= $q['text/html'];
}

function dsi_agentmd_accepts_markdown(): bool {
	return stripos( (string) ( $_SERVER['HTTP_ACCEPT'] ?? '' ), 'text/markdown' ) !== false;
}

/**
 * Corpo Markdown do 404 pra quem pede Accept: text/markdown. O status segue
 * 404. E a unica negociacao por Accept do site (a de posts/paginas foi
 * removida em 2026-09-04 por causa do hcdn, ver dsi_agentmd_send_markdown).
 * Aqui o risco de cache e pequeno -- a URL nao existe -- mas a resposta sai
 * sem cache e com Vary: Accept pra nao ser entregue a um navegador.
 */
function dsi_agentmd_send_404_markdown(): void {
	$body  = "# Página não encontrada (404)\n\n";
	$body .= "O endereço pedido não existe no Deveserisso, portal brasileiro de críticas de filmes e séries. ";
	$body .= "Ele pode ter sido removido, trocado de endereço ou digitado errado.\n\n";
	$body .= "Para encontrar o conteúdo:\n\n";
	$body .= '- [Guia para agentes e desenvolvedores](' . home_url( '/desenvolvedores/' ) . ")\n";
	$body .= '- [llms.txt, resumo do site para modelos de linguagem](' . home_url( '/llms.txt' ) . ")\n";
	$body .= '- [Mapa do site (sitemap)](' . home_url( '/sitemap_index.xml' ) . ")\n";
	$body .= '- [Página inicial](' . home_url( '/' ) . ")\n";

	nocache_headers();
	header( 'X-LiteSpeed-Cache-Control: no-cache' );
	header( 'Vary: Accept', false );
	status_header( 404 );
	header( 'Content-Type: text/markdown; charset=utf-8' );
	header( 'X-Robots-Tag: noindex' );
	echo $body;
	exit;
}

// Desde 2026-12-12 uma regra na Cloudflare troca /slug/ por /slug.md quando o
// agente pede Markdown. Sem post com esse nome (endereco antigo ou inexistente),
// o pedido volta a ser /slug/ antes do roteamento, para o plugin Redirection
// fazer o 301 e o 404 sair em Markdown. Nao redirecionar com query string: o
// Redirection nao casa o endereco antigo com parametro e responde 410.
add_action( 'plugins_loaded', 'dsi_agentmd_devolve_rota', 0 );

function dsi_agentmd_devolve_rota(): void {
	if ( ! isset( $_GET['dsi_markdown'] ) || ! dsi_agentmd_accepts_markdown() ) {
		return;
	}

	$path = (string) parse_url( $_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH );
	$path = trim( preg_replace( '#\.md$#', '', $path ), '/' );
	if ( $path === '' || $path === 'index' ) {
		return;
	}

	$post = get_page_by_path( $path, OBJECT, [ 'post', 'page' ] );
	if ( $post instanceof WP_Post && $post->post_status === 'publish' ) {
		return;
	}

	if ( dsi_agentmd_categoria_do_caminho( $path ) ) {
		return;
	}

	$_SERVER['REQUEST_URI']  = '/' . $path . '/';
	$_SERVER['QUERY_STRING'] = '';
	unset( $_GET['dsi_markdown'], $_REQUEST['dsi_markdown'] );
	if ( ! defined( 'DONOTCACHEPAGE' ) ) {
		define( 'DONOTCACHEPAGE', true );
	}
}

/**
 * Sufixo .md na URL -- mecanismo principal (URL propria = cache-safe por
 * natureza, sem precisar de nenhum bypass).
 *
 * O LiteSpeed nao atualiza $_SERVER['REQUEST_URI'] entre os blocos de
 * rewrite do .htaccess (cada <IfModule> e reescrito internamente, mas o
 * valor que o PHP ve continua sendo a URI original com ".md"). Por isso
 * nao da pra confiar em is_singular()/get_queried_object() aqui -- o
 * parser de permalinks do WP tentaria casar ".md" como parte do slug.
 * Resolve o post direto pelo path, ignorando o roteamento do WP.
 */
function dsi_agentmd_serve_via_md_suffix(): void {
	$path = (string) parse_url( $_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH );
	$path = preg_replace( '#\.md$#', '', $path );
	$path = trim( $path, '/' );

	if ( $path === '' ) {
		return;
	}

	// /index.md -- a home nunca teve versao .md (o mecanismo sempre cobriu
	// só post/pagina individual). "index" nao e slug de post nenhum, entao
	// sem esse caso especial isso caia silenciosamente e servia a home em
	// HTML normal pra quem pedia .md.
	if ( $path === 'index' ) {
		dsi_agentmd_send_homepage_markdown();
		return;
	}

	$post = get_page_by_path( $path, OBJECT, [ 'post', 'page' ] );
	if ( ! $post instanceof WP_Post || $post->post_status !== 'publish' ) {
		$categoria = dsi_agentmd_categoria_do_caminho( $path );
		if ( $categoria ) {
			dsi_agentmd_send_categoria_markdown( $categoria );
		}
		return;
	}

	// Post protegido por senha: o .md nao pode entregar o corpo que o HTML
	// esconde atras do formulario. Sem servir Markdown: o rewrite leva a /slug/, que mostra o formulario de senha.
	if ( $post->post_password !== '' ) {
		return;
	}

	global $wp_query;
	$wp_query->queried_object    = $post;
	$wp_query->queried_object_id = $post->ID;
	$GLOBALS['post']             = $post;
	setup_postdata( $post );

	$user_agent = sanitize_text_field( $_SERVER['HTTP_USER_AGENT'] ?? '' );
	dsi_agentmd_send_markdown( $post, $user_agent );
}

/**
 * Categoria cujo endereço é exatamente $path ("filmes" ou "pai/filha").
 * Confere pelos slugs, sem get_term_link: em plugins_loaded o $wp_rewrite
 * ainda não existe.
 */
function dsi_agentmd_categoria_do_caminho( string $path ): ?WP_Term {
	if ( ! taxonomy_exists( 'category' ) ) {
		create_initial_taxonomies();
	}

	$pai   = 0;
	$termo = null;
	foreach ( explode( '/', $path ) as $slug ) {
		$termo = get_term_by( 'slug', $slug, 'category' );
		if ( ! $termo instanceof WP_Term || (int) $termo->parent !== $pai ) {
			return null;
		}
		$pai = (int) $termo->term_id;
	}

	return $termo;
}

/** /categoria.md -- descrição, subcategorias e as 30 publicações mais recentes. */
function dsi_agentmd_send_categoria_markdown( WP_Term $categoria ): void {
	$texto = static fn( string $t ): string => trim( preg_replace( '/\s+/', ' ', html_entity_decode( wp_strip_all_tags( $t ), ENT_QUOTES, 'UTF-8' ) ) );
	$md_de = static fn( string $url ): string => rtrim( $url, '/' ) . '.md';

	$subcategorias = [];
	foreach ( get_categories( [ 'parent' => $categoria->term_id ] ) as $filha ) {
		$subcategorias[] = [ 'nome' => $texto( $filha->name ), 'url' => $md_de( get_category_link( $filha ) ) ];
	}

	$consulta = new WP_Query( [
		'cat'            => $categoria->term_id,
		'post_status'    => 'publish',
		'posts_per_page' => 30,
		'has_password'   => false,
	] );

	$posts = [];
	foreach ( $consulta->posts as $p ) {
		$posts[] = [
			'titulo' => $texto( get_the_title( $p ) ),
			'url'    => $md_de( get_permalink( $p ) ),
			'data'   => get_the_date( 'Y-m-d', $p ),
			'resumo' => wp_trim_words( $texto( get_the_excerpt( $p ) ), 30 ),
		];
	}

	$body = dsi_agentmd_categoria_markdown( [
		'nome'          => $texto( $categoria->name ),
		'url'           => get_category_link( $categoria ),
		'descricao'     => $texto( $categoria->description ),
		'total'         => (int) $consulta->found_posts,
		'subcategorias' => $subcategorias,
		'posts'         => $posts,
	] );

	dsi_agentmd_log_request( 0, sanitize_text_field( $_SERVER['HTTP_USER_AGENT'] ?? '' ), 'md', null, 200 );

	// A lista muda a cada publicação: no máximo 1 hora em cache.
	do_action( 'litespeed_control_set_ttl', HOUR_IN_SECONDS );
	status_header( 200 );
	header( 'Content-Type: text/markdown; charset=utf-8' );
	header( 'X-Robots-Tag: noindex' );
	echo $body;
	exit;
}

/**
 * /index.md -- versao Markdown da home. Reaproveita o llms.txt como fonte
 * unica de verdade (mesmo arquivo, sem duplicar conteudo em dois lugares
 * que podem sair de sincronia) em vez de montar um resumo proprio da home.
 */
function dsi_agentmd_send_homepage_markdown( bool $negociado = false ): void {
	$llms_path = realpath( ABSPATH . '../llms.txt' );
	if ( ! $llms_path || ! is_readable( $llms_path ) ) {
		return; // arquivo nao encontrado -- deixa a home servir HTML normal
	}

	$body = file_get_contents( $llms_path );
	if ( $body === false ) {
		return;
	}

	// Frontmatter separado do llms.txt em si -- o llms.txt ja abre com "#
	// Deveserisso" (titulo em Markdown), nao com um bloco --- YAML. Agentes
	// que leem metadado de frontmatter (title/description/canonical/
	// last-updated) sem raspar o corpo precisam dele aqui.
	$frontmatter = sprintf(
		"---\ntitle: %s\ndescription: %s\ncanonical: %s\nlast-updated: %s\n---\n\n",
		dsi_agentmd_yaml_escape( get_bloginfo( 'name' ) ),
		dsi_agentmd_yaml_escape( get_bloginfo( 'description' ) ),
		esc_url( home_url( '/' ) ),
		gmdate( 'Y-m-d', filemtime( $llms_path ) )
	);
	$body = $frontmatter . $body;

	// O 200 vai explicito porque neste ponto o WP ainda acha que a query e
	// 404: o parser de permalinks nao reconhece o sufixo .md (mesma quirk
	// do LiteSpeed com REQUEST_URI comentada em serve_via_md_suffix). Sem
	// isso o log gravava 404 numa resposta que sai 200.
	$user_agent = sanitize_text_field( $_SERVER['HTTP_USER_AGENT'] ?? '' );
	dsi_agentmd_log_request( 0, $user_agent, 'md', null, 200 );

	if ( $negociado ) {
		// O plugin LiteSpeed sobrescreve o header abaixo; sem estas linhas ele
		// guarda o Markdown e o entrega a navegadores (visto em 2026-12-12).
		if ( ! defined( 'DONOTCACHEPAGE' ) ) {
			define( 'DONOTCACHEPAGE', true );
		}
		do_action( 'litespeed_control_set_nocache', 'dsi markdown negociado na home' );
		nocache_headers();
		header( 'X-LiteSpeed-Cache-Control: no-cache' );
		header( 'Vary: Accept', false );
	}

	status_header( 200 );
	header( 'Content-Type: text/markdown; charset=utf-8' );
	header( 'X-Robots-Tag: noindex' );
	echo $body;
	exit;
}

/**
 * ?mode=agent na home -- view estruturada (JSON) em vez do HTML de
 * marketing, pra agente que quer entender rapido do que o site trata e
 * quais APIs/mecanismos existem, sem parsear a pagina inteira. Query
 * string e cache-safe por natureza (URL propria), mesmo raciocinio do
 * sufixo .md -- sem risco de servir a variante errada pra visitante errado.
 */
function dsi_agentmd_send_agent_mode_view(): void {
	$data = [
		'name'        => get_bloginfo( 'name' ),
		'description' => get_bloginfo( 'description' ),
		'url'         => home_url( '/' ),
		'language'    => 'pt-BR',
		'authentication' => 'nenhuma -- API pública, somente leitura, sem custo',
		'api'         => [
			'webmcp'  => rest_url( 'webmcp/v1/' ),
			'openapi' => home_url( '/openapi.json' ),
			'wp_rest' => rest_url(),
			'catalog' => home_url( '/.well-known/api-catalog' ),
		],
		'markdown'    => [
			'homepage'  => home_url( '/index.md' ),
			'any_page'  => 'adicione .md ao final de qualquer URL de post/página do site',
			'llms_txt'  => home_url( '/llms.txt' ),
		],
		'documentation' => home_url( '/desenvolvedores/' ),
	];

	status_header( 200 );
	header( 'Content-Type: application/json; charset=utf-8' );
	header( 'X-Robots-Tag: noindex' );
	echo wp_json_encode( $data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT );
	exit;
}

/**
 * Monta o Markdown (frontmatter + corpo) e envia. So chamada pelo sufixo
 * .md -- URL propria, cache-safe por natureza, sem precisar de bypass.
 *
 * Negociacao por Accept header (mesma URL variando por Content-Type) foi
 * tentada e removida em 2026-09-04: o hcdn (CDN interna da Hostinger,
 * entre a origem e o Cloudflare) cacheia por URL sem considerar o Accept,
 * e nao ha como fazer so ele pular o cache sem o LiteSpeed tambem parar
 * de cachear (os dois respeitam o mesmo sinal de Cache-Control) -- ver
 * CLAUDE.md, secao "Servidor e CDN", pra detalhes e evidencia.
 */
function dsi_agentmd_send_markdown( WP_Post $post, string $user_agent ): void {
	$html = apply_filters( 'the_content', $post->post_content );
	// O tema imprime os Dados Tecnicos fora do the_content() (single.php), entao
	// sem isto a versao .md saia sem direcao, elenco, genero, ano e duracao.
	if ( function_exists( 'dsi_render_dados_tecnicos_box' ) ) {
		$html = dsi_insert_before_aval_widget( $html, dsi_render_dados_tecnicos_box( $post->ID ) );
	}
	// /o-que-assistir-hoje/ e um app desenhado pelo template, com post_content
	// vazio: sem isto o .md saia so com o frontmatter.
	$hoje = $post->post_name === 'o-que-assistir-hoje' && function_exists( 'dsi_hoje_html_inicial' );
	if ( $hoje ) {
		$html = dsi_agentmd_hoje_html();
		// Mesmo prazo da pagina: os cards trocam a meia-noite.
		do_action( 'litespeed_control_set_ttl', min( 3 * HOUR_IN_SECONDS, max( 60, ( new DateTimeImmutable( 'tomorrow', wp_timezone() ) )->getTimestamp() - time() ) ) );
	}
	$body = dsi_agentmd_html_to_markdown( $html );
	// Bloco do verbete (veredito, tom, onde assistir): tambem sai fora do the_content().
	if ( function_exists( 'dsi_verbete_do_post' ) ) {
		$body = dsi_verbete_markdown( dsi_verbete_do_post( $post->ID ) ) . $body;
	}

	$description = get_post_meta( $post->ID, '_yoast_wpseo_metadesc', true );
	if ( ! $description ) {
		$description = wp_strip_all_tags( get_the_excerpt( $post ) );
	}
	if ( ! $description && $hoje ) {
		$description = 'Indicações do dia entre as críticas do Deveserisso, e um agente que escolhe pelo que você quer sentir, com quem vai assistir e em qual serviço.';
	}

	$frontmatter = sprintf(
		"---\ntitle: %s\nurl: %s\ndate: %s\ndescription: %s\n---\n\n",
		dsi_agentmd_yaml_escape( get_the_title( $post ) ),
		esc_url( get_permalink( $post ) ),
		get_the_date( 'Y-m-d', $post ),
		dsi_agentmd_yaml_escape( $description )
	);

	// 200 explicito -- ver a nota em dsi_agentmd_send_homepage_markdown().
	dsi_agentmd_log_request( $post->ID, $user_agent, 'md', null, 200 );

	status_header( 200 );
	header( 'Content-Type: text/markdown; charset=utf-8' );
	header( 'X-Robots-Tag: noindex' );
	echo $frontmatter . $body;
	exit;
}

/**
 * Conteudo de /o-que-assistir-hoje/ para a versao .md: como pedir uma
 * indicacao por maquina, as escolhas do dia (os mesmos cards da pagina, sem
 * botoes nem imagens) e as materias recentes.
 */
function dsi_agentmd_hoje_html(): string {
	$cards = preg_replace( [ '#<button\b.*?</button>#s', '#<img\b[^>]*>#' ], '', dsi_hoje_html_inicial() );

	$recentes = '';
	foreach ( get_posts( [ 'category_name' => 'filmes,series', 'numberposts' => 6 ] ) as $p ) {
		$recentes .= '<li><a href="' . esc_url( get_permalink( $p ) ) . '">' . esc_html( html_entity_decode( get_the_title( $p ), ENT_QUOTES, 'UTF-8' ) ) . '</a></li>';
	}

	return '<p>Na página, um agente de IA indica o que assistir entre as críticas do site, a partir do que você quer sentir, com quem vai assistir e em qual serviço.</p>'
		. '<p>Agentes podem pedir o mesmo pelo servidor MCP ' . esc_url( home_url( '/mcp' ) ) . ', ferramenta recomendar_para_hoje.</p>'
		. $cards
		. '<h2>Publicado recentemente</h2><ul>' . $recentes . '</ul>';
}

// Visita normal (sem sufixo .md) a um post/pagina -- so loga se o UA for
// um bot reconhecido, senao a tabela vira log de trafego humano inteiro.
function dsi_agentmd_maybe_log_html(): void {
	if ( ! is_singular( [ 'post', 'page' ] ) ) {
		return;
	}

	$user_agent = sanitize_text_field( $_SERVER['HTTP_USER_AGENT'] ?? '' );
	if ( dsi_agentmd_classify_bot( $user_agent ) === 'desconhecido' ) {
		return;
	}

	dsi_agentmd_log_request( (int) get_queried_object_id(), $user_agent, 'html' );
}

function dsi_agentmd_yaml_escape( string $text ): string {
	$text = str_replace( '"', "'", $text );
	return '"' . trim( $text ) . '"';
}

// =============================================================================
// LOG — quem pediu Markdown ou visitou HTML como bot reconhecido (tabela
// criada via script one-off, ver "Workflow de deploy padrão" no CLAUDE.md)
// =============================================================================
/**
 * IP real do cliente.
 *
 * Nao da pra usar REMOTE_ADDR nem CF-Connecting-IP aqui: o hcdn (CDN da
 * Hostinger, entre o Cloudflare e a origem) nao repassa o CF-Connecting-IP,
 * e o REMOTE_ADDR que sobra e o IP do edge do Cloudflare -- por isso ate
 * 2026-09-07 o log gravava um mesmo "IP" servindo 7 bots diferentes, e
 * "bot rotacionando IP" era, na verdade, edges diferentes.
 *
 * O valor real esta no X-Forwarded-For, mas NAO no primeiro elemento: o
 * Cloudflare faz append ao XFF que o cliente mandar, entao qualquer um pode
 * injetar entradas a esquerda. Confirmado ao vivo mandando
 * "X-Forwarded-For: 1.2.3.4" e recebendo "1.2.3.4,<ip real>,<edge>" na
 * origem. O unico elemento confiavel e o PENULTIMO -- o que o Cloudflare
 * escreveu, logo antes de o hcdn anexar o edge. Tudo a esquerda dele e
 * controlado pelo cliente e precisa ser ignorado.
 */
function dsi_agentmd_client_ip(): string {
	$xff = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? '';

	if ( $xff !== '' ) {
		$partes = array_values( array_filter( array_map( 'trim', explode( ',', $xff ) ) ) );
		if ( count( $partes ) >= 2 ) {
			$candidato = $partes[ count( $partes ) - 2 ];
			if ( filter_var( $candidato, FILTER_VALIDATE_IP ) ) {
				return $candidato;
			}
		}
	}

	return sanitize_text_field( $_SERVER['REMOTE_ADDR'] ?? '' );
}

/** Pais do visitante -- vem de graca no header do Cloudflare (ex: "BR"). */
function dsi_agentmd_country(): ?string {
	$pais = strtoupper( sanitize_text_field( $_SERVER['HTTP_CF_IPCOUNTRY'] ?? '' ) );

	return preg_match( '/^[A-Z]{2}$/', $pais ) ? $pais : null;
}

/**
 * Corta no limite da coluna. url_path e referer sao varchar(255) e chegam
 * do cliente sem limite -- em strict mode o INSERT inteiro falharia e a
 * requisicao sumiria do log sem aviso nenhum.
 */
function dsi_agentmd_trunca( string $valor, int $limite = 255 ): string {
	return mb_substr( $valor, 0, $limite );
}

/**
 * NOTA SOBRE O QUE ESTE LOG *NAO* MEDE: so chega aqui requisicao que
 * executou PHP, ou seja, que deu MISS nas tres camadas de cache. Medido em
 * 2026-09-07: 3 requisicoes seguidas ao mesmo post com UA de bot geraram 1
 * linha (a 3a voltou x-litespeed-cache: hit, sem tocar a origem). Nenhum
 * numero daqui significa "quantas vezes o bot acessou" -- so "quantas vezes
 * o bot forcou a origem". Contagem real exigiria o access log do servidor.
 * Por isso nao existe coluna de cache_status: do lado do PHP ela seria
 * sempre "miss", por construcao.
 */
function dsi_agentmd_log_request( int $post_id, string $user_agent, string $tipo, ?string $tool_name = null, ?int $http_status = null, ?string $response_body = null ): void {
	global $wpdb;

	// Assinatura Web Bot Auth (RFC 9421), quando presente -- unico jeito de
	// distinguir um agente verificado (ex: ChatGPT) de um User-Agent comum
	// de navegador, ja que a chamada de tool do WebMCP nao carrega UA de bot.
	// ATENCAO: inerte hoje -- a extensao sodium nao existe neste servidor,
	// entao dsi_wba_verify_current_request() retorna null sempre. Ver
	// CLAUDE.md, secao "Servidor e CDN".
	$signed_agent = function_exists( 'dsi_wba_verify_current_request' )
		? dsi_wba_verify_current_request()
		: null;

	$referer = dsi_agentmd_trunca( sanitize_text_field( $_SERVER['HTTP_REFERER'] ?? '' ) );
	$status  = $http_status ?? ( http_response_code() ?: null );
	$metodo  = sanitize_text_field( $_SERVER['REQUEST_METHOD'] ?? '' );

	$wpdb->insert(
		$wpdb->prefix . 'ai_bot_requests',
		[
			'requested_at'  => current_time( 'mysql' ),
			'post_id'       => $post_id,
			'url_path'      => dsi_agentmd_trunca( esc_url_raw( $_SERVER['REQUEST_URI'] ?? '' ) ),
			'user_agent'    => dsi_agentmd_trunca( $user_agent ),
			'client_ip'     => dsi_agentmd_client_ip(),
			'country'       => dsi_agentmd_country(),
			'bot_label'     => dsi_agentmd_classify_bot( $user_agent ),
			'signed_agent'  => $signed_agent,
			'tipo'          => $tipo,
			'http_status'   => $status,
			'tool_name'     => $tool_name,
			'http_method'   => $metodo !== '' ? $metodo : null,
			'referer'       => $referer !== '' ? $referer : null,
			'response_body' => $response_body,
		],
		[ '%s', '%d', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%d', '%s', '%s', '%s', '%s' ]
	);
}

// =============================================================================
// RETENCAO -- a tabela cresce ~1.000 linhas/dia (~500 B cada). Sem purga
// seriam ~180 MB/ano de log que ninguem consulta depois de alguns meses.
// =============================================================================
const DSI_AGENTMD_RETENCAO_DIAS = 180;

add_action( 'init', 'dsi_agentmd_agenda_purga' );
add_action( 'dsi_agentmd_purga_event', 'dsi_agentmd_purga_log' );

function dsi_agentmd_agenda_purga(): void {
	if ( ! wp_next_scheduled( 'dsi_agentmd_purga_event' ) ) {
		wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', 'dsi_agentmd_purga_event' );
	}
}

function dsi_agentmd_purga_log(): void {
	global $wpdb;

	$tabela = $wpdb->prefix . 'ai_bot_requests';
	$wpdb->query(
		$wpdb->prepare(
			"DELETE FROM {$tabela} WHERE requested_at < DATE_SUB(NOW(), INTERVAL %d DAY)",
			DSI_AGENTMD_RETENCAO_DIAS
		)
	);
}

/** Bots que se anunciam e tem nome canonico conhecido. */
function dsi_agentmd_bots_conhecidos(): array {
	return [
		// Bots de IA
		'GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-Web', 'Claude-User',
		'Claude-SearchBot', 'anthropic-ai', 'PerplexityBot', 'Perplexity-User', 'CCBot',
		// Manus-User: achado ao vivo em 2026-09-13 testando o agente Manus --
		// diferente do Comet/Claude no Chrome (Chrome puro, sem marca), o
		// Manus se autodeclara no UA (`...; Manus-User/1.0`), mas nao bate no
		// padrao bot/crawler/spider do fallback, entao caia em "desconhecido"
		// sem essa entrada.
		'Manus-User',
		'Google-Extended', 'GoogleOther', 'Bytespider', 'Amazonbot', 'Applebot',
		'meta-externalagent', 'FacebookBot', 'DuckAssistBot', 'YouBot', 'Diffbot',
		'cohere-ai', 'AI2Bot', 'ImagesiftBot', 'omgili', 'Timpibot', 'MistralAI',
		// Vistos no proprio log em 2026-09, caiam em "desconhecido" so por
		// falta de entrada aqui (nao por falha de deteccao).
		'OraBot', 'archive.org_bot', 'ShapBot',
		// Buscadores tradicionais (tambem podem pedir a versao .md)
		'Googlebot', 'bingbot', 'Bingbot', 'YandexBot', 'Baiduspider', 'DuckDuckBot',
		'AhrefsBot', 'SemrushBot', 'MJ12bot', 'DotBot', 'PetalBot',
	];
}

/**
 * Clientes HTTP genericos: um script, um monitor, uma sessao de debug.
 * Nao sao bots (nao se anunciam como tal) nem navegadores.
 */
function dsi_agentmd_ferramentas_http(): array {
	return [
		'curl', 'Wget', 'python-requests', 'python-urllib', 'aiohttp', 'httpx',
		'node-fetch', 'undici', 'axios', 'Go-http-client', 'okhttp',
		'Apache-HttpClient', 'libwww-perl', 'HTTPie', 'PostmanRuntime',
		'GuzzleHttp', 'Scrapy', 'Java', 'node',
	];
}

/**
 * Categoria do rotulo -- o painel usa pra nao listar "Baiduspider" e
 * "curl" lado a lado como se fossem a mesma coisa. Sao respostas a
 * perguntas diferentes: um e crawler indexando o site, o outro e alguem
 * rodando um script contra ele.
 */
function dsi_agentmd_categoria_cliente( string $label ): string {
	if ( $label === 'desconhecido' ) {
		return 'nao_identificado';
	}

	if ( in_array( $label, dsi_agentmd_ferramentas_http(), true ) ) {
		return 'ferramenta';
	}

	// Sobra o que veio da lista canonica ou do fallback bot|crawler|spider.
	return 'bot';
}

function dsi_agentmd_categoria_label( string $categoria ): string {
	return [
		'bot'              => 'Bot declarado',
		'ferramenta'       => 'Ferramenta HTTP',
		'nao_identificado' => 'Não identificado',
	][ $categoria ] ?? $categoria;
}

function dsi_agentmd_classify_bot( string $user_agent ): string {
	foreach ( dsi_agentmd_bots_conhecidos() as $bot ) {
		if ( stripos( $user_agent, $bot ) !== false ) {
			return $bot;
		}
	}

	// Fallback heuristico: qualquer token que se autodeclare bot vira o
	// proprio nome, mesmo sem estar na lista acima.
	//
	// Sem isso, todo bot novo caia em "desconhecido" ate alguem reparar e
	// editar o array na mao -- foi exatamente o que aconteceu com o OraBot,
	// que gerou 130 requisicoes rotuladas como "desconhecido" antes de ser
	// notado. Ja se provou em producao: capturou LinkupBot,
	// SERankingBacklinksBot e Pinterestbot sozinho.
	//
	// So casa quem carrega "bot", "crawler" ou "spider" no nome: sao
	// autodeclaracoes, nao inferencia.
	if ( preg_match( '/([A-Za-z0-9][A-Za-z0-9._-]{2,30}(?:bot|crawler|spider)[A-Za-z0-9._-]{0,20})/i', $user_agent, $m ) ) {
		return substr( $m[1], 0, 50 );
	}

	// Cliente HTTP generico. O rotulo e factual (o que o cliente disse
	// ser), nao inferencia de identidade -- por isso "curl", e nao "bot de
	// alguem". "node" fica de fora do loop porque e palavra curta demais
	// pra casar por substring com seguranca: exige igualdade exata.
	foreach ( dsi_agentmd_ferramentas_http() as $ferramenta ) {
		if ( $ferramenta === 'node' ) {
			continue;
		}
		if ( preg_match( '/(?<![A-Za-z0-9])' . preg_quote( $ferramenta, '/' ) . '(?![A-Za-z0-9])/i', $user_agent ) ) {
			return $ferramenta;
		}
	}

	if ( strcasecmp( trim( $user_agent ), 'node' ) === 0 ) {
		return 'node';
	}

	// O que sobra e User-Agent de navegador: ou e gente, ou e scraper se
	// passando por gente. "desconhecido" e o unico rotulo honesto pros dois.
	return 'desconhecido';
}

// =============================================================================
// CONVERSÃO HTML -> MARKDOWN
// Cobre só as tags que o tema realmente produz no conteúdo (sem dependência
// externa — não há Composer no repo).
// =============================================================================
function dsi_agentmd_html_to_markdown( string $html ): string {
	if ( trim( $html ) === '' ) {
		return '';
	}

	$doc = new DOMDocument();
	libxml_use_internal_errors( true );
	$doc->loadHTML( '<?xml encoding="utf-8" ?><div id="dsi-agentmd-root">' . $html . '</div>', LIBXML_NOWARNING | LIBXML_NOERROR );
	libxml_clear_errors();

	$root = $doc->getElementById( 'dsi-agentmd-root' );
	$md   = $root ? dsi_agentmd_node_to_markdown( $root ) : '';

	$md = preg_replace( "/[ \t]+\n/", "\n", $md );
	$md = preg_replace( "/\n{3,}/", "\n\n", $md );

	return trim( $md );
}

function dsi_agentmd_node_to_markdown( DOMNode $node ): string {
	$out = '';

	foreach ( $node->childNodes as $child ) {
		if ( $child->nodeType === XML_TEXT_NODE ) {
			$out .= preg_replace( '/\s+/', ' ', $child->textContent );
			continue;
		}

		if ( $child->nodeType !== XML_ELEMENT_NODE ) {
			continue;
		}

		$tag   = strtolower( $child->nodeName );
		$inner = dsi_agentmd_node_to_markdown( $child );

		switch ( $tag ) {
			case 'h1':
			case 'h2':
			case 'h3':
			case 'h4':
				$level = (int) substr( $tag, 1 );
				$out  .= "\n\n" . str_repeat( '#', $level ) . ' ' . trim( $inner ) . "\n\n";
				break;

			case 'p':
			case 'blockquote':
				$prefix = $tag === 'blockquote' ? '> ' : '';
				$out   .= "\n\n" . $prefix . trim( $inner ) . "\n\n";
				break;

			case 'strong':
			case 'b':
				$out .= '**' . trim( $inner ) . '**';
				break;

			case 'em':
			case 'i':
				$out .= '*' . trim( $inner ) . '*';
				break;

			case 'a':
				$href = $child instanceof DOMElement ? $child->getAttribute( 'href' ) : '';
				$out .= $href ? '[' . trim( $inner ) . '](' . $href . ')' : trim( $inner );
				break;

			case 'img':
				if ( $child instanceof DOMElement ) {
					$alt = $child->getAttribute( 'alt' );
					$src = $child->getAttribute( 'src' );
					if ( $src ) {
						$out .= "\n\n" . '![' . $alt . '](' . $src . ')' . "\n\n";
					}
				}
				break;

			case 'ul':
			case 'ol':
				if ( $child instanceof DOMElement ) {
					$out .= "\n\n" . dsi_agentmd_list_to_markdown( $child, $tag === 'ol' ) . "\n\n";
				}
				break;

			case 'table':
				if ( $child instanceof DOMElement ) {
					$out .= "\n\n" . dsi_agentmd_table_to_markdown( $child, 'dsi_agentmd_node_to_markdown' ) . "\n\n";
				}
				break;

			case 'br':
				$out .= "\n";
				break;

			case 'code':
				$out .= '`' . trim( $inner ) . '`';
				break;

			case 'pre':
				$out .= "\n\n```\n" . trim( $inner ) . "\n```\n\n";
				break;

			case 'script':
			case 'style':
			case 'iframe':
			case 'noscript':
				break;

			default:
				$out .= $inner;
		}
	}

	return $out;
}

function dsi_agentmd_list_to_markdown( DOMElement $list, bool $ordered ): string {
	$lines = [];
	$i     = 1;

	foreach ( $list->childNodes as $item ) {
		if ( $item->nodeType !== XML_ELEMENT_NODE || strtolower( $item->nodeName ) !== 'li' ) {
			continue;
		}
		$marker  = $ordered ? ( $i++ . '.' ) : '-';
		$lines[] = $marker . ' ' . trim( dsi_agentmd_node_to_markdown( $item ) );
	}

	return implode( "\n", $lines );
}
