// Runs once at start-up: bakes the 2D signed distance of the title lettering into a texture
// (r = "Pinke", g = "Geilheit"). Outlines traced from the artwork, in its pixel coordinates.
// Even-odd rule over all contours of a word, so counters (the hole in P, the e bars) come out right.
out vec4 O;
const vec2 V[175]=vec2[](
vec2(866,260),vec2(873,253),vec2(905,254),vec2(902,268),vec2(864,268),vec2(858,224),vec2(835,247),vec2(822,321),vec2(836,341),vec2(907,341),vec2(928,315),vec2(928,312),vec2(857,312),vec2(859,296),vec2(866,294),vec2(916,294),vec2(934,276),vec2(942,226),vec2(602,224),vec2(580,340),vec2(614,340),vec2(629,254),vec2(664,254),vec2(669,260),vec2(654,340),vec2(687,341),vec2(704,252),vec2(704,244),vec2(688,224),vec2(585,225),vec2(554,226),vec2(533,341),vec2(566,340),vec2(586,231),vec2(566,181),vec2(556,210),vec2(587,210),vec2(601,182),vec2(733,172),vec2(702,340),vec2(734,340),vec2(744,291),vec2(774,341),vec2(813,341),vec2(812,335),vec2(776,276),vec2(827,225),vec2(789,224),vec2(750,262),vec2(766,173),vec2(522,170),vec2(417,169),vec2(389,194),vec2(362,341),vec2(401,340),vec2(426,206),vec2(495,206),vec2(502,216),vec2(498,237),vec2(488,246),vec2(428,246),vec2(422,282),vec2(501,282),vec2(532,255),vec2(543,196),vec2(491,456),vec2(492,448),vec2(499,442),vec2(532,442),vec2(528,457),vec2(858,442),vec2(854,457),vec2(817,456),vec2(818,448),vec2(825,442),vec2(811,413),vec2(789,435),vec2(776,510),vec2(791,529),vec2(859,529),vec2(879,505),vec2(880,501),vec2(810,501),vec2(813,483),vec2(868,483),vec2(885,465),vec2(895,414),vec2(938,413),vec2(908,414),vec2(886,529),vec2(917,529),vec2(919,528),vec2(940,416),vec2(613,412),vec2(582,414),vec2(561,529),vec2(594,528),vec2(614,414),vec2(486,413),vec2(462,435),vec2(449,509),vec2(465,530),vec2(533,529),vec2(553,505),vec2(554,501),vec2(485,501),vec2(483,499),vec2(486,484),vec2(542,482),vec2(560,465),vec2(569,414),vec2(919,368),vec2(910,397),vec2(940,397),vec2(953,369),vec2(594,368),vec2(585,397),vec2(615,397),vec2(626,368),vec2(1012,368),vec2(976,395),vec2(971,413),vec2(958,413),vec2(954,422),vec2(951,441),vec2(966,442),vec2(954,509),vec2(970,529),vec2(1003,529),vec2(1024,504),vec2(1022,501),vec2(993,501),vec2(989,497),vec2(998,442),vec2(1023,441),vec2(1046,414),vec2(1044,413),vec2(1005,412),vec2(670,364),vec2(638,364),vec2(608,529),vec2(640,528),vec2(671,366),vec2(686,361),vec2(654,529),vec2(687,528),vec2(703,442),vec2(737,442),vec2(742,448),vec2(727,528),vec2(758,529),vec2(776,433),vec2(760,413),vec2(710,412),vec2(718,362),vec2(346,357),vec2(313,388),vec2(292,506),vec2(312,530),vec2(381,529),vec2(396,514),vec2(404,529),vec2(430,529),vec2(450,428),vec2(388,429),vec2(360,462),vec2(405,463),vec2(401,492),vec2(338,493),vec2(334,487),vec2(348,407),vec2(362,394),vec2(436,394),vec2(465,361),vec2(466,357));
const int E[19]=int[](5,18,29,34,38,50,65,70,75,87,93,98,111,115,119,138,143,155,175);   // one past the last vertex of each contour
float word(vec2 p,int from,int to){
 float d=1e9,s=1.;
 for(int c=from,first=from==0?0:E[from-1];c<to;first=E[c],c++)
  for(int i=first,j=E[c]-1;i<E[c];j=i,i++){ // exact polygon SDF (after I. Quilez)
   vec2 a=V[j],b=V[i],e=a-b,w=p-b,q=w-e*clamp(dot(w,e)/dot(e,e),0.,1.);
   d=min(d,dot(q,q));
   bvec3 k=bvec3(p.y>=b.y,p.y<a.y,e.x*w.y>e.y*w.x);
   if(all(k)||all(not(k)))s=-s;
  }
 return s*sqrt(d);
}
void main(){
 vec2 w=gl_FragCoord.xy/vec2(1040,720)*vec2(10.4,7.2)+vec2(-5.2,-.4); // world units
 vec2 p=vec2(w.x*80.+666.,530.-(w.y-.15)*80.);                        // artwork pixels
 O=vec4(word(p,0,7)/80.,word(p,7,19)/80.,0,1);
}
