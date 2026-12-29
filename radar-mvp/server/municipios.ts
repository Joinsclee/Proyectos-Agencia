/**
 * Dónde queda cada municipio de Colombia.
 *
 * Son los 1122 de la DIVIPOLA del Departamento Administrativo Nacional de Estadística - DANE (Colombia), con
 * su latitud y su longitud. Varios se llaman igual: el primer punto de cada nombre es el del municipio más
 * conocido, para los avisos que no dicen el departamento.
 *
 * Licencia CC BY-SA 4.0, y esta adaptación se comparte con la misma.
 * https://creativecommons.org/licenses/by-sa/4.0/
 */

/** `nombre latitud,longitud latitud,longitud;…`, sin tildes y en minúsculas. */
export const MUNICIPIOS = `
abejorral 5.789,-75.429;abrego 8.082,-73.222;abriaqui 6.632,-76.064;acacias 3.990,-73.766;acandi 8.512,-77.280;acevedo 1.805,-75.889;
achi 8.570,-74.558;agrado 2.260,-75.772;agua de dios 4.375,-74.669;aguachica 8.307,-73.614;aguada 6.162,-73.523;aguadas 5.610,-75.455;
aguazul 5.173,-72.547;agustin codazzi 10.040,-73.238;aipe 3.224,-75.239;alban 4.878,-74.438 1.475,-77.081;
albania 1.329,-75.878 11.152,-72.612 5.759,-73.913;alcala 4.675,-75.780;aldana 0.882,-77.701;alejandria 6.376,-75.141;algarrobo 10.188,-74.061;
algeciras 2.522,-75.315;almaguer 1.913,-76.856;almeida 4.971,-73.379;alpujarra 3.392,-74.933;altamira 2.064,-75.788;alto baudo 5.516,-76.974;
altos del rosario 8.792,-74.165;alvarado 4.567,-74.953;amaga 6.039,-75.702;amalfi 6.910,-75.078;ambalema 4.783,-74.764;anapoima 4.563,-74.529;
ancuya 1.263,-77.515;andalucia 4.172,-76.168;andes 5.657,-75.879;angelopolis 6.110,-75.711;angostura 6.885,-75.335;anolaima 4.762,-74.464;
anori 7.075,-75.148;anserma 5.236,-75.784;ansermanuevo 4.795,-75.992;anza 6.303,-75.854;anzoategui 4.632,-75.094;apartado 7.883,-76.625;
apia 5.107,-75.942;apulo 4.520,-74.594;aquitania 5.519,-72.884;aracataca 10.590,-74.187;aranzazu 5.271,-75.491;aratoca 6.694,-73.018;
arauca 7.073,-70.747;arauquita 7.027,-71.427;arbelaez 4.273,-74.415;arboleda 1.503,-77.135;arboledas 7.643,-72.799;arboletes 8.849,-76.427;
arcabuco 5.756,-73.438;arenal 8.459,-73.941;argelia 5.731,-75.141 2.257,-77.249 4.727,-76.120;ariguani 9.847,-74.237;arjona 10.257,-75.344;
armenia 4.536,-75.681 6.156,-75.787;armero 5.031,-74.884;arroyohondo 10.250,-75.019;astrea 9.498,-73.976;ataco 3.591,-75.383;atrato 5.531,-76.636;
ayapel 8.314,-75.146;bagado 5.410,-76.416;bahia solano 6.223,-77.401;bajo baudo 4.955,-77.366;balboa 2.041,-77.216 4.949,-75.959;
baranoa 10.794,-74.916;baraya 3.152,-75.055;barbacoas 1.672,-78.138;barbosa 6.439,-75.332 5.933,-73.616;barichara 6.634,-73.223;
barranca de upia 4.566,-72.961;barrancabermeja 7.065,-73.849;barrancas 10.959,-72.794;barranco de loba 8.948,-74.104;barrancominas 3.494,-69.814;
barranquilla 10.978,-74.816;becerril 9.704,-73.279;belalcazar 4.994,-75.812;belen 5.989,-72.912 1.596,-77.016;belen de los andaquies 1.416,-75.872;
belen de umbria 5.201,-75.868;bello 6.334,-75.555;belmira 6.606,-75.668;beltran 4.803,-74.742;berbeo 5.227,-73.127;betania 5.746,-75.977;
beteitiva 5.910,-72.809;betulia 6.115,-75.984 6.900,-73.284;bituima 4.872,-74.540;boavita 6.331,-72.585;bochalema 7.612,-72.647;
bogota dc 4.649,-74.107;bojaca 4.737,-74.345;bojaya 6.560,-76.887;bolivar 4.338,-76.184 1.838,-76.966 5.989,-73.771;bosconia 9.975,-73.889;
boyaca 5.455,-73.362;briceno 7.113,-75.550 5.691,-73.923;bucaramanga 7.116,-73.133;bucarasica 8.041,-72.868;buenaventura 3.876,-77.011;
buenavista 4.360,-75.740 5.513,-73.942 8.221,-75.481 9.320,-74.973;buenos aires 3.015,-76.642;buesaco 1.381,-77.156;bugalagrande 4.208,-76.157;
buritica 6.721,-75.907;busbanza 5.831,-72.884;cabrera 3.985,-74.485 6.592,-73.246;cabuyaro 4.287,-72.792;cacahual 3.526,-67.413;caceres 7.578,-75.352;
cachipay 4.731,-74.436;cachira 7.741,-73.049;cacota 7.269,-72.642;caicedo 6.406,-75.983;caicedonia 4.335,-75.831;caimito 8.789,-75.117;
cajamarca 4.439,-75.432;cajibio 2.623,-76.571;cajica 4.920,-74.023;calamar 10.250,-74.916 1.961,-72.655;calarca 4.521,-75.646;
caldas 6.091,-75.634 5.555,-73.866;caldono 2.798,-76.484;california 7.348,-72.946;calima 3.934,-76.484;caloto 3.035,-76.409;campamento 6.980,-75.298;
campo de la cruz 10.378,-74.881;campoalegre 2.687,-75.326;campohermoso 5.032,-73.104;canalete 8.787,-76.241;canasgordas 6.754,-76.028;
candelaria 3.408,-76.347 10.462,-74.880;cantagallo 7.379,-73.915;caparrapi 5.348,-74.491;capitanejo 6.527,-72.695;caqueza 4.404,-73.946;
caracoli 6.410,-74.757;caramanta 5.549,-75.644;carcasi 6.629,-72.627;carepa 7.755,-76.653;carmen de apicala 4.152,-74.718;
carmen de carupa 5.349,-73.901;carmen del darien 7.158,-76.971;carolina 6.726,-75.283;cartagena de indias 10.385,-75.496;
cartagena del chaira 1.332,-74.848;cartago 4.742,-75.924;caruru 1.016,-71.302;casabianca 5.078,-75.121;castilla la nueva 3.830,-73.687;
caucasia 7.977,-75.198;cepita 6.754,-72.974;cerete 8.889,-75.796;cerinza 5.956,-72.948;cerrito 6.840,-72.695;cerro de san antonio 10.326,-74.868;
certegui 5.371,-76.608;chachagui 1.361,-77.282;chaguani 4.949,-74.593;chalan 9.545,-75.313;chameza 5.215,-72.870;chaparral 3.723,-75.481;
charala 6.284,-73.147;charta 7.281,-72.969;chia 4.867,-74.050;chigorodo 7.666,-76.682;chima 9.150,-75.627 6.344,-73.374;chimichagua 9.259,-73.813;
chinacota 7.603,-72.601;chinavita 5.167,-73.368;chinchina 4.985,-75.608;chinu 9.105,-75.400;chipaque 4.443,-74.045;chipata 6.063,-73.637;
chiquinquira 5.614,-73.819;chiquiza 5.640,-73.449;chiriguana 9.361,-73.600;chiscas 6.553,-72.501;chita 6.187,-72.472;chitaga 7.138,-72.665;
chitaraque 6.027,-73.447;chivata 5.559,-73.283;chivolo 10.027,-74.622;chivor 4.888,-73.368;choachi 4.527,-73.923;choconta 5.145,-73.684;
cicuco 9.274,-74.646;cienaga 11.007,-74.241;cienaga de oro 8.876,-75.621;cienega 5.409,-73.296;cimitarra 6.321,-73.953;circasia 4.618,-75.637;
cisneros 6.538,-75.087;ciudad bolivar 5.850,-76.022;clemencia 10.567,-75.328;cocorna 6.058,-75.185;coello 4.287,-74.898;cogua 5.062,-73.978;
colombia 3.377,-74.803;colon 1.644,-77.020 1.190,-76.973;coloso 9.494,-75.353;combita 5.635,-73.324;concepcion 6.394,-75.258 6.769,-72.695;
concordia 6.046,-75.908 10.257,-74.833;condoto 5.091,-76.651;confines 6.357,-73.241;consaca 1.208,-77.466;contadero 0.910,-77.549;
contratacion 6.291,-73.474;convencion 8.470,-73.337;copacabana 6.349,-75.509;coper 5.475,-74.046;cordoba 9.587,-74.827 0.855,-77.518 4.392,-75.688;
corinto 3.174,-76.262;coromoro 6.295,-73.041;corozal 9.319,-75.293;corrales 5.828,-72.845;cota 4.813,-74.103;cotorra 9.037,-75.799;
covarachia 6.500,-72.739;covenas 9.403,-75.680;coyaima 3.798,-75.194;cravo norte 6.304,-70.204;cuaspud carlosama 0.863,-77.729;cubara 6.997,-72.108;
cubarral 3.794,-73.838;cucaita 5.544,-73.454;cucunuba 5.250,-73.766;cucutilla 7.540,-72.773;cuitiva 5.580,-72.966;cumaral 4.270,-73.487;
cumaribo 4.446,-69.796;cumbal 0.906,-77.793;cumbitara 1.647,-77.579;cunday 4.059,-74.692;curillo 1.033,-75.919;curiti 6.605,-73.069;
curumani 9.202,-73.541;dabeiba 6.998,-76.262;dagua 3.657,-76.689;dibulla 11.272,-73.308;distraccion 10.898,-72.887;dolores 3.539,-74.897;
donmatias 6.486,-75.393;dosquebradas 4.833,-75.675;duitama 5.823,-73.031;durania 7.715,-72.658;ebejico 6.326,-75.766;el aguila 4.906,-76.043;
el bagre 7.598,-74.799;el banco 9.009,-73.974;el cairo 4.761,-76.222;el calvario 4.353,-73.713;el canton del san pablo 5.335,-76.727;
el carmen 8.511,-73.447;el carmen de atrato 5.900,-76.142;el carmen de bolivar 9.719,-75.121;el carmen de chucuri 6.700,-73.511;
el carmen de viboral 6.083,-75.334;el castillo 3.564,-73.794;el cerrito 3.684,-76.312;el charco 2.480,-78.110;el cocuy 6.408,-72.445;
el colegio 4.578,-74.442;el copey 10.150,-73.963;el doncello 1.680,-75.284;el dorado 3.740,-73.835;el dovio 4.510,-76.237;el encanto -1.748,-73.207;
el espino 6.483,-72.497;el guacamayo 6.245,-73.497;el guamo 10.031,-74.976;el litoral del san juan 4.260,-77.364;el molino 10.654,-72.927;
el paso 9.668,-73.742;el paujil 1.570,-75.326;el penol 1.454,-77.439;el penon 8.988,-73.949 5.249,-74.290 6.055,-73.816;el pinon 10.403,-74.823;
el playon 7.471,-73.203;el reten 10.610,-74.268;el retorno 2.330,-72.627;el roble 9.101,-75.198;el rosal 4.851,-74.263;el rosario 1.745,-77.334;
el santuario 6.137,-75.265;el tablon de gomez 1.427,-77.097;el tambo 2.451,-76.811 1.408,-77.391;el tarra 8.574,-73.096;el zulia 7.939,-72.605;
elias 2.013,-75.938;encino 6.137,-73.099;enciso 6.668,-72.700;entrerrios 6.566,-75.518;envigado 6.167,-75.582;espinal 4.151,-74.885;
facatativa 4.813,-74.350;falan 5.123,-74.953;filadelfia 5.297,-75.562;filandia 4.674,-75.658;firavitoba 5.669,-72.993;flandes 4.276,-74.819;
florencia 1.618,-75.610 1.683,-77.073;floresta 5.860,-72.918;florian 5.805,-73.971;florida 3.324,-76.234;floridablanca 7.072,-73.099;
fomeque 4.485,-73.893;fonseca 10.887,-72.846;fortul 6.797,-71.769;fosca 4.339,-73.939;francisco pizarro 2.041,-78.658;fredonia 5.928,-75.675;
fresno 5.154,-75.036;frontino 6.776,-76.131;fuente de oro 3.463,-73.618;fundacion 10.514,-74.191;funes 1.001,-77.449;funza 4.710,-74.202;
fuquene 5.404,-73.796;fusagasuga 4.337,-74.375;gachala 4.694,-73.520;gachancipa 4.991,-73.873;gachantiva 5.752,-73.549;gacheta 4.816,-73.636;
galan 6.638,-73.288;galapa 10.919,-74.870;galeras 9.160,-75.050;gama 4.763,-73.611;gamarra 8.325,-73.738;gambita 5.946,-73.344;gameza 5.802,-72.806;
garagoa 5.083,-73.364;garzon 2.196,-75.627;genova 4.207,-75.790;gigante 2.384,-75.548;ginebra 3.724,-76.268;giraldo 6.681,-75.952;
girardot 4.313,-74.798;girardota 6.379,-75.444;giron 7.070,-73.167;gomez plata 6.683,-75.220;gonzalez 8.390,-73.380;gramalote 7.917,-72.787;
granada 3.547,-73.706 6.143,-75.184 4.520,-74.351;guaca 6.877,-72.856;guacamayas 6.460,-72.501;guacari 3.762,-76.331;guachene 3.134,-76.392;
guacheta 5.383,-73.687;guachucal 0.960,-77.732;guadalajara de buga 3.901,-76.299;guadalupe 6.815,-75.240 2.024,-75.757 6.246,-73.419;
guaduas 5.072,-74.603;guaitarilla 1.130,-77.550;gualmatan 0.920,-77.569;guamal 9.144,-74.224 3.880,-73.769;guamo 4.031,-74.968;guapi 2.571,-77.888;
guapota 6.309,-73.321;guaranda 8.469,-74.538;guarne 6.278,-75.442;guasca 4.867,-73.877;guatape 6.232,-75.160;guataqui 4.518,-74.790;
guatavita 4.935,-73.833;guateque 5.007,-73.471;guatica 5.315,-75.799;guavata 5.954,-73.701;guayabal de siquima 4.878,-74.467;guayabetal 4.215,-73.815;
guayata 4.967,-73.490;guepsa 6.025,-73.575;guican de la sierra 6.463,-72.412;gutierrez 4.255,-74.003;hacari 8.322,-73.146;
hatillo de loba 8.956,-74.078;hato 6.544,-73.308;hato corozal 6.154,-71.764;hatonuevo 11.069,-72.759;heliconia 6.207,-75.734;herran 7.507,-72.484;
herveo 5.080,-75.177;hispania 5.799,-75.907;hobo 2.581,-75.448;honda 5.212,-74.757;ibague 4.432,-75.194;icononzo 4.176,-74.532;iles 0.970,-77.521;
imues 1.055,-77.496;inirida 3.867,-67.919;inza 2.549,-76.064;ipiales 0.828,-77.646;iquira 2.649,-75.634;isnos 1.929,-76.218;istmina 5.154,-76.685;
itagui 6.175,-75.612;ituango 7.172,-75.765;iza 5.612,-72.980;jambalo 2.778,-76.324;jamundi 3.259,-76.538;jardin 5.598,-75.819;jenesano 5.386,-73.364;
jerico 5.790,-75.785 6.146,-72.571;jerusalen 4.562,-74.695;jesus maria 5.876,-73.783;jordan 6.733,-73.096;juan de acosta 10.833,-75.041;
junin 4.791,-73.663;jurado 7.104,-77.763;la apartada 8.050,-75.336;la argentina 2.198,-75.980;la belleza 5.859,-73.965;la calera 4.721,-73.968;
la capilla 5.096,-73.444;la ceja 6.028,-75.429;la celia 5.003,-76.003;la chorrera -1.443,-72.792;la cruz 1.601,-76.971;la cumbre 3.649,-76.568;
la dorada 5.461,-74.669;la esperanza 7.640,-73.328;la estrella 6.145,-75.638;la florida 1.298,-77.403;la gloria 8.619,-73.803;
la guadalupe 1.632,-66.964;la jagua de ibirico 9.564,-73.334;la jagua del pilar 10.512,-73.073;la llanada 1.473,-77.581;la macarena 2.177,-73.787;
la merced 5.396,-75.546;la mesa 4.631,-74.462;la montanita 1.479,-75.436;la palma 5.359,-74.391;la paz 10.388,-73.171 6.179,-73.590;
la pedrera -1.320,-69.585;la pena 5.199,-74.394;la pintada 5.744,-75.608;la plata 2.389,-75.891;la playa 8.211,-73.240;la primavera 5.486,-70.411;
la salina 6.128,-72.335;la sierra 2.179,-76.763;la tebaida 4.454,-75.787;la tola 2.399,-78.190;
la union 5.974,-75.361 1.600,-77.131 8.854,-75.276 4.534,-76.100;la uvita 6.316,-72.560;la vega 4.998,-74.337 2.002,-76.779;
la victoria 5.524,-74.234 4.524,-76.037 0.055,-71.223;la virginia 4.897,-75.880;labateca 7.298,-72.496;labranzagrande 5.563,-72.578;
landazuri 6.219,-73.811;lebrija 7.113,-73.220;leiva 1.934,-77.306;lejanias 3.525,-74.024;lenguazaque 5.306,-73.712;lerida 4.862,-74.911;
leticia -4.199,-69.942;libano 4.920,-75.062;liborina 6.677,-75.813;linares 1.351,-77.524;lloro 5.498,-76.545;lopez de micay 2.847,-77.248;
lorica 9.241,-75.816;los andes 1.495,-77.521;los cordobas 8.892,-76.355;los palmitos 9.380,-75.269;los patios 7.833,-72.506;los santos 6.755,-73.103;
lourdes 7.946,-72.832;luruaco 10.610,-75.142;macanal 4.972,-73.320;macaravita 6.507,-72.593;maceo 6.552,-74.787;macheta 5.080,-73.608;
madrid 4.733,-74.266;magangue 9.264,-74.767;magui 1.766,-78.183;mahates 10.233,-75.192;maicao 11.379,-72.243;majagual 8.541,-74.628;
malaga 6.703,-72.732;malambo 10.857,-74.777;mallama 1.141,-77.865;manati 10.449,-74.957;manaure 11.774,-72.439;
manaure balcon del cesar 10.391,-73.029;mani 4.817,-72.281;manizales 5.058,-75.491;manta 5.009,-73.540;manzanares 5.256,-75.153;
mapiripan 2.897,-72.136;margarita 9.158,-74.285;maria la baja 9.982,-75.301;marinilla 6.174,-75.339;maripi 5.550,-74.004;marmato 5.474,-75.600;
marquetalia 5.298,-75.053;marsella 4.936,-75.739;marulanda 5.284,-75.260;matanza 7.323,-73.016;medellin 6.247,-75.582;medina 4.506,-73.348;
medio atrato 5.995,-76.783;medio baudo 5.192,-76.951;medio san juan 5.098,-76.694;melgar 4.204,-74.641;mercaderes 1.789,-77.164;mesetas 3.383,-74.044;
milan 1.290,-75.507;miraflores 5.197,-73.146 1.338,-71.950;miranda 3.255,-76.229;miriti - parana -0.889,-70.989;mistrato 5.297,-75.883;
mitu 1.253,-70.233;mocoa 1.151,-76.654;mogotes 6.475,-72.970;molagavita 6.674,-72.809;momil 9.241,-75.678;mongua 5.754,-72.798;mongui 5.723,-72.849;
moniquira 5.876,-73.573;monitos 9.245,-76.129;montebello 5.946,-75.523;montecristo 8.297,-74.471;montelibano 7.974,-75.417;montenegro 4.565,-75.750;
monteria 8.760,-75.873;monterrey 4.877,-72.894;morales 8.277,-73.868 2.755,-76.629;morelia 1.487,-75.724;morichal 2.265,-69.919;morroa 9.331,-75.306;
mosquera 4.707,-74.221 2.507,-78.453;motavita 5.578,-73.368;murillo 4.874,-75.171;murindo 6.978,-76.817;mutata 7.243,-76.436;mutiscua 7.300,-72.747;
muzo 5.533,-74.103;narino 4.400,-74.825 5.611,-75.176 1.289,-77.358;nataga 2.545,-75.809;natagaima 3.624,-75.093;nechi 8.094,-74.776;
necocli 8.435,-76.787;neira 5.167,-75.520;neiva 2.935,-75.277;nemocon 5.069,-73.878;nilo 4.306,-74.620;nimaima 5.126,-74.386;nobsa 5.768,-72.937;
nocaima 5.069,-74.379;norcasia 5.575,-74.890;norosi 8.526,-74.038;novita 4.956,-76.609;nueva granada 9.802,-74.392;
nuevo belen de bajira 7.372,-76.717;nuevo colon 5.355,-73.457;nunchia 5.636,-72.195;nuqui 5.710,-77.266;obando 4.576,-75.975;ocamonte 6.340,-73.123;
ocana 8.249,-73.356;oiba 6.265,-73.300;oicata 5.595,-73.308;olaya 6.626,-75.812;olaya herrera 2.347,-78.326;onzaga 6.344,-72.817;
oporapa 2.025,-75.995;orito 0.664,-76.873;orocue 4.790,-71.339;ortega 3.935,-75.223;ospina 1.058,-77.566;otanche 5.658,-74.181;ovejas 9.527,-75.229;
pachavita 5.140,-73.397;pacho 5.137,-74.156;pacoa 0.021,-71.004;pacora 5.527,-75.460;padilla 3.221,-76.313;paez 5.097,-73.053 2.646,-75.971;
paicol 2.450,-75.773;pailitas 8.959,-73.626;paime 5.370,-74.152;paipa 5.780,-73.118;pajarito 5.294,-72.703;palermo 2.890,-75.435;
palestina 5.018,-75.625 1.724,-76.133;palmar 6.538,-73.291;palmar de varela 10.739,-74.755;palmas del socorro 6.406,-73.288;palmira 3.532,-76.299;
palmito 9.333,-75.541;palocabildo 5.121,-75.022;pamplona 7.373,-72.648;pamplonita 7.437,-72.639;pana pana 1.866,-69.010;pandi 4.190,-74.487;
panqueba 6.443,-72.459;papunahua 1.908,-70.761;paramo 6.417,-73.170;paratebueno 4.375,-73.213;pasca 4.309,-74.302;pasto 1.212,-77.279;
patia 2.116,-76.981;pauna 5.656,-73.978;paya 5.626,-72.424;paz de ariporo 5.880,-71.890;paz de rio 5.988,-72.749;pedraza 10.188,-74.915;
pelaya 8.689,-73.667;penol 6.219,-75.243;pensilvania 5.383,-75.160;peque 7.021,-75.910;pereira 4.805,-75.720;pesca 5.559,-73.051;
piamonte 1.118,-76.328;piedecuesta 6.997,-73.055;piedras 4.544,-74.878;piendamo - tunia 2.642,-76.529;pijao 4.335,-75.703;
pijino del carmen 9.332,-74.459;pinchote 6.532,-73.174;pinillos 8.915,-74.462;piojo 10.749,-75.108;pisba 5.721,-72.486;pital 2.267,-75.805;
pitalito 1.853,-76.049;pivijay 10.461,-74.613;planadas 3.198,-75.644;planeta rica 8.408,-75.583;plato 9.797,-74.785;policarpa 1.627,-77.459;
polonuevo 10.777,-74.853;ponedera 10.642,-74.754;popayan 2.460,-76.599;pore 5.728,-71.993;potosi 0.807,-77.573;pradera 3.420,-76.242;
prado 3.751,-74.927;providencia 1.238,-77.597 13.373,-81.368;pueblo bello 10.417,-73.586;pueblo nuevo 8.504,-75.508;pueblo rico 5.222,-76.031;
pueblorrico 5.792,-75.840;puebloviejo 10.995,-74.283;puente nacional 5.878,-73.678;puerres 0.885,-77.504;puerto alegria -1.006,-74.014;
puerto arica -2.147,-71.752;puerto asis 0.506,-76.497;puerto berrio 6.487,-74.410;puerto boyaca 5.977,-74.588;puerto caicedo 0.688,-76.606;
puerto carreno 6.187,-67.487;puerto colombia 11.015,-74.889 2.726,-67.567;puerto concordia 2.624,-72.760;puerto escondido 9.005,-76.260;
puerto gaitan 4.315,-72.088;puerto guzman 0.963,-76.408;puerto leguizamo -0.192,-74.782;puerto libertador 7.889,-75.672;puerto lleras 3.272,-73.374;
puerto lopez 4.093,-72.957;puerto nare 6.186,-74.583;puerto narino -3.780,-70.365;puerto parra 6.651,-74.056;puerto rico 1.909,-75.158 2.940,-73.206;
puerto rondon 6.281,-71.103;puerto salgar 5.465,-74.654;puerto santander 8.360,-72.411 -0.621,-72.384;puerto tejada 3.233,-76.418;
puerto triunfo 5.871,-74.641;puerto wilches 7.344,-73.900;puli 4.682,-74.714;pupiales 0.870,-77.636;purace 2.342,-76.497;purificacion 3.857,-74.936;
purisima de la concepcion 9.239,-75.725;quebradanegra 5.118,-74.480;quetame 4.330,-73.863;quibdo 5.682,-76.638;quimbaya 4.624,-75.765;
quinchia 5.340,-75.730;quipama 5.521,-74.180;quipile 4.745,-74.534;ragonvalia 7.578,-72.477;ramiriqui 5.400,-73.335;raquira 5.539,-73.633;
recetor 5.229,-72.761;regidor 8.666,-73.822;remedios 7.029,-74.698;remolino 10.702,-74.716;repelon 10.493,-75.126;
restrepo 4.260,-73.565 3.821,-76.523;retiro 6.062,-75.501;ricaurte 4.282,-74.773 1.212,-77.995;rio de oro 8.292,-73.386;rio iro 5.186,-76.473;
rio quito 5.484,-76.741;rio viejo 8.588,-73.840;rioblanco 3.530,-75.644;riofrio 4.157,-76.288;riohacha 11.529,-72.912;
rionegro 6.147,-75.377 7.265,-73.150;riosucio 5.424,-75.702 7.437,-77.113;risaralda 5.165,-75.767;rivera 2.778,-75.259;roberto payan 1.697,-78.246;
roldanillo 4.414,-76.152;roncesvalles 4.012,-75.606;rondon 5.357,-73.208;rosas 2.261,-76.740;rovira 4.239,-75.241;sabana de torres 7.392,-73.499;
sabanagrande 10.792,-74.759;sabanalarga 10.632,-74.921 6.850,-75.817 4.855,-73.039;sabanas de san angel 10.033,-74.214;sabaneta 6.150,-75.615;
saboya 5.698,-73.764;sacama 6.097,-72.250;sachica 5.584,-73.543;sahagun 8.943,-75.446;saladoblanco 1.993,-76.045;
salamina 5.403,-75.487 10.491,-74.794;salazar 7.774,-72.813;saldana 3.930,-75.017;salento 4.637,-75.571;salgar 5.964,-75.977;samaca 5.492,-73.486;
samana 5.413,-74.992;samaniego 1.335,-77.594;sampues 9.183,-75.380;san agustin 1.881,-76.270;san alberto 7.761,-73.394;
san andres 12.578,-81.707 6.812,-72.849;san andres de cuerquia 6.917,-75.675;san andres de sotavento 9.145,-75.509;san andres de tumaco 1.807,-78.764;
san antero 9.376,-75.761;san antonio 3.914,-75.480;san antonio del tequendama 4.616,-74.351;san benito 6.127,-73.509;san benito abad 8.930,-75.031;
san bernardo 4.179,-74.423 1.514,-77.047;san bernardo del viento 9.352,-75.955;san calixto 8.402,-73.209;san carlos 6.188,-74.988 8.799,-75.699;
san carlos de guaroa 3.711,-73.242;san cayetano 5.333,-74.025 7.876,-72.625;san cristobal 10.393,-75.065;san diego 10.333,-73.181;
san eduardo 5.224,-73.078;san estanislao 10.399,-75.153;san felipe 1.912,-67.068;san fernando 9.214,-74.324;
san francisco 4.973,-74.290 5.963,-75.102 1.174,-76.879;san gil 6.552,-73.135;san jacinto 9.830,-75.121;san jacinto del cauca 8.252,-74.721;
san jeronimo 6.448,-75.727;san joaquin 6.428,-72.868;san jose 5.082,-75.792;san jose de cucuta 7.906,-72.508;san jose de la montana 6.850,-75.683;
san jose de miranda 6.659,-72.734;san jose de pare 6.019,-73.545;san jose de toluviejo 9.452,-75.441;san jose de ure 7.787,-75.533;
san jose del fragua 1.330,-75.974;san jose del guaviare 2.566,-72.639;san jose del palmar 4.897,-76.234;san juan de arama 3.374,-73.876;
san juan de betulia 9.273,-75.244;san juan de rioseco 4.848,-74.622;san juan de uraba 8.759,-76.529;san juan del cesar 10.770,-73.001;
san juan nepomuceno 9.954,-75.082;san juanito 4.458,-73.677;san lorenzo 1.503,-77.215;san luis 4.134,-75.096 6.043,-74.994;
san luis de gaceno 4.820,-73.168;san luis de palenque 5.422,-71.732;san luis de since 9.244,-75.146;san marcos 8.662,-75.134;
san martin 3.702,-73.696 8.000,-73.511;san martin de loba 8.937,-74.039;san mateo 6.402,-72.555;san miguel 6.575,-72.644 0.343,-76.912;
san miguel de sema 5.518,-73.722;san onofre 9.737,-75.522;san pablo 7.477,-73.925 1.669,-77.014;san pablo de borbur 5.651,-74.070;
san pedro 9.396,-75.064 3.995,-76.229;san pedro de cartago 1.552,-77.119;san pedro de los milagros 6.460,-75.557;san pedro de uraba 8.277,-76.381;
san pelayo 8.958,-75.836;san rafael 6.294,-75.028;san roque 6.486,-75.019;san sebastian 1.838,-76.769;san sebastian de buenavista 9.242,-74.351;
san sebastian de mariquita 5.200,-74.889;san vicente de chucuri 6.880,-73.411;san vicente del caguan 2.119,-74.768;san vicente ferrer 6.282,-75.333;
san zenon 9.245,-74.499;sandona 1.283,-77.473;santa ana 9.324,-74.567;santa barbara 5.876,-75.567 2.450,-77.980 6.991,-72.907;
santa barbara de pinto 9.432,-74.705;santa catalina 10.605,-75.288;santa cruz de mompox 9.244,-74.428;santa fe de antioquia 6.556,-75.827;
santa helena del opon 6.340,-73.617;santa isabel 4.714,-75.098;santa lucia 10.324,-74.959;santa maria 4.857,-73.264 2.940,-75.586;
santa marta 11.205,-74.200;santa rosa 10.444,-75.370 1.701,-76.573;santa rosa de cabal 4.876,-75.623;santa rosa de osos 6.643,-75.461;
santa rosa de viterbo 5.875,-72.982;santa rosa del sur 7.964,-74.052;santa rosalia 5.136,-70.859;santa sofia 5.713,-73.603;santacruz 1.223,-77.677;
santana 6.057,-73.482;santander de quilichao 3.015,-76.485;santiago 7.866,-72.716 1.147,-77.003;santiago de cali 3.414,-76.521;
santiago de tolu 9.525,-75.581;santo domingo 6.473,-75.165;santo tomas 10.759,-74.758;santuario 5.075,-75.965;sapuyes 1.038,-77.620;
saravena 6.954,-71.873;sardinata 8.082,-72.801;sasaima 4.962,-74.433;sativanorte 6.131,-72.708;sativasur 6.093,-72.712;segovia 7.080,-74.702;
sesquile 5.045,-73.796;sevilla 4.271,-75.932;siachoque 5.512,-73.245;sibate 4.493,-74.258;sibundoy 1.200,-76.918;silos 7.205,-72.757;
silvania 4.382,-74.406;silvia 2.612,-76.380;simacota 6.443,-73.337;simijaca 5.505,-73.851;simiti 7.954,-73.947;sincelejo 9.302,-75.395;
sipi 4.653,-76.643;sitionuevo 10.775,-74.720;soacha 4.579,-74.215;soata 6.332,-72.684;socha 5.997,-72.692;socorro 6.464,-73.261;socota 6.041,-72.637;
sogamoso 5.724,-72.924;solano 0.699,-75.254;soledad 10.910,-74.786;solita 0.877,-75.620;somondoco 4.986,-73.433;sonson 5.715,-75.310;
sopetran 6.501,-75.747;soplaviento 10.388,-75.136;sopo 4.915,-73.943;sora 5.567,-73.450;soraca 5.501,-73.333;sotaquira 5.765,-73.247;
sotara - paispamba 2.253,-76.613;suaita 6.101,-73.442;suan 10.335,-74.882;suarez 2.960,-76.694 4.049,-74.832;suaza 1.976,-75.795;
subachoque 4.929,-74.173;sucre 2.038,-76.926 5.919,-73.791 8.812,-74.723;suesca 5.103,-73.798;supata 5.062,-74.235;supia 5.447,-75.650;
surata 7.367,-72.984;susa 5.455,-73.814;susacon 6.230,-72.690;sutamarchan 5.620,-73.621;sutatausa 5.247,-73.853;sutatenza 5.023,-73.452;
tabio 4.917,-74.096;tado 5.265,-76.559;talaigua nuevo 9.304,-74.567;tamalameque 8.862,-73.812;tamara 5.830,-72.162;tame 6.453,-71.754;
tamesis 5.665,-75.714;taminango 1.570,-77.281;tangua 1.095,-77.394;taraira -0.565,-69.635;tarapaca -2.890,-69.742;taraza 7.580,-75.401;
tarqui 2.111,-75.824;tarso 5.865,-75.823;tasco 5.910,-72.781;tauramena 5.019,-72.747;tausa 5.196,-73.888;tello 3.068,-75.139;tena 4.655,-74.389;
tenerife 9.898,-74.860;tenjo 4.872,-74.144;tenza 5.077,-73.421;teorama 8.438,-73.287;teruel 2.741,-75.567;tesalia 2.486,-75.730;tibacuy 4.349,-74.453;
tibana 5.317,-73.396;tibasosa 5.747,-72.999;tibirita 5.052,-73.505;tibu 8.640,-72.734;tierralta 8.171,-76.060;timana 1.975,-75.932;
timbio 2.350,-76.684;timbiqui 2.777,-77.668;tinjaca 5.580,-73.647;tipacoque 6.419,-72.692;tiquisio 8.559,-74.263;titiribi 6.062,-75.792;
toca 5.566,-73.185;tocaima 4.459,-74.636;tocancipa 4.965,-73.912;togui 5.937,-73.514;toledo 7.010,-75.692 7.308,-72.482;tona 7.201,-72.967;
topaga 5.768,-72.832;topaipi 5.336,-74.301;toribio 2.953,-76.270;toro 4.608,-76.077;tota 5.560,-72.986;totoro 2.510,-76.404;trinidad 5.412,-71.663;
trujillo 4.212,-76.319;tubara 10.874,-74.979;tuchin 9.187,-75.554;tulua 4.085,-76.198;tunja 5.540,-73.356;tunungua 5.731,-73.933;
tuquerres 1.085,-77.617;turbaco 10.348,-75.427;turbana 10.275,-75.443;turbo 8.090,-76.729;turmeque 5.323,-73.492;tuta 5.689,-73.230;
tutaza 6.033,-72.856;ubala 4.748,-73.531;ubaque 4.484,-73.933;ulloa 4.704,-75.738;umbita 5.221,-73.457;une 4.402,-74.025;unguia 8.044,-77.093;
union panamericana 5.281,-76.630;uramita 6.898,-76.173;uribe 3.240,-74.352;uribia 11.712,-72.266;urrao 6.317,-76.134;urumita 10.560,-73.013;
usiacuri 10.743,-74.977;utica 5.191,-74.483;valdivia 7.165,-75.439;valencia 8.255,-76.151;valle de san jose 6.448,-73.144;
valle de san juan 4.197,-75.116;valle del guamuez 0.424,-76.907;valledupar 10.460,-73.259;valparaiso 5.615,-75.624 1.195,-75.707;
vegachi 6.774,-74.799;velez 6.009,-73.672;venadillo 4.718,-74.929;venecia 4.089,-74.478 5.965,-75.736;ventaquemada 5.369,-73.522;
vergara 5.117,-74.346;versalles 4.575,-76.199;vetas 7.310,-72.871;viani 4.875,-74.561;victoria 5.317,-74.911;vigia del fuerte 6.588,-76.896;
vijes 3.699,-76.442;villa caro 7.914,-72.974;villa de leyva 5.632,-73.525;villa de san diego de ubate 5.307,-73.814;villa del rosario 7.848,-72.470;
villa rica 3.178,-76.458;villagarzon 1.029,-76.617;villagomez 5.273,-74.195;villahermosa 5.030,-75.118;villamaria 5.039,-75.502;
villanueva 4.610,-72.928 10.444,-75.276 10.609,-72.978 6.670,-73.174;villapinzon 5.216,-73.596;villarrica 3.937,-74.600;villavicencio 4.126,-73.623;
villavieja 3.219,-75.217;villeta 5.013,-74.470;viota 4.439,-74.523;viracacha 5.437,-73.297;vistahermosa 3.126,-73.751;viterbo 5.063,-75.871;
yacopi 5.459,-74.338;yacuanquer 1.116,-77.400;yaguara 2.665,-75.518;yali 6.677,-74.840;yarumal 6.964,-75.419;yavarate 0.609,-69.203;
yolombo 6.595,-75.013;yondo 7.004,-73.912;yopal 5.327,-72.396;yotoco 3.861,-76.383;yumbo 3.540,-76.500;zambrano 9.746,-74.818;zapatoca 6.814,-73.268;
zapayan 10.168,-74.717;zaragoza 7.489,-74.867;zarzal 4.393,-76.071;zetaquira 5.283,-73.171;zipacon 4.760,-74.380;zipaquira 5.025,-73.994;
zona bananera 10.763,-74.140;
`;

