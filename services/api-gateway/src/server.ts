import { createLogger } from '@bloodlink/common';
import { loadConfig } from './config';
import { createVerifier } from './auth';
import { createGateway } from './app';

const logger = createLogger('api-gateway');
const config = loadConfig();
const verify = createVerifier({
  issuer: config.issuer,
  allowedClients: config.allowedClients,
  jwksUrl: config.jwksUrl
});

const app = createGateway(config, verify, logger);
const port = Number(process.env.PORT ?? config.port);
const server = app.listen(port, () => {
  logger.info(
    { port, routes: config.routes.map((r) => `${r.prefix} -> ${r.target}`) },
    'API gateway listening'
  );
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
