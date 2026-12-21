import {createHmac} from 'node:crypto';

const HOST = 'stories-media.kilogram.info';
const VARIANTS = new Set(['kgstory960','kgstory1280','kgstory1920']);

export function gatewayImageUrl(id:string,variant:string,exp:number,env:NodeJS.ProcessEnv=process.env,now=Date.now()):string|null {
 const flag=env.STORIES_MEDIA_GATEWAY_SIGNING_ENABLED;
 if(flag===undefined||flag==='false')return null;
 if(flag!=='true')throw new Error('Invalid gateway configuration');
 const key=env.STORIES_MEDIA_GATEWAY_SIGNING_KEY??'';
 if(!/^[a-f0-9]{64}$/.test(key)||env.STORIES_MEDIA_GATEWAY_HOSTNAME!==HOST)throw new Error('Invalid gateway configuration');
 const seconds=Math.floor(now/1000);
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(id)||!VARIANTS.has(variant)||!Number.isSafeInteger(exp)||!Number.isSafeInteger(seconds)||exp<=seconds||exp-seconds>300||! /^[1-9][0-9]{0,12}$/.test(String(exp)))throw new Error('Invalid gateway grant');
 const path='/v1/image/'+id+'/'+variant;
 const message=['kg-stories-media','v1','image-playback','GET',HOST,path,String(exp)].join('\n');
 const sig=createHmac('sha256',Buffer.from(key,'hex')).update(message).digest('hex');
 return 'https://'+HOST+path+'?exp='+exp+'&sig='+sig;
}
