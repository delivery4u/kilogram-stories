import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

export const listingSources = ['LISTING','MANAGED','HUB'] as const;
export type ListingSource = typeof listingSources[number];
export type VerifiedTarget = {version:1;source:ListingSource|'ARTICLE';id:string};
const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
export function listingTargetsEnabled(env:NodeJS.ProcessEnv=process.env){
 return env.STORIES_LISTING_TARGETS_ENABLED==='true';
}
export function articleTargetsEnabled(env:NodeJS.ProcessEnv=process.env){return env.STORIES_ARTICLE_TARGETS_ENABLED==='true';}
export function isArticleTarget(source:unknown,id:unknown):boolean{
 return source==='ARTICLE'&&typeof id==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)&&id.length<=128;
}
export function isVerifiedTarget(source:unknown,id:unknown){return isListingTarget(source,id)||isArticleTarget(source,id);}
export function enabledTargetSources(env:NodeJS.ProcessEnv=process.env):('ARTICLE'|ListingSource)[]{
 return [...(listingTargetsEnabled(env)?listingSources:[]),...(articleTargetsEnabled(env)?['ARTICLE' as const]:[])];
}
export function isListingTarget(source:unknown,id:unknown):boolean{
 return typeof source==='string'&&(listingSources as readonly string[]).includes(source)&&typeof id==='string'&&idPattern.test(id);
}
// This assertion is accepted ONLY on the already authenticated server gateway.
// The main API builds it after its own live listing visibility check; browser payloads cannot carry it.
export function parseVerifiedTarget(value:unknown):VerifiedTarget|undefined{
 if(value===undefined)return undefined;
 if(!value||typeof value!=='object'||Array.isArray(value))throw new BadRequestException('Invalid verified target');
 const row=value as Record<string,unknown>;
 if(Object.keys(row).length!==3||Object.keys(row).some(k=>!['version','source','id'].includes(k))||row.version!==1||!isVerifiedTarget(row.source,row.id))throw new BadRequestException('Invalid verified target');
 return {version:1,source:row.source as VerifiedTarget['source'],id:row.id as string};
}
export function assertDraftBinding(input:{targetKind?:string;targetId?:string;verifiedTarget?:unknown},env:NodeJS.ProcessEnv=process.env){
 const verified=parseVerifiedTarget(input.verifiedTarget);
 if(input.targetKind===undefined&&input.targetId===undefined&&!verified)return;
 if(!(input.targetKind==='ARTICLE'?articleTargetsEnabled(env):listingTargetsEnabled(env)))throw new NotFoundException('Stories targets unavailable');
 if(!verified||!isVerifiedTarget(input.targetKind,input.targetId)||verified.source!==input.targetKind||verified.id!==input.targetId)throw new ConflictException('Verified listing target required');
}
export function publicationTargetWhere(value?:unknown,env:NodeJS.ProcessEnv=process.env):Prisma.StoryWhereInput{
 const target=parseVerifiedTarget(value);
 if(!target)return {targetKind:null,targetId:null};
 if(!(target.source==='ARTICLE'?articleTargetsEnabled(env):listingTargetsEnabled(env)))throw new NotFoundException('Stories targets unavailable');
 return {targetKind:target.source,targetId:target.id};
}
export function publicTargetWhere(env:NodeJS.ProcessEnv=process.env):Prisma.StoryWhereInput{
 const sources=enabledTargetSources(env);
 if(!sources.length)return {targetKind:null,targetId:null};
 return {OR:[{targetKind:null,targetId:null},{targetKind:{in:sources},targetId:{not:null}}]};
}
export function activeStoryWhere(now:Date,env:NodeJS.ProcessEnv=process.env):Prisma.StoryWhereInput{
 return {status:'PUBLISHED',...publicTargetWhere(env),publishAt:{lte:now},expiresAt:{gt:now},channel:{enabled:true},media:{is:{status:'READY',verifiedAt:{not:null},providerAssetId:{not:null},playbackUrl:{not:null}}}};
}
export function publicCtaDescriptor(row:{id:string;targetKind:string|null;targetId:string|null}){
 if(!isVerifiedTarget(row.targetKind,row.targetId))return {};
 const resolvePath='/api/stories/'+row.id+'/cta';
 // Older WEB/MOBILE clients understand only v1 (commerce). They keep playing
 // the article media but ignore its v2 action. Resolver candidates remain v1.
 if(row.targetKind==='ARTICLE')return {cta:{version:2 as const,kind:'ARTICLE' as const,resolvePath}};
 return {cta:{version:1 as const,resolvePath}};
}
