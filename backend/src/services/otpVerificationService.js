const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const config = require('../config');
const repository = require('../db/repository');

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_OTP_ATTEMPTS = 5;

function normalizeContactNumber(raw) {
  const cleaned = String(raw || '').replace(/[^\d+]/g, '').trim();
  if (cleaned.length < 10 || cleaned.length > 15) {
    return null;
  }
  return cleaned;
}

/**
 * Simulated OTP provider for Prototype 1 development/demo only.
 * Structured as a provider adapter so a real telecom verifier can be
 * swapped in later without changing callers.
 */
class SimulatedDemoOtpProvider {
  generateCode() {
    return String(crypto.randomInt(100000, 999999));
  }

  async dispatchOtp(contactNumber, otpCode) {
    // No SMS or WhatsApp integration in Prototype 1 (NET-07 / Decision 2).
    if (config.demoOtpEnabled) {
      console.log(`[SIMULATED DEMO OTP] Contact: ${contactNumber} -> OTP: ${otpCode}`);
    }
    return {
      mode: 'SIMULATED_DEMO_OTP',
      demoOtp: config.demoOtpEnabled ? otpCode : undefined,
      disclaimer: 'Simulated demo OTP verification only — not a real telecom SMS verification.'
    };
  }
}

class OtpVerificationService {
  constructor(provider = new SimulatedDemoOtpProvider()) {
    this.provider = provider;
  }

  async requestGuestOtp(rawContactNumber) {
    const contactNumber = normalizeContactNumber(rawContactNumber);
    if (!contactNumber) {
      const err = new Error('Enter a valid contact number (10-15 digits).');
      err.statusCode = 400;
      throw err;
    }

    const otpCode = this.provider.generateCode();
    const otpHash = bcrypt.hashSync(otpCode, 8);
    const sessionId = `GSESS-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const sessionTokenId = `GSTOK-${crypto.randomBytes(8).toString('hex')}`;
    const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

    await repository.createGuestSession({
      id: sessionId,
      session_token_id: sessionTokenId,
      contact_number: contactNumber,
      otp_code_hash: otpHash,
      otp_expires_at: expiresAt,
      otp_attempts: 0,
      verification_mode: 'SIMULATED_DEMO_OTP',
      status: 'PENDING_OTP'
    });

    const dispatchMeta = await this.provider.dispatchOtp(contactNumber, otpCode);
    await repository.logAudit('GUEST_SESSION', sessionId, 'OTP_REQUESTED', 'REQUESTER', sessionId, {
      contactNumber,
      mode: dispatchMeta.mode
    });

    return {
      sessionId,
      contactNumber,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      verificationMode: dispatchMeta.mode,
      disclaimer: dispatchMeta.disclaimer,
      ...(dispatchMeta.demoOtp ? { demoOtp: dispatchMeta.demoOtp } : {})
    };
  }

  async verifyGuestOtp(sessionId, rawOtp) {
    if (!sessionId || !rawOtp) {
      const err = new Error('sessionId and otp are required.');
      err.statusCode = 400;
      throw err;
    }

    const session = await repository.findGuestSessionById(sessionId);
    if (!session) {
      const err = new Error('Guest verification session not found.');
      err.statusCode = 404;
      throw err;
    }

    if (session.status === 'VERIFIED') {
      return session;
    }
    if (session.status === 'EXPIRED' || session.status === 'REVOKED') {
      const err = new Error('Verification session is no longer active. Request a new OTP.');
      err.statusCode = 401;
      throw err;
    }

    if (new Date(session.otp_expires_at).getTime() < Date.now()) {
      await repository.updateGuestSession(session.id, { status: 'EXPIRED' });
      const err = new Error('OTP expired. Please request a new demo OTP.');
      err.statusCode = 401;
      throw err;
    }

    if ((session.otp_attempts || 0) >= MAX_OTP_ATTEMPTS) {
      await repository.updateGuestSession(session.id, { status: 'EXPIRED' });
      const err = new Error('Maximum OTP attempts exceeded. Request a new OTP.');
      err.statusCode = 429;
      throw err;
    }

    const isMatch = bcrypt.compareSync(String(rawOtp).trim(), session.otp_code_hash);
    if (!isMatch) {
      await repository.updateGuestSession(session.id, {
        otp_attempts: (session.otp_attempts || 0) + 1
      });
      const err = new Error('Invalid OTP code.');
      err.statusCode = 401;
      throw err;
    }

    const verifiedSession = await repository.updateGuestSession(session.id, {
      status: 'VERIFIED',
      verified_at: new Date().toISOString()
    });

    await repository.logAudit('GUEST_SESSION', session.id, 'OTP_VERIFIED', 'REQUESTER', session.id, {
      contactNumber: session.contact_number,
      mode: session.verification_mode
    });

    return verifiedSession;
  }
}

module.exports = {
  OtpVerificationService,
  SimulatedDemoOtpProvider,
  otpVerificationService: new OtpVerificationService(),
  normalizeContactNumber
};
