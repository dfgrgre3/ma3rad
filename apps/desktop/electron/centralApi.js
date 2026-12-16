// Thin Electron adapter over @ceramisys/api-client.
// Route definitions are generated from the central server route manifest by
// `node apps/central-api/scripts/generate-routes.mjs`. Do not hand-edit the
// generated file: add routes in apps/central-api/routeManifest.js and regenerate.
const { ROUTE_DEFINITIONS } = require('./centralRoutes.generated');
const { createCentralApiClient } = require('@ceramisys/api-client');

module.exports = createCentralApiClient(ROUTE_DEFINITIONS);
