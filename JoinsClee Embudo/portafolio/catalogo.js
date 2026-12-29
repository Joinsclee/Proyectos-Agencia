  // De arriba abajo: sale por debajo del primer aro y entra por encima del segundo.
  function porDebajo(a, b, hueco){
    var xa = a.x + a.w / 2, xb = b.x + b.w / 2, y = (hueco[0] + hueco[1]) / 2;
    return tramo([[xa, a.y + a.h], [xa, y], [xb, y], [xb, b.y]]);
  }

  // Una encima de otra cuando a la izquierda hay cifras: baja por el margen derecho sin tachar ninguna.
  function porLaDerecha(a, b, x){
    var ya = a.y + a.h / 2, yb = b.y + b.h / 2;
    return tramo([[a.x + a.w, ya], [x, ya], [x, yb], [b.x + b.w, yb]]);
  }

  // Une en orden los aros de un caso, estén lado a lado o uno encima de otro.
  function montaCaso(zona){
    var trazo = zona.querySelector(".hilo path"), modo = zona.getAttribute("data-une");
    var aros = zona.querySelectorAll(".aro,.dato"), vidrios = zona.querySelectorAll(".vidrio");
    return function(){
      var d = "";
      for(var i = 0; i < aros.length - 1; i++){
        var a = caja(aros[i], zona), b = caja(aros[i + 1], zona), va = caja(vidrios[i], zona), vb = caja(vidrios[i + 1], zona);
        // La segunda puede estar a la izquierda: el hilo se dibuja igual, de izquierda a derecha.
        if(vb.x + vb.w < va.x){ var c = a, vc = va; a = b; b = c; va = vb; vb = vc; }
        if(modo === "abajo") d += porDebajo(a, b, [va.y + va.h, vb.y - 34]);
        else if(vb.x > va.x + va.w) d += porElHueco(a, b, [va.x + va.w, vb.x]);
        else d += porLaDerecha(a, b, va.x + va.w + 10);
      }
      trazo.setAttribute("d", d);
    };
  }

  function montaCatalogo(R, ancha){
    var zona = R.querySelector(".catalogo"), indice = zona.querySelector(".indice"), lista = zona.querySelector(".lista");
    var filas = Array.prototype.slice.call(lista.children), botones = Array.prototype.slice.call(zona.querySelectorAll(".filtros button"));
    var campo = zona.querySelector("input"), dice = zona.querySelector("[role=status]"), nada = zona.querySelector(".nada"), mas = zona.querySelector(".mas");
    var vista = zona.querySelector(".vista"), foto = vista.insertBefore(new Image(1120, 700), vista.firstChild), trazo = indice.querySelector(".hilo path");
    var viva = null, grupo = "";

    function aLaVista(li){ return !li.hidden && (lista.classList.contains("entera") || !li.classList.contains("tarde")); }
    function visibles(){ return filas.filter(aLaVista); }

    function coloca(){
      if(!viva || !ancha.matches) return;
      var f = viva.querySelector(".fila"), y = f.offsetTop + f.offsetHeight / 2, alto = vista.offsetHeight;
      var arriba = Math.max(0, Math.min(y - alto / 2, lista.offsetHeight - alto));
      vista.style.transform = "translateY(" + arriba + "px)";
      trazo.setAttribute("d", "M" + (f.offsetLeft + f.offsetWidth + 1) + " " + y + "H" + vista.offsetLeft);
    }

    function senala(li){
      if(!li || li === viva) return;
      if(viva) viva.classList.remove("viva");
      viva = li;
      li.classList.add("viva");
      var mini = li.querySelector(".mini"), cara = mini && mini.classList.contains("cara");
      if(mini) foto.src = mini.getAttribute("data-src") || mini.src;
      vista.classList.toggle("sinfoto", !mini || cara);
      vista.classList.toggle("retrato", !!cara);
      vista.querySelector("b").textContent = li.querySelector(".que b").textContent;
      vista.querySelector("span").textContent = li.querySelector(".que span").textContent;
      coloca();
    }

    function filtra(){
      var palabras = palabrasDe(campo.value), libre = !palabras.length && !grupo;
      filas.forEach(function(li){
        li.hidden = !((!grupo || li.getAttribute("data-g") === grupo) && coincide(li.getAttribute("data-b"), palabras));
      });
      if(!libre) lista.classList.add("entera");
      else if(!mas.dataset.abierto) lista.classList.remove("entera");
      mas.hidden = !libre || lista.classList.contains("entera");
      var hay = visibles();
      nada.hidden = hay.length > 0;
      vista.style.visibility = trazo.parentNode.style.visibility = hay.length ? "" : "hidden";
      dice.textContent = libre ? "" : hay.length === 1 ? "1 resultado" : hay.length + " resultados";
      if(hay.length && (!viva || hay.indexOf(viva) < 0)) senala(hay[0]);
      coloca();
      if(!ancha.matches) cerca();
    }

    // En el celular cada fila trae su miniatura al acercarse; en escritorio solo se trae la señalada.
    function cerca(){
      var limite = window.innerHeight + 500;
      visibles().forEach(function(li){
        var mini = li.querySelector(".mini[data-src]");
        if(mini && li.getBoundingClientRect().top < limite) traeImagenes(li);
      });
    }

    botones.forEach(function(b){
      b.addEventListener("click", function(){
        grupo = b.getAttribute("data-g");
        botones.forEach(function(x){ x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        filtra();
      });
    });
    campo.addEventListener("input", filtra);
    mas.addEventListener("click", function(){
      var primera = filas.filter(function(li){ return li.classList.contains("tarde"); })[0];
      mas.dataset.abierto = "1";
      lista.classList.add("entera");
      filtra();
      var destino = primera && primera.querySelector("a");
      if(destino) destino.focus({preventScroll: true});
    });
    lista.addEventListener("pointerover", function(e){ if(e.pointerType !== "touch") senala(e.target.closest("li")); });
    lista.addEventListener("focusin", function(e){ senala(e.target.closest("li")); });

    return {
      dibuja: coloca,
      alMover: function(){
        var c = indice.getBoundingClientRect(), alto = window.innerHeight;
        if(c.top > alto + 600 || c.bottom < 0) return;
        if(!ancha.matches){ cerca(); return; }
        if(!viva) senala(visibles()[0]);
        // Si la fila señalada sale de la pantalla, la vista pasa a la que queda a media altura.
        var f = viva && viva.getBoundingClientRect();
        if(f && (f.top < 90 || f.bottom > alto - 40)) senala(visibles().filter(function(li){ return li.getBoundingClientRect().bottom > alto * 0.45; })[0]);
      }
    };
  }

  function montaVideos(R){
    var cine = R.querySelector(".cine"), pantalla = cine.querySelector(".pantalla"), fuera = cine.querySelector("a");
    R.querySelectorAll(".video").forEach(function(b){
      b.addEventListener("click", function(){
        var id = b.getAttribute("data-loom");
        // Navegadores sin ventana modal: el video se abre en Loom.
        if(!cine.showModal){ window.open("https://www.loom.com/share/" + id, "_blank", "noopener"); return; }
        var marco = document.createElement("iframe");
        marco.src = "https://www.loom.com/embed/" + id + "?autoplay=1&hide_owner=true&hide_share=true&hide_title=true";
        marco.title = b.getAttribute("aria-label");
        marco.allow = "autoplay; fullscreen";
        fuera.href = "https://www.loom.com/share/" + id;
        cine.setAttribute("aria-label", marco.title);
        pantalla.replaceChildren(marco);
        cine.showModal();
        avisa(fuera.href, b.getAttribute("aria-label"), "testimonio");
      });
    });
    cine.querySelector(".cierra").addEventListener("click", function(){ cine.close(); });
    cine.addEventListener("click", function(e){ if(e.target === cine) cine.close(); });
    // Quitar el marco es lo que para el sonido.
    cine.addEventListener("close", function(){ pantalla.replaceChildren(); });
  }
