// Lee const ITEMS de ../sala-de-maquinas-fuente.html (la única fuente de datos) y lo escribe como JSON.
import { readFileSync } from 'node:fs';
const texto = readFileSync(new URL('../sala-de-maquinas-fuente.html', import.meta.url), 'utf8');
const inicio = texto.indexOf('[', texto.indexOf('const ITEMS'));
const fin = texto.indexOf('\n];', inicio) + 2;
process.stdout.write(JSON.stringify((0, eval)(`(${texto.slice(inicio, fin)})`)));
