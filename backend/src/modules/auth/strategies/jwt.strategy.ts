import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Role } from '@prisma/client';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user.type.js';
import { UserStatusCacheService } from '../user-status-cache.service.js';

export interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
  isGuest: boolean;
  sev?: number;
  iat?: number;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    config: ConfigService,
    private readonly userStatus: UserStatusCacheService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('auth.accessSecret') as string,
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    if (!payload?.sub || !payload.role) {
      throw new UnauthorizedException();
    }
    if (!(await this.userStatus.isActive(payload.sub))) {
      throw new UnauthorizedException('Account is not active');
    }
    if (!(await this.userStatus.matchesSessionEpoch(payload.sub, payload.sev))) {
      throw new UnauthorizedException('Session revoked');
    }
    return {
      id: payload.sub,
      email: payload.email,
      role: payload.role,
      isGuest: payload.isGuest,
    };
  }
}
