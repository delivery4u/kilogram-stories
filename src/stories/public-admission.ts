import { HttpException } from '@nestjs/common';
import { performance } from 'node:perf_hooks';

// Deliberately independent of forwarded headers, locale and story identifier.
// A small token bucket limits bursts as well as sustained work. Per process.
export class PublicAdmission {
  private tokens:number;
  private last:number;
  private inFlight=0;
  constructor(private readonly perMinute:number,private readonly burst:number,private readonly concurrent:number,private readonly clock=()=>performance.now()){
    this.tokens=burst;
    this.last=clock();
  }
  async run<T>(work:()=>Promise<T>|T):Promise<T>{
    const now=this.clock();
    this.tokens=Math.min(this.burst,this.tokens+Math.max(0,now-this.last)*this.perMinute/60000);
    this.last=Math.max(now,this.last);
    if(this.tokens<1||this.inFlight>=this.concurrent)throw new HttpException('Stories temporarily busy',429);
    this.tokens-=1;
    this.inFlight++;
    try{return await work();}finally{this.inFlight--;}
  }
}
export const publicFeedAdmission=new PublicAdmission(1200,40,32);
export const publicPlaybackAdmission=new PublicAdmission(1800,40,16);
