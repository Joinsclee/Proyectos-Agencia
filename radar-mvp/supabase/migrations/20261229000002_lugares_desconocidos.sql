-- Deja de leer catorce «lugares» de FincaRaíz que gastaban la carga y etiquetaban mal los avisos.
--
-- POR QUÉ. Salían de los remates y de los bancos, que escriben veredas, barrios y nombres con
-- faltas. Para doce de ellos el portal no conoce el nombre y contesta con los avisos de todo el
-- país: el 2026-12-29 había 12.900 avisos de media Colombia guardados como «vereda vanguardia».
-- «florida blanca» lleva al mismo listado que «floridablanca», que ya se lee, y «curumani» no
-- tiene avisos. Comprobados uno a uno en el portal ese día.
--
-- Se apagan y no se borran, para poder volver atrás. El lector ya se niega a leer un lugar que
-- el portal no conoce, así que uno nuevo no repite el daño: solo lo anota como error.

update public.radar_zonas_monitoreadas
   set is_active = false,
       notes = concat_ws(' · ', notes, 'apagada el 2026-12-29: el portal no la conoce o repite otra')
 where portal = 'fincaraiz' and is_active
   and city in (
     'carmen de viboral', 'conjunto cerrado camino verde montenegro', 'corregimiento nueva era tolu', 'currumani',
     'el barrio san jorge fuentedeoro', 'el sector rural las cuchillas del hato', 'florida blanca',
     'la vereda la canada la plata', 'la vereda la violeta sopo',
     'la via que conduce de covenas a tolu sector isla gallinazo', 'palermo vereda oriente',
     'vereda bajo jordan landazuri', 'vereda la florida belalcazar', 'vereda vanguardia');
