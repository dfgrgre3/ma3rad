'use strict';

const path = require('node:path');

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');

const { requestContext, requestObserver, requireHttps } = require('./middleware/request');
const { ipBanGuard } = require('./middleware/ipBan');
const { createRateLimiter } = require('./middleware/rateLimit');
const { notFoundHandler, errorHandler } = require('./middleware/errors');
const { installEnvelope } = require('./lib/envelope');
const { createApiRouter } = require('./routes');
const { parseCentralApiEnv } = require('@ceramisys/config');

/**
 * Build the Express application without touching the database so it can be
 * mounted in tests and started by server.js after initialization.
 */
function createApp() {
  const app = express();

  app.use(helmet());

  // Validated once at the composition root (@ceramisys/config); downstream
  // layers receive this typed snapshot instead of reading process.env.
  const env = parseCentralApiEnv(process.env);
  const isProduction = env.NODE_ENV === 'production';
  // Fail closed in production: without an explicit CORS_ALLOWED_ORIGINS list no
  // browser origin is trusted (origin-less server-to-server calls still pass).
  const allowedOrigins = env.CORS_ALLOWED_ORIGINS.length
    ? env.CORS_ALLOWED_ORIGINS
    : isProduction ? [] : ['http://localhost:5173', 'http://localhost:3000'];
  if (isProduction && !env.CORS_ALLOWED_ORIGINS.length) {
    console.warn('[central-server] CORS_ALLOWED_ORIGINS is not set — all browser origins will be rejected.');
  }

  app.use(cors({
    origin: (origin, callback) => {
      // Allow requests without origin header for same-origin requests (e.g., tests, server-to-server)
      if (!origin) {
        callback(null, true);
        return;
      }
      if (allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
  }));

  app.use(express.json({ limit: '256kb' }));
  app.use(requestContext);
  app.use(requestObserver);
  app.use(requireHttps);
  // Installed globally on purpose: `app.use('/api/v1', fn)` strips the mount
  // prefix before the handler runs, so `req.path` no longer starts with it.
  app.use(installEnvelope);
  app.use('/api/v1', ipBanGuard);
  app.use('/api/v1/auth', createRateLimiter({
    windowMs: 60_000,
    max: 30,
    message: 'Too many authentication attempts, please try again later.',
    keyGenerator: (req) => `auth:${req.ip || req.socket?.remoteAddress || 'unknown'}`,
  }));
  app.use('/api/v1', createRateLimiter({
    windowMs: 60_000,
    // Overridable so the route-coverage test can sweep the whole API surface.
    max: env.API_RATE_LIMIT_MAX > 0 ? env.API_RATE_LIMIT_MAX : 300,
    message: 'Too many requests, please try again later.',
    keyGenerator: (req) => `api:${req.ip || req.socket?.remoteAddress || 'unknown'}`,
  }));

  app.use('/api/v1', createApiRouter());

  // Chain-owner portal (static, read-only): served as middleware only, so it
  // stays out of the API route manifest/Electron allowlist. All data flows
  // through the tenant API above with a tenant-scoped API key.
  // The portal-scoped CSP drops `upgrade-insecure-requests` (present in the
  // global helmet defaults): some browsers would otherwise upgrade the
  // portal's same-origin API fetches to HTTPS and fail against a plain-HTTP
  // local/LAN deployment. Behind an HTTPS proxy the page is already secure.
  app.use('/portal', helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
  }), express.static(path.join(__dirname, 'public', 'portal'), {
    setHeaders: (res) => res.setHeader('Cache-Control', 'no-store'),
  }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();

module.exports = { createApp, app };
