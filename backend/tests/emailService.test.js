import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.ALLOW_IN_MEMORY_DB = 'true';

const { default: logger } = await import('../utils/logger.js');
const {
  verifyEmailTransport,
  sendPasswordResetEmail,
  setEmailTestConfig,
  clearTestOutbox,
  getTestOutbox,
} = await import('../services/emailService.js');

describe('Email Delivery & SMTP Verification', () => {
  beforeEach(() => {
    clearTestOutbox();
    setEmailTestConfig();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    setEmailTestConfig();
  });

  it('warns safely when falling back to jsonTransport without logging tokens or reset URLs', async () => {
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    const status = await verifyEmailTransport();
    expect(status).toEqual({
      ok: false,
      mode: 'json_sandbox',
      reason: 'SMTP_HOST is not configured',
    });

    const rawToken = 'secret-reset-token-1234567890abcdef';
    await sendPasswordResetEmail({
      to: 'student@example.com',
      name: 'Student',
      token: rawToken,
    });

    expect(warnSpy).toHaveBeenCalled();
    const serializedWarns = JSON.stringify(warnSpy.mock.calls);
    expect(serializedWarns).toContain('jsonTransport');
    expect(serializedWarns).not.toContain(rawToken);
    expect(serializedWarns).not.toContain('/reset-password');
    expect(getTestOutbox()).toHaveLength(1);
  });

  it('verifies SMTP connectivity and logs sent confirmation without exposing secrets', async () => {
    const infoSpy = vi.spyOn(logger, 'info').mockImplementation(() => {});
    const verifyMock = vi.fn().mockResolvedValue(true);
    const sendMailMock = vi.fn().mockResolvedValue({
      messageId: '<smtp-msg-1@example.com>',
      accepted: ['student@example.com'],
      rejected: [],
    });

    setEmailTestConfig({
      smtp: {
        enabled: true,
        host: 'smtp.example.com',
        port: 587,
        secure: false,
        user: 'smtp-user@example.com',
        pass: 'super-secret-smtp-pass',
        from: 'HostelHub <no-reply@example.com>',
      },
      factory: () => ({
        verify: verifyMock,
        sendMail: sendMailMock,
      }),
    });

    const verifyResult = await verifyEmailTransport();
    expect(verifyResult).toEqual({ ok: true, mode: 'smtp' });
    expect(verifyMock).toHaveBeenCalledTimes(1);

    const rawToken = 'reset-token-should-never-be-logged-9999';
    await sendPasswordResetEmail({
      to: 'student@example.com',
      name: 'Student',
      token: rawToken,
    });

    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const serializedInfo = JSON.stringify(infoSpy.mock.calls);
    expect(serializedInfo).toContain('Transactional email sent via SMTP');
    expect(serializedInfo).toContain('smtp-msg-1@example.com');
    expect(serializedInfo).not.toContain(rawToken);
    expect(serializedInfo).not.toContain('super-secret-smtp-pass');
    expect(serializedInfo).not.toContain('/reset-password');
  });

  it('handles SMTP verification and send failures cleanly with sanitized error logs', async () => {
    const errorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    const verifyErr = Object.assign(new Error('Invalid login for https://example.com?token=secret123'), {
      code: 'EAUTH',
      responseCode: 535,
      command: 'AUTH PLAIN',
    });

    setEmailTestConfig({
      smtp: {
        enabled: true,
        host: 'smtp.example.com',
        port: 465,
        secure: false, // deliberate mismatch for warning coverage
        user: 'smtp-user@example.com',
        pass: 'super-secret-smtp-pass',
        from: 'HostelHub <no-reply@example.com>',
      },
      factory: () => ({
        verify: vi.fn().mockRejectedValue(verifyErr),
        sendMail: vi.fn().mockResolvedValue({
          messageId: '<rejected-1@example.com>',
          accepted: [],
          rejected: ['bad@example.com'],
        }),
      }),
    });

    const verifyResult = await verifyEmailTransport();
    expect(verifyResult.ok).toBe(false);
    expect(verifyResult.code).toBe('EAUTH');
    expect(warnSpy).toHaveBeenCalled();

    const rawToken = 'another-sensitive-token-value-123456';
    await expect(
      sendPasswordResetEmail({
        to: 'bad@example.com',
        name: 'Bad Recipient',
        token: rawToken,
      })
    ).rejects.toThrow('SMTP server rejected all recipients');

    const serializedErrors = JSON.stringify(errorSpy.mock.calls);
    expect(serializedErrors).toContain('EAUTH');
    expect(serializedErrors).toContain('ERECIPIENTREJECTED');
    expect(serializedErrors).not.toContain('secret123');
    expect(serializedErrors).not.toContain(rawToken);
    expect(serializedErrors).not.toContain('super-secret-smtp-pass');
  });
});

