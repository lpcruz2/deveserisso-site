/* Agente de /o-que-assistir-hoje/: manda o pedido, recebe cards em A2UI v0.9 e desenha.
   Componentes do catálogo: Column, Row, Grid, Card, Image, Text, Tags, Button.
   Mesma árvore e mesmas classes de dsi_hoje_html() em inc/agente-hoje.php. Entra embutido na página. */
(function () {
  "use strict";
  var API = "/wp-json/dsi/v1/";
  var CATALOGO = "https://deveserisso.com.br/a2ui/hoje/v1";
  var form = document.getElementById("pedidoForm");
  var campo = document.getElementById("pedido");
  var area = document.getElementById("superficie");
  var status = document.getElementById("statusLine");
  var conversa = { contexto: null, vistos: [] };
  var vez = 0;
  var sessao = "";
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

  /* ---------- Conversa ---------- */
  function ocupado(sim, rotulo) {
    area.setAttribute("aria-busy", sim ? "true" : "false");
    form.querySelector("button").disabled = sim;
    status.className = "status";
    status.textContent = sim ? "Procurando nas críticas: " + rotulo : "";
  }
  function pedir(corpo, rotulo) {
    var minha = ++vez;
    var controle = new AbortController();
    var prazo = setTimeout(function () { controle.abort(); }, 25000);
    ocupado(true, rotulo);
    corpo.sessao_id = sessao;
    corpo.contexto = corpo.contexto === undefined ? conversa.contexto : corpo.contexto;
    corpo.excluir = conversa.vistos;
    return fetch(API + "agente-hoje", {
      method: "POST", signal: controle.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo)
    }).then(function (r) {
      return r.json().then(function (d) {
        if (!r.ok) { var e = new Error("http"); e.publico = d.erro; throw e; }
        return d;
      });
    }).then(function (d) {
      if (minha !== vez) return null;
      var novo = desenhar(d.a2ui);
      area.replaceChildren(novo);
      conversa.contexto = d.criterios;
      conversa.vistos = conversa.vistos.concat(d.ids).slice(-80);
      ocupado(false);
      status.textContent = "Você pediu: " + rotulo;
      campo.value = "";
      campo.placeholder = "Ajuste o pedido: só séries, mais leve, na Netflix…";
      form.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
      (window.dataLayer = window.dataLayer || []).push({ event: "agente_hoje_resposta", total: d.ids.length });
      return d;
    }).catch(function (e) {
      if (minha !== vez) return null;
      ocupado(false);
      status.className = "status err";
      status.textContent = e.publico || "Não consegui responder agora. Tente de novo; os cards abaixo continuam valendo.";
      return null;
    }).finally(function () { clearTimeout(prazo); });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var t = campo.value.trim();
    if (!t) { campo.focus(); return; }
    pedir({ mensagem: t }, t);
  });
  document.querySelectorAll("[data-pedido]").forEach(function (b) {
    b.addEventListener("click", function () {
      conversa.vistos = [];
      pedir({ mensagem: b.getAttribute("data-pedido"), contexto: null }, b.textContent);
    });
  });
  area.addEventListener("click", function (e) {
    var botao = e.target.closest("[data-a2ui-evento]");
    if (botao) {
      var acao = JSON.parse(botao.getAttribute("data-a2ui-evento"));
      contar("acao", acao.name, acao.context.titulo || acao.context.texto, null);
      pedir({ acao: acao }, acao.context.titulo ? "mais como " + acao.context.titulo : acao.context.texto);
      return;
    }
    var link = e.target.closest("a.a2-btn");
    if (link) {
      var cards = Array.prototype.slice.call(area.querySelectorAll(".a2-card"));
      var card = link.closest(".a2-card");
      contar("clique_interno", "ler_critica", new URL(link.href).pathname, cards.indexOf(card) + 1, card.querySelector("h3").textContent);
    }
  });

  /* Contagem própria do site: sem IP nem identificação da pessoa. */
  function contar(tipo, nome, alvo, posicao, filme) {
    var corpo = JSON.stringify({ eventos: [{ tipo: tipo, modulo: "agente_hoje", variante: nome, alvo: String(alvo || "").slice(0, 80), posicao: posicao, filme: filme || "", pagina: location.pathname }] });
    try { navigator.sendBeacon(API + "engajamento", new Blob([corpo], { type: "text/plain" })); } catch (e) {}
  }

  /* ---------- WebMCP: o agente de IA da pessoa usa o mesmo agente da página ---------- */
  if (!document.modelContext || typeof document.modelContext.registerTool !== "function") return;
  var TOM = { rir: ["Leve", "Escrachado"], medo: ["Assustador", "Tenso"], chorar: ["Comovente"], adrenalina: ["Eletrizante"], paixao: ["Romântico"] };
  var campos = {
    pedido: { type: "string", description: "O pedido da pessoa em texto livre, ex.: 'um suspense curto para ver a dois na Netflix'. Com ele, os outros campos são dispensáveis." },
    emocao: { type: "string", enum: Object.keys(TOM), description: "Como a pessoa quer se sentir: rir, medo, chorar, adrenalina ou paixao." },
    plataforma: { type: "string", enum: ["netflix", "amazon-prime", "disney", "globoplay", "telecine"], description: "Onde vai assistir." },
    tipo: { type: "string", enum: ["filme", "serie"], description: "Filme ou série." },
    genero: { type: "string", description: "Gênero em português, ex.: Comédia, Terror, Ficção Científica." }
  };
  function ferramenta(p) {
    p = p || {};
    conversa.vistos = [];
    var corpo = p.pedido ? { mensagem: String(p.pedido), contexto: null } : { contexto: null, criterios: {
      tons: TOM[p.emocao] || [], plataformas: p.plataforma ? [p.plataforma] : [], tipo: p.tipo || "",
      generos: p.genero ? [p.genero] : [], referencia: p.q || ""
    } };
    var rotulo = p.pedido || [p.tipo, p.genero, p.emocao, p.plataforma, p.q].filter(Boolean).join(", ") || "qualquer clima";
    return pedir(corpo, rotulo).then(function (d) {
      if (!d) return { erro: status.textContent };
      return { resposta: d.texto, total: d.titulos.length, titulos: d.titulos };
    });
  }
  document.modelContext.registerTool({
    name: "o_que_assistir_hoje",
    title: "O que assistir hoje?",
    description: "Indica filmes e séries com crítica no DeveSerIsso a partir de um pedido em texto livre ou de filtros, e mostra os cards na página. Devolve título, motivo, veredito da crítica, onde assistir e link.",
    inputSchema: { type: "object", properties: Object.assign({ q: { type: "string", description: "Filme ou série parecida." } }, campos) },
    annotations: { readOnlyHint: true, consequentialHint: false },
    execute: ferramenta
  });
  document.modelContext.registerTool({
    name: "buscar_no_site",
    title: "Buscar no DeveSerIsso",
    description: "Busca críticas, listas e artigos do DeveSerIsso por título, ator ou tema e mostra os resultados na seção Buscar da página.",
    inputSchema: { type: "object", properties: { q: { type: "string", description: "Termo de busca." } }, required: ["q"] },
    annotations: { readOnlyHint: true, consequentialHint: false },
    execute: function (p) {
      var termo = String((p && p.q) || "").trim();
      document.getElementById("searchInput").value = termo;
      document.getElementById("searchForm").dispatchEvent(new Event("submit", { cancelable: true }));
      return fetch("/wp-json/webmcp/v1/tools/search?q=" + encodeURIComponent(termo)).then(function (r) { return r.json(); });
    }
  });
})();
