const crypto = require('crypto');
const Razorpay = require('razorpay');

let customClientFactory = null;

/**
 * Allows automated tests to inject a deterministic Razorpay SDK mock
 * without ever using live credentials or hitting external networks.
 */
function setRazorpayClientFactory(factory) {
  if (process.env.NODE_ENV !== 'test' && factory !== null) {
    throw new Error('Razorpay client override is restricted to test environment');
  }
  customClientFactory = factory;
}

function readRazorpayConfig(env = process.env) {
  const enabled = String(env.RAZORPAY_ENABLED || 'false').trim().toLowerCase() === 'true';
  const rawMode = String(env.RAZORPAY_MODE || 'test').trim().toLowerCase();
  const modeValid = rawMode === 'test' || rawMode === 'live';
  const mode = modeValid ? rawMode : 'test';

  // Supports primary RAZORPAY_* variables and optional separate TEST/LIVE backups
  const modeSuffix = mode === 'live' ? 'LIVE' : 'TEST';
  const keyId = String(env.RAZORPAY_KEY_ID || env[`RAZORPAY_${modeSuffix}_KEY_ID`] || '').trim();
  const keySecret = String(env.RAZORPAY_KEY_SECRET || env[`RAZORPAY_${modeSuffix}_KEY_SECRET`] || '').trim();
  const webhookSecret = String(
    env.RAZORPAY_WEBHOOK_SECRET || env[`RAZORPAY_${modeSuffix}_WEBHOOK_SECRET`] || ''
  ).trim();

  const errors = [];
  const warnings = [];

  if (!modeValid) {
    errors.push(`Invalid RAZORPAY_MODE "${rawMode}". Expected "test" or "live".`);
  }

  if (enabled) {
    if (!keyId) {
      errors.push('RAZORPAY_KEY_ID is required when RAZORPAY_ENABLED=true.');
    }
    if (!keySecret) {
      errors.push('RAZORPAY_KEY_SECRET is required when RAZORPAY_ENABLED=true.');
    }
    if (keyId && mode === 'test' && !keyId.startsWith('rzp_test_')) {
      errors.push(
        'Test Mode requires a Razorpay Key ID starting with "rzp_test_". Live keys are blocked in Test Mode.'
      );
    }
    if (keyId && mode === 'live' && !keyId.startsWith('rzp_live_')) {
      errors.push(
        'Live Mode requires a Razorpay Key ID starting with "rzp_live_". Test keys are blocked in Live Mode.'
      );
    }
    if (!webhookSecret) {
      const msg =
        'RAZORPAY_WEBHOOK_SECRET is not set. Webhook events cannot be verified until a webhook secret is configured.';
      if (mode === 'live') {
        errors.push(msg);
      } else {
        warnings.push(msg);
      }
    }
  }

  const isConfigured = errors.length === 0 && Boolean(keyId && keySecret);

  return {
    enabled,
    mode,
    isTestMode: mode === 'test',
    isLiveMode: mode === 'live',
    keyId,
    keySecret,
    webhookSecret,
    hasKeySecret: Boolean(keySecret),
    hasWebhookSecret: Boolean(webhookSecret),
    errors,
    warnings,
    isConfigured,
    isReady: enabled && isConfigured,
  };
}

function assertRazorpayReady(env = process.env) {
  const cfg = readRazorpayConfig(env);
  if (!cfg.enabled) {
    const err = new Error('Online Razorpay payments are currently disabled. Please use Manual UPI QR or enable Razorpay in backend configuration.');
    err.status = 503;
    throw err;
  }
  if (!cfg.isConfigured) {
    const err = new Error(`Razorpay gateway misconfiguration: ${cfg.errors.join(' ')}`);
    err.status = 503;
    throw err;
  }
  return cfg;
}

function getRazorpayClient(env = process.env) {
  const cfg = assertRazorpayReady(env);
  if (customClientFactory) {
    return customClientFactory(cfg);
  }
  return new Razorpay({
    key_id: cfg.keyId,
    key_secret: cfg.keySecret,
  });
}

function timingSafeHexEquals(expectedHex, actualHex) {
  if (!expectedHex || !actualHex || typeof expectedHex !== 'string' || typeof actualHex !== 'string') {
    return false;
  }
  const cleanExpected = expectedHex.trim().toLowerCase();
  const cleanActual = actualHex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(cleanExpected) || !/^[0-9a-f]+$/.test(cleanActual)) {
    return false;
  }
  if (cleanExpected.length !== cleanActual.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(cleanExpected, 'hex'), Buffer.from(cleanActual, 'hex'));
}

function verifyCheckoutSignature({ orderId, paymentId, signature, keySecret }) {
  if (!orderId || !paymentId || !signature || !keySecret) return false;
  const expected = crypto
    .createHmac('sha256', keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
  return timingSafeHexEquals(expected, signature);
}

function verifyWebhookSignature({ rawBody, signature, webhookSecret }) {
  if (!rawBody || !signature || !webhookSecret) return false;
  const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const expected = crypto.createHmac('sha256', webhookSecret).update(payload).digest('hex');
  return timingSafeHexEquals(expected, signature);
}

function getPublicGatewayStatus(isAdmin = false, env = process.env) {
  const cfg = readRazorpayConfig(env);
  const publicPayload = {
    enabled: cfg.enabled,
    mode: cfg.mode,
    isTestMode: cfg.isTestMode,
    isLiveMode: cfg.isLiveMode,
    isReady: cfg.isReady,
    // Public Key ID only — NEVER expose keySecret or webhookSecret
    keyId: cfg.isReady ? cfg.keyId : null,
    playgroundAvailable: cfg.enabled && cfg.isTestMode && cfg.isReady,
  };

  if (isAdmin) {
    publicPayload.hasKeyId = Boolean(cfg.keyId);
    publicPayload.hasKeySecret = cfg.hasKeySecret;
    publicPayload.hasWebhookSecret = cfg.hasWebhookSecret;
    publicPayload.errors = cfg.errors;
    publicPayload.warnings = cfg.warnings;
    publicPayload.checklist = [
      { key: 'enabled', label: 'RAZORPAY_ENABLED=true set in backend env', ok: cfg.enabled },
      { key: 'mode', label: `Mode valid (${cfg.mode.toUpperCase()})`, ok: !cfg.errors.some((e) => e.includes('RAZORPAY_MODE')) },
      {
        key: 'keyPrefix',
        label: cfg.mode === 'test' ? 'Key ID uses rzp_test_ prefix' : 'Key ID uses rzp_live_ prefix',
        ok: Boolean(cfg.keyId) && cfg.keyId.startsWith(cfg.mode === 'live' ? 'rzp_live_' : 'rzp_test_'),
      },
      { key: 'keySecret', label: 'RAZORPAY_KEY_SECRET configured on backend', ok: cfg.hasKeySecret },
      { key: 'webhookSecret', label: 'RAZORPAY_WEBHOOK_SECRET configured on backend', ok: cfg.hasWebhookSecret },
    ];
  }

  return publicPayload;
}

module.exports = {
  setRazorpayClientFactory,
  readRazorpayConfig,
  assertRazorpayReady,
  getRazorpayClient,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  getPublicGatewayStatus,
};
