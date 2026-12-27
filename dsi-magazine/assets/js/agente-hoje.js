/* Agente de /o-que-assistir-hoje/: manda o pedido, recebe cards em A2UI v0.9 e desenha.
   Componentes do catálogo: Column, Row, Grid, Card, Image, Text, Tags, Button.
   Mesma árvore e mesmas classes de dsi_hoje_html() em inc/agente-hoje.php. Entra embutido na página. */
(function () {
  "use strict";
  var API = "/wp-json/dsi/v1/";
  var CATALOGO = "https://deveserisso.com.br/a2ui/hoje/v1";
  var form = document.getElementById("pedidoForm");
  var campo = document.getElementById("pedido");
  var secao = document.getElementById("agente");
  var fio = document.getElementById("fio");
  var exemplo = campo.placeholder;
  var status = document.getElementById("statusLine");
  var conversa = nova();
  var esperando = false;
  var pendente = null;
  var retomou = false;
  var vez = 0;
  var sessao = "";
  var fila = [];
  try { sessao = sessionStorage.getItem("dsiHojeSessao") || ""; } catch (e) {}
  if (!sessao) {
    sessao = "hoje-" + Math.random().toString(36).slice(2, 12);
    try { sessionStorage.setItem("dsiHojeSessao", sessao); } catch (e) {}
  }

  /* ---------- Desenhador A2UI ---------- */
  function urlOk(url, hosts) {
    try {
      var u = new URL(url);
      return u.protocol === "https:" && !u.username && hosts.some(function (h) { return u.hostname === h || u.hostname.slice(-h.length - 1) === "." + h; });
    } catch (e) { return false; }
  }
  function desenhar(mensagens) {
    var componentes = {}, dados = {}, criada = false;
    mensagens.forEach(function (m) {
      if (m.version !== "v0.9") throw new Error("versao");
      if (m.createSurface) {
        if (m.createSurface.catalogId !== CATALOGO) throw new Error("catalogo");
        criada = true;
      } else if (m.updateComponents) {
        m.updateComponents.components.forEach(function (c) { componentes[c.id] = c; });
      } else if (m.updateDataModel) {
        dados = m.updateDataModel.value;
      } else throw new Error("mensagem");
    });
    if (!criada || !componentes.root) throw new Error("superficie");

    /* Caminho com barra parte da raiz dos dados; sem barra, do item da lista. */
    function valor(v, escopo) {
      if (!v || typeof v !== "object" || typeof v.path !== "string") return v;
      return v.path.split("/").filter(Boolean).reduce(function (atual, parte) {
        return atual == null ? null : atual[parte];
      }, v.path.charAt(0) === "/" ? dados : escopo);
    }
    function el(tag, classe, texto) {
      var n = document.createElement(tag);
      n.className = classe;
      if (texto != null) n.textContent = texto;
      return n;
    }
    function no(id, escopo, nivel) {
      var c = componentes[id];
      if (!c || nivel > 10) throw new Error("componente " + id);
      var n, url, t;
      switch (c.component) {
        case "Card":
          n = el("article", "a2-card a2-card--" + (c.variant || "grade"));
          n.appendChild(no(c.child, escopo, nivel + 1));
          return n;
        case "Column": case "Row": case "Grid":
          n = el("div", "a2-" + c.component.toLowerCase());
          (Array.isArray(c.children)
            ? c.children.map(function (f) { return no(f, escopo, nivel + 1); })
            : (valor({ path: c.children.path }, escopo) || []).map(function (item) { return no(c.children.componentId, item, nivel + 1); })
          ).forEach(function (f) { if (f) n.appendChild(f); });
          return n;
        case "Image":
          url = valor(c.url, escopo);
          if (!url) return null;
          if (!urlOk(url, ["deveserisso.com.br", "image.tmdb.org"])) throw new Error("imagem");
          n = el("img", "a2-img");
          n.alt = valor(c.description, escopo) || "";
          n.loading = "lazy";
          n.src = url;
          return n;
        case "Text":
          t = valor(c.text, escopo);
          return t ? el(c.variant === "h2" || c.variant === "h3" ? c.variant : "p", "a2-text a2-text--" + (c.variant || "body"), t) : null;
        case "Tags":
          t = valor(c.items, escopo) || [];
          if (!t.length) return null;
          n = el("ul", "a2-tags");
          t.forEach(function (x) { n.appendChild(el("li", "", x)); });
          return n;
        case "Button":
          t = valor(componentes[c.child].text, escopo);
          var classe = "a2-btn" + (c.variant ? " a2-btn--" + c.variant : "");
          if (c.action.functionCall && c.action.functionCall.call === "openUrl") {
            url = valor(c.action.functionCall.args.url, escopo);
            if (!url) return null;
            if (!urlOk(url, ["deveserisso.com.br"])) throw new Error("link");
            n = el("a", classe, t);
            n.href = url;
            return n;
          }
          if (!c.action.event) throw new Error("acao");
          var contexto = {};
          Object.keys(c.action.event.context || {}).forEach(function (k) { contexto[k] = valor(c.action.event.context[k], escopo); });
          n = el("button", classe, t);
          n.type = "button";
          n.setAttribute("data-a2ui-evento", JSON.stringify({ name: c.action.event.name, context: contexto }));
          return n;
      }
      throw new Error("tipo " + c.component);
    }
    return no("root", dados, 0);
  }

  /* ---------- Conversa ----------
     O servidor não guarda nada: a página manda de volta as falas, os critérios, a lista na tela e o que já apareceu.
     Os turnos ficam em sessionStorage, para a conversa continuar ao voltar de uma crítica. */
  function nova() { return { contexto: null, historico: [], na_tela: [], vistos: [], fora: [], turnos: [], curtidos: [] }; }
  /* Coração: marca local, sem nova rodada com o servidor. Guarda o id do filme na conversa. */
  function pintarCoracao(botao, sim) {
    botao.classList.toggle("curtido", sim);
    botao.setAttribute("aria-pressed", sim ? "true" : "false");
    botao.textContent = sim ? "♥ Gostei" : "♡ Gostei";
  }
  function chaveCoracao(acao) { return String((acao.context && (acao.context.id || acao.context.titulo)) || ""); }
  function marcarCurtidos(raiz) {
    var lista = conversa.curtidos || [];
    raiz.querySelectorAll('[data-a2ui-evento*="\\"name\\":\\"gostei\\""]').forEach(function (b) {
      b.setAttribute("aria-pressed", "false");
      if (lista.indexOf(chaveCoracao(JSON.parse(b.getAttribute("data-a2ui-evento")))) >= 0) pintarCoracao(b, true);
    });
  }
  function guardar() {
    try { sessionStorage.setItem("dsiHojeConversa", JSON.stringify(conversa)); } catch (e) {}
  }
  function bloco(tag, classe, texto) {
    var n = document.createElement(tag);
    n.className = classe;
    if (texto) n.textContent = texto;
    return n;
  }
  function abrirTurno(rotulo) {
    secao.classList.add("conversando");
    Array.prototype.forEach.call(fio.children, function (t) { t.classList.add("passado"); });
    var turno = bloco("div", "turno");
    turno.appendChild(bloco("p", "fala", rotulo));
    var resposta = bloco("div", "superficie");
    turno.appendChild(resposta);
    fio.appendChild(turno);
    campo.placeholder = "Responda aqui";
    return { turno: turno, resposta: resposta };
  }
  function rolarAte(turno, suave) {
    turno.scrollIntoView({ behavior: suave && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant", block: "start" });
  }
  function recomecar() {
    vez++;
    ocupado(false);
    conversa = nova();
    guardar();
    fio.replaceChildren();
    secao.classList.remove("conversando");
    campo.placeholder = exemplo;
    campo.value = "";
  }
  function ocupado(sim) {
    esperando = sim;
    form.querySelector("button").disabled = sim;
  }
  function pedir(corpo, rotulo) {
    var minha = ++vez;
    var controle = new AbortController();
    var prazo = setTimeout(function () { controle.abort(); }, 25000);
    if (pendente) pendente.remove();
    var t = abrirTurno(rotulo);
    pendente = t.turno;
    t.resposta.appendChild(bloco("p", "pensando", "Procurando nas críticas…"));
    /* No primeiro pedido os cards do dia somem e a página encolhe: rolagem suave erraria o alvo. */
    rolarAte(t.turno, fio.children.length > 1);
    ocupado(true);
    status.textContent = "Procurando nas críticas";
    var envio = Object.assign({ sessao_id: sessao, contexto: conversa.contexto, historico: conversa.historico, na_tela: conversa.na_tela, vistos: conversa.vistos, fora: conversa.fora }, corpo);
    return fetch(API + "agente-hoje", {
      method: "POST", signal: controle.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(envio)
    }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok) { var e = new Error("http"); e.publico = d.erro; throw e; }
        return d;
      });
    }).then(function (d) {
      if (minha !== vez) return null;
      var novo = desenhar(d.a2ui);
      novo.classList.add("entrou");
      t.resposta.replaceChildren(novo);
      marcarCurtidos(novo);
      pendente = null;
      observarCards(novo);
      var topo = t.turno.getBoundingClientRect().top;
      if (topo < 0 || topo > innerHeight / 2) rolarAte(t.turno, false);
      conversa.contexto = d.criterios;
      conversa.na_tela = d.na_tela;
      conversa.fora = d.fora;
      conversa.vistos = conversa.vistos.concat(d.ids).slice(-80);
      conversa.historico = conversa.historico.concat({ quem: "pessoa", texto: rotulo }, { quem: "curador", texto: d.fala }).slice(-8);
      conversa.turnos = conversa.turnos.concat({ rotulo: rotulo, a2ui: d.a2ui }).slice(-20);
      guardar();
      ocupado(false);
      status.textContent = d.texto;
      /* No computador o cursor já fica no campo; no celular isso abriria o teclado por cima dos cards. */
      if (matchMedia("(pointer: fine)").matches) campo.focus({ preventScroll: true });
      (window.dataLayer = window.dataLayer || []).push({ event: "agente_hoje_resposta", event_label: "turno " + conversa.turnos.length, total: d.ids.length });
      return d;
    }).catch(function (e) {
      if (minha !== vez) return null;
      ocupado(false);
      var motivo = e.publico || "Não consegui responder agora.";
      var denovo = bloco("button", "a2-btn", "Tentar de novo");
      denovo.type = "button";
      denovo.setAttribute("data-tentar", "");
      medir("exibicao", "agente_erro", { alvo: e.name === "AbortError" ? "demorou" : e.message });
      denovo.addEventListener("click", function () { if (!esperando) pedir(corpo, rotulo); });
      t.resposta.replaceChildren(bloco("p", "falhou", motivo), denovo);
      status.textContent = motivo;
      return null;
    }).finally(function () { clearTimeout(prazo); });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var t = campo.value.trim();
    if (esperando) return;
    if (!t) { campo.focus(); return; }
    campo.value = "";
    medir("acao", "agente_mensagem", { alvo: "digitada", posicao: conversa.turnos.length + 1 });
    pedir({ mensagem: t }, t);
  });
  /* Enter envia, como num campo de uma linha; Shift+Enter quebra a linha. */
  campo.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
  });
  document.getElementById("recomecar").addEventListener("click", function () {
    recomecar();
    scrollTo({ top: 0, behavior: "instant" });
  });
  document.querySelectorAll("[data-pedido]").forEach(function (b) {
    b.addEventListener("click", function () { if (!esperando) pedir({ mensagem: b.getAttribute("data-pedido") }, b.textContent); });
  });
  secao.addEventListener("click", function (e) {
    var botao = e.target.closest("[data-a2ui-evento]");
    if (botao) {
      var acao = JSON.parse(botao.getAttribute("data-a2ui-evento"));
      if (acao.name === "gostei") {
        var chave = chaveCoracao(acao), lista = conversa.curtidos = conversa.curtidos || [], pos = lista.indexOf(chave);
        if (!chave) return;
        if (pos < 0) lista.push(chave); else lista.splice(pos, 1);
        pintarCoracao(botao, pos < 0);
        guardar();
        return;
      }
      if (esperando) return;
      pedir({ acao: acao }, acao.context.titulo ? "Mais como " + acao.context.titulo : acao.context.texto);
    }
  });

  /* Conversa aberta nesta aba: volta como estava. */
  try {
    var salva = JSON.parse(sessionStorage.getItem("dsiHojeConversa"));
    if (salva && salva.turnos.length) {
      conversa = salva;
      salva.turnos.forEach(function (t) {
        var d = desenhar(t.a2ui);
        abrirTurno(t.rotulo).resposta.appendChild(d);
        marcarCurtidos(d);
      });
      rolarAte(fio.lastElementChild, false);
      retomou = true;
    }
  } catch (e) { recomecar(); }

  /* Pedido vindo da home ("O que você quer ver hoje?"): #pedido=texto. Roda uma vez e limpa o endereço. */
  try {
    var vindo = /^#pedido=(.+)$/.exec(location.hash);
    if (vindo) {
      var texto = decodeURIComponent(vindo[1]).trim().slice(0, 400);
      history.replaceState(null, "", location.pathname + location.search);
      if (texto && !esperando) pedir({ mensagem: texto }, texto);
    }
  } catch (e) {}

  /* ---------- Medição ----------
     Todo clique da página vai para a base do site e para o Google Analytics (dataLayer, lido pelo Cloudflare Zaraz).
     O que a pessoa digita não passa por aqui: fica só no registro da conversa, no servidor. Nomes em docs/GLOSSARIO.md. */
  function medir(tipo, modulo, d) {
    d = d || {};
    var evento = { tipo: tipo, modulo: modulo, alvo: String(d.alvo || "").slice(0, 80), host: d.host || "", posicao: d.posicao || null, filme: d.filme || "", variante: d.momento || "", pagina: location.pathname, sessao: sessao };
    fila.push(evento);
    if (modulo !== "agente_filme_visto") despachar();
    else if (fila.length === 1) setTimeout(despachar, 2000);
    (window.dataLayer = window.dataLayer || []).push({
      event: (tipo === "acao" ? "botao_" : tipo === "exibicao" ? "" : "clique_") + modulo,
      destino: evento.alvo || evento.host, event_label: String(d.rotulo || d.alvo || "").slice(0, 100), filme: evento.filme, momento: evento.variante
    });
  }
  /* Os filmes vistos juntam-se num envio só; clique ou saída da página despacha o que estiver na fila. */
  function despachar() {
    if (!fila.length) return;
    /* fetch com keepalive, e não sendBeacon: o navegador do TikTok, de onde vem a maior parte das visitas, não entrega sendBeacon. */
    var corpo = JSON.stringify({ eventos: fila.splice(0, 20) });
    try {
      fetch(API + "engajamento", { method: "POST", body: corpo, keepalive: true, headers: { "Content-Type": "text/plain" } }).catch(function () {});
    } catch (e) {
      try { navigator.sendBeacon(API + "engajamento", new Blob([corpo], { type: "text/plain" })); } catch (e2) {}
    }
  }
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") despachar(); });

  /* Onde o card ou botão está: "abertura" (cards do dia) ou "turno-N" da conversa. */
  function momento(n) {
    var turno = n.closest(".turno");
    return turno ? "turno-" + (Array.prototype.indexOf.call(fio.children, turno) + 1) : n.closest(".superficie") ? "abertura" : "";
  }
  function posicaoDoCard(card) {
    return Array.prototype.indexOf.call(card.closest(".superficie").querySelectorAll(".a2-card"), card) + 1;
  }
  /* Filme visto: o título do card ficou 1 segundo inteiro na tela. Cada card conta uma vez. */
  function observarCards(raiz) {
    if (!window.IntersectionObserver) return;
    var relogios = new Map();
    var obs = new IntersectionObserver(function (entradas) {
      entradas.forEach(function (x) {
        clearTimeout(relogios.get(x.target));
        if (!x.isIntersecting) return;
        relogios.set(x.target, setTimeout(function () {
          var card = x.target.closest(".a2-card"), link = card.querySelector("a[href]");
          if (!card.isConnected || document.visibilityState !== "visible") return;
          obs.unobserve(x.target);
          medir("exibicao", "agente_filme_visto", { alvo: link ? new URL(link.href).pathname : "", filme: x.target.textContent, rotulo: x.target.textContent, posicao: posicaoDoCard(card), momento: momento(card) });
        }, 1000));
      });
    }, { threshold: 1 });
    raiz.querySelectorAll(".a2-card h3").forEach(function (h) { obs.observe(h); });
  }
  /* Primeiro seletor que casar dá o nome do evento. */
  var MODULOS = [
    ["#recomecar", "agente_recomecar"], ["[data-tentar]", "agente_tentar_de_novo"], ["[data-pedido]", "agente_ideia"],
    ['[data-a2ui-evento*="\\"name\\":\\"gostei\\""]', "agente_gostei"], ['[data-a2ui-evento*="mais_parecidos"]', "agente_parecido"], ["[data-a2ui-evento]", "agente_resposta"], [".a2-card a", "agente_critica"],
    ["#recentList a", "recentes"], ["#catList a", "categorias"],
    ["[data-copy]", "ia_copiar"], ["#ia a", "ia_link"], [".topbar a", "menu"], ["footer a", "rodape"]
  ];
  function medirClique(e) {
    var alvo = e.target.closest && e.target.closest("a[href],button");
    if (!alvo || (e.type === "auxclick" && e.button !== 1)) return;
    var achado = MODULOS.filter(function (m) { return alvo.matches(m[0]); })[0];
    if (!achado || (esperando && achado[1] !== "agente_gostei" && alvo.closest("#agente") && alvo.tagName === "BUTTON" && alvo.id !== "recomecar")) return;
    /* Lido antes de o clique trocar o estado: coração já marcado vira "desgostei". */
    if (achado[1] === "agente_gostei" && alvo.classList.contains("curtido")) achado = [achado[0], "agente_desgostei"];
    var card = alvo.closest(".a2-card");
    var d = { momento: momento(alvo), posicao: card ? posicaoDoCard(card) : Array.prototype.indexOf.call(alvo.parentElement.children, alvo) + 1, rotulo: (alvo.querySelector("h3") || alvo).textContent.trim(), filme: card ? card.querySelector("h3").textContent : "" };
    if (alvo.tagName === "BUTTON") {
      d.alvo = alvo.getAttribute("data-copy") || d.filme || d.rotulo;
      medir("acao", achado[1], d);
      return;
    }
    var url = new URL(alvo.href);
    var fora = url.hostname.replace(/^www\./, "") !== location.hostname.replace(/^www\./, "");
    if (fora) d.host = url.hostname; else d.alvo = url.pathname + url.hash;
    if (card) d.rotulo = d.filme;
    medir(fora ? "clique_saida" : "clique_interno", achado[1], d);
  }
  document.addEventListener("click", medirClique, true);
  document.addEventListener("auxclick", medirClique, true);

  if (!retomou) { observarCards(document.getElementById("superficie")); marcarCurtidos(document.getElementById("superficie")); }
  if (retomou) medir("exibicao", "agente_retomada", { alvo: "turnos", posicao: conversa.turnos.length });

  /* ---------- WebMCP: o agente de IA da pessoa usa o mesmo agente da página ---------- */
  if (!document.modelContext || typeof document.modelContext.registerTool !== "function") return;
  var TOM = { rir: ["Leve", "Escrachado"], medo: ["Assustador", "Tenso"], chorar: ["Comovente"], adrenalina: ["Eletrizante"], paixao: ["Romântico"] };
  var campos = {
    pedido: { type: "string", description: "O pedido da pessoa em texto livre, ex.: 'um suspense curto para ver a dois na Netflix', ou a resposta dela à última pergunta do agente. Com ele, os outros campos são dispensáveis." },
    emocao: { type: "string", enum: Object.keys(TOM), description: "Como a pessoa quer se sentir: rir, medo, chorar, adrenalina ou paixao." },
    plataforma: { type: "string", enum: ["netflix", "amazon-prime", "disney", "globoplay", "telecine"], description: "Onde vai assistir." },
    tipo: { type: "string", enum: ["filme", "serie"], description: "Filme ou série." },
    genero: { type: "string", description: "Gênero em português, ex.: Comédia, Terror, Ficção Científica." }
  };
  function ferramenta(p) {
    p = p || {};
    var corpo = p.pedido ? { mensagem: String(p.pedido) } : { contexto: null, historico: [], criterios: {
      tons: TOM[p.emocao] || [], plataformas: p.plataforma ? [p.plataforma] : [], tipo: p.tipo || "",
      generos: p.genero ? [p.genero] : [], referencia: p.q || ""
    } };
    medir("acao", "agente_webmcp", { alvo: "o_que_assistir_hoje" });
    var rotulo = p.pedido || [p.tipo, p.genero, p.emocao, p.plataforma, p.q].filter(Boolean).join(", ") || "qualquer clima";
    return pedir(corpo, rotulo).then(function (d) {
      if (!d) return { erro: status.textContent };
      return { resposta: d.texto, pergunta: d.pergunta, opcoes: d.opcoes, total: d.titulos.length, titulos: d.titulos };
    });
  }
  document.modelContext.registerTool({
    name: "o_que_assistir_hoje",
    title: "O que assistir hoje?",
    description: "Indica filmes e séries com crítica no DeveSerIsso a partir de um pedido em texto livre ou de filtros, e mostra os cards na página. A conversa continua entre as chamadas: para refinar, chame de novo com a resposta à pergunta devolvida. Devolve título, motivo, veredito da crítica, onde assistir, link e a próxima pergunta.",
    inputSchema: { type: "object", properties: Object.assign({ q: { type: "string", description: "Filme ou série parecida." } }, campos) },
    annotations: { readOnlyHint: true, consequentialHint: false },
    execute: ferramenta
  });
  document.modelContext.registerTool({
    name: "buscar_no_site",
    title: "Buscar no DeveSerIsso",
    description: "Busca críticas, listas e artigos do DeveSerIsso por título, ator ou tema. Devolve título, resumo e link; não muda a página.",
    inputSchema: { type: "object", properties: { q: { type: "string", description: "Termo de busca." } }, required: ["q"] },
    annotations: { readOnlyHint: true, consequentialHint: false },
    execute: function (p) {
      var termo = String((p && p.q) || "").trim();
      medir("acao", "agente_webmcp", { alvo: "buscar_no_site" });
      return fetch("/wp-json/webmcp/v1/tools/search?q=" + encodeURIComponent(termo)).then(function (r) { return r.json(); });
    }
  });
})();
