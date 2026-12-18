// Azure Static Web Apps managed API: one HTTP trigger that serves every /api/* route through the shared
// Express app. The server code is copied into api/server by scripts/build-api.mjs at build time.
import { app } from '@azure/functions';
import { azureHandler } from '../../server/functions-adapter.js';

app.http('api', {
  route: '{*path}',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  authLevel: 'anonymous', // sign-in is enforced by Static Web Apps route rules and checked again in the API
  handler: azureHandler,
});
