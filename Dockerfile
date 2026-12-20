# Образ агента. Секретов и файла запросов внутри нет: они монтируются на месте.
#   /etc/urbelyx-agent    — agent.config.json, файл запросов, файлы паролей (только чтение)
#   /var/lib/urbelyx-agent — очередь и метки (stateDir), отдельный том
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY connectors ./connectors
RUN npm run build

FROM node:22-alpine
ENV NODE_ENV=production URBELYX_AGENT_CONFIG=/etc/urbelyx-agent/agent.config.json
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
RUN mkdir -p /var/lib/urbelyx-agent && chown node:node /var/lib/urbelyx-agent
USER node
VOLUME ["/var/lib/urbelyx-agent"]
CMD ["node", "dist/src/main.js"]
