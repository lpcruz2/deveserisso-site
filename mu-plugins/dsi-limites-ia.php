<?php
/**
 * Plugin Name: DSI — Limites das rotas que gastam IA ou gravam dados
 * Description: Fecha a rota de classificação sem uso, põe teto diário nas rotas
 *              de IA, limita a newsletter e a busca de recomendação.
 *
 * Varredura de segurança de 2026-12-16. Tudo passa por rest_pre_dispatch, que
 * também roda nas chamadas internas (rest_do_request) do servidor /mcp.
 */

defined( 'ABSPATH' ) || exit;

const DSI_LIM_IA_DIA          = 1000; // soma de todas as conversas com IA
const DSI_LIM_NEWSLETTER_IP   = 5;    // por hora
const DSI_LIM_NEWSLETTER_DIA  = 30;   // soma de todos
const DSI_LIM_RECOMENDAR_IP   = 60;   // por minuto

add_filter( 'rest_pre_dispatch', 'dsi_lim_checar', 9, 3 );

function dsi_lim_ip(): string {
	$ip = function_exists( 'dsi_agentmd_client_ip' ) ? dsi_agentmd_client_ip() : '';
	return $ip !== '' ? $ip : sanitize_text_field( $_SERVER['REMOTE_ADDR'] ?? 'desconhecido' );
}

// Mesmas liberações do Bilheteiro (constantes no wp-config.php).
function dsi_lim_e_o_dono(): bool {
	if ( defined( 'DSI_BILHETEIRO_IPS_LIBERADOS' ) && function_exists( 'dsi_bilheteiro_ip_visitante' )
		&& in_array( dsi_bilheteiro_ip_visitante(), DSI_BILHETEIRO_IPS_LIBERADOS, true ) ) {
		return true;
	}
	return defined( 'DSI_BILHETEIRO_TOKEN_TESTE' ) && DSI_BILHETEIRO_TOKEN_TESTE !== ''
		&& isset( $_SERVER['HTTP_X_CURADOR_TESTE'] )
		&& hash_equals( DSI_BILHETEIRO_TOKEN_TESTE, (string) $_SERVER['HTTP_X_CURADOR_TESTE'] );
}

// Janela fixa: conta e devolve true quando o teto já foi atingido.
function dsi_lim_estourou( string $nome, int $teto, int $janela ): bool {
	$chave  = 'dsi_lim_' . md5( $nome );
	$agora  = time();
	$estado = get_transient( $chave );
	if ( ! is_array( $estado ) || $agora - (int) $estado['t'] >= $janela ) {
		$estado = [ 'n' => 0, 't' => $agora ];
	}
	if ( $estado['n'] >= $teto ) {
		return true;
	}
	$estado['n']++;
	set_transient( $chave, $estado, max( 1, $janela - ( $agora - $estado['t'] ) ) );
	return false;
}

function dsi_lim_recusar( int $status, string $texto ): WP_REST_Response {
	// "erro" é o que o chat lê, "message" é o que o formulário e o /mcp leem.
	return new WP_REST_Response( [ 'success' => false, 'erro' => $texto, 'message' => $texto ], $status );
}

// Corta textos gigantes que iriam para o modelo.
function dsi_lim_aparar( $valor, int $nivel = 0 ) {
	if ( is_string( $valor ) ) {
		return mb_substr( $valor, 0, 800 );
	}
	if ( ! is_array( $valor ) ) {
		return $valor;
	}
	if ( $nivel > 3 ) {
		return [];
	}
	return array_map(
		static fn( $item ) => dsi_lim_aparar( $item, $nivel + 1 ),
		array_slice( $valor, 0, 20, true )
	);
}

function dsi_lim_checar( $result, $server, $request ) {
	if ( $result !== null ) {
		return $result;
	}
	// O WordPress casa rotas sem diferenciar maiúsculas.
	$rota = strtolower( rtrim( $request->get_route(), '/' ) );

	if ( $rota === '/dsi/v1/classificar-filme-externo' ) {
		return current_user_can( 'manage_options' ) ? $result : dsi_lim_recusar( 403, 'Rota restrita.' );
	}

	if ( $rota === '/dsi/v1/bilheteiro-perguntar' && is_array( $request->get_param( 'itens' ) ) ) {
		$request->set_param( 'itens', dsi_lim_aparar( $request->get_param( 'itens' ) ) );
	}

	if ( $request->get_method() === 'OPTIONS' || dsi_lim_e_o_dono() ) {
		return $result;
	}

	$rotas_ia = [ '/dsi/v1/bilheteiro-chat', '/dsi/v1/bilheteiro-perguntar', '/dsi/v1/bilheteiro-conversa-filme', '/dsi/v1/agente-hoje' ];
	if ( in_array( $rota, $rotas_ia, true ) && dsi_lim_estourou( 'ia-dia', DSI_LIM_IA_DIA, DAY_IN_SECONDS ) ) {
		return dsi_lim_recusar( 429, 'O assistente atingiu o limite de hoje. Volte amanhã!' );
	}

	$rotas_nl = [ '/webmcp/v1/tools/assinar-newsletter', '/dsi/v1/bilheteiro-newsletter' ];
	if ( in_array( $rota, $rotas_nl, true ) && $request->get_method() === 'POST'
		&& ( dsi_lim_estourou( 'nl-ip-' . dsi_lim_ip(), DSI_LIM_NEWSLETTER_IP, HOUR_IN_SECONDS )
			|| dsi_lim_estourou( 'nl-dia', DSI_LIM_NEWSLETTER_DIA, DAY_IN_SECONDS ) ) ) {
		return dsi_lim_recusar( 429, 'Muitas inscrições em pouco tempo. Tente novamente mais tarde.' );
	}

	if ( $rota === '/dsi/v1/recomendar-filme'
		&& dsi_lim_estourou( 'rec-' . dsi_lim_ip(), DSI_LIM_RECOMENDAR_IP, MINUTE_IN_SECONDS ) ) {
		return dsi_lim_recusar( 429, 'Muitas buscas em pouco tempo. Tente novamente em instantes.' );
	}

	return $result;
}
