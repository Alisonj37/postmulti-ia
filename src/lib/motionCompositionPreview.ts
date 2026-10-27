import { buildHyperframesPreview } from "../../cf-shared/hyperframesPreview";

/** Validate the actual GSAP document in the same opaque sandbox as the Studio. */
export function validateMotionPreview(html: string, duration: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement("iframe");
    iframe.setAttribute("sandbox", "allow-scripts");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.cssText = "position:fixed;left:-10000px;top:0;width:1px;height:1px;visibility:hidden";
    const finish = (error?: Error) => {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      iframe.remove();
      if (error) reject(error); else resolve();
    };
    const receive = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      if (event.data?.type === "motion:validated") finish();
      if (event.data?.type === "hyperframes:error") finish(new Error(`A prévia não pôde ser validada: ${String(event.data.message || "erro de animação").slice(0, 200)}`));
    };
    const timer = window.setTimeout(() => finish(new Error("A prévia não carregou. Verifique a conexão e tente novamente.")), 15_000);
    window.addEventListener("message", receive);
    const probe = `<script>(async function(){try{
      var tl=window.__timelines&&window.__timelines.main;
      if(!window.__motionCompositionReady||!tl)throw new Error(window.__motionCompositionError||'Timeline ausente.');
      if(Math.abs(tl.duration()-${duration})>0.05)throw new Error('Duração da timeline incompatível.');
      var stage=document.getElementById('md-stage');
      if(!stage||stage.getBoundingClientRect().width<1||stage.getBoundingClientRect().height<1)throw new Error('Canvas invisível.');
      await Promise.all(Array.from(stage.querySelectorAll('img,video')).map(function(media){return new Promise(function(resolve){
        var image=media.tagName==='IMG';
        var done=false;
        var finishMedia=function(){if(done)return;done=true;resolve();};
        if(image?media.complete:media.readyState>=1){finishMedia();return;}
        var mediaTimer=setTimeout(finishMedia,600);
        media.addEventListener(image?'load':'loadedmetadata',function(){clearTimeout(mediaTimer);finishMedia();},{once:true});
        media.addEventListener('error',function(){clearTimeout(mediaTimer);finishMedia();},{once:true});
      });}));
      [0,${duration / 2},${Math.max(0, duration - 0.05)},0].forEach(function(t){tl.pause().seek(t);});
      window.parent.postMessage({type:'motion:validated'},'*');
    }catch(error){window.parent.postMessage({type:'hyperframes:error',message:String(error.message||error)},'*');}})();</script>`;
    iframe.srcdoc = buildHyperframesPreview(html).replace(/<\/body\s*>/i, `${probe}</body>`);
    document.body.appendChild(iframe);
  });
}
