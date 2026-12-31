( function () {
    'use strict';

    var form     = document.getElementById( 'dsi-contact-form' );
    var feedback = document.getElementById( 'dsi-contact-feedback' );

    if ( ! form || ! window.dsiContactForm ) return;

    var campos = [
        { campo: form.querySelector( '#dsi-contact-nome' ),     vazio: 'Preencha o campo Nome.' },
        { campo: form.querySelector( '#dsi-contact-email' ),    vazio: 'Preencha o campo Email.' },
        { campo: form.querySelector( '#dsi-contact-mensagem' ), vazio: 'Preencha o campo Mensagem.' }
    ];

    function mostrarErro( texto ) {
        feedback.setAttribute( 'role', 'alert' );
        feedback.style.display = 'block';
        feedback.style.color   = '#b00020';
        feedback.textContent   = texto;
    }

    // Marca cada campo com problema e devolve a lista, na ordem da tela.
    function validar() {
        var erros = [];
        campos.forEach( function ( c ) {
            var texto = '';
            if ( ! c.campo.value.trim() ) texto = c.vazio;
            else if ( c.campo.type === 'email' && ! c.campo.checkValidity() ) texto = 'Confira o Email: use o formato nome@exemplo.com.';
            if ( texto ) {
                c.campo.setAttribute( 'aria-invalid', 'true' );
                c.campo.setAttribute( 'aria-describedby', feedback.id );
                erros.push( { campo: c.campo, texto: texto } );
            } else {
                c.campo.removeAttribute( 'aria-invalid' );
                c.campo.removeAttribute( 'aria-describedby' );
            }
        } );
        return erros;
    }

    campos.forEach( function ( c ) {
        c.campo.addEventListener( 'input', function () { c.campo.removeAttribute( 'aria-invalid' ); } );
    } );

    form.addEventListener( 'submit', function ( e ) {
        e.preventDefault();

        var nome     = form.querySelector( '#dsi-contact-nome' ).value.trim();
        var email    = form.querySelector( '#dsi-contact-email' ).value.trim();
        var mensagem = form.querySelector( '#dsi-contact-mensagem' ).value.trim();

        var erros = validar();
        if ( erros.length ) {
            mostrarErro( 'Não enviado. ' + erros.map( function ( c ) { return c.texto; } ).join( ' ' ) );
            erros[0].campo.focus();
            return;
        }
        feedback.style.display = 'none';

        var btn = form.querySelector( 'button[type="submit"]' );
        var originalLabel = btn.textContent;
        btn.disabled    = true;
        btn.textContent = '…';

        var data = new FormData();
        data.append( 'action',   'dsi_contact_submit' );
        data.append( 'nonce',    dsiContactForm.nonce );
        data.append( 'nome',     nome );
        data.append( 'email',    email );
        data.append( 'mensagem', mensagem );
        data.append( 'site',     form.querySelector( '#dsi-contact-site' ).value );

        fetch( dsiContactForm.ajaxUrl, { method: 'POST', body: data } )
            .then( function ( r ) { return r.json(); } )
            .then( function ( res ) {
                if ( res.success ) {
                    form.style.display     = 'none';
                    feedback.style.display = 'block';
                    feedback.style.color   = '#822c00';
                    feedback.textContent   = res.data.message;
                } else {
                    feedback.style.display = 'block';
                    feedback.style.color   = '#b00020';
                    feedback.textContent   = res.data.message;
                    btn.disabled           = false;
                    btn.textContent        = originalLabel;
                }
            } )
            .catch( function () {
                feedback.style.display = 'block';
                feedback.style.color   = '#b00020';
                feedback.textContent   = 'Erro de conexão. Tente novamente.';
                btn.disabled           = false;
                btn.textContent        = originalLabel;
            } );
    } );
} )();
