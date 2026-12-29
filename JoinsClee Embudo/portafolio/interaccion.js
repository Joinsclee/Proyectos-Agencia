(function(){
  "use strict";
  var CSS = "@@CSS@@", HTML = "@@HTML@@", LETRA = "@@LETRA@@";
  var CLAVE_TEMA = "jc-carta-tema";
  var MESA_ANCHA = "(min-width:1000px)";
  var quieto = window.matchMedia("(prefers-reduced-motion:reduce)");

  // Dentro del shadow no se puede declarar una letra: se pone en el documento, una sola vez.
  function cargaLetra(){
    if(document.getElementById("jc-carta-letra")) return;
    var s = document.createElement("style");
    s.id = "jc-carta-letra";
    s.textContent = '@font-face{font-family:"Geist JC";src:url(' + LETRA + ') format("woff2");font-weight:100 900;font-display:swap}';
    document.head.appendChild(s);
  }

  // GHL mete el bloque en una columna con márgenes: se mide y se lleva a todo el ancho.
  function sangra(host){
    host.style.marginLeft = "0px";
    host.style.width = "auto";
    var izquierda = host.getBoundingClientRect().left;
    host.style.width = document.documentElement.clientWidth + "px";
    host.style.marginLeft = (-izquierda) + "px";
  }

  // Un ancestro con transform o filter ancla el position:fixed a su caja: ahí el botón flotante sobra.
  function ancestroQueEstorba(el){
    for(var n = el; n && n !== document.documentElement; n = n.parentElement){
      var cs = getComputedStyle(n);
      if(cs.transform !== "none" || cs.perspective !== "none" || cs.filter !== "none") return true;
      if(cs.backdropFilter && cs.backdropFilter !== "none") return true;
      if((cs.translate && cs.translate !== "none") || (cs.rotate && cs.rotate !== "none") || (cs.scale && cs.scale !== "none")) return true;
      if(/transform|filter|perspective|translate|rotate|scale/.test(cs.willChange || "")) return true;
      if(/paint|layout|strict|content/.test(cs.contain || "")) return true;
      if(/auto|hidden/.test(cs.contentVisibility || "")) return true;
    }
    return false;
  }

  function traeImagenes(caja){
    var grande = window.matchMedia("(min-width:600px)").matches;
    caja.querySelectorAll("img[data-src]").forEach(function(img){
      var solo = img.getAttribute("data-solo");
      if(solo && (solo === "grande") !== grande) return;
      img.src = img.getAttribute("data-src");
      img.removeAttribute("data-src");
    });
  }

  // Se mide por posición en el diseño y no en pantalla: así una animación a medias no tuerce el hilo.
  function caja(el, raiz){
    var x = 0, y = 0;
    for(var n = el; n && n !== raiz; n = n.offsetParent){
      x += n.offsetLeft;
      y += n.offsetTop;
      if(n.classList.contains("hoja")){
        var m = new DOMMatrix(getComputedStyle(n).transform);
        x += m.m41;
        y += m.m42;
      }
    }
    return {x: x, y: y, w: el.offsetWidth, h: el.offsetHeight, arriba: el.getAttribute("data-entra") === "arriba"};
  }

  function tramo(puntos){
    var r = 14, d = "M" + puntos[0].join(" ");
    for(var i = 1; i < puntos.length - 1; i++){
      var antes = puntos[i - 1], p = puntos[i], luego = puntos[i + 1];
      var entra = Math.hypot(p[0] - antes[0], p[1] - antes[1]), sale = Math.hypot(luego[0] - p[0], luego[1] - p[1]);
      var c = Math.min(r, entra / 2, sale / 2);
      if(!entra || !sale) continue;
      d += "L" + (p[0] - (p[0] - antes[0]) / entra * c) + " " + (p[1] - (p[1] - antes[1]) / entra * c) +
        "Q" + p.join(" ") + " " + (p[0] + (luego[0] - p[0]) / sale * c) + " " + (p[1] + (luego[1] - p[1]) / sale * c);
    }
    return d + "L" + puntos[puntos.length - 1].join(" ");
  }

  // Punto por el que el hilo entra en la segunda caja: el centro de su lado izquierdo o el trazo de su borde de arriba.
  function entrada(b){
    return b.arriba ? [b.x + 12, b.y + 1.5] : [b.x, b.y + b.h / 2];
  }

  // De lado a lado, por el hueco que separa las dos pantallas.
  function porElHueco(a, b, hueco){
    var x = hueco[0] + (hueco[1] - hueco[0]) / 2, ya = a.y + a.h / 2, fin = entrada(b);
    return tramo([[a.x + a.w, ya], [x, ya], [x, fin[1]], fin]);
  }

  // Una encima de otra: baja por el margen izquierdo, fuera de las pantallas.
  function porElMargen(a, b, x){
    var ya = a.y + a.h / 2, fin = entrada(b);
    return tramo([[a.x, ya], [x, ya], [x, fin[1]], fin]);
  }

  function montaMesa(R, ancha){
    var mesa = R.querySelector(".mesa"), svg = mesa.querySelector(".hilo");
    var tiras = R.querySelector(".negocios");
    var pestanas = Array.prototype.slice.call(tiras.querySelectorAll("[role=tab]"));
    var ahorra = navigator.connection && navigator.connection.saveData;

    function panel(p){ return R.getElementById(p.getAttribute("aria-controls")); }
    // Algunos sectores tienen una pantalla del equipo para el celular y otra para lo demás.
    function seVen(par, cual){ return Array.prototype.filter.call(par.querySelectorAll(cual), function(el){ return el.offsetParent; }); }
    function traeLaSiguiente(){
      var i = pestanas.indexOf(activa());
      if(!ahorra && pestanas[i + 1]) traeImagenes(panel(pestanas[i + 1]));
    }
    function activa(){ return pestanas.filter(function(p){ return p.getAttribute("aria-selected") === "true"; })[0]; }

    function dibuja(){
      var p = activa(), par = panel(p), aros = seVen(par, ".aro"), vidrios = seVen(par, ".vidrio");
      traeImagenes(par);
      var a = caja(aros[0], mesa), b = caja(aros[1], mesa), cel = caja(vidrios[0], mesa), equipo = caja(vidrios[1], mesa), t = caja(p, mesa);
      var alLado = equipo.x > cel.x + cel.w;
      svg.querySelector(".uno").setAttribute("d", ancha.matches ? porElHueco(t, a, [t.x + t.w, cel.x]) : "");
      svg.querySelector(".dos").setAttribute("d", alLado ? porElHueco(a, b, [cel.x + cel.w, equipo.x]) : porElMargen(a, b, cel.x - 11));
    }

    function anima(par){
      par.classList.remove("entra");
      svg.classList.remove("traza");
      void par.offsetWidth;
      par.classList.add("entra");
      svg.classList.add("traza");
    }

    function elige(p, conFoco){
      if(p === activa()) return;
      pestanas.forEach(function(otra){
        var si = otra === p;
        otra.setAttribute("aria-selected", si ? "true" : "false");
        otra.tabIndex = si ? 0 : -1;
        panel(otra).hidden = !si;
      });
      if(!ancha.matches) tiras.scrollTo({left: p.offsetLeft - 20, behavior: quieto.matches ? "auto" : "smooth"});
      if(conFoco){
        p.focus({preventScroll: true});
        if(ancha.matches) p.scrollIntoView({block: "nearest"});
      }
      dibuja();
      traeLaSiguiente();
      anima(panel(p));
    }

    pestanas.forEach(function(p, i){
      p.addEventListener("click", function(){ elige(p, false); });
      p.addEventListener("pointerenter", function(){ traeImagenes(panel(p)); });
      p.addEventListener("keydown", function(e){
        var salto = (ancha.matches ? {ArrowDown: 1, ArrowUp: -1} : {ArrowRight: 1, ArrowLeft: -1})[e.key];
        var destino = e.key === "Home" ? 0 : e.key === "End" ? pestanas.length - 1
          : salto ? (i + salto + pestanas.length) % pestanas.length : -1;
        if(destino < 0) return;
        e.preventDefault();
        elige(pestanas[destino], true);
      });
    });

    function orienta(){ tiras.setAttribute("aria-orientation", ancha.matches ? "vertical" : "horizontal"); }
    orienta();
    if(ancha.addEventListener) ancha.addEventListener("change", orienta);
    dibuja();
    anima(panel(activa()));

    // Con la página ya quieta se adelanta solo el sector de al lado; el resto espera a que lo toquen.
    window.addEventListener("load", function(){ setTimeout(traeLaSiguiente, 1200); });
    return dibuja;
  }

  function montaPlano(R){
    var plano = R.querySelector(".plano"), svg = plano.querySelector(".hilo");
    return function(){
      var a = caja(plano.querySelector(".aro"), plano), muro = caja(plano.querySelector(".muro"), plano);
      var f = caja(plano.querySelector(".ficha img"), plano), ya = a.y + a.h / 2;
      var cabeAlLado = muro.x - f.x > 60;
      var x = cabeAlLado ? muro.x - 44 : muro.x - 11;
      svg.querySelector(".uno").setAttribute("d", cabeAlLado
        ? tramo([[a.x, ya], [x, ya], [x, f.y]])
        : porElMargen(a, f, x));
    };
  }

  function montaTema(R){
    var pagina = R.querySelector(".pagina"), boton = R.querySelector(".tema");
    function pon(tema){
      pagina.setAttribute("data-tema", tema);
      boton.setAttribute("aria-pressed", tema === "oscuro" ? "true" : "false");
    }
    var guardado = null;
    try { guardado = localStorage.getItem(CLAVE_TEMA); } catch(e){ guardado = null; }
    pon(guardado === "oscuro" ? "oscuro" : "claro");
    boton.addEventListener("click", function(){
      var nuevo = pagina.getAttribute("data-tema") === "oscuro" ? "claro" : "oscuro";
      pon(nuevo);
      // Sin permiso para guardar (navegación privada), el cambio vale para esta visita.
      try { localStorage.setItem(CLAVE_TEMA, nuevo); } catch(e){ return; }
    });
  }

  // Lo que se lee en pantalla (innerText deja fuera el texto oculto); en el logo, el texto de la imagen.
  function etiqueta(a){
    var img = a.querySelector("img[alt]");
    return ((a.innerText || "").trim() || (img ? img.alt : "")).slice(0, 60);
  }

  // Los medidores del documento no ven lo que pasa dentro del shadow: cada clic se anuncia fuera.
  function avisa(destino, texto, tipo){
    document.dispatchEvent(new CustomEvent("jc-carta-clic", {bubbles: true, detail: {destino: destino, etiqueta: texto, tipo: tipo}}));
  }

  function avisaClics(R){
    R.querySelectorAll("a[href]").forEach(function(a){
      a.addEventListener("click", function(){
        var destino = a.getAttribute("href") || "", nombre = a.querySelector(".que b");
        avisa(destino, nombre ? nombre.textContent : etiqueta(a), destino.indexOf("booking") > -1 ? "agendar" : destino.indexOf("wa.me") > -1 ? "whatsapp" : "pieza");
      });
    });
  }

// @@CATALOGO@@
  function monta(host){
    host.setAttribute("data-jc-montado", "");
    cargaLetra();
    var R = host.attachShadow({mode: "open"});
    R.innerHTML = "<style>" + CSS + "</style>" + HTML;
    host.style.display = "block";
    sangra(host);

    var ancha = window.matchMedia(MESA_ANCHA);
    montaTema(R);
    avisaClics(R);
    montaVideos(R);
    var catalogo = montaCatalogo(R, ancha), casos = Array.prototype.slice.call(R.querySelectorAll("[data-une]")).map(montaCaso);
    var dibujos = [montaMesa(R, ancha), montaPlano(R), catalogo.dibuja].concat(casos);
    var flotante = R.querySelector(".flotante"), cabecera = R.querySelector(".barra"), cierre = R.querySelector(".cierre .lleno");
    var secciones = Array.prototype.slice.call(R.querySelectorAll("section:not(.portada):not(.catalogo)"));
    var campo = R.querySelector(".busca input");

    function alMover(){
      secciones = secciones.filter(function(s){
        if(s.getBoundingClientRect().top > window.innerHeight * 1.8) return true;
        traeImagenes(s);
        return false;
      });
      catalogo.alMover();
      // Un solo botón ámbar a la vista: el flotante se retira al llegar al del cierre.
      // Mientras se escribe en el buscador tampoco sale: en el celular taparía los resultados.
      flotante.classList.toggle("dentro", R.activeElement !== campo && cabecera.getBoundingClientRect().bottom < 0 && cierre.getBoundingClientRect().top > window.innerHeight);
    }
    function alMedir(){
      sangra(host);
      flotante.classList.toggle("estatico", ancestroQueEstorba(host));
      dibujos.forEach(function(d){ d(); });
      alMover();
    }
    var pedido = false;
    window.addEventListener("scroll", function(){
      if(pedido) return;
      pedido = true;
      requestAnimationFrame(function(){ pedido = false; alMover(); });
    }, {passive: true});
    campo.addEventListener("focus", alMover);
    campo.addEventListener("blur", function(){ setTimeout(alMover, 0); });
    window.addEventListener("resize", alMedir);
    window.addEventListener("load", alMedir);
    if(document.fonts && document.fonts.ready) document.fonts.ready.then(alMedir);
    alMedir();
  }

  document.querySelectorAll("[data-jc-carta]:not([data-jc-montado])").forEach(monta);
})();
