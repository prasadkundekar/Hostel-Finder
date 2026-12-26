import nodemailer from 'nodemailer';
import env from '../config/env.js';
import logger from '../utils/logger.js';

let transporter = null;
let transportFactory = nodemailer.createTransport.bind(nodemailer);
let testSmtpOverride = null;
const testOutbox = [];

const getSmtpConfig = () => {
  if (env.isTest) {
    return (
      testSmtpOverride ||
      Object.freeze({
        ...env.smtp,
        enabled: false,
        host: '',
        user: '',
        pass: '',
      })
    );
  }
  return env.smtp;
};

const sanitizeErrorMessage = (message = '') =>
  String(message)
    .replace(/https?:\/\/[^\s]+/gi, '[REDACTED_URL]')
    .replace(/(token|password|pass)=([^&\s]+)/gi, '$1=[REDACTED]')
    .slice(0, 300);

const getSmtpDiagnostics = (error) => {
  if (!error) return {};
  return {
    ...(error.code ? { code: error.code } : {}),
    ...(error.errno ? { errno: error.errno } : {}),
    ...(error.syscall ? { syscall: error.syscall } : {}),
    ...(error.command ? { command: error.command } : {}),
    ...(error.responseCode ? { responseCode: error.responseCode } : {}),
    error: sanitizeErrorMessage(error.message || 'Unknown email transport error'),
  };
};

const getConfigWarnings = (smtp = getSmtpConfig()) => {
  const warnings = [];
  if (!smtp.enabled) {
    warnings.push('SMTP_HOST is not set in backend/.env; using jsonTransport sandbox (real emails are not sent).');
    return warnings;
  }

  const hasUser = Boolean(smtp.user);
  const hasPass = Boolean(smtp.pass);
  if (hasUser !== hasPass) {
    warnings.push('Incomplete SMTP credentials: set both SMTP_USER and SMTP_PASS in backend/.env.');
  }

  if (smtp.port === 465 && !smtp.secure) {
    warnings.push('SMTP_PORT=465 usually requires SMTP_SECURE=true (SMTPS).');
  } else if (smtp.port === 587 && smtp.secure) {
    warnings.push('SMTP_PORT=587 usually requires SMTP_SECURE=false (STARTTLS).');
  }

  return warnings;
};

const getTransporter = () => {
  if (transporter) return transporter;
  const smtp = getSmtpConfig();

  if (smtp.enabled) {
    transporter = transportFactory({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      ...(smtp.user || smtp.pass
        ? {
            auth: {
              user: smtp.user,
              pass: smtp.pass,
            },
          }
        : {}),
    });
  } else {
    transporter = transportFactory({
      jsonTransport: true,
    });
  }

  return transporter;
};

export const resetEmailTransporter = () => {
  transporter = null;
};

export const setEmailTestConfig = ({ factory, smtp } = {}) => {
  if (!env.isTest) return;
  transportFactory = factory || nodemailer.createTransport.bind(nodemailer);
  testSmtpOverride = smtp ? Object.freeze({ ...env.smtp, ...smtp }) : null;
  transporter = null;
};

export const verifyEmailTransport = async () => {
  const smtp = getSmtpConfig();
  const warnings = getConfigWarnings(smtp);
  for (const warning of warnings) {
    logger.warn('Email configuration notice', { notice: warning });
  }

  if (!smtp.enabled) {
    return {
      ok: false,
      mode: 'json_sandbox',
      reason: 'SMTP_HOST is not configured',
    };
  }

  try {
    const client = getTransporter();
    await client.verify();
    logger.info('SMTP transport verified and ready', {
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      authConfigured: Boolean(smtp.user && smtp.pass),
    });
    return { ok: true, mode: 'smtp' };
  } catch (error) {
    const diagnostics = getSmtpDiagnostics(error);
    logger.error('SMTP transport verification failed', {
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      authConfigured: Boolean(smtp.user && smtp.pass),
      ...diagnostics,
    });
    return { ok: false, mode: 'smtp', ...diagnostics };
  }
};

export const getTestOutbox = () => (env.isTest ? testOutbox : []);
export const clearTestOutbox = () => {
  if (env.isTest) {
    testOutbox.length = 0;
  }
};

const sendEmail = async ({ to, subject, text, html, meta = {} }) => {
  const smtp = getSmtpConfig();
  const template = meta.template || 'generic';
  const transport = smtp.enabled ? 'smtp' : 'json_sandbox';
  const client = getTransporter();

  try {
    const info = await client.sendMail({
      from: smtp.from,
      to,
      subject,
      text,
      html,
    });

    if (env.isTest) {
      testOutbox.push({ to, subject, text, html, ...meta });
    }

    if (
      smtp.enabled &&
      Array.isArray(info.rejected) &&
      info.rejected.length > 0 &&
      (!Array.isArray(info.accepted) || info.accepted.length === 0)
    ) {
      const rejectError = new Error('SMTP server rejected all recipients');
      rejectError.code = 'ERECIPIENTREJECTED';
      throw rejectError;
    }

    // Never log passwords, tokens, reset links, or email body contents
    if (smtp.enabled) {
      logger.info('Transactional email sent via SMTP', {
        template,
        transport,
        host: smtp.host,
        port: smtp.port,
        messageId: info.messageId,
        acceptedCount: Array.isArray(info.accepted) ? info.accepted.length : 0,
        rejectedCount: Array.isArray(info.rejected) ? info.rejected.length : 0,
      });
    } else {
      logger.warn('Transactional email simulated via jsonTransport (not delivered externally)', {
        template,
        transport,
        messageId: info.messageId,
        hint: 'Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and EMAIL_FROM in backend/.env',
      });
    }

    return info;
  } catch (error) {
    logger.error('Transactional email delivery failed', {
      template,
      transport,
      ...(smtp.enabled
        ? {
            host: smtp.host,
            port: smtp.port,
            secure: smtp.secure,
          }
        : {}),
      ...getSmtpDiagnostics(error),
    });
    throw error;
  }
};

export const sendVerificationEmail = async ({ to, name, token }) => {
  const verifyUrl = `${env.clientUrl.replace(/\/$/, '')}/verify-email?token=${encodeURIComponent(token)}`;
  const safeName = name || 'there';

  return sendEmail({
    to,
    subject: 'Verify your HostelHub email address',
    text: `Hi ${safeName},\n\nPlease verify your HostelHub email address by opening this link (valid for 24 hours):\n${verifyUrl}\n\nIf you did not create this account, you can ignore this email.`,
    html: `<p>Hi ${safeName},</p><p>Please verify your HostelHub email address by clicking the link below (valid for 24 hours):</p><p><a href="${verifyUrl}">Verify Email Address</a></p><p>If you did not create this account, you can ignore this email.</p>`,
    meta: { template: 'email_verification', token: env.isTest ? token : undefined },
  });
};

export const sendPasswordResetEmail = async ({ to, name, token }) => {
  const resetUrl = `${env.clientUrl.replace(/\/$/, '')}/reset-password?token=${encodeURIComponent(token)}`;
  const safeName = name || 'there';

  return sendEmail({
    to,
    subject: 'Reset your HostelHub password',
    text: `Hi ${safeName},\n\nYou requested a password reset. Open this link within 15 minutes to set a new password:\n${resetUrl}\n\nIf you did not request this, please ignore this email.`,
    html: `<p>Hi ${safeName},</p><p>You requested a password reset. Click the link below within 15 minutes to set a new password:</p><p><a href="${resetUrl}">Reset Password</a></p><p>If you did not request this, please ignore this email.</p>`,
    meta: { template: 'password_reset', token: env.isTest ? token : undefined },
  });
};

