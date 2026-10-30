import type { R2Bucket } from "../../cf-shared/mediaStore";
interface Env { PMIA_MEDIA?: R2Bucket }
export const onRequest = async ({request,env,params}:{request:Request;env:Env;params:{path?:string|string[]}}):Promise<Response>=>{
  if(!["GET","HEAD"].includes(request.method)) return new Response(null,{status:405});
  const bucket=env.PMIA_MEDIA;
  if(!bucket) return new Response("Armazenamento indisponível",{status:503});
  const key=Array.isArray(params.path)?params.path.join("/"):params.path||"";
  if(!key) return new Response("Arquivo não informado",{status:400});
  const initial=bucket.head?await bucket.head(key):await bucket.get(key);
  if(!initial) return new Response("Arquivo não encontrado",{status:404});
  const headers=new Headers();
  initial.writeHttpMetadata(headers);
  headers.set("Cache-Control","public, max-age=31536000, immutable");
  headers.set("Access-Control-Allow-Origin","*");
  headers.set("Access-Control-Expose-Headers","Content-Length, Content-Range, Accept-Ranges");
  headers.set("Accept-Ranges","bytes");
  headers.set("Cross-Origin-Resource-Policy","cross-origin");
  headers.set("X-Content-Type-Options","nosniff");
  headers.set("Content-Security-Policy","default-src 'none'; img-src 'self' data: blob:; media-src 'self' data: blob:; style-src 'unsafe-inline'; sandbox");
  if(!headers.has("Content-Type"))headers.set("Content-Type","application/octet-stream");
  const url=new URL(request.url);
  if(url.searchParams.get("download")==="1") {
    const name=(url.searchParams.get("filename")||key.split("/").pop()||"video.mp4").replace(/[^a-zA-Z0-9._-]+/g,"-").slice(0,100);
    headers.set("Content-Disposition",'attachment; filename="'+name+'"');
  }
  headers.set("Content-Length",String(initial.size));
  const fallback="body" in initial?initial as Awaited<ReturnType<R2Bucket["get"]>>:null;
  if(request.method==="HEAD") {
    await fallback?.body?.cancel();
    return new Response(null,{headers});
  }
  const range=request.headers.get("range");
  if(range) {
    const match=/^bytes=(\d*)-(\d*)$/i.exec(range);
    const total=initial.size;
    const start=match?.[1]?Number(match[1]):Math.max(0,total-Number(match?.[2]));
    const end=match?.[1]?(match[2]?Math.min(total-1,Number(match[2])):total-1):total-1;
    if(!match || (!match[1]&&!match[2]) || !Number.isSafeInteger(start) || start<0 || end<start || start>=total) {
      await fallback?.body?.cancel();
      headers.set("Content-Range","bytes */"+total);headers.delete("Content-Length");
      return new Response(null,{status:416,headers});
    }
    let body:ReadableStream;
    if(bucket.head) {
      body=(await bucket.get(key,{range:{offset:start,length:end-start+1}}))!.body;
    } else {
      // Compatibility for existing test doubles/providers without ranged reads.
      const data=await new Response(fallback!.body).arrayBuffer();
      body=new Response(data.slice(start,end+1)).body!;
    }
    headers.set("Content-Range","bytes "+start+"-"+end+"/"+total);
    headers.set("Content-Length",String(end-start+1));
    return new Response(body,{status:206,headers});
  }
  return new Response(fallback?.body||(await bucket.get(key))!.body,{headers});
};
