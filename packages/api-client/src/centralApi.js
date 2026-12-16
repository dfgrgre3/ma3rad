'use strict';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

function normalizeOrigin(value, allowLocalHttp) {
  let url;
  try { url = new URL(String(value || '')); } catch { return null; }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
  if (url.protocol === 'https:') return url.origin;
  if (allowLocalHttp && url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)) return url.origin;
  return null;
}

const TRACE_ID_PATTERN = /^[a-zA-Z0-9._:-]{8,120}$/;

/** @returns {Record<string, string>} */
function sanitizeCentralHeaders(headers = {}) {
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) throw new Error('Invalid central API headers.');
  const allowed = new Set(['content-type', 'x-device-id', 'authorization', 'x-request-id']);
  /** @type {Record<string, string>} */
  const safe = {};
  for (const [key, value] of Object.entries(headers)) {
    const normalized = key.toLowerCase();
    if (!allowed.has(normalized) || typeof value !== 'string' || /[\r\n]/.test(value)) {
      throw new Error('Central API header is not allowed.');
    }
    if (normalized === 'content-type') safe['Content-Type'] = value;
    else if (normalized === 'x-device-id') safe['X-Device-Id'] = value;
    else if (normalized === 'authorization') safe['Authorization'] = value;
    else if (normalized === 'x-request-id') {
      if (!TRACE_ID_PATTERN.test(value)) throw new Error('Central API trace id is invalid.');
      safe['X-Request-Id'] = value;
    }
  }
  return safe;
}

/**
 * Build a central-API client bound to a routeDefinition list
 * ([{ pattern: '/api/v1/.../:param', methods: ['GET', ...] }]).
 * Pattern matching converts :param segments into a single URL segment
 * matcher ([^/]+). The host app owns route generation/updates; this package
 * owns matching, origin validation, and header sanitization.
 */
function createCentralApiClient(routeDefinitions) {
  if (!Array.isArray(routeDefinitions)) {
    throw new Error('createCentralApiClient: routeDefinitions must be an array');
  }

  const compiledRoutes = routeDefinitions.map((route) => {
    const regexStr = '^' + route.pattern.replace(/:[a-zA-Z0-9_]+/g, '([^/]+)') + '$';
    return {
      pattern: route.pattern,
      regex: new RegExp(regexStr),
      methods: new Set(route.methods.map((m) => m.toUpperCase())),
    };
  });

  // Backward compatibility map for consumers expecting CENTRAL_ENDPOINTS
  const centralEndpoints = new Map();
  for (const route of routeDefinitions) {
    for (const method of route.methods) {
      centralEndpoints.set(`${method} ${route.pattern}`, method);
      centralEndpoints.set(route.pattern, method);
    }
  }

  function isAllowedEndpoint(pathname, method) {
    const upperMethod = String(method || 'GET').toUpperCase();
    for (const route of compiledRoutes) {
      if (route.regex.test(pathname) && route.methods.has(upperMethod)) {
        return true;
      }
    }
    return false;
  }

  function resolveCentralRequest(configuredUrl, request, allowLocalHttp = false) {
    const trustedOrigin = normalizeOrigin(configuredUrl, allowLocalHttp);
    if (!trustedOrigin) {
      throw new Error('Central API origin is not configured.');
    }

    const rawPath = request?.path;
    const method = String(request?.method || 'GET').toUpperCase();
    if (typeof rawPath !== 'string' || !rawPath.startsWith('/') || rawPath.startsWith('//') || rawPath.includes('#') || rawPath.includes('\\')) {
      throw new Error('Invalid central API path.');
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(rawPath, trustedOrigin);
    } catch {
      throw new Error('Invalid central API path format.');
    }

    const pathname = parsedUrl.pathname;

    // Protect sensitive endpoints from leaking credentials or arguments via query string
    if (parsedUrl.search && pathname.startsWith('/api/v1/licensing/')) {
      throw new Error('Licensing endpoints do not accept query parameters in path.');
    }

    if (!isAllowedEndpoint(pathname, method)) {
      throw new Error('Central API endpoint or method is not allowed.');
    }

    return parsedUrl;
  }

  return {
    CENTRAL_ENDPOINTS: centralEndpoints,
    ROUTE_DEFINITIONS: routeDefinitions,
    normalizeOrigin,
    isAllowedEndpoint,
    resolveCentralRequest,
    sanitizeCentralHeaders,
  };
}

module.exports = {
  createCentralApiClient,
  normalizeOrigin,
  sanitizeCentralHeaders,
  TRACE_ID_PATTERN,
};
