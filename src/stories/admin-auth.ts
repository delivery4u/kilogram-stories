import { CanActivate, ExecutionContext, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual, createHash } from 'node:crypto';
export function authenticateGateway(header: unknown, env: NodeJS.ProcessEnv) {
  if (env.STORIES_ADMIN_GATEWAY_ENABLED !== 'true') throw new NotFoundException();
  const secret = env.STORIES_GATEWAY_TOKEN;
  if (!secret || !/^[a-f0-9]{64}$/.test(secret) || typeof header !== 'string' || !/^Bearer [a-f0-9]{64}$/.test(header)) throw new UnauthorizedException();
  const digest = (v:string) => createHash('sha256').update(v).digest();
  if (!timingSafeEqual(digest(header.slice(7)), digest(secret))) throw new UnauthorizedException();
}
@Injectable()
export class GatewayGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    authenticateGateway(ctx.switchToHttp().getRequest().headers.authorization, process.env);
    return true;
  }
}
