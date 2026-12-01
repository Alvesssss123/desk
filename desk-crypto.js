// AES-256-GCM decrypt with WebCrypto. Envelope {"v":1,"alg":"A256GCM","iv","ct","aad"} (base64url).
function deskB64u(s){s=s.replace(/-/g,"+").replace(/_/g,"/");while(s.length%4)s+="=";const b=atob(s);const u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u;}
async function deskDecrypt(env, keyB64u){
  if(env.v!==1||env.alg!=="A256GCM") throw new Error("unknown envelope");
  const key = await crypto.subtle.importKey("raw", deskB64u(keyB64u), {name:"AES-GCM"}, false, ["decrypt"]);
  const pt = await crypto.subtle.decrypt({name:"AES-GCM", iv:deskB64u(env.iv), additionalData:new TextEncoder().encode(env.aad)}, key, deskB64u(env.ct));
  return new Uint8Array(pt);
}
async function deskDecryptJSON(env, keyB64u){ return JSON.parse(new TextDecoder().decode(await deskDecrypt(env, keyB64u))); }
if (typeof module !== "undefined") module.exports = { deskDecrypt, deskDecryptJSON };