/** De qué departamento es cada punto de los nombres que se repiten, en el mismo orden. */
export const DEPARTAMENTOS_DE_LOS_REPETIDOS = `
alban:cundinamarca,narino;albania:caqueta,la guajira,santander;argelia:antioquia,cauca,valle del cauca;armenia:quindio,antioquia;
balboa:cauca,risaralda;barbosa:antioquia,santander;belen:boyaca,narino;betulia:antioquia,santander;bolivar:valle del cauca,cauca,santander;
briceno:antioquia,boyaca;buenavista:quindio,boyaca,cordoba,sucre;cabrera:cundinamarca,santander;calamar:bolivar,guaviare;caldas:antioquia,boyaca;
candelaria:valle del cauca,atlantico;chima:cordoba,santander;colon:narino,putumayo;concepcion:antioquia,santander;concordia:antioquia,magdalena;
cordoba:bolivar,narino,quindio;el penon:bolivar,cundinamarca,santander;el tambo:cauca,narino;florencia:caqueta,cauca;
granada:meta,antioquia,cundinamarca;guadalupe:antioquia,huila,santander;guamal:magdalena,meta;jerico:antioquia,boyaca;la paz:cesar,santander;
la union:antioquia,narino,sucre,valle del cauca;la vega:cundinamarca,cauca;la victoria:boyaca,valle del cauca,amazonas;miraflores:boyaca,guaviare;
morales:bolivar,cauca;mosquera:cundinamarca,narino;narino:cundinamarca,antioquia,narino;paez:boyaca,cauca;palestina:caldas,huila;
providencia:narino,san andres;puerto colombia:atlantico,guainia;puerto rico:caqueta,meta;puerto santander:norte de santander,amazonas;
restrepo:meta,valle del cauca;ricaurte:cundinamarca,narino;rionegro:antioquia,santander;riosucio:caldas,choco;
sabanalarga:atlantico,antioquia,casanare;salamina:caldas,magdalena;san andres:san andres,santander;san bernardo:cundinamarca,narino;
san carlos:antioquia,cordoba;san cayetano:cundinamarca,norte de santander;san francisco:cundinamarca,antioquia,putumayo;san luis:tolima,antioquia;
san martin:meta,cesar;san miguel:santander,putumayo;san pablo:bolivar,narino;san pedro:sucre,valle del cauca;santa barbara:antioquia,narino,santander;
santa maria:boyaca,huila;santa rosa:bolivar,cauca;santiago:norte de santander,putumayo;suarez:cauca,tolima;sucre:cauca,santander,sucre;
toledo:antioquia,norte de santander;valparaiso:antioquia,caqueta;venecia:cundinamarca,antioquia;villanueva:casanare,bolivar,la guajira,santander;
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
