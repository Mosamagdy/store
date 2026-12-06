import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';
import { environment } from './environments/environment';
import { prepareAdminSentry } from './app/core/observability/sentry';

async function main(): Promise<void> {
  const sentryProviders = await prepareAdminSentry(environment);
  await bootstrapApplication(App, {
    ...appConfig,
    providers: [...(appConfig.providers ?? []), ...sentryProviders],
  });
}

main().catch((err) => console.error(err));
