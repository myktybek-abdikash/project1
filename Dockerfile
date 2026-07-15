# Финансовый модуль: обработка выписок и отчёт о поступлениях
FROM node:24-alpine

WORKDIR /app

# Сначала зависимости — слой кешируется отдельно от кода
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY src ./src
COPY public ./public
COPY mock-adempiere ./mock-adempiere

# БД и файл «Выписки» живут в /app/data — монтируется томом
ENV DATA_DIR=/app/data
RUN mkdir -p /app/data && chown -R node:node /app/data
USER node

EXPOSE 4000
CMD ["node", "src/server.js"]
