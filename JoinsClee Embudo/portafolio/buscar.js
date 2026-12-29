  // Sin tildes, mayúsculas ni signos: «¿Jabón?» y «jabon» son lo mismo.
  function llano(t){ return t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }

  // Palabras con peso y sin el plural: «jabones» encuentra «jabonería».
  function palabrasDe(consulta){
    return llano(consulta).split(" ").filter(function(p){ return p && !/^(de|del|la|las|el|los|un|una|para|con|por|en|mi|mis|y|o)$/.test(p); })
      .map(function(p){ return p.length > 4 ? p.replace(/(es|s)$/, "") : p; });
  }

  function coincide(texto, palabras){ return palabras.every(function(p){ return texto.indexOf(p) > -1; }); }
