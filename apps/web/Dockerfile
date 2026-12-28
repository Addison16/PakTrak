FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS build
WORKDIR /app
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci
COPY apps/web/ ./
RUN npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03 AS runtime
LABEL org.opencontainers.image.description="PakTrak web app for scanning and organizing MTG, Pokémon TCG and Yu-Gi-Oh! cards."
COPY --from=build /app/dist /usr/share/nginx/html
COPY --from=build /app/node_modules/react/LICENSE /usr/share/doc/paktrak/react-LICENSE
COPY --from=build /app/node_modules/react-dom/LICENSE /usr/share/doc/paktrak/react-dom-LICENSE
COPY --from=build /app/node_modules/scheduler/LICENSE /usr/share/doc/paktrak/scheduler-LICENSE
COPY --from=build /app/package-lock.json /usr/share/doc/paktrak/npm-package-lock.json
COPY infra/nginx.conf /etc/nginx/templates/default.conf.template
# Login theme for the identity service, copied into a volume by identity-theme.
COPY infra/themes/paktrak /usr/share/paktrak/identity-theme
COPY --from=build /app/public/fonts /usr/share/paktrak/identity-theme/login/resources/fonts
COPY --from=build /app/public /usr/share/paktrak/identity-theme/login/resources/shared
COPY LICENSE NOTICE THIRD_PARTY_NOTICES.md /usr/share/doc/paktrak/
COPY docs/DEPENDENCIES.md /usr/share/doc/paktrak/DEPENDENCIES.md
ENV NGINX_ENVSUBST_FILTER=^(APP_URL|IDENTITY_ADMIN_CONSOLE)$
