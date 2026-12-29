'use strict';

/**
 * Cómo se LEE lo que en la base está escrito para máquinas.
 *
 * La base guarda «medellin», «commercial» y «fincaraiz»; en pantalla tienen que
 * salir «Medellín», «Local» y «FincaRaíz». Eso lo hacían siete tablas distintas,
 * entre el navegador y el servidor, y no coincidían: el correo sabía escribir
 * nueve ciudades, los títulos treinta, y la portada ninguna.
 *
 * Es un guion clásico y también lo importa el servidor (`server/nombres.ts`), para
 * que haya una sola tabla. Por eso no toca la página y cuelga de `globalThis`.
 *
 * EL VALOR QUE VIAJA NO CAMBIA: en filtros, direcciones y API la ciudad sigue
 * siendo `medellin`. Esto solo se usa al escribir algo que va a leer una persona.
 *
 * Los municipios salen de la DIVIPOLA del Departamento Administrativo Nacional de
 * Estadística - DANE (Colombia), licencia CC BY-SA 4.0. Es una adaptación: de los
 * 1.122 solo están los que no quedan bien con mayúsculas y artículos en minúscula,
 * y se comparte con la misma licencia. https://creativecommons.org/licenses/by-sa/4.0/
 */
(function (global) {
  const MUNICIPIOS = (
    'Abriaquí|Acacías|Acandí|Achí|Agustín Codazzi|Albán|Alcalá|Alejandría|Alto Baudó|Amagá|Andalucía|'
    + 'Angelópolis|Anorí|Anzoátegui|Anzá|Apartadó|Apía|Arbeláez|Ariguaní|Bagadó|Bahía Solano|Bajo Baudó|'
    + 'Barranca de Upía|Belalcázar|Beltrán|Belén|Belén de Umbría|Belén de los Andaquíes|Betéitiva|Bojacá|'
    + 'Bojayá|Bolívar|Boyacá|Briceño|Buriticá|Busbanzá|Cajibío|Cajicá|Calarcá|Caparrapí|Caracolí|Carcasí|'
    + 'Carmen de Apicalá|Carmen del Darién|Cartagena del Chairá|Carurú|Cañasgordas|Cepitá|Cereté|Chachagüí|'
    + 'Chaguaní|Chalán|Charalá|Chigorodó|Chimá|Chinchiná|Chinácota|Chinú|Chipatá|Chiquinquirá|Chiriguaná|'
    + 'Chitagá|Chivatá|Choachí|Chocontá|Chámeza|Chía|Chíquiza|Ciudad Bolívar|Ciénaga|Ciénaga de Oro|Ciénega|'
    + 'Cocorná|Colosó|Colón|Concepción|Consacá|Contratación|Convención|Covarachía|Coveñas|Cubará|Cucunubá|'
    + 'Curití|Curumaní|Cuítiva|Cáceres|Cáchira|Cácota|Cáqueza|Cértegui|Cómbita|Córdoba|Distracción|Donmatías|'
    + 'Ebéjico|El Cantón del San Pablo|El Carmen de Bolívar|El Carmen de Chucurí|El Paujíl|El Peñol|El Peñón|'
    + 'El Piñón|El Playón|El Retén|El Tablón de Gómez|El Águila|Elías|Entrerríos|Facatativá|Florián|Fundación|'
    + 'Fusagasugá|Fómeque|Fúquene|Gachalá|Gachancipá|Gachantivá|Gachetá|Galán|Garzón|Girón|González|Guacarí|'
    + 'Guachené|Guachetá|Gualmatán|Guapotá|Guatapé|Guataquí|Guavatá|Guayabal de Síquima|Guayatá|Gutiérrez|'
    + 'Guática|Gámbita|Gámeza|Génova|Gómez Plata|Güepsa|Güicán de la Sierra|Hacarí|Herrán|Ibagué|Imués|Inzá|'
    + 'Inírida|Itagüí|Jambaló|Jamundí|Jardín|Jericó|Jerusalén|Jesús María|Jordán|Junín|Juradó|La Montañita|'
    + 'La Peña|La Unión|Landázuri|Lejanías|Lloró|Los Córdobas|Lérida|Líbano|López de Micay|Machetá|Magangué|'
    + 'Magüí|Manatí|Manaure Balcón del Cesar|Maní|Mapiripán|Maripí|María la Baja|Medellín|Medio Baudó|Milán|'
    + 'Mirití - Paraná|Mistrató|Mitú|Monguí|Moniquirá|Montelíbano|Montería|Moñitos|Murindó|Mutatá|Málaga|'
    + 'Nariño|Nechí|Necoclí|Nemocón|Norosí|Nuevo Belén de Bajirá|Nuevo Colón|Nunchía|Nuquí|Nátaga|Nóvita|Ocaña|'
    + 'Oicatá|Orocué|Patía|Paz de Río|Peñol|Piendamó - Tunía|Pijiño del Carmen|Piojó|Popayán|Potosí|'
    + 'Puerto Alegría|Puerto Asís|Puerto Berrío|Puerto Boyacá|Puerto Carreño|Puerto Gaitán|Puerto Guzmán|'
    + 'Puerto Leguízamo|Puerto López|Puerto Nariño|Puerto Rondón|Pulí|Puracé|Purificación|'
    + 'Purísima de la Concepción|Pácora|Páez|Páramo|Quibdó|Quinchía|Quípama|Ramiriquí|Repelón|Riofrío|'
    + 'Roberto Payán|Rondón|Ráquira|Río Iró|Río Quito|Río Viejo|Río de Oro|Sabanas de San Ángel|Saboyá|Sahagún|'
    + 'Saldaña|Samacá|Samaná|Sampués|San Agustín|San Andrés|San Andrés de Cuerquía|San Andrés de Sotavento|'
    + 'San Andrés de Tumaco|San Cristóbal|San Jerónimo|San Joaquín|San José|San José de Cúcuta|'
    + 'San José de Miranda|San José de Pare|San José de Toluviejo|San José de Uré|San José de la Montaña|'
    + 'San José del Fragua|San José del Guaviare|San José del Palmar|San Juan de Urabá|San Luis de Sincé|'
    + 'San Martín|San Martín de Loba|San Pedro de Urabá|San Sebastián|San Sebastián de Buenavista|'
    + 'San Sebastián de Mariquita|San Vicente de Chucurí|San Vicente del Caguán|San Zenón|Sandoná|'
    + 'Santa Bárbara|Santa Bárbara de Pinto|Santa Helena del Opón|Santa Lucía|Santa María|Santa Rosalía|'
    + 'Santa Sofía|Santiago de Tolú|Santo Tomás|Sesquilé|Sibaté|Simití|Sipí|Soatá|Socotá|Sonsón|Sopetrán|Sopó|'
    + 'Soracá|Sotaquirá|Sotará - Paispamba|Supatá|Supía|Suratá|Susacón|Sutamarchán|Suárez|Sácama|Sáchica|Tadó|'
    + 'Tarapacá|Tarazá|Tibaná|Tibú|Timaná|Timbiquí|Timbío|Tinjacá|Titiribí|Tocancipá|Togüí|Topaipí|Toribío|'
    + 'Totoró|Tubará|Tuchín|Tuluá|Tununguá|Turbaná|Turmequé|Tutazá|Támara|Támesis|Tópaga|Túquerres|Ubalá|'
    + 'Unguía|Unión Panamericana|Usiacurí|Valle de San José|Valparaíso|Vegachí|Vianí|Vigía del Fuerte|'
    + 'Villa de San Diego de Ubaté|Villagarzón|Villagómez|Villamaría|Villapinzón|Viotá|Viracachá|Vélez|Yacopí|'
    + 'Yaguará|Yalí|Yavaraté|Yolombó|Yondó|Zapayán|Zipacón|Zipaquirá|Ábrego|Íquira|Úmbita|Útica'
  ).split('|');

  /** Nombres de uso, que no coinciden con el oficial, y los que la base escribe separados. */
  const DE_USO = ['Bogotá', 'Cali', 'Cartagena', 'Cúcuta', 'Buga', 'El Retiro', 'Ubaté', 'Tolú', 'Sincé',
    'Piendamó', 'Sotará', 'Villanueva', 'Floridablanca'];

  const DEPARTAMENTOS = ['Atlántico', 'Caquetá', 'Chocó', 'Guainía', 'Quindío', 'Vaupés', 'San Andrés y Providencia'];

  /** Un objeto trae de fábrica `constructor` y compañía; un mapa, solo lo que se le pone. */
  const tabla = (pares) => new Map(Object.entries(pares));

  /** Otra forma de escribir la misma ciudad → la clave con la que se agrupa. */
  const MISMA_CIUDAD = tabla({
    santiagodecali: 'cali',
    cartagenadeindias: 'cartagena',
    sanjosedecucuta: 'cucuta',
    guadalajaradebuga: 'buga',
    retiro: 'elretiro',
    currumani: 'curumani',
  });

  const TIPOS = tabla({
    apartment: 'Apartamento', house: 'Casa', commercial: 'Local', lot: 'Lote', farm: 'Finca', office: 'Oficina',
    warehouse: 'Bodega', parking: 'Parqueadero', building: 'Edificio', vehicle: 'Vehículo', rights: 'Derechos',
    other: 'Otros', others: 'Otros',
  });

  const PLURALES = tabla({
    apartment: 'apartamentos', house: 'casas', commercial: 'locales', lot: 'lotes', farm: 'fincas', office: 'oficinas',
    warehouse: 'bodegas', parking: 'parqueaderos', building: 'edificios', vehicle: 'vehículos', rights: 'derechos',
  });

  const FUENTES = tabla({
    davivienda: 'Davivienda', bancolombia: 'Bancolombia', bbva: 'BBVA', aval: 'Aval',
    fincaraiz: 'FincaRaíz', rematandobienes: 'Rama Judicial',
  });

  const ARTICULOS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e']);

  /** Sin los caracteres que no se ven (ancho cero, dirección del texto) y con espacios sencillos. */
  const texto = (valor) => String(valor ?? '')
    .replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const sinTildes = (valor) => valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  /** Solo letras y números: «Bogotá, D.C.» y «bogota dc» quedan iguales. */
  const plana = (valor) => sinTildes(valor).replace(/[^a-z0-9]/g, '');

  const conMayusculas = (valor) => valor.split(' ')
    .map((palabra, i) => (i > 0 && ARTICULOS.has(palabra) ? palabra : palabra.replace(/\p{L}/u, (l) => l.toUpperCase())))
    .join(' ');
  /** Lo que trae una mayúscula más allá de la primera letra lo escribió alguien: «PH Torres II» no se toca, «Los andes» sí. */
  const respetando = (valor) => (valor.slice(1) === valor.slice(1).toLowerCase() ? conMayusculas(valor) : valor);

  const ESCRITOS = new Map([...MUNICIPIOS, ...DE_USO, ...DEPARTAMENTOS].map((nombre) => [plana(nombre), nombre]));

  /** El nombre sin lo que lo rodea: «jamundi -», «pitalito (huila)». */
  const soloNombre = (valor) => texto(texto(valor).replace(/\([^)]*\)/g, ' '))
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');

  /**
   * La clave con la que se agrupan las formas de una misma ciudad.
   *
   * «d.c.» es una categoría administrativa, no parte del nombre que alguien busca.
   * Se quita al final y solo si queda algo, para no dejar un nombre entero vacío.
   */
  function clave(valor) {
    const base = plana(soloNombre(valor)).replace(/(distritocapital|dc)$/, '');
    return MISMA_CIUDAD.get(base) ?? (base || texto(valor).toLowerCase());
  }

  function ciudad(valor) {
    const nombre = soloNombre(valor);
    return ESCRITOS.get(clave(nombre)) ?? conMayusculas(nombre.toLowerCase());
  }

  /**
   * Un barrio o un departamento.
   *
   * Pone tildes solo si las palabras son las mismas: el barrio «villa nueva» no es
   * el municipio de Villanueva.
   */
  function lugar(valor) {
    const nombre = texto(valor);
    const escrito = ESCRITOS.get(plana(nombre));
    const esElMismo = escrito && nombre === nombre.toLowerCase() && sinTildes(escrito) === sinTildes(nombre);
    return esElMismo ? escrito : respetando(nombre);
  }

  function tipo(valor) {
    const nombre = texto(valor);
    return TIPOS.get(nombre.toLowerCase()) ?? (respetando(nombre) || 'Inmueble');
  }

  /**
   * Una selección de tipos: ninguno, uno (así se guardaba antes) o una lista.
   *
   * Con dos o tres se enumeran; con más, se cuentan. Seis nombres separados por
   * comas en el resumen de una tarjeta ocupan dos líneas y no se leen.
   */
  function tipos(valor) {
    const nombres = (Array.isArray(valor) ? valor : [valor]).filter(Boolean).map(tipo);
    if (!nombres.length) return 'Cualquier tipo';
    if (nombres.length > 3) return `${nombres.length} tipos de inmueble`;
    return nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`;
  }

  /** Dentro de una frase: «apartamentos y casas». Los nombra todos, porque es lo que alguien pidió que le avisen. */
  function enPlural(valor) {
    const nombres = (Array.isArray(valor) ? valor : [valor]).filter(Boolean).map((uno) => PLURALES.get(uno) ?? 'inmuebles');
    if (!nombres.length) return 'cualquier inmueble';
    return nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`;
  }

  function fuente(valor) {
    const nombre = texto(valor);
    return FUENTES.get(nombre.toLowerCase()) ?? respetando(nombre);
  }

  /** «Casa en Medellín». Sin ciudad, solo «Casa»: nunca una frase a medias. */
  function inmueble(queEs, donde) {
    const nombre = ciudad(donde);
    return nombre ? `${tipo(queEs)} en ${nombre}` : tipo(queEs);
  }

  /** Contra qué se comparó. El motor lo escribe con la clave de la base y punto decimal: «bogota (toda la ciudad)», «barrio villa carolina», «1.5 km a la redonda». */
  function ambito(mercado) {
    return mercado?.scope === 'ciudad' ? `${ciudad(mercado.city)} (toda la ciudad)` : texto(mercado?.scope_label)
      .replace(/(\d)\.(\d)/g, '$1,$2').replace(/^barrio (.+)$/, (_, cual) => `sector ${lugar(cual)}`);
  }

  /**
   * Las ciudades de una lista desplegable: el valor que viaja y el nombre que se lee.
   *
   * `propias` son las que la cuenta ya eligió. Van aunque hoy no tengan inmuebles:
   * sin ella en la lista, la página enseñaría otra ciudad como si fuera la suya.
   */
  function opciones(valores, propias = []) {
    const porClave = new Map();
    for (const valor of [...valores, ...propias]) {
      const nombre = ciudad(valor);
      if (nombre && !porClave.has(clave(valor))) porClave.set(clave(valor), { valor, nombre });
    }
    return [...porClave.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /** Dos avisos parecidos se llevan esto sin que uno sea mejor negocio que el otro. */
  const CASI_IGUAL_PCT = 7;

  /** Cuánto se aparta del precio medio de su zona. Negativo es más barato. */
  function diferencia(porcentaje) {
    if (Math.abs(porcentaje) < CASI_IGUAL_PCT) return 'Casi igual al precio medio';
    return `${Math.abs(Math.round(porcentaje))}% por ${porcentaje < 0 ? 'debajo' : 'encima'}`;
  }

  global.RadarNombres = { ciudad, lugar, clave, tipo, tipos, enPlural, fuente, inmueble, ambito, opciones, diferencia };
})(globalThis);
