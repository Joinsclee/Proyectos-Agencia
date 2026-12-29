/**
 * Dónde va cada municipio de Colombia en el mapa de «Crea tu cuenta».
 *
 * Son los 1122 de la DIVIPOLA del Departamento Administrativo Nacional de Estadística - DANE (Colombia), con
 * su longitud y su latitud pasadas a un dibujo de 470 por 642. Varios se llaman igual y los avisos no dicen el
 * departamento: el primer punto de cada nombre es el del municipio más conocido.
 *
 * Licencia CC BY-SA 4.0, y esta adaptación se comparte con la misma.
 * https://creativecommons.org/licenses/by-sa/4.0/
 */
export const ANCHO = 470;
export const ALTO = 642;

/** `nombre x,y x,y;…`, sin tildes y en minúsculas. */
export const MUNICIPIOS = `
abejorral 140,256;abrego 225,169;abriaqui 116,224;acacias 204,325;acandi 70,152;acevedo 123,409;achi 174,150;agrado 127,391;agua de dios 169,310;
aguachica 210,160;aguada 213,242;aguadas 139,263;aguazul 250,280;agustin codazzi 224,94;aipe 148,354;alban 178,291 77,421;
albania 123,427 248,52 198,258;alcala 127,299;aldana 53,444;alejandria 151,234;algarrobo 193,88;algeciras 145,381;almaguer 86,405;almeida 219,288;
alpujarra 159,348;altamira 127,399;alto baudo 81,267;altos del rosario 189,142;alvarado 158,303;amaga 130,247;amalfi 154,214;ambalema 166,295;
anapoima 175,303;ancuya 61,429;andalucia 112,318;andes 123,261;angelopolis 129,244;angostura 144,215;anolaima 177,296;anori 151,207;anserma 127,278;
ansermanuevo 119,294;anza 124,237;anzoategui 153,301;apartado 95,176;apia 121,283;apulo 172,305;aquitania 238,267;aracataca 188,73;aranzazu 138,276;
aratoca 232,222;arauca 319,207;arauquita 293,209;arbelaez 179,314;arboleda 75,420;arboledas 241,186;arboletes 102,139;arcabuco 216,258;arenal 197,154;
argelia 151,259 71,391 114,297;ariguani 186,101;arjona 144,86;armenia 131,304 127,242;armero 161,285;arroyohondo 156,86;astrea 196,115;ataco 142,340;
atrato 94,266;ayapel 151,160;bagado 103,271;bahia solano 65,240;bajo baudo 66,288;balboa 72,400 120,289;baranoa 160,65;baraya 155,357;
barbacoas 37,414;barbosa 144,232 210,251;barichara 225,224;barranca de upia 235,303;barrancabermeja 201,208;barrancas 241,59;barranco de loba 191,136;
barrancominas 355,344;barranquilla 164,58;becerril 222,107;belalcazar 126,287;belen 236,249 80,417;belen de los andaquies 123,424;
belen de umbria 123,279;bello 135,236;belmira 131,225;beltran 167,294;berbeo 228,278;betania 119,258;beteitiva 240,252;betulia 119,244 222,214;
bituima 174,291;boavita 249,236;bochalema 247,187;bogota dc 191,300;bojaca 182,297;bojaya 85,227;bolivar 111,312 82,407 204,249;bosconia 199,96;
boyaca 219,269;briceno 136,206 198,260;bucaramanga 228,206;bucarasica 238,170;buenaventura 80,330;buenavista 128,311 197,267 138,163 158,122;
buenos aires 94,362;buesaco 74,425;bugalagrande 112,317;buritica 122,221;busbanza 238,255;cabrera 176,325 224,226;cabuyaro 241,314;cacahual 447,343;
caceres 143,188;cachipay 178,297;cachira 231,182;cacota 247,200;caicedo 119,233;caicedonia 125,312;caimito 152,142;cajamarca 140,308;cajibio 97,377;
cajica 194,290;calamar 160,86 246,403;calarca 132,305;caldas 132,245 200,265;caldono 100,371;california 235,197;calima 100,327;caloto 103,362;
campamento 145,211;campo de la cruz 161,81;campoalegre 144,375;campohermoso 229,285;canalete 109,142;canasgordas 117,220;candelaria 105,347 161,78;
cantagallo 198,196;caparrapi 176,273;capitanejo 245,228;caqueza 197,309;caracoli 166,233;caramanta 132,266;carcasi 247,224;carepa 94,181;
carmen de apicala 167,319;carmen de carupa 199,273;carmen del darien 81,204;carolina 146,221;cartagena de indias 138,81;cartagena del chaira 162,427;
cartago 121,296;caruru 298,439;casabianca 152,284;castilla la nueva 207,331;caucasia 149,173;cepita 234,220;cerete 126,138;cerinza 235,250;
cerrito 245,216;cerro de san antonio 162,83;certegui 95,272;chachagui 69,426;chaguani 172,289;chalan 145,113;chameza 238,278;chaparral 138,335;
charala 227,238;charta 234,199;chia 193,292;chigorodo 92,185;chima 133,128 219,235;chimichagua 202,124;chinacota 248,187;chinavita 219,280;
chinchina 133,287;chinu 141,130;chipaque 193,308;chipata 209,246;chiquinquira 202,263;chiquiza 216,262;chiriguana 210,120;chiscas 252,227;
chita 253,241;chitaga 246,205;chitaraque 216,247;chivata 222,265;chivolo 171,95;chivor 219,291;choachi 198,305;choconta 207,281;cicuco 170,123;
cienaga 186,57;cienaga de oro 133,138;cienega 222,271;cimitarra 197,236;circasia 132,301;cisneros 153,228;ciudad bolivar 118,254;clemencia 144,74;
cocorna 150,246;coello 161,314;cogua 196,284;colombia 164,349;colon 79,415 81,432;coloso 143,115;combita 221,262;concepcion 147,233 245,219;
concordia 122,247 163,86;condoto 94,283;confines 224,235;consaca 62,431;contadero 59,443;contratacion 215,237;convencion 220,154;copacabana 137,235;
coper 193,268;cordoba 163,111 60,445 130,310;corinto 108,356;coromoro 232,237;corozal 145,122;corrales 239,255;cota 191,294;cotorra 126,132;
covarachia 243,229;covenas 131,118;coyaima 149,333;cravo norte 340,237;cuaspud carlosama 52,445;cubara 267,210;cubarral 201,333;cucaita 216,266;
cucunuba 204,277;cucutilla 242,190;cuitiva 234,264;cumaral 214,314;cumaribo 356,308;cumbal 50,443;cumbitara 58,415;cunday 168,323;curillo 122,438;
curiti 230,225;curumani 212,126;dabeiba 108,210;dagua 92,338;dibulla 221,47;distraccion 237,61;dolores 161,342;donmatias 142,230;dosquebradas 131,293;
duitama 232,255;durania 246,183;ebejico 127,236;el aguila 117,290;el bagre 164,187;el banco 196,133;el cairo 110,296;el calvario 206,311;
el canton del san pablo 91,274;el carmen 216,152;el carmen de atrato 113,252;el carmen de bolivar 152,106;el carmen de chucuri 214,222;
el carmen de viboral 144,245;el castillo 203,341;el cerrito 107,337;el charco 38,383;el cocuy 254,233;el colegio 178,303;el copey 196,90;
el doncello 146,413;el dorado 201,335;el dovio 109,305;el encanto 225,544;el espino 252,230;el guacamayo 214,239;el guamo 158,94;
el litoral del san juan 66,315;el molino 236,71;el paso 205,108;el paujil 144,418;el penol 63,422;el penon 197,134 184,277 202,246;el pinon 163,80;
el playon 225,192;el reten 185,72;el retorno 247,389;el roble 149,130;el rosal 185,292;el rosario 67,411;el santuario 147,243;
el tablon de gomez 77,423;el tambo 87,384 65,424;el tarra 229,150;el zulia 248,174;elias 121,401;encino 229,243;enciso 245,223;entrerrios 137,227;
envigado 134,242;espinal 161,319;facatativa 182,294;falan 158,282;filadelfia 135,275;filandia 132,299;firavitoba 233,261;flandes 164,314;
florencia 133,416 77,413;floresta 236,254;florian 196,256;florida 110,351;floridablanca 229,207;fomeque 199,306;fonseca 239,62;fortul 280,218;
fosca 197,312;francisco pizarro 17,400;fredonia 131,251;fresno 155,281;frontino 113,219;fuente de oro 209,345;fundacion 188,76;funes 63,439;
funza 187,298;fuquene 203,271;fusagasuga 181,312;gachala 213,298;gachancipa 200,287;gachantiva 212,258;gacheta 209,294;galan 222,224;galapa 162,60;
galeras 155,128;gama 210,296;gamarra 205,160;gambita 220,250;gameza 241,256;garagoa 219,283;garzon 133,394;genova 126,317;gigante 136,387;
ginebra 108,335;giraldo 120,222;girardot 164,313;girardota 140,234;giron 227,207;gomez plata 148,222;gonzalez 219,157;gramalote 241,175;
granada 206,342 150,243 181,305;guaca 239,215;guacamayas 252,231;guacari 106,334;guachene 103,358;guacheta 207,272;guachucal 52,441;
guadalajara de buga 107,329;guadalupe 148,217 128,400 217,239;guaduas 172,284;guaitarilla 59,434;gualmatan 59,443;guamal 186,128 204,329;
guamo 158,324;guapi 46,379;guapota 221,237;guaranda 174,154;guarne 140,238;guasca 200,292;guatape 151,239;guataqui 165,305;guatavita 201,289;
guateque 215,286;guatica 126,275;guavata 206,250;guayabal de siquima 177,291;guayabetal 202,317;guayata 214,288;guepsa 211,247;
guican de la sierra 256,231;gutierrez 195,315;hacari 228,160;hatillo de loba 192,135;hato 221,228;hato corozal 280,242;hatonuevo 242,55;
heliconia 129,240;herran 253,191;herveo 150,284;hispania 122,256;hobo 140,379;honda 166,278;ibague 149,308;icononzo 175,318;iles 60,441;imues 61,437;
inirida 427,330;inza 116,380;ipiales 56,446;iquira 132,376;isnos 110,404;istmina 92,281;itagui 133,242;ituango 127,204;iza 234,263;jambalo 106,371;
jamundi 98,353;jardin 125,264;jenesano 219,272;jerico 127,256 249,243;jerusalen 168,303;jesus maria 203,253;jordan 229,220;juan de acosta 155,64;
junin 208,295;jurado 51,206;la apartada 144,170;la argentina 119,394;la belleza 196,254;la calera 196,297;la capilla 216,283;la ceja 140,247;
la celia 118,286;la chorrera 241,533;la cruz 81,416;la cumbre 97,338;la dorada 169,269;la esperanza 221,186;la estrella 132,243;la florida 65,428;
la gloria 202,148;la guadalupe 464,415;la jagua de ibirico 220,112;la jagua del pilar 230,76;la llanada 58,421;la macarena 203,394;la merced 136,271;
la mesa 177,301;la montanita 140,421;la palma 180,273;la paz 227,81 211,242;la pedrera 364,528;la pena 180,279;la pintada 133,258;la plata 123,386;
la playa 224,164;la primavera 332,268;la salina 259,243;la sierra 89,394;la tebaida 127,307;la tola 35,386;la union 143,249 75,416 146,139 115,304;
la uvita 250,236;la vega 182,287 89,401;la victoria 186,267 117,305 301,476;la virginia 123,291;labateca 252,199;labranzagrande 249,265;
landazuri 202,240;lebrija 225,206;leiva 69,404;lejanias 194,343;lenguazaque 206,275;lerida 160,292;leticia 350,638;libano 154,290;liborina 126,222;
linares 60,426;lloro 98,268;lopez de micay 71,369;lorica 125,125;los andes 60,421;los cordobas 105,138;los palmitos 146,119;los patios 252,178;
los santos 229,220;lourdes 239,174;luruaco 151,72;macanal 221,288;macaravita 249,229;maceo 165,227;macheta 210,284;madrid 185,297;magangue 166,124;
magui 35,410;mahates 149,87;maicao 262,43;majagual 171,151;malaga 243,222;malambo 165,63;mallama 47,434;manati 158,78;manaure 255,28;
manaure balcon del cesar 232,81;mani 261,294;manizales 138,284;manta 212,286;manzanares 151,277;mapiripan 266,367;margarita 184,128;
maria la baja 145,96;marinilla 144,242;maripi 195,266;marmato 134,268;marquetalia 155,275;marsella 128,289;marulanda 147,276;matanza 232,198;
medellin 134,239;medina 220,305;medio atrato 89,249;medio baudo 82,279;medio san juan 92,283;melgar 170,317;mercaderes 74,409;mesetas 193,348;
milan 137,428;miraflores 228,279 273,427;miranda 110,353;miriti - parana 310,512;mistrato 123,275;mitu 339,430;mocoa 93,434;mogotes 234,230;
molagavita 240,223;momil 131,125;mongua 241,258;mongui 239,259;moniquira 211,253;monitos 114,124;montebello 137,250;montecristo 177,161;
montelibano 141,173;montenegro 128,303;monteria 123,143;monterrey 237,291;morales 200,161 94,372;morelia 129,421;morichal 351,391;morroa 145,121;
mosquera 186,298 25,382;motavita 219,265;murillo 150,291;murindo 87,211;mutata 102,201;mutiscua 243,199;muzo 191,266;narino 163,310 150,263 67,428;
nataga 126,380;natagaima 153,339;nechi 165,168;necocli 88,155;neira 137,280;neiva 146,365;nemocon 200,284;nilo 171,313;nimaima 180,282;nobsa 235,257;
nocaima 180,284;norcasia 161,265;norosi 193,152;novita 95,288;nueva granada 180,103;nuevo belen de bajira 91,196;nuevo colon 216,273;nunchia 264,262;
nuqui 70,259;obando 119,303;ocamonte 228,235;ocana 219,162;oiba 222,238;oicata 221,264;olaya 126,224;olaya herrera 30,388;onzaga 240,235;
oporapa 119,400;orito 85,452;orocue 297,295;ortega 148,327;ospina 59,437;otanche 188,261;ovejas 148,114;pachavita 218,281;pacho 189,281;pacoa 309,477;
pacora 139,266;padilla 106,355;paez 231,283 120,377;paicol 127,384;pailitas 209,135;paime 189,272;paipa 229,257;pajarito 244,275;palermo 140,367;
palestina 133,286 113,412;palmar 222,228;palmar de varela 166,67;palmas del socorro 222,233;palmira 107,343;palmito 136,121;palocabildo 156,282;
pamplona 247,196;pamplonita 247,193;pana pana 386,406;pandi 176,318;panqueba 254,231;papunahua 319,405;paramo 227,232;paratebueno 225,310;
pasca 183,313;pasto 70,431;patia 81,397;pauna 196,262;paya 255,263;paz de ariporo 275,253;paz de rio 243,249;pedraza 160,88;pelaya 208,146;
penol 147,240;pensilvania 151,272;peque 122,209;pereira 129,294;pesca 231,265;piamonte 106,435;piedecuesta 231,210;piedras 161,304;
piendamo - tunia 98,377;pijao 130,312;pijino del carmen 177,121;pinchote 226,228;pinillos 177,137;piojo 153,67;pisba 253,259;pital 126,391;
pitalito 117,407;pivijay 171,78;planadas 132,355;planeta rica 134,156;plato 165,103;policarpa 63,415;polonuevo 162,66;ponedera 166,71;popayan 96,384;
pore 272,259;potosi 58,447;pradera 109,347;prado 159,334;providencia 57,430 31,23;pueblo bello 211,80;pueblo nuevo 137,153;pueblo rico 117,278;
pueblorrico 125,256;puebloviejo 184,58;puente nacional 207,253;puerres 61,444;puerto alegria 194,516;puerto arica 281,560;puerto asis 99,458;
puerto berrio 179,230;puerto boyaca 172,249;puerto caicedo 95,451;puerto carreno 444,241;puerto colombia 161,57 441,373;puerto concordia 242,377;
puerto escondido 109,134;puerto gaitan 268,313;puerto guzman 103,441;puerto leguizamo 165,485;puerto libertador 131,176;puerto lleras 219,353;
puerto lopez 235,321;puerto nare 173,241;puerto narino 334,622;puerto parra 193,224;puerto rico 151,405 225,365;puerto rondon 306,238;
puerto salgar 170,269;puerto santander 256,158 257,501;puerto tejada 102,354;puerto triunfo 170,253;puerto wilches 199,197;puli 168,299;
pupiales 56,444;purace 99,388;purificacion 159,330;purisima de la concepcion 129,125;quebradanegra 177,282;quetame 200,312;quibdo 94,261;
quimbaya 127,301;quinchia 129,274;quipama 188,267;quipile 174,296;ragonvalia 253,188;ramiriqui 220,271;raquira 209,266;recetor 242,278;
regidor 202,146;remedios 168,209;remolino 168,69;repelon 152,77;restrepo 211,315 98,332;retiro 138,246;ricaurte 165,314 42,431;rio de oro 218,161;
rio iro 100,279;rio quito 90,268;rio viejo 201,149;rioblanco 132,343;riofrio 107,319;riohacha 236,37;rionegro 142,243 227,200;riosucio 130,270 76,193;
risaralda 127,280;rivera 147,372;roberto payan 33,413;roldanillo 113,309;roncesvalles 134,324;rondon 225,273;rosas 90,391;rovira 147,316;
sabana de torres 214,195;sabanagrande 166,65;sabanalarga 160,71 125,216 232,292;sabanas de san angel 187,94;sabaneta 133,243;saboya 204,260;
sacama 262,245;sachica 212,264;sahagun 140,136;saladoblanco 117,401;salamina 138,271 165,77;salazar 240,181;saldana 156,327;salento 135,300;
salgar 119,250;samaca 215,268;samana 157,271;samaniego 58,427;sampues 142,127;san agustin 108,406;san alberto 218,181;san andres 21,47 239,217;
san andres de cuerquia 131,213;san andres de sotavento 137,128;san andres de tumaco 13,409;san antero 128,119;san antonio 138,328;
san antonio del tequendama 181,301;san benito 214,244;san benito abad 155,136;san bernardo 179,318 78,420;san bernardo del viento 120,120;
san calixto 225,157;san carlos 157,241 130,141;san carlos de guaroa 224,336;san cayetano 194,274 247,177;san cristobal 154,81;san diego 226,83;
san eduardo 230,278;san estanislao 151,80;san felipe 460,405;san fernando 183,126;san francisco 184,288 153,250 85,433;san gil 228,227;
san jacinto 152,102;san jacinto del cauca 167,162;san jeronimo 129,231;san joaquin 238,232;san jose 126,283;san jose de cucuta 252,176;
san jose de la montana 131,216;san jose de miranda 243,223;san jose de pare 212,248;san jose de toluviejo 140,116;san jose de ure 136,180;
san jose del fragua 119,427;san jose del guaviare 247,380;san jose del palmar 110,291;san juan de arama 200,349;san juan de betulia 147,123;
san juan de rioseco 171,292;san juan de uraba 98,143;san juan del cesar 233,66;san juan nepomuceno 154,97;san juanito 207,307;san lorenzo 72,420;
san luis 153,320 157,247;san luis de gaceno 227,293;san luis de palenque 282,270;san luis de since 151,124;san marcos 152,147;
san martin 207,336 214,172;san martin de loba 193,136;san mateo 250,233;san miguel 247,226 84,465;san miguel de sema 206,267;san onofre 137,106;
san pablo 198,192 80,414;san pablo de borbur 192,262;san pedro 154,119 110,325;san pedro de cartago 76,418;san pedro de los milagros 135,231;
san pedro de uraba 104,161;san pelayo 125,135;san rafael 156,237;san roque 156,230;san sebastian 89,407;san sebastian de buenavista 181,125;
san sebastian de mariquita 161,279;san vicente de chucuri 217,215;san vicente del caguan 166,397;san vicente ferrer 144,238;san zenon 176,124;
sandona 62,429;santa ana 173,121;santa barbara 135,253 43,384 237,211;santa barbara de pinto 168,117;santa catalina 146,72;
santa cruz de mompox 179,124;santa fe de antioquia 125,227;santa helena del opon 210,235;santa isabel 153,298;santa lucia 158,83;
santa maria 223,292 134,365;santa marta 187,49;santa rosa 143,79 97,413;santa rosa de cabal 133,291;santa rosa de osos 139,224;
santa rosa de viterbo 234,253;santa rosa del sur 193,173;santa rosalia 315,281;santa sofia 210,259;santacruz 54,431;santana 215,246;
santander de quilichao 100,362;santiago 244,177 80,434;santiago de cali 99,347;santiago de tolu 134,114;santo domingo 150,230;santo tomas 166,67;
santuario 120,284;sapuyes 57,438;saravena 276,212;sardinata 241,169;sasaima 178,288;sativanorte 244,243;sativasur 244,245;segovia 168,207;
sesquile 203,285;sevilla 121,314;siachoque 224,267;sibate 185,306;sibundoy 83,432;silos 242,202;silvania 179,310;silvia 104,378;simacota 220,231;
simijaca 201,267;simiti 197,174;sincelejo 142,122;sipi 94,300;sitionuevo 167,66;soacha 187,303;soata 245,236;socha 245,248;socorro 223,231;
socota 247,247;sogamoso 236,259;solano 147,451;soledad 165,61;solita 133,444;somondoco 217,287;sonson 145,259;sopetran 128,229;soplaviento 151,81;
sopo 197,290;sora 216,265;soraca 220,267;sotaquira 224,257;sotara - paispamba 95,392;suaita 216,245;suan 161,83;suarez 92,365 163,323;suaza 126,402;
subachoque 188,289;sucre 83,400 203,251 167,141;suesca 203,283;supata 186,284;supia 132,270;surata 234,196;susa 202,269;susacon 245,240;
sutamarchan 209,263;sutatausa 200,277;sutatenza 216,286;tabio 191,290;tado 97,276;talaigua nuevo 173,122;tamalameque 202,139;tamara 265,255;
tame 281,231;tamesis 129,261;taminango 70,418;tangua 65,436;taraira 362,499;tarapaca 358,588;taraza 141,188;tarqui 125,397;tarso 125,254;
tasco 241,252;tauramena 243,286;tausa 199,279;tello 151,360;tena 180,300;tenerife 162,99;tenjo 189,291;tenza 217,284;teorama 222,155;teruel 135,373;
tesalia 129,383;tibacuy 178,311;tibana 218,274;tibasosa 233,258;tibirita 214,285;tibu 243,148;tierralta 116,165;timana 121,402;timbio 92,388;
timbiqui 55,372;tinjaca 208,264;tipacoque 245,232;tiquisio 185,151;titiribi 126,246;toca 226,265;tocaima 171,307;tocancipa 198,288;togui 213,251;
toledo 130,210 253,198;tona 234,202;topaga 239,257;topaipi 183,274;toribio 108,365;toro 116,302;tota 234,265;totoro 103,382;trinidad 284,271;
trujillo 106,317;tubara 157,62;tuchin 135,127;tulua 111,322;tunja 220,266;tunungua 197,259;tuquerres 57,436;turbaco 140,82;turbana 140,85;
turbo 91,169;turmeque 214,274;tuta 224,260;tutaza 239,247;ubala 213,296;ubaque 197,306;ulloa 128,298;umbita 216,278;une 194,309;unguia 77,170;
union panamericana 94,276;uramita 112,214;uribe 181,354;uribia 261,30;urrao 113,236;urumita 233,74;usiacuri 158,67;utica 176,279;valdivia 140,204;
valencia 113,162;valle de san jose 228,231;valle de san juan 152,317;valle del guamuez 84,461;valledupar 223,78;valparaiso 133,263 130,432;
vegachi 164,219;velez 207,248;venadillo 159,297;venecia 177,321 129,250;ventaquemada 213,272;vergara 182,282;versalles 111,303;vetas 238,198;
viani 173,291;victoria 160,274;vigia del fuerte 84,226;vijes 102,336;villa caro 234,175;villa de leyva 213,262;villa de san diego de ubate 202,275;
villa del rosario 253,178;villa rica 101,356;villagarzon 95,438;villagomez 187,276;villahermosa 152,285;villamaria 137,285;
villanueva 236,301 146,79 234,72 226,223;villapinzon 210,278;villarrica 172,327;villavicencio 209,320;villavieja 148,355;villeta 177,286;
viota 175,308;viracacha 222,270;vistahermosa 204,358;viterbo 123,284;yacopi 182,269;yacuanquer 65,435;yaguara 137,376;yali 163,223;yarumal 141,212;
yavarate 378,454;yolombo 156,226;yondo 198,210;yopal 256,274;yotoco 104,330;yumbo 99,342;zambrano 164,105;zapatoca 223,217;zapayan 167,89;
zaragoza 162,191;zarzal 116,310;zetaquira 227,276;zipacon 180,296;zipaquira 195,286;zona bananera 190,66;
`;

/** Como los escriben los portales y los bancos, y el nombre oficial. */
export const TAMBIEN_LLAMADOS: Readonly<Record<string, string>> = {
  'bogota': 'bogota dc',
  'buga': 'guadalajara de buga',
  'cali': 'santiago de cali',
  'carmen de viboral': 'el carmen de viboral',
  'cartagena': 'cartagena de indias',
  'chinauta': 'fusagasuga',
  'cucuta': 'san jose de cucuta',
  'currumani': 'curumani',
  'el espinal': 'espinal',
  'el retiro': 'retiro',
  'florida blanca': 'floridablanca',
  'mariquita': 'san sebastian de mariquita',
  'mompox': 'santa cruz de mompox',
  'palermo vereda oriente': 'palermo',
  'pitalito (huila)': 'pitalito',
  'san andres isla': 'san andres',
  'tolu': 'santiago de tolu',
  'vereda vanguardia': 'villavicencio',
  'villa nueva': 'villanueva',
};
