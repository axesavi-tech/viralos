/* Release 2 "Bharat Voice": every canvas template draws all nine Indian languages.
   The studio sets canvas fonts in many places (template families like "Cormorant Garamond", "Manrope"). Those faces have
   no Indian glyphs, so this appends the matching Noto face (serif for serif templates, sans otherwise) to every canvas
   font. Latin text keeps its template face; Indian letters fall through to Noto instead of empty boxes. */
(()=>{
 const S=['Devanagari','Bengali','Oriya','Tamil','Telugu','Kannada','Gujarati'];
 const SERIF=/Cormorant|Bodoni|Playfair|Serif Display|Serif|Caslon|Fraunces|Yeseva|Italiana|Cinzel|Libre|Georgia|Times/;
 const SANS=S.map(s=>`"Noto Sans ${s}"`).join(', '),SER=S.map(s=>`"Noto Serif ${s}"`).join(', ');
 const GENERIC=/,\s*(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif)\s*$/i;
 const withIndic=v=>{if(typeof v!=='string'||v.indexOf('Noto Sans Devanagari')>=0)return v;
  const serif=SERIF.test(v.replace(/sans-serif/gi,''))||/,\s*serif\s*$/i.test(v),add=serif?SER+', '+SANS:SANS,m=v.match(GENERIC);
  // before the generic family: otherwise the browser takes any system font that happens to cover the script
  return m?v.slice(0,m.index)+', '+add+m[0]:v+', '+add};
 for(const C of [window.CanvasRenderingContext2D,window.OffscreenCanvasRenderingContext2D]){
  if(!C)continue;const d=Object.getOwnPropertyDescriptor(C.prototype,'font');if(!d||!d.set||d.set.__kv)continue;
  const set=function(v){d.set.call(this,withIndic(v))};set.__kv=1;
  Object.defineProperty(C.prototype,'font',{configurable:true,enumerable:d.enumerable,get(){return d.get.call(this)},set});
 }
 // Fonts load only when Indian text appears (unicode-range); a canvas cannot wait for them, so warm them up first.
 const BY={hi:'Devanagari',mr:'Devanagari',bn:'Bengali',or:'Oriya',ta:'Tamil',te:'Telugu',kn:'Kannada',gu:'Gujarati'};
 const SAMPLE={Devanagari:'दिवाली',Bengali:'দীপাবলি',Oriya:'ଦୀପାବଳି',Tamil:'தீபாவளி',Telugu:'దీపావళి',Kannada:'ದೀಪಾವಳಿ',Gujarati:'દિવાળી'};
 window.kvWarmIndicFonts=(langs)=>{const want=[...new Set((langs||Object.keys(BY)).map(l=>BY[l]).filter(Boolean))];
  if(!document.fonts||!want.length)return Promise.resolve();
  return Promise.all(want.flatMap(s=>['400','700'].flatMap(w=>[`${w} 40px "Noto Sans ${s}"`,`${w} 40px "Noto Serif ${s}"`].map(f=>document.fonts.load(f,SAMPLE[s]).catch(()=>null))))).then(()=>undefined)};
 window.KV_INDIC_FONT_SHIM=withIndic;
})();
