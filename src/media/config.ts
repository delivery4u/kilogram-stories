export function readMediaConfig(env: NodeJS.ProcessEnv, force = false) {
  const flag=env.STORIES_MEDIA_ENABLED;
  if(flag!==undefined && flag!=='true' && flag!=='false') throw new Error('Invalid STORIES_MEDIA_ENABLED');
  if(!force && flag!=='true') return null;
  function value(key:string, pattern:RegExp) {
    const v=env[key]??'';
    if(!pattern.test(v)) throw new Error('Invalid '+key);
    return v;
  }
  function integer(key:string, fallback:number,min:number,max:number) {
    const raw=env[key]??String(fallback);
    const v=Number(raw);
    if(!/^\d+$/.test(raw)||!Number.isSafeInteger(v)||v<min||v>max) throw new Error('Invalid '+key);
    return v;
  }
  return {
    accountId:value('CLOUDFLARE_ACCOUNT_ID',/^[a-f0-9]{32}$/i),
    imagesToken:value('CLOUDFLARE_IMAGES_API_TOKEN',/^[A-Za-z0-9_-]{20,256}$/),
    imagesHash:value('CLOUDFLARE_IMAGES_ACCOUNT_HASH',/^[A-Za-z0-9_-]{8,128}$/),
    imagesSigningKey:value('CLOUDFLARE_IMAGES_SIGNING_KEY',/^[A-Za-z0-9_-]{16,256}$/),
    imagesVariant:value('CLOUDFLARE_IMAGES_VARIANT',/^[A-Za-z0-9_-]{1,64}$/),
    streamToken:value('CLOUDFLARE_STREAM_API_TOKEN',/^[A-Za-z0-9_-]{20,256}$/),
    streamCode:value('CLOUDFLARE_STREAM_CUSTOMER_CODE',/^[a-z0-9]{4,64}$/),
    uploadTtlSeconds:integer('STORIES_MEDIA_UPLOAD_TTL_SECONDS',900,60,1800),
    maxImageBytes:integer('STORIES_MEDIA_MAX_IMAGE_BYTES',10000000,1,10000000),
    maxVideoBytes:integer('STORIES_MEDIA_MAX_VIDEO_BYTES',100000000,1,100000000),
    maxVideoDurationSeconds:integer('STORIES_MEDIA_MAX_VIDEO_DURATION_SECONDS',60,1,60),
  };
}
export type MediaConfig=NonNullable<ReturnType<typeof readMediaConfig>>;
