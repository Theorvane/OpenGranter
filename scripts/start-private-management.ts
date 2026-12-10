import { runPrivateManagementService } from '../src/gateway/private-management-service.ts';

await runPrivateManagementService({
  env: process.env,
  signals: process,
  report: (message) => process.stderr.write(`${message}\n`),
  exit: (code) => process.exit(code),
});
