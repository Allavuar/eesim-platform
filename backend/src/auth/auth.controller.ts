import { Body, Controller, Get, HttpCode, Inject, OnModuleInit, Post, Req, Res } from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ENV, Env } from '../config/env';
import { metaOf } from '../common/request-meta';
import { ZodPipe } from '../common/zod.pipe';
import { Auth, CurrentSession } from './auth.guard';
import { AuthService, ChangePasswordDto, EmailOnlyDto, LoginDto, RegisterDto, ResetDto, TokenDto } from './auth.service';
import { LoadedSession, SessionService } from './session.service';

const GENERIC_MAIL = 'Если адрес указан верно, мы отправили письмо. Проверьте почту, в том числе папку «Спам».';

@Controller('auth')
export class AuthController implements OnModuleInit {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.auth.bootstrapAdmin();
  }

  private setSessionCookie(reply: FastifyReply, sid: string): void {
    reply.setCookie(this.sessions.cookieName(), sid, {
      httpOnly: true,
      secure: this.env.COOKIE_SECURE,
      sameSite: 'strict',
      path: '/',
      maxAge: this.env.SESSION_ABSOLUTE_TTL_SEC,
    });
  }
  private clearSessionCookie(reply: FastifyReply): void {
    reply.clearCookie(this.sessions.cookieName(), { httpOnly: true, secure: this.env.COOKIE_SECURE, sameSite: 'strict', path: '/' });
  }

  @Post('register')
  @HttpCode(202)
  async register(@Body(new ZodPipe(RegisterDto)) dto: z.infer<typeof RegisterDto>, @Req() req: FastifyRequest) {
    await this.auth.register(dto, metaOf(req));
    return { message: 'Проверьте почту: мы отправили письмо со ссылкой для подтверждения email.' };
  }

  @Post('verify-email')
  @HttpCode(200)
  async verify(@Body(new ZodPipe(TokenDto)) dto: z.infer<typeof TokenDto>, @Req() req: FastifyRequest) {
    await this.auth.verifyEmail(dto.token, metaOf(req));
    return { message: 'Email подтверждён. Теперь можно войти.' };
  }

  @Post('resend-verification')
  @HttpCode(202)
  async resend(@Body(new ZodPipe(EmailOnlyDto)) dto: z.infer<typeof EmailOnlyDto>, @Req() req: FastifyRequest) {
    await this.auth.resendVerification(dto.email, metaOf(req));
    return { message: GENERIC_MAIL };
  }

  @Post('login')
  @HttpCode(200)
  async login(@Body(new ZodPipe(LoginDto)) dto: z.infer<typeof LoginDto>, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    // если в браузере уже была сессия — закрыть её (защита от фиксации сессии)
    const old = req.cookies?.[this.sessions.cookieName()];
    const r = await this.auth.login(dto, metaOf(req));
    if (old) await this.sessions.destroy(old);
    this.setSessionCookie(reply, r.sid);
    return { user: r.user, csrfToken: r.csrfToken };
  }

  @Get('me')
  @Auth()
  async me(@CurrentSession() s: LoadedSession) {
    return { user: await this.auth.me(s), csrfToken: s.csrf };
  }

  @Post('logout')
  @HttpCode(200)
  @Auth()
  async logout(@CurrentSession() s: LoadedSession, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    await this.auth.logout(req.cookies?.[this.sessions.cookieName()], s, metaOf(req));
    this.clearSessionCookie(reply);
    return { message: 'Вы вышли из системы.' };
  }

  @Post('logout-all')
  @HttpCode(200)
  @Auth()
  async logoutAll(@CurrentSession() s: LoadedSession, @Req() req: FastifyRequest, @Res({ passthrough: true }) reply: FastifyReply) {
    const n = await this.auth.logoutAll(s, metaOf(req));
    this.clearSessionCookie(reply);
    return { message: `Завершено сеансов: ${n}.` };
  }

  @Post('change-password')
  @HttpCode(200)
  @Auth()
  async changePassword(
    @CurrentSession() s: LoadedSession,
    @Body(new ZodPipe(ChangePasswordDto)) dto: z.infer<typeof ChangePasswordDto>,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const r = await this.auth.changePassword(s, dto, metaOf(req));
    this.setSessionCookie(reply, r.sid);
    return { message: 'Пароль изменён. Другие сеансы завершены.', csrfToken: r.csrfToken };
  }

  @Post('forgot-password')
  @HttpCode(202)
  async forgot(@Body(new ZodPipe(EmailOnlyDto)) dto: z.infer<typeof EmailOnlyDto>, @Req() req: FastifyRequest) {
    await this.auth.forgotPassword(dto.email, metaOf(req));
    return { message: GENERIC_MAIL };
  }

  @Post('reset-password')
  @HttpCode(200)
  async reset(@Body(new ZodPipe(ResetDto)) dto: z.infer<typeof ResetDto>, @Req() req: FastifyRequest) {
    await this.auth.resetPassword(dto, metaOf(req));
    return { message: 'Пароль изменён. Войдите с новым паролем.' };
  }
}
