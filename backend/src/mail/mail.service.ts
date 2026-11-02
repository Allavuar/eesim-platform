import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';
import { ENV, Env } from '../config/env';

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

function layout(title: string, paragraphs: string[], button?: { href: string; label: string }): { text: string; html: string } {
  const text = [title, '', ...paragraphs, ...(button ? ['', `${button.label}: ${button.href}`] : []), '', '— Диспетчер ЕЭС'].join('\n');
  const html = `<!doctype html><html lang="ru"><body style="margin:0;background:#0e161d;font-family:Arial,sans-serif;color:#dce6ea">
<div style="max-width:520px;margin:0 auto;padding:28px 22px">
<h1 style="font-size:20px;margin:0 0 16px;color:#ffffff">${escapeHtml(title)}</h1>
${paragraphs.map((p) => `<p style="font-size:15px;line-height:1.5;margin:0 0 12px">${escapeHtml(p)}</p>`).join('')}
${button ? `<p style="margin:22px 0"><a href="${escapeHtml(button.href)}" style="background:#2b7fa8;color:#fff;text-decoration:none;padding:11px 18px;border-radius:6px;display:inline-block">${escapeHtml(button.label)}</a></p><p style="font-size:12px;color:#8aa0ab;word-break:break-all">${escapeHtml(button.href)}</p>` : ''}
<p style="font-size:12px;color:#8aa0ab;margin-top:28px">Диспетчер ЕЭС. Если вы не делали этот запрос, ничего не делайте.</p>
</div></body></html>`;
  return { text, html };
}

@Injectable()
export class MailService {
  private readonly log = new Logger('Mail');
  private readonly tx: Transporter;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.tx = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      requireTLS: !env.SMTP_SECURE && env.SMTP_REQUIRE_TLS,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
      disableFileAccess: true,
      disableUrlAccess: true,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
  }

  /* true — письмо принято SMTP-сервером */
  async send(m: Mail): Promise<boolean> {
    try {
      await this.tx.sendMail({ from: this.env.MAIL_FROM, to: m.to, subject: m.subject, text: m.text, html: m.html });
      return true;
    } catch (err) {
      this.log.error({ msg: 'mail send failed', subject: m.subject, err: err instanceof Error ? err.message : String(err) });
      return false;
    }
  }

  verifyEmail(to: string, link: string): Mail {
    const b = layout('Подтвердите email', ['Вы зарегистрировались в тренажёре «Диспетчер ЕЭС».', 'Ссылка действует 24 часа.'], { href: link, label: 'Подтвердить email' });
    return { to, subject: 'Подтверждение email — Диспетчер ЕЭС', ...b };
  }

  alreadyRegistered(to: string, loginLink: string, resetLink: string): Mail {
    const b = layout('Попытка повторной регистрации', ['Кто-то пытался зарегистрироваться с вашим email. Аккаунт с этим email уже есть.', `Войти: ${loginLink}`, 'Забыли пароль? Восстановите его по кнопке ниже.'], { href: resetLink, label: 'Восстановить пароль' });
    return { to, subject: 'Аккаунт уже существует — Диспетчер ЕЭС', ...b };
  }

  resetPassword(to: string, link: string): Mail {
    const b = layout('Сброс пароля', ['Вы запросили сброс пароля.', 'Ссылка действует 1 час и работает один раз. После сброса все сеансы будут завершены.'], { href: link, label: 'Задать новый пароль' });
    return { to, subject: 'Сброс пароля — Диспетчер ЕЭС', ...b };
  }

  passwordChanged(to: string): Mail {
    const b = layout('Пароль изменён', ['Пароль вашего аккаунта изменён. Все другие сеансы завершены.', 'Если это сделали не вы, сразу восстановите пароль и сообщите администратору.']);
    return { to, subject: 'Пароль изменён — Диспетчер ЕЭС', ...b };
  }

  async ping(): Promise<boolean> {
    try {
      await this.tx.verify();
      return true;
    } catch {
      return false;
    }
  }
}

@Global()
@Module({ providers: [MailService], exports: [MailService] })
export class MailModule {}
