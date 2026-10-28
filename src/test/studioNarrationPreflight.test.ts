import { expect, it } from "vitest";
import { studioNarrationPreflight } from "../../cf-shared/studioNarrationPreflight";
const url="https://cdn.example.com/voice.mp3";
const saved=()=>({script:"Olá mundo",voz:"francisca",duracao:10,sourceEditing:true,motionCaptionStyle:"capcut",
  narrationState:{enabled:true,source:"generated",identity:{text:"Olá mundo",voice:"francisca",duration:10},
    result:{url,seconds:2,captions:[{texto:"Olá mundo",inicio:0,fim:2}]}}});
const html=`<div id="hf-captions-layer"></div><script id="hf-audio-tracks" type="application/json">[{"src":"${url}","kind":"narration","duration":10,"volume":1}]</script>`;
const files=(state:unknown)=>({"studio-state.json":JSON.stringify(state),"motion-composition.json":"{}"});
it("permite a composição com voz e legendas",()=>{expect(studioNarrationPreflight(files(saved()),html)).toBeNull();});
it("recusa exportar sem voz solicitada",()=>{const state=saved();state.narrationState.result.url="";expect(studioNarrationPreflight(files(state),html)).toContain("Gere a narração");});
it("recusa voz antiga depois de editar o roteiro",()=>{const state=saved();state.script="Novo texto";expect(studioNarrationPreflight(files(state),html)).toContain("mudou");});
it("recusa HTML que perdeu a faixa de áudio",()=>{expect(studioNarrationPreflight(files(saved()),html.replace(url,"https://cdn.example.com/other.mp3"))).toContain("faixa de narração");});
it("recusa HTML que perdeu as legendas",()=>{expect(studioNarrationPreflight(files(saved()),html.replace('id="hf-captions-layer"','id="other"'))).toContain("legendas");});
it("preserva a opção explícita de ocultar legendas",()=>{const state=saved();state.motionCaptionStyle="none";expect(studioNarrationPreflight(files(state),html.replace('id="hf-captions-layer"','id="other"'))).toBeNull();});
it("permite vídeo sem narração por escolha explícita",()=>{const state=saved();state.narrationState.enabled=false;expect(studioNarrationPreflight(files(state),"")).toBeNull();});
it("não modifica o contrato do HTML externo",()=>{expect(studioNarrationPreflight(undefined,"<html></html>")).toBeNull();});
