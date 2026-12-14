FROM node:22-alpine
WORKDIR /app

COPY crm/api/package*.json ./crm/api/
WORKDIR /app/crm/api
RUN npm ci --omit=dev

WORKDIR /app
COPY database ./database
COPY crm/api ./crm/api

WORKDIR /app/crm/api
EXPOSE 4000
CMD ["sh", "-c", "npm run migrate && npm start"]
